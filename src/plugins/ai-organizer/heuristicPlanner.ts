import type {
  AiCanvasOrganizePlan,
  AiOrganizeArchivePlan,
  AiOrganizeEdgeCreate,
  AiOrganizeEdgeDelete,
  AiOrganizeEdgeMove,
  AiOrganizeGroupPlan,
  AiOrganizeMode,
  CardColor,
  CaseDefinition,
  CaseSessionState,
  EvidenceEdge,
  EvidenceEdgeKind,
} from "@/types/investigation";
import { AI_ORGANIZE_MODES, type AiOrganizeCapabilities, type CardDigest } from "./types";
import {
  computeSemanticOverlap,
  deriveTopicTitle,
  inferSemanticRelation,
  isGenericLabel,
  isGenericStageTitle,
  pickBestOutputForTarget,
  roleStage,
  synthesizeTopicalArchive,
} from "./cardDigests";

export function buildOfflineSemanticPlan(
  caseDef: CaseDefinition,
  session: CaseSessionState,
  digests: CardDigest[],
  linksReadCount: number,
  capabilities: AiOrganizeCapabilities,
  mode: AiOrganizeMode,
  instruction?: string
): AiCanvasOrganizePlan {
  const byId = new Map(digests.map((d) => [d.id, d]));
  const docFreq = new Map<string, number>();
  for (const d of digests) {
    for (const term of d.tokens) {
      docFreq.set(term, (docFreq.get(term) || 0) + 1);
    }
  }

  const pairScore = (aId: string, bId: string) => {
    const a = byId.get(aId);
    const b = byId.get(bId);
    if (!a || !b || aId === bId) return { score: 0, sharedTerms: [] as string[] };
    return computeSemanticOverlap(a, b, docFreq, digests.length);
  };

  // =========================================================================
  // PHASE 1: SEQUENTIAL TOPICAL ARCHIVING FIRST (Archive 1 -> Archive 2 -> ...)
  // Never symlink anything. Later archives inspect earlier archives to see if
  // they depend on an earlier archive's output or need a cloned source.
  // Cards that don't fit into any topical archive stay on the root canvas.
  // =========================================================================
  const archives: AiOrganizeArchivePlan[] = [];
  const archivedCardIds = new Set<string>();
  const archiveMeta: {
    id: string;
    title: string;
    members: CardDigest[];
    memberIdSet: Set<string>;
    clonedSources: CardDigest[];
    outputs: string[];
    tokens: Set<string>;
    termFreq: Map<string, number>;
    avgStage: number;
  }[] = [];

  const promptAsksArchive = /\b(archiv|summariz|distill|consolidat)/i.test(
    instruction || ""
  );
  const minCardsForAutoArchive =
    mode === "archive-distill" || promptAsksArchive ? 3 : 8;
  const shouldProposeArchives =
    capabilities.allowArchive &&
    mode !== "links-only" &&
    mode !== "structure-sections" &&
    digests.length >= minCardsForAutoArchive;

  // Build raw undirected edge adjacency from existing board edges for topical clustering
  const rawEdgeNeighbors = new Map<string, Set<string>>();
  for (const d of digests) rawEdgeNeighbors.set(d.id, new Set());
  for (const e of session.edges) {
    if (byId.has(e.source) && byId.has(e.target) && e.source !== e.target) {
      rawEdgeNeighbors.get(e.source)?.add(e.target);
      rawEdgeNeighbors.get(e.target)?.add(e.source);
    }
  }

  const topicAffinity = (a: CardDigest, b: CardDigest) => {
    const ov = pairScore(a.id, b.id);
    const linkedBoost = rawEdgeNeighbors.get(a.id)?.has(b.id) ? 0.22 : 0;
    const sharedUrl =
      a.urls.length > 0 && b.urls.some((u) => a.urls.includes(u)) ? 0.25 : 0;
    const crossKindBoost =
      ((a.kind === "note" && (b.kind === "browser" || b.kind === "stacked-web")) ||
        (b.kind === "note" && (a.kind === "browser" || a.kind === "stacked-web"))) &&
      ov.score >= 0.04
        ? 0.09
        : 0;
    return {
      score: ov.score + linkedBoost + sharedUrl + crossKindBoost,
      rawScore: ov.score,
      sharedTerms: ov.sharedTerms,
    };
  };

  const commitSequentialArchive = (
    rawTitle: string | null,
    movedCluster: CardDigest[],
    sharedTermsHint: string[]
  ) => {
    const planArchId = `plan-arch-${archives.length + 1}`;
    const clusterTokens = new Set<string>();
    const clusterTf = new Map<string, number>();
    for (const c of movedCluster) {
      for (const t of c.tokens) clusterTokens.add(t);
      for (const [t, f] of c.termFreq) {
        clusterTf.set(t, (clusterTf.get(t) || 0) + f);
      }
    }

    // Sequential check against ALL previously created archives (Archive 1 .. k-1):
    // Does this new archive need any output or cloned source from an earlier archive?
    const dependsOnArchiveIds: string[] = [];
    const clonedSources: CardDigest[] = [];
    const clonedSourceIds = new Set<string>();

    for (const prev of archiveMeta) {
      let hasDependency = false;

      // Check direct board edges from movedCluster to prev's members
      for (const m of movedCluster) {
        const neighbors = rawEdgeNeighbors.get(m.id);
        if (!neighbors) continue;
        for (const nid of neighbors) {
          if (prev.memberIdSet.has(nid)) {
            hasDependency = true;
            // If this card directly links to a raw SOURCE inside prev, clone that source into this archive!
            const prevCard = byId.get(nid);
            if (
              prevCard &&
              (prevCard.kind === "browser" || prevCard.kind === "stacked-web") &&
              !clonedSourceIds.has(prevCard.id) &&
              clonedSources.length < 2
            ) {
              clonedSourceIds.add(prevCard.id);
              clonedSources.push(prevCard);
            }
          }
        }
      }

      // Check strong semantic overlap with prev's sources or aggregate topic
      if (!hasDependency) {
        let bestOverlap = 0;
        let bestPrevSource: CardDigest | null = null;
        for (const prevMember of prev.members) {
          for (const m of movedCluster) {
            const ov = pairScore(m.id, prevMember.id).score;
            if (ov > bestOverlap) {
              bestOverlap = ov;
              if (prevMember.kind === "browser" || prevMember.kind === "stacked-web") {
                bestPrevSource = prevMember;
              }
            }
          }
        }
        if (bestOverlap >= 0.1) {
          hasDependency = true;
          if (
            bestPrevSource &&
            bestOverlap >= 0.18 &&
            !clonedSourceIds.has(bestPrevSource.id) &&
            clonedSources.length < 2
          ) {
            clonedSourceIds.add(bestPrevSource.id);
            clonedSources.push(bestPrevSource);
          }
        }
      }

      if (hasDependency) {
        dependsOnArchiveIds.push(prev.id);
      }
    }

    const topicTitle =
      rawTitle && !isGenericStageTitle(rawTitle)
        ? rawTitle.slice(0, 56)
        : deriveTopicTitle(
            [...movedCluster, ...clonedSources],
            docFreq,
            digests.length,
            caseDef.title
          );

    const { summary, outputs } = synthesizeTopicalArchive(
      topicTitle,
      movedCluster,
      clonedSources,
      session
    );

    movedCluster.forEach((c) => archivedCardIds.add(c.id));

    const avgStage =
      movedCluster.reduce((acc, c) => acc + roleStage(c.kind), 0) /
      Math.max(1, movedCluster.length);

    archiveMeta.push({
      id: planArchId,
      title: topicTitle,
      members: movedCluster,
      memberIdSet: new Set(movedCluster.map((m) => m.id)),
      clonedSources,
      outputs,
      tokens: clusterTokens,
      termFreq: clusterTf,
      avgStage,
    });

    const depNote =
      dependsOnArchiveIds.length > 0
        ? ` · builds on ${dependsOnArchiveIds
            .map((did) => archiveMeta.find((a) => a.id === did)?.title || did)
            .join(", ")}`
        : "";
    const cloneNote =
      clonedSources.length > 0
        ? ` · cloned ${clonedSources.length} source${clonedSources.length === 1 ? "" : "s"}`
        : "";

    archives.push({
      id: planArchId,
      title: topicTitle,
      summary,
      outputs,
      memberIds: movedCluster.map((m) => m.id),
      cloneSourceIds:
        clonedSources.length > 0 ? clonedSources.map((s) => s.id) : undefined,
      dependsOnArchiveIds:
        dependsOnArchiveIds.length > 0 ? dependsOnArchiveIds : undefined,
      reason: `Archive #${archives.length + 1}: ${topicTitle}${
        sharedTermsHint.length > 0 ? ` (${sharedTermsHint.slice(0, 3).join(", ")})` : ""
      }${depNote}${cloneNote}`,
    });
  };

  if (shouldProposeArchives) {
    const minClusterSize = mode === "archive-distill" ? 2 : 3;
    const maxClusterSize = digests.length >= 14 ? 5 : 4;
    const maxArchives = Math.max(2, Math.min(6, Math.floor(digests.length / 2)));

    // Step 1A: Any user-created DOMAIN-NAMED sections (never generic workflow stages!)
    for (const grp of session.groups || []) {
      if (archives.length >= maxArchives) break;
      if (isGenericStageTitle(grp.title)) continue;
      const grpMembers = digests.filter(
        (d) =>
          session.cardLayouts[d.id]?.groupId === grp.id &&
          !archivedCardIds.has(d.id)
      );
      if (grpMembers.length < minClusterSize) continue;
      commitSequentialArchive(grp.title, grpMembers, []);
    }

    // Step 1B: Iterative sequential discovery (Archive 1, then Archive 2 from remaining, then Archive 3...)
    const minAffinity = mode === "archive-distill" ? 0.05 : 0.12;
    while (archives.length < maxArchives) {
      const remaining = digests.filter((d) => !archivedCardIds.has(d.id));
      if (remaining.length < minClusterSize) break;

      // Score every candidate seed + its top cohesive unarchived peers
      let bestCandidate: {
        cluster: CardDigest[];
        cohesion: number;
        sharedTerms: string[];
        foundationalScore: number;
      } | null = null;

      for (const seed of remaining) {
        const peers = remaining
          .filter((other) => other.id !== seed.id)
          .map((other) => ({
            other,
            ...topicAffinity(seed, other),
          }))
          .filter((p) => p.score >= minAffinity)
          .sort((a, b) => b.score - a.score);

        if (peers.length === 0) continue;

        const pickedPeers = peers.slice(0, maxClusterSize - 1);
        const cluster = [seed, ...pickedPeers.map((p) => p.other)];
        if (cluster.length < minClusterSize) continue;

        // If we haven't created any archive yet AND chainArchives is off, keep at least 1 card on root
        if (
          !capabilities.chainArchives &&
          archivedCardIds.size + cluster.length >= digests.length
        ) {
          if (cluster.length > minClusterSize) {
            cluster.pop();
          } else {
            continue;
          }
        }

        const avgPair =
          pickedPeers.reduce((acc, p) => acc + p.score, 0) / pickedPeers.length;
        const hasSource = cluster.some(
          (c) => c.kind === "browser" || c.kind === "stacked-web"
        );
        const hasNote = cluster.some((c) => c.kind === "note");
        const mixBonus = hasSource && hasNote ? 0.14 : 0;
        // Prefer foundational source-anchored clusters earlier in the sequence (Archive 1 -> Archive 2 -> Archive 3)
        const avgRole =
          cluster.reduce((acc, c) => acc + roleStage(c.kind), 0) / cluster.length;
        const foundationalScore = (3 - avgRole) * 0.04;
        const cohesion = avgPair + mixBonus + foundationalScore;

        if (!bestCandidate || cohesion > bestCandidate.cohesion) {
          bestCandidate = {
            cluster,
            cohesion,
            sharedTerms: Array.from(
              new Set(pickedPeers.flatMap((p) => p.sharedTerms))
            ).slice(0, 3),
            foundationalScore,
          };
        }
      }

      if (!bestCandidate) break;
      commitSequentialArchive(
        null,
        bestCandidate.cluster,
        bestCandidate.sharedTerms
      );
    }
  }

  // =========================================================================
  // PHASE 2: ORGANIZE THE POST-ARCHIVE ROOT CANVAS (SECOND!)
  // Root items = [...createdArchives, ...remainingUnarchivedCards]
  // =========================================================================
  const remainingDigests = digests.filter((d) => !archivedCardIds.has(d.id));
  const remainingIdSet = new Set(remainingDigests.map((d) => d.id));
  const archiveById = new Map(archiveMeta.map((a) => [a.id, a]));

  const deleteEdges: AiOrganizeEdgeDelete[] = [];
  const moveEdges: AiOrganizeEdgeMove[] = [];
  const createEdges: AiOrganizeEdgeCreate[] = [];

  const deletedIds = new Set<string>();
  const keptRootEdges: EvidenceEdge[] = [];

  // 2A. Audit & curate existing edges whose endpoints remain on the root canvas
  const seenPairs = new Map<string, EvidenceEdge>();
  for (const edge of session.edges) {
    if (!remainingIdSet.has(edge.source) || !remainingIdSet.has(edge.target)) {
      continue;
    }
    const src = byId.get(edge.source);
    const tgt = byId.get(edge.target);

    if (!src || !tgt || edge.source === edge.target) {
      if (capabilities.allowDeleteEdges) {
        deleteEdges.push({
          edgeId: edge.id,
          reason: "Broken or self-referential arrow",
        });
        deletedIds.add(edge.id);
      }
      continue;
    }

    const pairKey = [edge.source, edge.target].sort().join("::");
    const prev = seenPairs.get(pairKey);
    if (prev && capabilities.allowDeleteEdges) {
      const keepNew = isGenericLabel(prev.label) && !isGenericLabel(edge.label);
      const dropEdge = keepNew ? prev : edge;
      if (!deletedIds.has(dropEdge.id)) {
        deleteEdges.push({
          edgeId: dropEdge.id,
          reason: `Redundant duplicate arrow between "${src.title}" and "${tgt.title}"`,
        });
        deletedIds.add(dropEdge.id);
      }
      if (keepNew) {
        seenPairs.set(pairKey, edge);
      }
      continue;
    }
    seenPairs.set(pairKey, edge);
  }

  for (const edge of session.edges) {
    if (!remainingIdSet.has(edge.source) || !remainingIdSet.has(edge.target)) {
      continue;
    }
    if (deletedIds.has(edge.id)) continue;
    const src = byId.get(edge.source);
    const tgt = byId.get(edge.target);
    if (!src || !tgt) continue;

    const { score, sharedTerms } = pairScore(src.id, tgt.id);

    const isNoisyUnrelated =
      remainingDigests.length >= 3 &&
      isGenericLabel(edge.label) &&
      score < 0.025 &&
      sharedTerms.length === 0;

    if (isNoisyUnrelated && capabilities.allowDeleteEdges) {
      let bestAlt: { id: string; score: number; sharedTerms: string[] } | null = null;
      if (capabilities.allowMoveEdges) {
        for (const cand of remainingDigests) {
          if (cand.id === src.id || cand.id === tgt.id) continue;
          const alreadyLinked = session.edges.some(
            (e) =>
              !deletedIds.has(e.id) &&
              ((e.source === src.id && e.target === cand.id) ||
                (e.source === cand.id && e.target === src.id))
          );
          if (alreadyLinked) continue;
          const ov = pairScore(src.id, cand.id);
          if (ov.score > 0.14 && (!bestAlt || ov.score > bestAlt.score)) {
            bestAlt = { id: cand.id, ...ov };
          }
        }
      }

      if (bestAlt && capabilities.allowMoveEdges) {
        const altCard = byId.get(bestAlt.id)!;
        const rel = inferSemanticRelation(src, altCard, bestAlt.sharedTerms);
        moveEdges.push({
          edgeId: edge.id,
          source: src.id,
          target: altCard.id,
          sourceHandle: "right",
          targetHandle: "left",
          kind: rel.kind,
          label: rel.label,
          reason: `Moved unrelated arrow from "${tgt.title}" → "${altCard.title}" (shared: ${bestAlt.sharedTerms.slice(0, 2).join(", ")})`,
        });
        keptRootEdges.push({
          ...edge,
          source: src.id,
          target: altCard.id,
          kind: rel.kind,
          label: rel.label,
        });
        continue;
      }

      deleteEdges.push({
        edgeId: edge.id,
        reason: `Removed weak unlabeled arrow — "${src.title}" and "${tgt.title}" share no core concepts`,
      });
      deletedIds.add(edge.id);
      continue;
    }

    if (capabilities.allowMoveEdges) {
      let moved = false;
      const patch: AiOrganizeEdgeMove = {
        edgeId: edge.id,
        reason: "",
      };
      const reasons: string[] = [];

      const srcStage = roleStage(src.kind);
      const tgtStage = roleStage(tgt.kind);
      if (
        srcStage > tgtStage &&
        (isGenericLabel(edge.label) ||
          (src.kind === "flashcard" && tgt.kind !== "flashcard"))
      ) {
        patch.source = tgt.id;
        patch.target = src.id;
        patch.sourceHandle = "right";
        patch.targetHandle = "left";
        const rel = inferSemanticRelation(tgt, src, sharedTerms);
        patch.kind = rel.kind;
        patch.label = isGenericLabel(edge.label) ? rel.label : edge.label;
        reasons.push(
          `reversed direction so foundational "${tgt.title}" flows left→right into "${src.title}"`
        );
        moved = true;
      } else {
        if (
          src.kind === "goal" &&
          src.goalItems &&
          src.goalItems.length > 0 &&
          !edge.sourceHandle?.startsWith("item-")
        ) {
          let bestItem: { id: string; text: string; hits: number } | null = null;
          for (const gi of src.goalItems) {
            let hits = 0;
            for (const tok of gi.tokens) {
              if (tgt.tokens.has(tok)) hits++;
            }
            if (hits > 0 && (!bestItem || hits > bestItem.hits)) {
              bestItem = { id: gi.id, text: gi.text, hits };
            }
          }
          if (bestItem) {
            patch.sourceHandle = `item-right-${bestItem.id}`;
            patch.targetHandle = "left";
            if (isGenericLabel(edge.label)) {
              patch.label = bestItem.text.slice(0, 38);
            }
            reasons.push(
              `attached arrow directly to Goal item "${bestItem.text.slice(0, 28)}"`
            );
            moved = true;
          }
        }

        if (isGenericLabel(edge.label)) {
          const rel = inferSemanticRelation(src, tgt, sharedTerms);
          patch.kind = rel.kind;
          patch.label = rel.label;
          reasons.push(`clarified arrow label to "${rel.label}"`);
          moved = true;
        }

        if (
          !edge.sourceHandle?.startsWith("item-") &&
          srcStage < tgtStage &&
          (edge.sourceHandle === "left" ||
            edge.sourceHandle === "top" ||
            edge.sourceHandle === "bottom" ||
            edge.targetHandle === "right")
        ) {
          patch.sourceHandle = "right";
          patch.targetHandle = "left";
          reasons.push("moved arrow handles to clean right → left reading flow");
          moved = true;
        }
      }

      if (moved) {
        patch.reason = reasons.join("; ");
        moveEdges.push(patch);
        keptRootEdges.push({
          ...edge,
          source: patch.source ?? edge.source,
          target: patch.target ?? edge.target,
          sourceHandle: patch.sourceHandle ?? edge.sourceHandle,
          targetHandle: patch.targetHandle ?? edge.targetHandle,
          kind: patch.kind ?? edge.kind,
          label: patch.label ?? edge.label,
        });
        continue;
      }
    }

    keptRootEdges.push(edge);
  }

  // 2B. Build Archive -> Archive output links (and Archive -> Root Card links)
  const createdArchivePairs = new Set<string>();
  const addArchiveEdge = (
    srcArch: (typeof archiveMeta)[number],
    targetId: string,
    targetTitle: string,
    targetTokens: Set<string>,
    kind: EvidenceEdgeKind,
    reason: string
  ) => {
    const key = `${srcArch.id}->${targetId}`;
    if (createdArchivePairs.has(key)) return;
    createdArchivePairs.add(key);
    const out = pickBestOutputForTarget(srcArch.outputs, targetTokens);
    createEdges.push({
      source: srcArch.id,
      target: targetId,
      sourceOutputIndex: out.index,
      sourceOutputLabel: out.label,
      targetHandle: "left",
      kind,
      label: `feeds ${out.label.slice(0, 28)}`,
      reason,
    });
  };

  if (archives.length > 0 && (capabilities.allowCreateEdges || capabilities.chainArchives)) {
    // 1. Connect archives based on explicit sequential dependencies (Archive j [output] -> Archive k)
    for (let k = 1; k < archiveMeta.length; k++) {
      const cur = archiveMeta[k];
      const curPlan = archives[k];
      const deps = curPlan.dependsOnArchiveIds || [];
      let linkedToEarlier = false;

      for (const depId of deps) {
        const prev = archiveById.get(depId);
        if (!prev) continue;
        addArchiveEdge(
          prev,
          cur.id,
          cur.title,
          cur.tokens,
          "DERIVES",
          `"${cur.title}" builds on output from "${prev.title}"`
        );
        linkedToEarlier = true;
      }

      // 2. When Archive Chain (A -> A -> A) option is enabled, ensure every archive connects cleanly in the chain
      if (capabilities.chainArchives && !linkedToEarlier) {
        const prev = archiveMeta[k - 1];
        addArchiveEdge(
          prev,
          cur.id,
          cur.title,
          cur.tokens,
          "DERIVES",
          `Chained "${prev.title}" → "${cur.title}" in sequential reading progression`
        );
      }
    }

    // 3. Connect relevant archives to remaining unarchived root cards (e.g., final synthesis / recall cards)
    if (capabilities.allowCreateEdges && remainingDigests.length > 0) {
      for (const rootCard of remainingDigests) {
        // Check if an existing boundary edge will already rewire an archive to this rootCard
        let bestArch: { arch: (typeof archiveMeta)[number]; score: number } | null = null;
        for (const arch of archiveMeta) {
          const alreadyBoundary = session.edges.some(
            (e) =>
              (arch.memberIdSet.has(e.source) && e.target === rootCard.id) ||
              (e.source === rootCard.id && arch.memberIdSet.has(e.target))
          );
          if (alreadyBoundary) {
            bestArch = null;
            break;
          }
          const score = Math.max(
            ...arch.members.map((m) => pairScore(m.id, rootCard.id).score)
          );
          if (score >= 0.06 && (!bestArch || score > bestArch.score)) {
            bestArch = { arch, score };
          }
        }
        if (bestArch) {
          addArchiveEdge(
            bestArch.arch,
            rootCard.id,
            rootCard.title,
            rootCard.tokens,
            rootCard.kind === "flashcard" ? "DERIVES" : "SUPPORTS",
            `Connected "${bestArch.arch.title}" output → root card "${rootCard.title}"`
          );
        }
      }
    }
  }

  // 2C. Connect remaining isolated root cards to each other (when allowed)
  if (capabilities.allowCreateEdges && remainingDigests.length >= 2) {
    const degree = new Map<string, number>();
    for (const d of remainingDigests) degree.set(d.id, 0);
    for (const e of keptRootEdges) {
      degree.set(e.source, (degree.get(e.source) || 0) + 1);
      degree.set(e.target, (degree.get(e.target) || 0) + 1);
    }

    const isLinked = (aId: string, bId: string) =>
      keptRootEdges.some(
        (e) =>
          (e.source === aId && e.target === bId) ||
          (e.source === bId && e.target === aId)
      ) ||
      createEdges.some(
        (e) =>
          (e.source === aId && e.target === bId) ||
          (e.source === bId && e.target === aId)
      );

    const prioritized = [...remainingDigests].sort(
      (a, b) => (degree.get(a.id) || 0) - (degree.get(b.id) || 0)
    );

    let rootCreated = 0;
    for (const card of prioritized) {
      if (rootCreated >= 4) break;
      const deg = degree.get(card.id) || 0;
      if (deg >= 2) continue;

      let bestMatch: {
        other: CardDigest;
        score: number;
        sharedTerms: string[];
      } | null = null;

      for (const other of remainingDigests) {
        if (other.id === card.id || isLinked(card.id, other.id)) continue;
        const ov = pairScore(card.id, other.id);
        const minThreshold = deg === 0 ? 0.04 : 0.16;
        if (
          ov.score >= minThreshold &&
          (!bestMatch || ov.score > bestMatch.score)
        ) {
          bestMatch = { other, ...ov };
        }
      }

      if (bestMatch) {
        const cardStage = roleStage(card.kind);
        const otherStage = roleStage(bestMatch.other.kind);
        const src = cardStage <= otherStage ? card : bestMatch.other;
        const tgt = cardStage <= otherStage ? bestMatch.other : card;
        const rel = inferSemanticRelation(src, tgt, bestMatch.sharedTerms);

        createEdges.push({
          source: src.id,
          target: tgt.id,
          sourceHandle: "right",
          targetHandle: "left",
          kind: rel.kind,
          label: rel.label,
          reason: `Linked "${src.title}" → "${tgt.title}" via shared concepts (${bestMatch.sharedTerms.slice(0, 3).join(", ") || "topic context"})`,
        });
        degree.set(src.id, (degree.get(src.id) || 0) + 1);
        degree.set(tgt.id, (degree.get(tgt.id) || 0) + 1);
        rootCreated++;
      }
    }
  }

  // 2D. Compute Left-to-Right Reading COLUMNS on the POST-ARCHIVE root canvas!
  const columns: string[][] = [];

  if (archives.length > 0 && capabilities.chainArchives) {
    // Clean Archive -> Archive -> Archive progression left-to-right!
    // Unarchived foundational sources (with no incoming archive edge) can sit at the start;
    // Archives flow strictly left-to-right (Archive 1 -> Archive 2 -> Archive 3);
    // Remaining unarchived root cards sit cleanly in the final column(s) to the right!
    const rootLeadingSources: string[] = [];
    const rootTrailingCards: string[] = [];

    for (const rc of remainingDigests) {
      const feedsAnArchive = session.edges.some(
        (e) => e.source === rc.id && archivedCardIds.has(e.target)
      );
      if (feedsAnArchive && (rc.kind === "browser" || rc.kind === "stacked-web")) {
        rootLeadingSources.push(rc.id);
      } else {
        rootTrailingCards.push(rc.id);
      }
    }

    if (rootLeadingSources.length > 0) {
      columns.push(rootLeadingSources);
    }
    for (const arch of archiveMeta) {
      columns.push([arch.id]);
    }
    if (rootTrailingCards.length > 0) {
      rootTrailingCards.sort((a, b) => {
        const ca = byId.get(a)!;
        const cb = byId.get(b)!;
        return roleStage(ca.kind) - roleStage(cb.kind) || ca.title.localeCompare(cb.title);
      });
      columns.push(rootTrailingCards);
    }
  } else {
    // General post-archive DAG column layout (archives + remaining root cards together)
    const rootIds = [...archiveMeta.map((a) => a.id), ...remainingDigests.map((d) => d.id)];
    const getBaseRank = (id: string) => {
      const arch = archiveById.get(id);
      if (arch) return Math.round(arch.avgStage);
      const card = byId.get(id);
      return card ? roleStage(card.kind) : 1;
    };

    const colRank = new Map<string, number>();
    for (const id of rootIds) colRank.set(id, getBaseRank(id));

    const postEdges: { source: string; target: string }[] = [
      ...keptRootEdges.map((e) => ({ source: e.source, target: e.target })),
      ...createEdges.map((e) => ({ source: e.source, target: e.target })),
    ];

    for (let pass = 0; pass < 4; pass++) {
      for (const e of postEdges) {
        const sR = colRank.get(e.source);
        const tR = colRank.get(e.target);
        if (sR === undefined || tR === undefined) continue;
        if (tR <= sR && getBaseRank(e.target) >= getBaseRank(e.source)) {
          colRank.set(e.target, Math.min(5, sR + 1));
        }
      }
    }

    const distinctRanks = Array.from(new Set(colRank.values())).sort((a, b) => a - b);
    for (const r of distinctRanks) {
      const ids = rootIds.filter((id) => colRank.get(id) === r);
      ids.sort((a, b) => {
        const tA = archiveById.get(a)?.title || byId.get(a)?.title || a;
        const tB = archiveById.get(b)?.title || byId.get(b)?.title || b;
        return tA.localeCompare(tB);
      });
      if (ids.length > 0) columns.push(ids);
    }
  }

  // 2E. Build clean thematic section groups ONLY for non-archive root items
  const groups: AiOrganizeGroupPlan[] = [];
  if (capabilities.allowRegroup && remainingDigests.length >= 2) {
    if (archives.length > 0) {
      // Keep the Archive -> Archive -> Archive spine uncluttered; only wrap remaining root cards if multiple
      groups.push({
        title: "Root Workspace Cards",
        color: "sage",
        memberIds: remainingDigests.map((d) => d.id),
      });
    } else {
      const stageNames = [
        { title: "Primary Sources & Evidence", color: "sky" as CardColor },
        { title: "Questions & Concept Links", color: "yellow" as CardColor },
        { title: "Personal Synthesis", color: "sage" as CardColor },
        { title: "Active Recall & Drills", color: "lavender" as CardColor },
      ];

      columns.forEach((colIds, colIdx) => {
        if (colIds.length === 0) return;
        const firstCard = byId.get(colIds[0]);
        const fallbackMeta = stageNames[Math.min(colIdx, stageNames.length - 1)];
        let title = fallbackMeta.title;
        let color = fallbackMeta.color;

        if (colIds.every((id) => byId.get(id)?.kind === "flashcard")) {
          title = "Active Recall & Flashcards";
          color = "lavender";
        } else if (colIds.every((id) => byId.get(id)?.kind === "note")) {
          title = "Personal Synthesis & Arguments";
          color = "sage";
        } else if (colIds.every((id) => byId.get(id)?.kind === "goal")) {
          title = "Research Goals & Sub-Questions";
          color = "yellow";
        } else if (colIdx === 0 && firstCard?.kind === "browser") {
          title = "Primary Sources & Foundations";
          color = "sky";
        }

        groups.push({
          title,
          color,
          memberIds: colIds,
        });
      });
    }
  }

  const stageSummaryLabels =
    archives.length > 0
      ? [
          ...archiveMeta.map((a) => a.title),
          ...(remainingDigests.length > 0
            ? [`Root (${remainingDigests.length})`]
            : []),
        ].join(" → ")
      : groups.length
        ? groups.map((g) => g.title).join(" → ")
        : columns.map((_, i) => `Stage ${i + 1}`).join(" → ");

  const customNote = instruction?.trim()
    ? ` Guided by: "${instruction.trim().slice(0, 90)}".`
    : "";

  const modeMeta = AI_ORGANIZE_MODES.find((m) => m.id === mode);
  const summary =
    archives.length > 0
      ? `[${modeMeta?.label || "Balanced"}] Phase 1: Sequentially archived ${archivedCardIds.size} cards into ${archives.length} topical summarization archive${archives.length === 1 ? "" : "s"} (${remainingDigests.length} card${remainingDigests.length === 1 ? "" : "s"} kept on root). Phase 2: Organized the post-archive canvas left-to-right${
          capabilities.chainArchives && archives.length >= 2
            ? " as an output-linked Archive → Archive chain"
            : ""
        }.${customNote}`
      : `[${modeMeta?.label || "Balanced"}] Read ${digests.length} cards and ${linksReadCount} web links. Structured your board left-to-right across ${columns.length} sequential reading tiers${
          deleteEdges.length || moveEdges.length || createEdges.length
            ? ` (${deleteEdges.length} arrow${deleteEdges.length === 1 ? "" : "s"} removed, ${moveEdges.length} moved/updated, ${createEdges.length} added)`
            : ""
        }.${customNote}`;

  return {
    summary,
    readingFlow: stageSummaryLabels,
    engineLabel: "Semantic Board Analyzer (Offline)",
    mode,
    chainArchives: capabilities.chainArchives && archives.length > 0,
    cardsReadCount: digests.length,
    linksReadCount,
    deleteEdges,
    moveEdges,
    createEdges,
    groups,
    archives,
    columns,
  };
}

