import {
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
  CliProviderInfo,
  CliSettings,
  EvidenceEdge,
  EvidenceEdgeKind,
  LinkPreviewData,
} from "@/types/investigation";
import { resolveActiveCliProvider } from "./cliProvider";
import { fetchLinkPreview, getCachedLinkPreview, runCliPrompt } from "./tauriBridge";

export interface AiOrganizeCapabilities {
  readLinks: boolean;
  allowDeleteEdges: boolean;
  allowMoveEdges: boolean;
  allowCreateEdges: boolean;
  allowRegroup: boolean;
  allowArchive: boolean;
}

export interface AiOrganizeModeMeta {
  id: AiOrganizeMode;
  label: string;
  shortDesc: string;
  guidance: string;
  preset: Partial<AiOrganizeCapabilities>;
}

export const AI_ORGANIZE_MODES: AiOrganizeModeMeta[] = [
  {
    id: "balanced",
    label: "Balanced",
    shortDesc: "Clean arrows, group sections, L→R flow, optional archiving",
    guidance:
      "Balance clarity and structure: curate semantic arrows, form clean topical sections, arrange left-to-right, and archive only cohesive dense sub-clusters when archiving is enabled.",
    preset: {
      allowDeleteEdges: true,
      allowMoveEdges: true,
      allowCreateEdges: true,
      allowRegroup: true,
    },
  },
  {
    id: "archive-distill",
    label: "Archive & Distill",
    shortDesc: "Consolidate dense subtopics into Archive folders with summaries",
    guidance:
      "Actively identify groups of related notes and sources belonging to distinct subtopics and consolidate them into collapsible Archive folder nodes with crisp synthesized summaries and 2-4 output ports so the top-level canvas becomes compact and scannable.",
    preset: {
      allowDeleteEdges: true,
      allowMoveEdges: true,
      allowCreateEdges: true,
      allowRegroup: true,
      allowArchive: true,
    },
  },
  {
    id: "structure-sections",
    label: "Sections",
    shortDesc: "Organize into clear thematic sections without archiving",
    guidance:
      "Keep all cards visible at the top level, group them into clear thematic sections, and arrange columns into a clean left-to-right reading progression.",
    preset: {
      allowDeleteEdges: true,
      allowMoveEdges: true,
      allowCreateEdges: true,
      allowRegroup: true,
      allowArchive: false,
    },
  },
  {
    id: "links-only",
    label: "Links Only",
    shortDesc: "Audit, fix, and discover semantic arrows only",
    guidance:
      "Focus exclusively on auditing existing arrows (deleting noise, fixing directions/labels) and discovering missing high-confidence semantic connections without regrouping or archiving cards.",
    preset: {
      allowDeleteEdges: true,
      allowMoveEdges: true,
      allowCreateEdges: true,
      allowRegroup: false,
      allowArchive: false,
    },
  },
  {
    id: "study-map",
    label: "Study Map",
    shortDesc: "Order Foundations → Mechanisms → Evidence → Synthesis → Recall",
    guidance:
      "Structure the board as a progressive mastery roadmap from foundational definitions on the left, through mechanisms and primary evidence, to personal synthesis notes and active recall flashcards on the right.",
    preset: {
      allowDeleteEdges: true,
      allowMoveEdges: true,
      allowCreateEdges: true,
      allowRegroup: true,
    },
  },
];

export interface AiOrganizeRequest {
  caseDef: CaseDefinition;
  session: CaseSessionState;
  mode?: AiOrganizeMode;
  prependPrompt?: string;
  instruction?: string;
  capabilities: AiOrganizeCapabilities;
  providers: CliProviderInfo[];
  cliSettings: CliSettings;
  onProgress?: (status: string) => void;
}

interface CardDigest {
  id: string;
  kind: "browser" | "stacked-web" | "note" | "goal" | "flashcard";
  title: string;
  bodyText: string;
  urls: string[];
  tokens: Set<string>;
  termFreq: Map<string, number>;
  goalItems?: { id: string; text: string; tokens: Set<string> }[];
}

const STOP_WORDS = new Set([
  "the", "and", "for", "that", "with", "this", "from", "are", "was", "were",
  "have", "has", "had", "not", "but", "into", "about", "when", "what", "how",
  "why", "which", "their", "there", "these", "those", "your", "you", "they",
  "can", "will", "would", "could", "should", "may", "might", "must", "also",
  "more", "most", "other", "than", "then", "such", "only", "some", "any",
  "all", "both", "each", "between", "during", "through", "over", "under",
  "being", "been", "because", "while", "where", "does", "did", "done", "own",
  "very", "just", "like", "often", "without", "least", "within", "using",
  "note", "notes", "card", "canvas", "press", "click", "write", "words",
  "wikipedia", "article", "page", "link", "links", "open", "research",
  "synthesis", "travels", "interrogation", "chamber", "spatial", "tip",
]);

function tokenize(raw: string): string[] {
  return raw
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/[^a-z0-9\-β]+/g, " ")
    .split(/\s+/)
    .map((w) => w.replace(/^-+|-+$/g, ""))
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w) && !/^\d+$/.test(w));
}

function extractUrlsFromText(text: string): string[] {
  const matches = text.match(/https?:\/\/[^\s)>"'\]}]+/gi) || [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const m of matches) {
    const clean = m.replace(/[.,;:]+$/, "");
    if (!seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
    }
  }
  return out;
}

function extractJsonBlock<T>(raw: string): T | null {
  const trimmed = raw.trim();
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenceMatch ? fenceMatch[1].trim() : trimmed;
  const firstBrace = candidate.indexOf("{");
  const lastBrace = candidate.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    try {
      return JSON.parse(candidate.slice(firstBrace, lastBrace + 1)) as T;
    } catch {
      return null;
    }
  }
  return null;
}

function buildCardDigests(
  session: CaseSessionState,
  linkPreviews: Map<string, LinkPreviewData>
): CardDigest[] {
  const digests: CardDigest[] = [];

  for (const src of session.sources) {
    const isStacked = Boolean(src.stackEntries && src.stackEntries.length > 0);
    const urls = new Set<string>();
    if (src.url.startsWith("http")) urls.add(src.url);
    for (const l of src.outboundLinks || []) {
      if (l.url.startsWith("http")) urls.add(l.url);
    }
    for (const st of src.stackEntries || []) {
      if (st.url.startsWith("http")) urls.add(st.url);
    }
    for (const u of extractUrlsFromText(src.markdown || "")) urls.add(u);

    const linkedText = Array.from(urls)
      .map((u) => {
        const p = linkPreviews.get(u);
        return p ? `${p.title} ${p.description || ""} ${p.extract.slice(0, 320)}` : "";
      })
      .filter(Boolean)
      .join(" ");

    const parts = [
      src.title,
      src.excerpt,
      src.markdown.slice(0, 1400),
      src.userNote || "",
      (src.highlights || []).map((h) => h.text).join(" "),
      (src.stackEntries || []).map((e) => `${e.title} ${e.sentence}`).join(" "),
      (src.outboundLinks || []).map((l) => l.title).join(" "),
      linkedText,
    ];
    const bodyText = parts.filter(Boolean).join("\n");
    const toks = tokenize(bodyText);
    const tf = new Map<string, number>();
    for (const t of toks) tf.set(t, (tf.get(t) || 0) + 1);
    // Boost title words for semantic precision
    for (const t of tokenize(src.title)) tf.set(t, (tf.get(t) || 0) + 3);

    digests.push({
      id: src.id,
      kind: isStacked ? "stacked-web" : "browser",
      title: src.title,
      bodyText,
      urls: Array.from(urls),
      tokens: new Set(toks),
      termFreq: tf,
    });
  }

  for (const note of session.notes) {
    const urls = extractUrlsFromText(`${note.html} ${note.plainText}`);
    const linkedText = urls
      .map((u) => {
        const p = linkPreviews.get(u);
        return p ? `${p.title} ${p.extract.slice(0, 260)}` : "";
      })
      .filter(Boolean)
      .join(" ");
    const bodyText = [
      note.title,
      note.plainText,
      note.tags.join(" "),
      linkedText,
    ]
      .filter(Boolean)
      .join("\n");
    const toks = tokenize(bodyText);
    const tf = new Map<string, number>();
    for (const t of toks) tf.set(t, (tf.get(t) || 0) + 1);
    for (const t of tokenize(note.title)) tf.set(t, (tf.get(t) || 0) + 3);

    digests.push({
      id: note.id,
      kind: "note",
      title: note.title,
      bodyText,
      urls,
      tokens: new Set(toks),
      termFreq: tf,
    });
  }

  for (const goal of session.goals || []) {
    const goalItems = goal.items.map((it) => ({
      id: it.id,
      text: it.text,
      tokens: new Set(tokenize(it.text)),
    }));
    const bodyText = [goal.title, ...goal.items.map((i) => i.text)].join("\n");
    const toks = tokenize(bodyText);
    const tf = new Map<string, number>();
    for (const t of toks) tf.set(t, (tf.get(t) || 0) + 2);

    digests.push({
      id: goal.id,
      kind: "goal",
      title: goal.title,
      bodyText,
      urls: extractUrlsFromText(bodyText),
      tokens: new Set(toks),
      termFreq: tf,
      goalItems,
    });
  }

  for (const fc of session.flashcards || []) {
    const bodyText = [
      fc.title,
      fc.category,
      ...fc.cards.map((c) => `${c.front} ${c.back}`),
    ].join("\n");
    const toks = tokenize(bodyText);
    const tf = new Map<string, number>();
    for (const t of toks) tf.set(t, (tf.get(t) || 0) + 1);
    for (const t of tokenize(`${fc.title} ${fc.category}`)) {
      tf.set(t, (tf.get(t) || 0) + 3);
    }

    digests.push({
      id: fc.id,
      kind: "flashcard",
      title: fc.title,
      bodyText,
      urls: extractUrlsFromText(bodyText),
      tokens: new Set(toks),
      termFreq: tf,
    });
  }

  return digests;
}

function computeSemanticOverlap(
  a: CardDigest,
  b: CardDigest,
  docFreq: Map<string, number>,
  totalDocs: number
): { score: number; sharedTerms: string[] } {
  const shared: { term: string; weight: number }[] = [];
  let dot = 0;
  let normA = 0;
  let normB = 0;

  const idf = (t: string) =>
    Math.log(1 + (totalDocs + 1) / (1 + (docFreq.get(t) || 1)));

  for (const [term, count] of a.termFreq) {
    const wA = count * idf(term);
    normA += wA * wA;
    const countB = b.termFreq.get(term);
    if (countB) {
      const wB = countB * idf(term);
      dot += wA * wB;
      shared.push({ term, weight: wA * wB });
    }
  }
  for (const [term, count] of b.termFreq) {
    const wB = count * idf(term);
    normB += wB * wB;
  }

  shared.sort((x, y) => y.weight - x.weight);
  const score =
    normA > 0 && normB > 0 ? dot / (Math.sqrt(normA) * Math.sqrt(normB)) : 0;

  return {
    score,
    sharedTerms: shared.slice(0, 4).map((s) => s.term),
  };
}

function roleStage(kind: CardDigest["kind"]): number {
  switch (kind) {
    case "browser":
      return 0;
    case "stacked-web":
      return 1;
    case "goal":
      return 1;
    case "note":
      return 2;
    case "flashcard":
      return 3;
  }
}

function isGenericLabel(label?: string): boolean {
  const clean = (label || "").trim().toLowerCase();
  return (
    clean === "" ||
    clean === "link" ||
    clean === "linked" ||
    clean === "related" ||
    clean === "connect" ||
    clean === "arrow"
  );
}

function inferSemanticRelation(
  src: CardDigest,
  tgt: CardDigest,
  sharedTerms: string[]
): { kind: EvidenceEdgeKind; label: string } {
  const topTerm = sharedTerms[0];
  const combined = `${src.bodyText} ${tgt.bodyText}`.toLowerCase();

  if (
    /\b(contradict|danger|hazardous|misdiagnos|paradox|unopposed|risk)\b/.test(
      combined
    ) &&
    src.kind === "note" &&
    tgt.kind === "browser"
  ) {
    return {
      kind: "CONTRADICTS",
      label: topTerm ? `critiques ${topTerm}` : "critiques claim",
    };
  }
  if (tgt.kind === "flashcard") {
    return {
      kind: "DERIVES",
      label: topTerm ? `drills ${topTerm}` : "drills recall",
    };
  }
  if (src.kind === "goal") {
    return {
      kind: "DERIVES",
      label: topTerm ? `investigates ${topTerm}` : "addresses goal",
    };
  }
  if (src.kind === "browser" && tgt.kind === "note") {
    return {
      kind: "DERIVES",
      label: topTerm ? `distills ${topTerm}` : "distills",
    };
  }
  if (src.kind === "stacked-web" && tgt.kind === "note") {
    return {
      kind: "SUPPORTS",
      label: topTerm ? `evidences ${topTerm}` : "usage evidence",
    };
  }
  if (src.kind === "browser" && tgt.kind === "browser") {
    return {
      kind: "CITES",
      label: topTerm ? `connects ${topTerm}` : "references",
    };
  }
  if (src.kind === "note" && tgt.kind === "note") {
    return {
      kind: "SUPPORTS",
      label: topTerm ? `builds on ${topTerm}` : "extends",
    };
  }
  return {
    kind: "SUPPORTS",
    label: topTerm ? `relates ${topTerm}` : "supports",
  };
}

function buildOfflineSemanticPlan(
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

  const deleteEdges: AiOrganizeEdgeDelete[] = [];
  const moveEdges: AiOrganizeEdgeMove[] = [];
  const createEdges: AiOrganizeEdgeCreate[] = [];

  const deletedIds = new Set<string>();
  const keptEdges: EvidenceEdge[] = [];

  // 1. Inspect every existing arrow for deletion (duplicates, self-loops, noisy unrelated arrows)
  const seenPairs = new Map<string, EvidenceEdge>();
  for (const edge of session.edges) {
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
      // Delete the weaker-labeled duplicate arrow between the same pair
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
    if (deletedIds.has(edge.id)) continue;
    const src = byId.get(edge.source);
    const tgt = byId.get(edge.target);
    if (!src || !tgt) continue;

    const { score, sharedTerms } = pairScore(src.id, tgt.id);

    // Detect low-value noisy generic arrow with zero conceptual overlap
    const isNoisyUnrelated =
      digests.length >= 3 &&
      isGenericLabel(edge.label) &&
      score < 0.025 &&
      sharedTerms.length === 0;

    if (isNoisyUnrelated && capabilities.allowDeleteEdges) {
      // Check if AI should RETARGET (move) instead of deleting when source has a much stronger match
      let bestAlt: { id: string; score: number; sharedTerms: string[] } | null = null;
      if (capabilities.allowMoveEdges) {
        for (const cand of digests) {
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
        keptEdges.push({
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

    // 2. Inspect surviving arrows for smart MOVE / reverse / side-alignment / relabeling
    if (capabilities.allowMoveEdges) {
      let moved = false;
      const patch: AiOrganizeEdgeMove = {
        edgeId: edge.id,
        reason: "",
      };
      const reasons: string[] = [];

      // Case A: Backward flow from synthesis/recall -> foundational browser card with generic label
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
        // Case B: Goal card leaving from generic side instead of matching checklist item handle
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

        // Case C: Upgrade generic/empty label to a clear semantic verb
        if (isGenericLabel(edge.label)) {
          const rel = inferSemanticRelation(src, tgt, sharedTerms);
          patch.kind = rel.kind;
          patch.label = rel.label;
          reasons.push(`clarified arrow label to "${rel.label}"`);
          moved = true;
        }

        // Case D: Move awkward vertical/inverted handles on cross-stage links to clean L->R right->left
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
        keptEdges.push({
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

    keptEdges.push(edge);
  }

  // 3. Create missing high-confidence semantic arrows (especially connecting unlinked stacks, notes, goals)
  if (capabilities.allowCreateEdges && digests.length >= 2) {
    const degree = new Map<string, number>();
    for (const d of digests) degree.set(d.id, 0);
    for (const e of keptEdges) {
      degree.set(e.source, (degree.get(e.source) || 0) + 1);
      degree.set(e.target, (degree.get(e.target) || 0) + 1);
    }

    const isLinked = (aId: string, bId: string) =>
      keptEdges.some(
        (e) =>
          (e.source === aId && e.target === bId) ||
          (e.source === bId && e.target === aId)
      ) ||
      createEdges.some(
        (e) =>
          (e.source === aId && e.target === bId) ||
          (e.source === bId && e.target === aId)
      );

    // Connect isolated cards first, then strong unlinked conceptual pairs (cap at 4 new arrows to keep board clean)
    const prioritized = [...digests].sort(
      (a, b) => (degree.get(a.id) || 0) - (degree.get(b.id) || 0)
    );

    for (const card of prioritized) {
      if (createEdges.length >= 4) break;
      const deg = degree.get(card.id) || 0;
      if (deg >= 2) continue;

      let bestMatch: {
        other: CardDigest;
        score: number;
        sharedTerms: string[];
      } | null = null;

      for (const other of digests) {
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
        // Orient arrow naturally left -> right by intellectual role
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
      }
    }
  }

  // 4. Compute semantic Left-to-Right reading columns
  const allActiveEdges: { source: string; target: string }[] = [
    ...keptEdges.map((e) => ({ source: e.source, target: e.target })),
    ...createEdges.map((e) => ({ source: e.source, target: e.target })),
  ];

  // Assign base stage by intellectual role, then nudge downstream targets to the right of their sources
  const colRank = new Map<string, number>();
  for (const d of digests) {
    colRank.set(d.id, roleStage(d.kind));
  }

  for (let pass = 0; pass < 4; pass++) {
    for (const e of allActiveEdges) {
      const sR = colRank.get(e.source) ?? 0;
      const tR = colRank.get(e.target) ?? 0;
      const sCard = byId.get(e.source);
      const tCard = byId.get(e.target);
      if (!sCard || !tCard) continue;
      // Avoid pushing a foundational source past a synthesis note in cyclic cases
      if (tR <= sR && roleStage(tCard.kind) >= roleStage(sCard.kind)) {
        colRank.set(e.target, Math.min(4, sR + 1));
      }
    }
  }

  // Compress ranks cleanly to 0..k
  const distinctRanks = Array.from(new Set(colRank.values())).sort(
    (a, b) => a - b
  );
  const columns: string[][] = distinctRanks.map((r) => {
    const ids = digests.filter((d) => colRank.get(d.id) === r).map((d) => d.id);
    // Keep closely connected cards vertically adjacent
    return ids.sort((a, b) => {
      const aCard = byId.get(a)!;
      const bCard = byId.get(b)!;
      return aCard.title.localeCompare(bCard.title);
    });
  });

  // 5. Build clean thematic section groups when allowed
  const groups: AiOrganizeGroupPlan[] = [];
  if (capabilities.allowRegroup && digests.length >= 2) {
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

  // 5B. Propose Archive consolidations when allowed (collapsing cohesive clusters into Archive folders)
  const archives: AiOrganizeArchivePlan[] = [];
  const promptAsksArchive = /\barchiv/i.test(instruction || "");
  const minCardsForAutoArchive =
    mode === "archive-distill" || promptAsksArchive ? 3 : 8;
  const shouldProposeArchives =
    capabilities.allowArchive &&
    mode !== "links-only" &&
    mode !== "structure-sections" &&
    digests.length >= minCardsForAutoArchive;

  if (shouldProposeArchives) {
    const usedForArchive = new Set<string>();
    const minClusterSize = mode === "archive-distill" ? 2 : 3;

    // Candidate 1: Existing named sections whose members include personal notes or dense subtopics
    for (const grp of session.groups || []) {
      const grpMembers = digests.filter(
        (d) =>
          session.cardLayouts[d.id]?.groupId === grp.id &&
          !usedForArchive.has(d.id)
      );
      if (grpMembers.length < minClusterSize) continue;
      // Leave at least 1 card outside archives so the top-level canvas stays meaningful
      if (usedForArchive.size + grpMembers.length >= digests.length) continue;

      const memberIds = grpMembers.map((m) => m.id);
      memberIds.forEach((id) => usedForArchive.add(id));

      const noteTitles = grpMembers
        .filter((m) => m.kind === "note")
        .map((m) => m.title);
      const outputs = grpMembers
        .slice(0, 3)
        .map((m) => m.title.slice(0, 44));

      archives.push({
        title: grp.title,
        summary: `Consolidated ${grpMembers.length} related items from "${grp.title}"${
          noteTitles.length > 0
            ? `, synthesizing notes: ${noteTitles.slice(0, 3).join(", ")}`
            : ""
        }.`,
        outputs: outputs.length > 0 ? outputs : ["Key synthesis"],
        memberIds,
        reason: `Section "${grp.title}" forms a cohesive cluster of ${grpMembers.length} related cards that can be cleanly archived into a folder`,
      });
    }

    // Candidate 2: In Archive & Distill mode (or when no existing sections qualified), find semantic topic clusters
    if (archives.length === 0) {
      const remaining = digests.filter((d) => !usedForArchive.has(d.id));
      // Build connected pairs above semantic similarity threshold
      const threshold = mode === "archive-distill" ? 0.05 : 0.12;
      const visitedArch = new Set<string>();

      for (const seed of remaining) {
        if (visitedArch.has(seed.id)) continue;
        const scoredPeers = remaining
          .filter((other) => other.id !== seed.id && !visitedArch.has(other.id))
          .map((other) => ({
            other,
            ...pairScore(seed.id, other.id),
          }))
          .filter((p) => p.score >= threshold)
          .sort((a, b) => b.score - a.score);

        const cluster = [seed, ...scoredPeers.slice(0, 3).map((p) => p.other)];
        if (
          cluster.length >= minClusterSize &&
          usedForArchive.size + cluster.length < digests.length
        ) {
          cluster.forEach((c) => {
            visitedArch.add(c.id);
            usedForArchive.add(c.id);
          });
          const sharedTopics = Array.from(
            new Set(scoredPeers.flatMap((p) => p.sharedTerms))
          ).slice(0, 3);
          const topicLabel =
            sharedTopics.length > 0
              ? sharedTopics
                  .slice(0, 2)
                  .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
                  .join(" & ")
              : seed.title.slice(0, 32);

          archives.push({
            title: `${topicLabel} Archive`,
            summary: `Distilled ${cluster.length} related items (${cluster
              .map((c) => c.title)
              .slice(0, 3)
              .join(", ")}) sharing concepts: ${sharedTopics.join(", ") || "common theme"}.`,
            outputs: cluster.slice(0, 3).map((c) => c.title.slice(0, 44)),
            memberIds: cluster.map((c) => c.id),
            reason: `Strong conceptual overlap (${sharedTopics.slice(0, 2).join(", ") || "shared theme"}) across ${cluster.length} cards`,
          });
          if (archives.length >= 2) break;
        }
      }
    }
  }

  const stageSummaryLabels = groups.length
    ? groups.map((g) => g.title).join(" → ")
    : columns.map((_, i) => `Stage ${i + 1}`).join(" → ");

  const customNote = instruction?.trim()
    ? ` Guided by: "${instruction.trim().slice(0, 90)}".`
    : "";

  const archiveNote =
    archives.length > 0
      ? `, ${archives.length} archive folder${archives.length === 1 ? "" : "s"} proposed`
      : "";

  const modeMeta = AI_ORGANIZE_MODES.find((m) => m.id === mode);
  const summary = `[${modeMeta?.label || "Balanced"}] Read ${digests.length} cards and ${linksReadCount} web links. Structured your board left-to-right across ${columns.length} sequential reading tiers${
    deleteEdges.length || moveEdges.length || createEdges.length || archives.length
      ? ` (${deleteEdges.length} arrow${deleteEdges.length === 1 ? "" : "s"} removed, ${moveEdges.length} moved/updated, ${createEdges.length} added${archiveNote})`
      : ""
  }.${customNote}`;

  return {
    summary,
    readingFlow: stageSummaryLabels,
    engineLabel: "Semantic Board Analyzer (Offline)",
    mode,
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

export async function planAiCanvasOrganization(
  req: AiOrganizeRequest
): Promise<AiCanvasOrganizePlan> {
  const {
    caseDef,
    session,
    mode = "balanced",
    prependPrompt,
    instruction,
    capabilities,
    providers,
    cliSettings,
    onProgress,
  } = req;
  const combinedInstruction = [prependPrompt?.trim(), instruction?.trim()]
    .filter(Boolean)
    .join("\n\n");

  const totalCards =
    session.sources.length +
    session.notes.length +
    (session.goals?.length || 0) +
    (session.flashcards?.length || 0);

  // 1. Collect all URLs across sources, outbound links, stacked web entries, and notes
  const uniqueUrls = new Set<string>();
  for (const src of session.sources) {
    if (src.url.startsWith("http")) uniqueUrls.add(src.url);
    for (const l of src.outboundLinks || []) {
      if (l.url.startsWith("http")) uniqueUrls.add(l.url);
    }
    for (const st of src.stackEntries || []) {
      if (st.url.startsWith("http")) uniqueUrls.add(st.url);
    }
    for (const u of extractUrlsFromText(src.markdown || "")) uniqueUrls.add(u);
  }
  for (const n of session.notes) {
    for (const u of extractUrlsFromText(`${n.html} ${n.plainText}`)) {
      uniqueUrls.add(u);
    }
  }

  const linkPreviews = new Map<string, LinkPreviewData>();
  const allUrlList = Array.from(uniqueUrls);

  for (const u of allUrlList) {
    const cached = getCachedLinkPreview(u);
    if (cached) linkPreviews.set(u, cached);
  }

  if (capabilities.readLinks && allUrlList.length > 0) {
    onProgress?.(
      `Reading ${totalCards} cards & ${allUrlList.length} linked web pages...`
    );
    const toFetch = allUrlList
      .filter((u) => !linkPreviews.has(u))
      .slice(0, 6);

    if (toFetch.length > 0) {
      await Promise.race([
        Promise.allSettled(
          toFetch.map(async (u) => {
            const p = await fetchLinkPreview(u);
            linkPreviews.set(u, p);
          })
        ),
        new Promise((resolve) => setTimeout(resolve, 3200)),
      ]);
    }
  }

  const digests = buildCardDigests(session, linkPreviews);
  const validCardIds = new Set(digests.map((d) => d.id));
  const validEdgeIds = new Set(session.edges.map((e) => e.id));
  const linksReadCount = allUrlList.length;

  const active = resolveActiveCliProvider(providers, cliSettings);

  // 2. If a live local CLI AI provider is available, let the LLM read EVERYTHING and plan the organization!
  if (active.providerId) {
    onProgress?.(`Organizing board with ${active.label}...`);

    const cardsJson = digests.map((d) => ({
      id: d.id,
      kind: d.kind,
      title: d.title,
      content: d.bodyText.slice(0, 1200),
      urls: d.urls.slice(0, 6),
      goalItems: d.goalItems?.map((gi) => ({
        handle: `item-right-${gi.id}`,
        text: gi.text,
      })),
    }));

    const edgesJson = session.edges.map((e) => ({
      edgeId: e.id,
      source: e.source,
      target: e.target,
      sourceHandle: e.sourceHandle || "right",
      targetHandle: e.targetHandle || "left",
      kind: e.kind,
      label: e.label || "",
    }));

    const groupsJson = session.groups.map((g) => ({
      id: g.id,
      title: g.title,
      color: g.color,
      memberIds: Object.entries(session.cardLayouts)
        .filter(([, l]) => l.groupId === g.id)
        .map(([id]) => id),
    }));

    const modeMeta = AI_ORGANIZE_MODES.find((m) => m.id === mode) || AI_ORGANIZE_MODES[0];

    const systemPrompt = `You are an elite spatial knowledge architect organizing a research canvas for "${caseDef.title}" (${caseDef.discipline}).
You have read EVERY card, note, highlight, goal, flashcard stack, existing arrow, and linked web page on the board.
Organization Mode: ${modeMeta.label} (${modeMeta.id})
Mode Strategy: ${modeMeta.guidance}

Granted capabilities:
- Delete/remove noisy, duplicate, or wrong arrows: ${capabilities.allowDeleteEdges ? "ALLOWED" : "DISABLED (return empty deleteEdges)"}
- Move/retarget/reverse/re-side/relabel arrows: ${capabilities.allowMoveEdges ? "ALLOWED" : "DISABLED (return empty moveEdges)"}
- Add missing high-value semantic arrows: ${capabilities.allowCreateEdges ? "ALLOWED" : "DISABLED (return empty createEdges)"}
- Regroup cards into clean pastel sections: ${capabilities.allowRegroup ? "ALLOWED" : "DISABLED (return empty groups)"}
- Archive cohesive clusters of 2+ related cards (notes + sources about the same subtopic) into collapsible Archive folder nodes with synthesized summary & output ports: ${capabilities.allowArchive ? "ALLOWED" : "DISABLED (return empty archives)"}

Rules:
- ONLY reference exact card IDs and edgeIds from the provided board JSON.
- Valid edge kinds: "PROVES", "SUPPORTS", "CONTRADICTS", "DERIVES", "CITES".
- Valid handle sides: "left", "right", "top", "bottom", or a goal's exact "item-right-<id>" handle.
- Valid section colors: "white", "sage", "lavender", "sky", "yellow", "rose".
- Every card ID should appear once in "columns" (ordered left-to-right).
- In "archives", never put the same cardId in more than one archive, and each archive must contain at least 2 cardIds.

Respond ONLY with valid JSON matching this exact schema:
{
  "summary": "<2-3 crisp sentences explaining your organization>",
  "readingFlow": "<Stage 1 → Stage 2 → Stage 3>",
  "deleteEdges": [{ "edgeId": "<existing edgeId>", "reason": "<short reason>" }],
  "moveEdges": [{ "edgeId": "<existing edgeId>", "source": "<optional new sourceId>", "target": "<optional new targetId>", "sourceHandle": "<optional handle>", "targetHandle": "<optional handle>", "kind": "<optional kind>", "label": "<optional new label>", "reason": "<short reason>" }],
  "createEdges": [{ "source": "<cardId>", "target": "<cardId>", "sourceHandle": "right", "targetHandle": "left", "kind": "SUPPORTS", "label": "<2-4 word verb>", "reason": "<short reason>" }],
  "groups": [{ "title": "<section name>", "color": "sky", "memberIds": ["<cardId>"] }],
  "archives": [{ "title": "<archive folder name>", "summary": "<1-2 sentence synthesis of archived cards>", "outputs": ["<key takeaway 1>", "<key takeaway 2>"], "memberIds": ["<cardId1>", "<cardId2>"], "reason": "<why these cards belong archived together>" }],
  "columns": [["<leftmost cardId>"], ["<middle cardId>"], ["<rightmost cardId>"]]
}`;

    const prompt = `THESIS QUESTION: ${caseDef.thesisQuestion}
${prependPrompt?.trim() ? `\nPERSISTENT PREPEND INSTRUCTIONS:\n${prependPrompt.trim()}\n` : ""}${instruction?.trim() ? `\nUSER INSTRUCTION:\n${instruction.trim()}\n` : ""}
CARDS & READ LINK CONTENT (${cardsJson.length}):
${JSON.stringify(cardsJson, null, 2)}

EXISTING ARROWS (${edgesJson.length}):
${JSON.stringify(edgesJson, null, 2)}

EXISTING SECTIONS (${groupsJson.length}):
${JSON.stringify(groupsJson, null, 2)}

Return ONLY the JSON organization plan.`;

    const res = await runCliPrompt({
      provider_id: active.providerId,
      system_prompt: systemPrompt,
      prompt,
      model: cliSettings.modelOverride || undefined,
      custom_command: cliSettings.customCommand || undefined,
      timeout_secs: 90,
    });

    if (res.ok) {
      const parsed = extractJsonBlock<Partial<AiCanvasOrganizePlan>>(res.output);
      if (parsed && Array.isArray(parsed.columns)) {
        const validKinds = new Set<EvidenceEdgeKind>([
          "PROVES",
          "SUPPORTS",
          "CONTRADICTS",
          "DERIVES",
          "CITES",
        ]);
        const validColors = new Set<CardColor>([
          "white",
          "sage",
          "lavender",
          "sky",
          "yellow",
          "rose",
        ]);

        const cleanDeletes: AiOrganizeEdgeDelete[] = capabilities.allowDeleteEdges
          ? (parsed.deleteEdges || []).filter(
              (d) => d && typeof d.edgeId === "string" && validEdgeIds.has(d.edgeId)
            )
          : [];

        const cleanMoves: AiOrganizeEdgeMove[] = capabilities.allowMoveEdges
          ? (parsed.moveEdges || [])
              .filter(
                (m) =>
                  m &&
                  typeof m.edgeId === "string" &&
                  validEdgeIds.has(m.edgeId) &&
                  !cleanDeletes.some((d) => d.edgeId === m.edgeId)
              )
              .map((m) => ({
                ...m,
                source:
                  m.source && validCardIds.has(m.source) ? m.source : undefined,
                target:
                  m.target && validCardIds.has(m.target) ? m.target : undefined,
                kind:
                  m.kind && validKinds.has(m.kind) ? m.kind : undefined,
              }))
          : [];

        const cleanCreates: AiOrganizeEdgeCreate[] = capabilities.allowCreateEdges
          ? (parsed.createEdges || [])
              .filter(
                (c) =>
                  c &&
                  validCardIds.has(c.source) &&
                  validCardIds.has(c.target) &&
                  c.source !== c.target
              )
              .map((c) => ({
                source: c.source,
                target: c.target,
                sourceHandle: c.sourceHandle,
                targetHandle: c.targetHandle,
                kind: validKinds.has(c.kind) ? c.kind : "SUPPORTS",
                label: (c.label || "relates").slice(0, 42),
                reason: c.reason || "Semantic link discovered by AI",
              }))
          : [];

        const cleanGroups: AiOrganizeGroupPlan[] = capabilities.allowRegroup
          ? (parsed.groups || [])
              .map((g) => ({
                id: g.id,
                title: (g.title || "Section").slice(0, 48),
                color: validColors.has(g.color) ? g.color : ("sky" as CardColor),
                memberIds: (g.memberIds || []).filter((id) =>
                  validCardIds.has(id)
                ),
              }))
              .filter((g) => g.memberIds.length > 0)
          : [];

        const seenArchiveCardIds = new Set<string>();
        const cleanArchives: AiOrganizeArchivePlan[] = capabilities.allowArchive
          ? (parsed.archives || [])
              .map((a) => {
                const members = (a?.memberIds || []).filter(
                  (id) => validCardIds.has(id) && !seenArchiveCardIds.has(id)
                );
                if (members.length < 2) return null;
                members.forEach((id) => seenArchiveCardIds.add(id));
                return {
                  title: (a.title || "Archived Cluster").slice(0, 56),
                  summary: (a.summary || "").slice(0, 420),
                  outputs: Array.isArray(a.outputs)
                    ? a.outputs
                        .filter((o): o is string => typeof o === "string" && o.trim().length > 0)
                        .slice(0, 5)
                    : ["Key synthesis"],
                  memberIds: members,
                  reason: (a.reason || "Related cluster consolidated into archive").slice(0, 200),
                };
              })
              .filter((x): x is AiOrganizeArchivePlan => Boolean(x))
          : [];

        const seenInCols = new Set<string>();
        const cleanCols: string[][] = [];
        for (const col of parsed.columns) {
          if (!Array.isArray(col)) continue;
          const ids = col.filter(
            (id) => validCardIds.has(id) && !seenInCols.has(id)
          );
          if (ids.length > 0) {
            ids.forEach((id) => seenInCols.add(id));
            cleanCols.push(ids);
          }
        }
        const remaining = digests
          .map((d) => d.id)
          .filter((id) => !seenInCols.has(id));
        if (remaining.length > 0) cleanCols.push(remaining);

        return {
          summary:
            parsed.summary ||
            `Organized ${digests.length} cards and ${linksReadCount} links with ${active.label}.`,
          readingFlow:
            parsed.readingFlow ||
            cleanCols.map((_, i) => `Stage ${i + 1}`).join(" → "),
          engineLabel: active.label,
          mode,
          cardsReadCount: digests.length,
          linksReadCount,
          deleteEdges: cleanDeletes,
          moveEdges: cleanMoves,
          createEdges: cleanCreates,
          groups: cleanGroups,
          archives: cleanArchives,
          columns: cleanCols,
        };
      }
    }
  }

  // 3. Offline / Browser Fallback: Genuine Semantic Board Analyzer
  onProgress?.("Analyzing board concepts, links, and arrows...");
  return buildOfflineSemanticPlan(
    session,
    digests,
    linksReadCount,
    capabilities,
    mode,
    combinedInstruction
  );
}
