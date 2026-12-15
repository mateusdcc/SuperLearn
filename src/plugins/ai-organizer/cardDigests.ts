import type {
  AiOrganizeArchivePlan,
  CardColor,
  CaseSessionState,
  EvidenceEdge,
  EvidenceEdgeKind,
  LinkPreviewData,
} from "@/types/investigation";
import type { CardDigest } from "./types";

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

export function tokenize(raw: string): string[] {
  return raw
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/[^a-z0-9\-β]+/g, " ")
    .split(/\s+/)
    .map((w) => w.replace(/^-+|-+$/g, ""))
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w) && !/^\d+$/.test(w));
}

export function extractUrlsFromText(text: string): string[] {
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

export function extractJsonBlock<T>(raw: string): T | null {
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

export function buildCardDigests(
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

export function computeSemanticOverlap(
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

export function roleStage(kind: CardDigest["kind"]): number {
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

export function isGenericLabel(label?: string): boolean {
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

export function inferSemanticRelation(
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

export function isGenericStageTitle(title: string): boolean {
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

export function titleCaseToken(token: string): string {
  if (/^[A-Z0-9-]{2,}$/.test(token)) return token;
  if (token.length <= 2) return token.toUpperCase();
  return token.charAt(0).toUpperCase() + token.slice(1);
}

export function extractSentences(raw: string): string[] {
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

export function deriveTopicTitle(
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

export function synthesizeTopicalArchive(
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

export function pickBestOutputForTarget(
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

