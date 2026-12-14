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
  /** Arrange created archives as a left-to-right output-linked chain (Archive 1 -> Archive 2 -> Archive 3) */
  chainArchives: boolean;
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
    shortDesc: "First archive sequentially by topic, then organize into an Archive → Archive chain",
    guidance:
      "ALWAYS execute in strict 2-phase order: (1) FIRST sequentially archive distinct domain subtopics (Archive 1, then Archive 2 checking if it needs outputs/cloned sources from Archive 1, then Archive 3, etc., leaving unarchived cards on the root; NEVER symlink anything; NEVER use generic stage names like 'Personal Synthesis' or 'Active Recall'). (2) SECOND organize the post-archive root canvas cleanly left-to-right as an output-linked Archive → Archive → Archive chain plus remaining root cards.",
    preset: {
      allowDeleteEdges: true,
      allowMoveEdges: true,
      allowCreateEdges: true,
      allowRegroup: true,
      allowArchive: true,
      chainArchives: true,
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

function isGenericStageTitle(title: string): boolean {
  const clean = title.trim().toLowerCase();
  if (!clean) return true;
  return (
    /^(personal synthesis|primary sources|active recall|questions & concept|research goals|unlinked|notes|sources|flashcards|goals|section|cluster|misc|untitled|archived cluster|overview|inbox|staging)\b/.test(
      clean
    ) ||
    /\b(personal synthesis|active recall|primary sources|drills|reading tier|stage \d+)\b/.test(
      clean
    )
  );
}

function titleCaseToken(token: string): string {
  if (/^[A-Z0-9-]{2,}$/.test(token)) return token;
  if (token.length <= 2) return token.toUpperCase();
  return token.charAt(0).toUpperCase() + token.slice(1);
}

function extractSentences(raw: string): string[] {
  return raw
    .replace(/\s+/g, " ")
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(
      (s) =>
        s.length >= 24 &&
        s.length <= 240 &&
        !/^(click|press|tip:|http|www\.|open |write )/i.test(s)
    );
}

function deriveTopicTitle(
  cluster: CardDigest[],
  docFreq: Map<string, number>,
  totalDocs: number,
  caseTitle?: string
): string {
  const caseWords = new Set(tokenize(caseTitle || ""));
  const scores = new Map<string, number>();
  const cardCoverage = new Map<string, number>();

  for (const card of cluster) {
    const seenInCard = new Set<string>();
    for (const [term, count] of card.termFreq) {
      if (term.length < 3) continue;
      // Downweight words that are just the overall board title so subtopics stay specific
      const boardPenalty = caseWords.has(term) ? 0.35 : 1;
      const idf = Math.log(1 + (totalDocs + 1) / (1 + (docFreq.get(term) || 1)));
      scores.set(term, (scores.get(term) || 0) + count * idf * boardPenalty);
      if (!seenInCard.has(term)) {
        seenInCard.add(term);
        cardCoverage.set(term, (cardCoverage.get(term) || 0) + 1);
      }
    }
  }

  const ranked = Array.from(scores.entries())
    .map(([term, score]) => ({
      term,
      coverage: cardCoverage.get(term) || 1,
      score: score * (1 + ((cardCoverage.get(term) || 1) - 1) * 0.85),
    }))
    .sort((a, b) => b.score - a.score);

  const topTerms = ranked
    .filter((r) => r.coverage >= 2 || ranked.length <= 2)
    .slice(0, 2)
    .map((r) => titleCaseToken(r.term));

  if (topTerms.length >= 2) {
    return `${topTerms[0]} & ${topTerms[1]}`;
  }
  if (topTerms.length === 1) {
    const second = ranked.find((r) => titleCaseToken(r.term) !== topTerms[0]);
    if (second) return `${topTerms[0]} & ${titleCaseToken(second.term)}`;
    return `${topTerms[0]} Synthesis`;
  }

  const anchor = cluster.find((c) => c.kind === "browser" || c.kind === "note") || cluster[0];
  return (anchor?.title || "Topic").slice(0, 42);
}

function synthesizeTopicalArchive(
  topicTitle: string,
  movedCards: CardDigest[],
  clonedSources: CardDigest[],
  session: CaseSessionState
): { summary: string; outputs: string[] } {
  const allCards = [...movedCards, ...clonedSources];
  const noteById = new Map(session.notes.map((n) => [n.id, n]));
  const srcById = new Map(session.sources.map((s) => [s.id, s]));

  const noteCards = allCards.filter((c) => c.kind === "note");
  const sourceCards = allCards.filter(
    (c) => c.kind === "browser" || c.kind === "stacked-web"
  );

  // Extract the strongest informative sentences from notes first, then source userNotes / excerpts
  const summarySentences: string[] = [];
  const seenSent = new Set<string>();
  const pushSentence = (s: string) => {
    const clean = s.replace(/\s+/g, " ").trim();
    const key = clean.toLowerCase().slice(0, 48);
    if (clean.length < 20 || seenSent.has(key)) return;
    seenSent.add(key);
    summarySentences.push(clean);
  };

  for (const nc of noteCards) {
    const note = noteById.get(nc.id);
    if (!note) continue;
    const sents = extractSentences(note.plainText || "");
    if (sents[0]) pushSentence(sents[0]);
    if (summarySentences.length >= 2) break;
  }

  for (const sc of sourceCards) {
    const src = srcById.get(sc.id);
    if (!src) continue;
    const candidate = src.userNote?.trim() || src.excerpt || "";
    const sents = extractSentences(candidate);
    if (sents[0]) pushSentence(sents[0]);
    if (summarySentences.length >= 3) break;
  }

  const countsDesc: string[] = [];
  if (noteCards.length > 0) {
    countsDesc.push(`${noteCards.length} note${noteCards.length === 1 ? "" : "s"}`);
  }
  if (sourceCards.length > 0) {
    countsDesc.push(`${sourceCards.length} source${sourceCards.length === 1 ? "" : "s"}`);
  }
  const otherCount = allCards.length - noteCards.length - sourceCards.length;
  if (otherCount > 0) {
    countsDesc.push(`${otherCount} related card${otherCount === 1 ? "" : "s"}`);
  }

  const lead = `Summary of ${topicTitle} (${countsDesc.join(" + ")}${
    clonedSources.length > 0
      ? `, +${clonedSources.length} cloned source${clonedSources.length === 1 ? "" : "s"}`
      : ""
  }):`;

  const body =
    summarySentences.length > 0
      ? `${lead} ${summarySentences.slice(0, 3).join(" ")}`
      : `${lead} Brings together ${allCards
          .map((c) => c.title)
          .slice(0, 4)
          .join(", ")} into a single topical reference.`;

  // Derive concise takeaway outputs (prefer note titles / source concepts)
  const outputs: string[] = [];
  const seenOut = new Set<string>();
  const addOut = (raw: string) => {
    const clean = raw.replace(/\s+/g, " ").trim().slice(0, 46);
    if (!clean || seenOut.has(clean.toLowerCase())) return;
    seenOut.add(clean.toLowerCase());
    outputs.push(clean);
  };

  for (const nc of noteCards) {
    if (outputs.length >= 3) break;
    addOut(nc.title);
  }
  for (const sc of sourceCards) {
    if (outputs.length >= 4) break;
    addOut(sc.title);
  }
  if (outputs.length === 0) {
    addOut(`${topicTitle} takeaway`);
  }

  return {
    summary: body.slice(0, 680),
    outputs: outputs.slice(0, 4),
  };
}

function pickBestOutputForTarget(
  outputs: string[],
  targetTokens: Set<string>
): { index: number; label: string } {
  if (outputs.length === 0) return { index: 0, label: "Key synthesis" };
  let bestIdx = 0;
  let bestHits = -1;
  outputs.forEach((out, idx) => {
    const toks = tokenize(out);
    let hits = 0;
    for (const t of toks) {
      if (targetTokens.has(t)) hits++;
    }
    if (hits > bestHits) {
      bestHits = hits;
      bestIdx = idx;
    }
  });
  return { index: bestIdx, label: outputs[bestIdx] };
}

function buildOfflineSemanticPlan(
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
