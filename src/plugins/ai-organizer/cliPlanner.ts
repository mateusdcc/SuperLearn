import type {
  AiCanvasOrganizePlan,
  AiOrganizeArchivePlan,
  AiOrganizeEdgeCreate,
  AiOrganizeEdgeDelete,
  AiOrganizeEdgeMove,
  AiOrganizeGroupPlan,
  AiOrganizeMode,
  CardColor,
  EvidenceEdgeKind,
  LinkPreviewData,
} from "@/types/investigation";
import { getPlatform } from "@/kernel/platform";
import { resolveActiveCliProvider, runSharedAiPrompt } from "@/services/cliProvider";
import { AI_ORGANIZE_MODES, type AiOrganizeRequest, type CardDigest } from "./types";
import {
  buildCardDigests,
  deriveTopicTitle,
  extractJsonBlock,
  extractUrlsFromText,
  isGenericStageTitle,
  pickBestOutputForTarget,
} from "./cardDigests";
import { buildOfflineSemanticPlan } from "./heuristicPlanner";

const fetchLinkPreview = (url: string, fallbackTitle?: string) =>
  getPlatform().search.fetchLinkPreview(url, fallbackTitle);
const getCachedLinkPreview = (url: string) =>
  getPlatform().search.getCachedLinkPreview(url);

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
- Phase 1 Sequential Archiving (topical summarization folders): ${capabilities.allowArchive ? "ALLOWED" : "DISABLED (return empty archives)"}
- Phase 2 Archive Chain (link Archive 1 → Archive 2 → Archive 3 via outputs left-to-right on the root canvas): ${capabilities.allowArchive && capabilities.chainArchives ? "ENABLED" : "DISABLED"}

MANDATORY TWO-PHASE ALGORITHM (ALWAYS IN THIS EXACT ORDER):
PHASE 1 — SEQUENTIAL ARCHIVING (FIRST, before any layout or root organization):
1. Identify the first cohesive domain subtopic (e.g. "Bipolarity & Sleep") and create archive "plan-arch-1" bundling its notes + sources + a genuine 2-4 sentence "summary" + 2-4 takeaway "outputs".
2. Next, from the REMAINING unarchived cards, try to form "plan-arch-2". Check if "plan-arch-2" depends on any output of "plan-arch-1" (list in "dependsOnArchiveIds") OR needs a raw source that "plan-arch-1" already took (clone that source via "cloneSourceIds").
3. Repeat for "plan-arch-3", "plan-arch-4", etc. Any cards that do not belong in an archive stay on the root canvas.
4. DO NOT SYMLINK ANYTHING. Never emit symlinkMemberIds.
5. STRICTLY FORBIDDEN archive names: "Personal Synthesis", "Active Recall & Drills", "Primary Sources", "Questions & Concept Links", "Notes", "Sources", "Flashcards", "Unlinked". Always name archives after concrete domain subtopics.
6. Never put the same cardId in "memberIds" of more than one archive.

PHASE 2 — ORGANIZE THE POST-ARCHIVE ROOT CANVAS (SECOND):
1. The root canvas now contains ONLY the newly created archive IDs ("plan-arch-1", "plan-arch-2", ...) PLUS the unarchived root card IDs!
2. Connect archives left-to-right via their outputs in "createEdges" using "source": "plan-arch-1", "target": "plan-arch-2", "sourceOutputIndex": 0 (matching the relevant output port), "targetHandle": "left", "kind": "DERIVES". When Archive Chain is ENABLED, chain Archive 1 → Archive 2 → Archive 3 cleanly left-to-right!
3. In "columns", lay out ONLY the post-archive root items ("plan-arch-1", "plan-arch-2", ... and unarchived root card IDs) strictly left-to-right so archives flow cleanly side-by-side (e.g. [["plan-arch-1"], ["plan-arch-2"], ["plan-arch-3"], ["remaining-card-1"]]).
4. Only reference exact card IDs, plan archive IDs ("plan-arch-1", ...), and edgeIds from the provided board JSON.
5. Valid edge kinds: "PROVES", "SUPPORTS", "CONTRADICTS", "DERIVES", "CITES".
6. Valid handle sides: "left", "right", "top", "bottom", or a goal's exact "item-right-<id>" handle.
7. Valid section colors: "white", "sage", "lavender", "sky", "yellow", "rose".

Respond ONLY with valid JSON matching this exact schema:
{
  "summary": "<2-3 crisp sentences explaining Phase 1 archiving and Phase 2 root organization>",
  "readingFlow": "<Archive 1 → Archive 2 → Archive 3 → Root>",
  "archives": [{ "id": "plan-arch-1", "title": "<concrete domain subtopic name>", "summary": "<2-4 sentence substantive synthesis>", "outputs": ["<key takeaway 1>", "<key takeaway 2>"], "memberIds": ["<cardId1>", "<cardId2>"], "cloneSourceIds": ["<optional source cardId from an earlier archive>"], "dependsOnArchiveIds": ["<optional earlier plan-arch-id>"], "reason": "<short topical rationale>" }],
  "deleteEdges": [{ "edgeId": "<existing edgeId>", "reason": "<short reason>" }],
  "moveEdges": [{ "edgeId": "<existing edgeId>", "source": "<optional new sourceId>", "target": "<optional new targetId>", "sourceHandle": "<optional handle>", "targetHandle": "<optional handle>", "kind": "<optional kind>", "label": "<optional new label>", "reason": "<short reason>" }],
  "createEdges": [{ "source": "<plan-arch-1 or cardId>", "target": "<plan-arch-2 or cardId>", "sourceOutputIndex": 0, "sourceHandle": "right", "targetHandle": "left", "kind": "DERIVES", "label": "<2-4 word verb>", "reason": "<short reason>" }],
  "groups": [{ "title": "<section name>", "color": "sky", "memberIds": ["<unarchived cardId>"] }],
  "columns": [["plan-arch-1"], ["plan-arch-2"], ["<remaining root cardId>"]]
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

    const res = await runSharedAiPrompt({
      providers,
      cliSettings,
      systemPrompt,
      prompt,
      timeoutSecs: 90,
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

        // Phase 1 parsing FIRST: sequential archives (zero symlinks!)
        const seenArchiveCardIds = new Set<string>();
        const sourceCardIds = new Set(session.sources.map((s) => s.id));
        const digestById = new Map(digests.map((d) => [d.id, d]));
        const docFreq = new Map<string, number>();
        for (const d of digests) {
          for (const term of d.tokens) {
            docFreq.set(term, (docFreq.get(term) || 0) + 1);
          }
        }
        const planArchIdSet = new Set<string>();
        const cleanArchives: AiOrganizeArchivePlan[] = capabilities.allowArchive
          ? (parsed.archives || [])
              .map((a, idx): AiOrganizeArchivePlan | null => {
                const members = (a?.memberIds || []).filter(
                  (id) => validCardIds.has(id) && !seenArchiveCardIds.has(id)
                );
                const memberSet = new Set(members);
                const clones = Array.isArray(a?.cloneSourceIds)
                  ? a.cloneSourceIds.filter(
                      (id) => sourceCardIds.has(id) && !memberSet.has(id)
                    )
                  : [];
                if (members.length === 0 || members.length + clones.length < 2) {
                  return null;
                }
                members.forEach((id) => seenArchiveCardIds.add(id));
                const planId =
                  typeof a.id === "string" && a.id.trim().length > 0 && !validCardIds.has(a.id)
                    ? a.id.trim()
                    : `plan-arch-${idx + 1}`;
                const deps = Array.isArray(a?.dependsOnArchiveIds)
                  ? a.dependsOnArchiveIds.filter((did) => planArchIdSet.has(did))
                  : [];
                planArchIdSet.add(planId);
                const rawTitle = (a.title || "").trim();
                const allMemberDigests = [...members, ...clones]
                  .map((id) => digestById.get(id))
                  .filter((d): d is CardDigest => Boolean(d));
                const safeTitle =
                  rawTitle && !isGenericStageTitle(rawTitle)
                    ? rawTitle.slice(0, 56)
                    : deriveTopicTitle(
                        allMemberDigests,
                        docFreq,
                        digests.length,
                        caseDef.title
                      );
                return {
                  id: planId,
                  title: safeTitle,
                  summary: (a.summary || "").slice(0, 900),
                  outputs: Array.isArray(a.outputs)
                    ? a.outputs
                        .filter((o): o is string => typeof o === "string" && o.trim().length > 0)
                        .slice(0, 5)
                    : ["Key synthesis"],
                  memberIds: members,
                  cloneSourceIds: clones.length > 0 ? clones : undefined,
                  dependsOnArchiveIds: deps.length > 0 ? deps : undefined,
                  reason: (a.reason || `Topical synthesis archive for ${safeTitle}`).slice(0, 220),
                };
              })
              .filter((x): x is AiOrganizeArchivePlan => Boolean(x))
          : [];

        // Post-archive root IDs = newly created plan archive IDs + remaining unarchived card IDs
        const remainingRootIds = digests
          .map((d) => d.id)
          .filter((id) => !seenArchiveCardIds.has(id));
        const validPostArchiveIds = new Set<string>([
          ...planArchIdSet,
          ...remainingRootIds,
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
                  m.source && validPostArchiveIds.has(m.source) ? m.source : undefined,
                target:
                  m.target && validPostArchiveIds.has(m.target) ? m.target : undefined,
                kind:
                  m.kind && validKinds.has(m.kind) ? m.kind : undefined,
              }))
          : [];

        const cleanCreates: AiOrganizeEdgeCreate[] =
          capabilities.allowCreateEdges || capabilities.chainArchives
            ? (parsed.createEdges || [])
                .filter(
                  (c) =>
                    c &&
                    validPostArchiveIds.has(c.source) &&
                    validPostArchiveIds.has(c.target) &&
                    c.source !== c.target
                )
                .map((c) => ({
                  source: c.source,
                  target: c.target,
                  sourceHandle: c.sourceHandle,
                  targetHandle: c.targetHandle,
                  sourceOutputIndex:
                    typeof c.sourceOutputIndex === "number"
                      ? c.sourceOutputIndex
                      : undefined,
                  sourceOutputLabel:
                    typeof c.sourceOutputLabel === "string"
                      ? c.sourceOutputLabel
                      : undefined,
                  kind: validKinds.has(c.kind) ? c.kind : "DERIVES",
                  label: (c.label || "feeds").slice(0, 42),
                  reason: c.reason || "Semantic link discovered by AI",
                }))
            : [];

        // If chainArchives is enabled and LLM didn't chain consecutive archives, connect them cleanly
        if (capabilities.chainArchives && cleanArchives.length >= 2) {
          for (let i = 1; i < cleanArchives.length; i++) {
            const prev = cleanArchives[i - 1];
            const cur = cleanArchives[i];
            if (!prev.id || !cur.id) continue;
            const hasIncomingFromEarlier = cleanCreates.some(
              (c) => planArchIdSet.has(c.source) && c.target === cur.id
            );
            if (!hasIncomingFromEarlier) {
              cleanCreates.push({
                source: prev.id,
                target: cur.id,
                sourceOutputIndex: 0,
                sourceOutputLabel: prev.outputs[0],
                targetHandle: "left",
                kind: "DERIVES",
                label: `feeds ${(prev.outputs[0] || prev.title).slice(0, 26)}`,
                reason: `Chained "${prev.title}" → "${cur.title}" in archive progression`,
              });
            }
          }
        }

        const cleanGroups: AiOrganizeGroupPlan[] = capabilities.allowRegroup
          ? (parsed.groups || [])
              .map((g) => ({
                id: g.id,
                title: (g.title || "Section").slice(0, 48),
                color: validColors.has(g.color) ? g.color : ("sky" as CardColor),
                memberIds: (g.memberIds || []).filter(
                  (id) => validPostArchiveIds.has(id) && !planArchIdSet.has(id)
                ),
              }))
              .filter((g) => g.memberIds.length > 0)
          : [];

        const seenInCols = new Set<string>();
        const cleanCols: string[][] = [];
        for (const col of parsed.columns) {
          if (!Array.isArray(col)) continue;
          const ids = col.filter(
            (id) => validPostArchiveIds.has(id) && !seenInCols.has(id)
          );
          if (ids.length > 0) {
            ids.forEach((id) => seenInCols.add(id));
            cleanCols.push(ids);
          }
        }
        // Ensure every created archive and remaining root card is placed cleanly in columns!
        for (const arch of cleanArchives) {
          if (arch.id && !seenInCols.has(arch.id)) {
            seenInCols.add(arch.id);
            cleanCols.push([arch.id]);
          }
        }
        const remainingUnplaced = remainingRootIds.filter(
          (id) => !seenInCols.has(id)
        );
        if (remainingUnplaced.length > 0) cleanCols.push(remainingUnplaced);

        return {
          summary:
            parsed.summary ||
            `Organized ${digests.length} cards and ${linksReadCount} links with ${active.label}.`,
          readingFlow:
            parsed.readingFlow ||
            cleanCols.map((_, i) => `Stage ${i + 1}`).join(" → "),
          engineLabel: active.label,
          mode,
          chainArchives: capabilities.chainArchives && cleanArchives.length > 0,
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
    caseDef,
    session,
    digests,
    linksReadCount,
    capabilities,
    mode,
    combinedInstruction
  );
}
