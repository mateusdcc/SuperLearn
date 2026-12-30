import { discoverResearchArticles, isSourceRequest } from "@/services/aiResearch";
import { prepareAiNoteMath } from "@/lib/aiMathMarkdown";
import { getVisibleCardIdSet } from "@/lib/archiveUtils";
import { readNoteTasks } from "@/lib/noteSubgoals";
import { openPdfDocument } from "@/lib/pdfAssets";
import { getPdfBounds, readSourceView } from "@/lib/sourceViews";
import { escapeHtml } from "@/lib/utils";
import { resolveActiveCliProvider, runSharedAiPrompt } from "@/services/cliProvider";
import { useInvestigationStore } from "@/store/useInvestigationStore";
import type {
  AppSettings,
  ClippedArticle,
  CardColor,
  CaseDefinition,
  CaseSessionState,
  CliProviderInfo,
  CliSettings,
  PdfNodeModel,
} from "@/types/investigation";

export interface CanvasCardContextItem {
  id: string;
  kind: "source" | "note" | "pdf" | "goal" | "flashcard" | "archive" | "image";
  title: string;
  text: string;
  highlights?: string[];
  sections?: Array<{ heading: string; body: string }>;
}

export interface OpenedCanvasDigest {
  canvasTitle: string;
  isArchiveCanvas: boolean;
  stats: {
    totalCards: number;
    sources: number;
    notes: number;
    pdfs: number;
    goals: number;
    flashcards: number;
    archives: number;
    images: number;
  };
  items: CanvasCardContextItem[];
  subgoals: Array<{ title: string; completed: boolean; answer?: string }>;
  digestText: string;
}

export type AiCanvasCommandAction =
  | { type: "add_sources"; articles: ClippedArticle[] }
  | {
      type: "create_flashcard_deck";
      title: string;
      category?: string;
      cards: Array<{ front: string; back: string }>;
      sourceIds?: string[];
    }
  | {
      type: "create_note";
      title: string;
      markdown: string;
      color?: CardColor;
      asSubgoalAggregator?: boolean;
      sourceIds?: string[];
    }
  | {
      type: "create_goal";
      title: string;
      items: string[];
      sourceIds?: string[];
    }
  | {
      type: "add_subgoals";
      items: Array<{ title: string; description?: string; answer?: string }>;
    };

export interface AiCanvasCommandPlan {
  summary: string;
  engineLabel: string;
  usedExternalAi: boolean;
  actions: AiCanvasCommandAction[];
}

export interface AppliedCanvasCommandItem {
  id: string;
  kind: "flashcard" | "note" | "goal" | "subgoal" | "source";
  title: string;
  detail: string;
}

function parseMarkdownSections(
  markdown: string,
  fallbackHeading: string
): Array<{ heading: string; body: string }> {
  const lines = markdown.split(/\r?\n/);
  const sections: Array<{ heading: string; body: string }> = [];
  let currentHeading = fallbackHeading;
  let buffer: string[] = [];

  const flush = () => {
    const body = buffer.join("\n").trim();
    if (body) {
      sections.push({ heading: currentHeading.trim(), body });
    }
    buffer = [];
  };

  for (const rawLine of lines) {
    const headingMatch = rawLine.match(/^\s{0,3}#{1,4}\s+(.+?)\s*#*$/);
    if (headingMatch) {
      flush();
      currentHeading = headingMatch[1].trim();
    } else {
      buffer.push(rawLine);
    }
  }
  flush();
  return sections;
}

async function samplePdfText(pdf: PdfNodeModel, maxChars = 3000): Promise<string> {
  if (pdf.extractedText && pdf.extractedText.trim()) {
    return pdf.extractedText.trim().slice(0, maxChars);
  }
  if (!pdf.src) return "";
  try {
    const { doc, destroy } = await openPdfDocument(pdf.src);
    try {
      const bounds = getPdfBounds(pdf, doc.numPages);
      const count = bounds.end - bounds.start + 1;
      const take = Math.min(count, 6);
      const pages = Array.from({ length: take }, (_, i) =>
        take === 1
          ? bounds.start
          : bounds.start + Math.round((i * (count - 1)) / (take - 1))
      );
      const parts: string[] = [];
      const perPage = Math.max(250, Math.floor(maxChars / pages.length));
      for (const pageNo of pages) {
        const proxy = await doc.getPage(pageNo);
        const content = await proxy.getTextContent();
        const text = content.items
          .map((item) => ("str" in item ? item.str : ""))
          .join(" ")
          .trim();
        if (text) parts.push(`Page ${pageNo}: ${text.slice(0, perPage)}`);
      }
      return parts.join("\n\n");
    } finally {
      await destroy();
    }
  } catch {
    return "";
  }
}

/**
 * Inspects all visible cards on the currently opened canvas (root folder or nested archive).
 */
export async function buildOpenedCanvasDigest(
  caseDef: CaseDefinition,
  session: CaseSessionState,
  sessions: Record<string, CaseSessionState>,
  activeArchiveId: string | null,
  readPdfBinary = true
): Promise<OpenedCanvasDigest> {
  const activeArchive = activeArchiveId
    ? (session.archives || []).find((a) => a.id === activeArchiveId)
    : null;
  const canvasTitle = activeArchive?.title || caseDef.title;
  const visibleIds = getVisibleCardIdSet(session, activeArchiveId);
  const items: CanvasCardContextItem[] = [];

  const stats = {
    totalCards: 0,
    sources: 0,
    notes: 0,
    pdfs: 0,
    goals: 0,
    flashcards: 0,
    archives: 0,
    images: 0,
  };

  // 1. Sources (Wikipedia, arXiv, web, stacked web, AI chat cards)
  for (const src of session.sources) {
    if (!visibleIds.has(src.id)) continue;
    stats.sources++;
    const original = src.sectionView?.showFull
      ? session.sources.find((s) => s.id === src.sectionView?.originalId)
      : undefined;
    const view = readSourceView(src, original);
    const body = view.stackEntries?.length
      ? view.stackEntries
          .map((e) => `## ${e.title}\n${e.sentence}`)
          .join("\n\n")
      : view.markdown || view.excerpt || "";
    const highlights = (view.highlights || []).map((h) => h.text).filter(Boolean);
    const combined = [body, view.userNote ? `Note: ${view.userNote}` : ""]
      .filter(Boolean)
      .join("\n\n");
    items.push({
      id: src.id,
      kind: "source",
      title: src.title,
      text: combined.slice(0, 4500),
      highlights,
      sections: parseMarkdownSections(combined, src.title),
    });
  }

  // 2. Notes
  for (const note of session.notes) {
    if (!visibleIds.has(note.id)) continue;
    stats.notes++;
    const tasks = readNoteTasks(note.html);
    const taskLines = tasks.map(
      (t) => `- [${t.completed ? "x" : " "}] ${t.title}${t.motivation ? `: ${t.motivation}` : ""}`
    );
    const text = [note.plainText, taskLines.join("\n")].filter(Boolean).join("\n");
    items.push({
      id: note.id,
      kind: "note",
      title: note.title,
      text: text.slice(0, 3500),
      sections: parseMarkdownSections(text, note.title),
    });
  }

  // 3. PDFs
  for (const pdf of session.pdfs || []) {
    if (!visibleIds.has(pdf.id)) continue;
    stats.pdfs++;
    const highlights = (pdf.highlights || [])
      .map((h) => `(p.${h.page}) ${h.text}`)
      .filter(Boolean);
    const pdfBody = readPdfBinary
      ? await samplePdfText(pdf, 2800)
      : (pdf.extractedText || "").slice(0, 2800);
    const text = [pdf.userNote, highlights.join("\n"), pdfBody]
      .filter(Boolean)
      .join("\n\n");
    items.push({
      id: pdf.id,
      kind: "pdf",
      title: pdf.title || pdf.fileName,
      text: text.slice(0, 3500),
      highlights,
    });
  }

  // 4. Goals
  for (const goal of session.goals || []) {
    if (!visibleIds.has(goal.id)) continue;
    stats.goals++;
    const text = goal.items
      .map((it) => `- [${it.completed ? "x" : " "}] ${it.text}`)
      .join("\n");
    items.push({
      id: goal.id,
      kind: "goal",
      title: goal.title,
      text,
    });
  }

  // 5. Flashcard Decks
  for (const deck of session.flashcards || []) {
    if (!visibleIds.has(deck.id)) continue;
    stats.flashcards++;
    const text = deck.cards
      .map((c) => `Q: ${c.front}\nA: ${c.back}`)
      .join("\n\n");
    items.push({
      id: deck.id,
      kind: "flashcard",
      title: deck.title,
      text: text.slice(0, 2500),
    });
  }

  // 6. Archives on canvas
  for (const arch of session.archives || []) {
    if (!visibleIds.has(arch.id) || arch.stack) continue;
    stats.archives++;
    const outputs = (arch.outputs || []).map((o) => `- ${o.label}`).join("\n");
    const text = [arch.plainText, arch.metadata?.description, outputs]
      .filter(Boolean)
      .join("\n\n");
    items.push({
      id: arch.id,
      kind: "archive",
      title: arch.title,
      text: text.slice(0, 2500),
    });
  }

  // 7. Images
  for (const img of session.images || []) {
    if (!visibleIds.has(img.id)) continue;
    stats.images++;
    items.push({
      id: img.id,
      kind: "image",
      title: img.title,
      text: img.caption || img.title,
    });
  }

  // 8. Symlinks (resolve target text so symlinked references are also known!)
  for (const sym of session.symlinks || []) {
    if (!visibleIds.has(sym.id)) continue;
    const targetSess = sessions[sym.targetCaseId];
    if (!targetSess) continue;
    const targetNote = targetSess.notes.find((n) => n.id === sym.targetId);
    const targetSrc = targetSess.sources.find((s) => s.id === sym.targetId);
    if (targetNote) {
      stats.notes++;
      items.push({
        id: sym.id,
        kind: "note",
        title: sym.alias || targetNote.title,
        text: targetNote.plainText.slice(0, 2500),
      });
    } else if (targetSrc) {
      stats.sources++;
      items.push({
        id: sym.id,
        kind: "source",
        title: sym.alias || targetSrc.title,
        text: (targetSrc.markdown || targetSrc.excerpt || "").slice(0, 2500),
      });
    }
  }

  stats.totalCards = items.length;
  const subgoals = (activeArchive ? activeArchive.subgoals || [] : session.subgoals || []).map(
    (sg) => ({
      title: sg.title,
      completed: sg.completed,
      answer: sg.answer,
    })
  );

  const perCardLimit = Math.max(400, Math.floor(24000 / Math.max(1, items.length)));
  const digestBlocks = items.map((item) =>
    JSON.stringify({
      id: item.id,
      kind: item.kind,
      title: item.title,
      ...(item.highlights?.length ? { highlights: item.highlights.slice(0, 8) } : {}),
      content: item.text.slice(0, perCardLimit),
    })
  );
  const digestText = [
    `Opened Canvas: ${canvasTitle}`,
    subgoals.length > 0
      ? `Canvas Subgoals:\n${subgoals
          .map((s) => `- [${s.completed ? "x" : " "}] ${s.title}${s.answer ? ` (Answer: ${s.answer})` : ""}`)
          .join("\n")}`
      : "",
    `Visible Cards (${items.length}):\n${digestBlocks.join("\n")}`,
  ]
    .filter(Boolean)
    .join("\n\n");

  return {
    canvasTitle,
    isArchiveCanvas: Boolean(activeArchive),
    stats,
    items,
    subgoals,
    digestText,
  };
}

function extractJsonObject(raw: string): Record<string, unknown> | null {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const parsed = JSON.parse(candidate.slice(start, end + 1));
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

const VALID_COLORS = new Set<CardColor>([
  "white",
  "sage",
  "lavender",
  "sky",
  "yellow",
  "rose",
]);

function normalizeExternalActions(raw: Record<string, unknown>): AiCanvasCommandAction[] {
  const rawActions = Array.isArray(raw.actions) ? raw.actions : [];
  const actions: AiCanvasCommandAction[] = [];

  for (const entry of rawActions) {
    if (!entry || typeof entry !== "object") continue;
    const obj = entry as Record<string, unknown>;
    const type = typeof obj.type === "string" ? obj.type : "";
    const sourceIds = Array.isArray(obj.sourceIds)
      ? obj.sourceIds.filter((s): s is string => typeof s === "string")
      : undefined;

    if (type === "create_flashcard_deck") {
      const rawCards = Array.isArray(obj.cards) ? obj.cards : [];
      const cards = rawCards
        .map((c) => {
          if (!c || typeof c !== "object") return null;
          const cardObj = c as Record<string, unknown>;
          const front = String(cardObj.front ?? cardObj.question ?? "").trim();
          const back = String(cardObj.back ?? cardObj.answer ?? "").trim();
          return front && back ? { front, back } : null;
        })
        .filter((c): c is { front: string; back: string } => Boolean(c));
      if (cards.length > 0) {
        actions.push({
          type: "create_flashcard_deck",
          title: String(obj.title || "AI Flashcard Stack").trim().slice(0, 120),
          category: typeof obj.category === "string" ? obj.category.trim().slice(0, 60) : undefined,
          cards: cards.slice(0, 40),
          sourceIds,
        });
      }
    } else if (type === "create_note") {
      const markdown = String(obj.markdown ?? obj.content ?? "").trim();
      if (markdown) {
        const rawColor = typeof obj.color === "string" ? (obj.color as CardColor) : undefined;
        actions.push({
          type: "create_note",
          title: String(obj.title || "AI Synthesis Note").trim().slice(0, 120),
          markdown,
          color: rawColor && VALID_COLORS.has(rawColor) ? rawColor : "sage",
          asSubgoalAggregator: Boolean(obj.asSubgoalAggregator),
          sourceIds,
        });
      }
    } else if (type === "create_goal") {
      const items = Array.isArray(obj.items)
        ? obj.items
            .map((it) => String(it ?? "").trim())
            .filter(Boolean)
            .slice(0, 25)
        : [];
      if (items.length > 0) {
        actions.push({
          type: "create_goal",
          title: String(obj.title || "AI Study Checklist").trim().slice(0, 120),
          items,
          sourceIds,
        });
      }
    } else if (type === "add_subgoals") {
      const items = Array.isArray(obj.items)
        ? obj.items
            .map((it) => {
              if (typeof it === "string") return { title: it.trim() };
              if (it && typeof it === "object") {
                const sub = it as Record<string, unknown>;
                const title = String(sub.title ?? "").trim();
                return title
                  ? {
                      title,
                      description:
                        typeof sub.description === "string" ? sub.description.trim() : undefined,
                      answer: typeof sub.answer === "string" ? sub.answer.trim() : undefined,
                    }
                  : null;
              }
              return null;
            })
            .filter((x): x is { title: string; description?: string; answer?: string } =>
              Boolean(x && x.title)
            )
        : [];
      if (items.length > 0) {
        actions.push({ type: "add_subgoals", items: items.slice(0, 15) });
      }
    }
  }

  return actions;
}

const STOP_WORDS = new Set([
  "the", "and", "for", "with", "that", "this", "from", "into", "about", "what",
  "create", "make", "generate", "build", "give", "using", "based", "canvas",
  "flashcard", "flashcards", "stack", "deck", "cards", "note", "notes", "goal",
  "checklist", "different", "various", "summarize", "summary", "please", "some",
]);

function extractKeywords(instruction: string): string[] {
  return instruction
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w));
}

interface ExtractedConcept {
  label: string;
  detail: string;
  sourceId: string;
  sourceTitle: string;
  score: number;
}

function extractConceptsFromCanvas(
  digest: OpenedCanvasDigest,
  keywords: string[]
): ExtractedConcept[] {
  const concepts: ExtractedConcept[] = [];
  const seenLabels = new Set<string>();

  const scoreText = (label: string, detail: string) => {
    const blob = `${label} ${detail}`.toLowerCase();
    let score = 1;
    for (const kw of keywords) {
      if (label.toLowerCase().includes(kw)) score += 6;
      else if (blob.includes(kw)) score += 3;
    }
    return score;
  };

  const addConcept = (
    rawLabel: string,
    rawDetail: string,
    sourceId: string,
    sourceTitle: string,
    boost = 0
  ) => {
    const label = rawLabel.replace(/^[-*•\d.)\s]+/, "").replace(/\*\*/g, "").trim();
    const detail = rawDetail.replace(/\s+/g, " ").trim();
    if (label.length < 2 || detail.length < 8) return;
    const key = label.toLowerCase();
    if (seenLabels.has(key)) return;
    seenLabels.add(key);
    concepts.push({
      label: label.slice(0, 140),
      detail: detail.slice(0, 420),
      sourceId,
      sourceTitle,
      score: scoreText(label, detail) + boost,
    });
  };

  for (const item of digest.items) {
    const lines = item.text.split(/\r?\n/);

    // Pattern A: Bullet / numbered items with `Term: description` or `Term — description` or `**Term** - description`
    for (const rawLine of lines) {
      const line = rawLine.trim();
      const kv = line.match(
        /^(?:[-*•]|\d+[.)])\s+(?:\*\*)?([^:*–—\n]{2,90}?)(?:\*\*)?\s*(?::|—|–|\s-\s)\s+(.{8,})$/
      );
      if (kv) {
        addConcept(kv[1], kv[2], item.id, item.title, 4);
        continue;
      }
      // Standalone definition line `Name (ABBR): description`
      const def = line.match(
        /^(?:\*\*)?([A-Z][^:\n]{2,80}?)(?:\*\*)?:\s+(.{12,})$/
      );
      if (def && !/^https?$/i.test(def[1].trim())) {
        addConcept(def[1], def[2], item.id, item.title, 3);
      }
    }

    // Pattern B: Markdown sections (`## Heading` + body)
    if (item.sections) {
      for (const sec of item.sections) {
        if (
          sec.heading &&
          sec.heading.toLowerCase() !== item.title.toLowerCase() &&
          sec.body.length >= 16
        ) {
          addConcept(sec.heading, sec.body, item.id, item.title, 2);
        }
      }
    }

    // Pattern C: Highlights
    for (const hl of item.highlights || []) {
      if (hl.length >= 16) {
        addConcept(`Highlight from ${item.title}`, hl, item.id, item.title, 2);
      }
    }

    // Pattern D: Card-level summary fallback
    if (item.text.trim().length >= 16) {
      const firstSentence = item.text
        .replace(/^#+\s*/gm, "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 320);
      addConcept(item.title, firstSentence, item.id, item.title, 0);
    }
  }

  return concepts.sort((a, b) => b.score - a.score);
}

/**
 * Deterministic built-in canvas AI synthesizer used when no external CLI/endpoint is active
 * (or if external execution fails), grounded strictly in the opened canvas's cards.
 */
export function buildLocalCanvasCommandPlan(
  instruction: string,
  digest: OpenedCanvasDigest
): AiCanvasCommandPlan {
  const lower = instruction.toLowerCase();
  const keywords = extractKeywords(instruction);
  const concepts = extractConceptsFromCanvas(digest, keywords);
  const topicLabel =
    instruction
      .replace(
        /^(?:please\s+)?(?:generate|create|make|build|write|draft)\s+(?:a\s+|an\s+|me\s+a\s+)?(?:flashcard\s+(?:stack|deck)|flashcards|study\s+cards|note|summary|checklist|goal|subgoals?)\s*(?:of|about|on|for|from)?\s*/i,
        ""
      )
      .replace(/[.?!]+$/, "")
      .trim() || digest.canvasTitle;
  const formattedTopic =
    topicLabel.charAt(0).toUpperCase() + topicLabel.slice(1);

  const wantsFlashcards =
    /\b(flashcard|flashcards|flash card|quiz|spaced repetition|study deck|study stack|memorize|review cards)\b/i.test(
      lower
    );
  const wantsSubgoals = /\bsubgoals?\b/i.test(lower);
  const wantsGoal =
    /\b(goal|checklist|todo|to-do|tasks?|action items?|study plan)\b/i.test(lower);

  if (wantsFlashcards) {
    const picked = concepts.slice(0, 12);
    const cards =
      picked.length > 0
        ? picked.map((c) => ({
            front:
              c.label.endsWith("?")
                ? c.label
                : `What is ${c.label}${
                    c.sourceTitle && c.sourceTitle !== c.label
                      ? ` (${c.sourceTitle})`
                      : ""
                  }?`,
            back: c.detail,
          }))
        : [
            {
              front: `Key overview of ${digest.canvasTitle}`,
              back: `Add notes, sources, or PDFs to "${digest.canvasTitle}" to generate detailed cards.`,
            },
          ];
    const sourceIds = Array.from(new Set(picked.map((c) => c.sourceId))).slice(0, 6);
    const deckTitle = `${formattedTopic.slice(0, 64)} · Flashcards`;
    return {
      summary: `Generated "${deckTitle}" with ${cards.length} flashcard${
        cards.length === 1 ? "" : "s"
      } from ${digest.stats.totalCards} card${
        digest.stats.totalCards === 1 ? "" : "s"
      } on "${digest.canvasTitle}".`,
      engineLabel: "Built-in Canvas AI",
      usedExternalAi: false,
      actions: [
        {
          type: "create_flashcard_deck",
          title: deckTitle,
          category: digest.canvasTitle,
          cards,
          sourceIds,
        },
      ],
    };
  }

  if (wantsSubgoals) {
    const picked = concepts.slice(0, 6);
    const subgoalItems = picked.map((c) => ({
      title: `Review ${c.label}`,
      description: c.detail.slice(0, 180),
    }));
    return {
      summary: `Added ${subgoalItems.length} subgoal${
        subgoalItems.length === 1 ? "" : "s"
      } to "${digest.canvasTitle}".`,
      engineLabel: "Built-in Canvas AI",
      usedExternalAi: false,
      actions: [
        {
          type: "add_subgoals",
          items:
            subgoalItems.length > 0
              ? subgoalItems
              : [{ title: `Investigate ${formattedTopic}` }],
        },
      ],
    };
  }

  if (wantsGoal) {
    const picked = concepts.slice(0, 8);
    const items =
      picked.length > 0
        ? picked.map((c) => `${c.label} — ${c.detail.slice(0, 90)}`)
        : [`Review ${digest.canvasTitle}`];
    return {
      summary: `Created checklist goal "${formattedTopic}" with ${items.length} item${
        items.length === 1 ? "" : "s"
      }.`,
      engineLabel: "Built-in Canvas AI",
      usedExternalAi: false,
      actions: [
        {
          type: "create_goal",
          title: formattedTopic.slice(0, 80),
          items,
          sourceIds: Array.from(new Set(picked.map((c) => c.sourceId))).slice(0, 5),
        },
      ],
    };
  }

  // Default: create a structured synthesis note grounded in the canvas cards
  const picked = concepts.slice(0, 10);
  const bullets =
    picked.length > 0
      ? picked.map((c) => `- **${c.label}**: ${c.detail}`).join("\n")
      : `- Canvas "${digest.canvasTitle}" currently has ${digest.stats.totalCards} visible cards.`;
  const markdown = `## ${formattedTopic}\n\n${bullets}`;
  return {
    summary: `Created synthesis note "${formattedTopic}" grounded in ${digest.stats.totalCards} card${
      digest.stats.totalCards === 1 ? "" : "s"
    } on "${digest.canvasTitle}".`,
    engineLabel: "Built-in Canvas AI",
    usedExternalAi: false,
    actions: [
      {
        type: "create_note",
        title: formattedTopic.slice(0, 80),
        markdown,
        color: "sage",
        sourceIds: Array.from(new Set(picked.map((c) => c.sourceId))).slice(0, 6),
      },
    ],
  };
}

export async function runAiCanvasCommand(options: {
  instruction: string;
  caseDef: CaseDefinition;
  session: CaseSessionState;
  sessions: Record<string, CaseSessionState>;
  activeArchiveId: string | null;
  cliProviders: CliProviderInfo[];
  cliSettings: CliSettings;
  onProgress?: (message: string) => void;
  appSettings?: AppSettings;
}): Promise<{ plan: AiCanvasCommandPlan; digest: OpenedCanvasDigest }> {
  const {
    instruction,
    caseDef,
    session,
    sessions,
    activeArchiveId,
    cliProviders,
    cliSettings,
    onProgress,
    appSettings = useInvestigationStore.getState().appSettings,
  } = options;

  if (isSourceRequest(instruction)) {
    const articles = await discoverResearchArticles(instruction, appSettings, /\b(?:papers|scholarly articles)\b/i.test(instruction), onProgress);
    const digest = await buildOpenedCanvasDigest(caseDef, session, sessions, activeArchiveId, false);
    return { digest, plan: {
      summary: `Found ${articles.length} external reading sources.`,
      engineLabel: "Research providers", usedExternalAi: false,
      actions: [{ type: "add_sources", articles }],
    }};
  }

  onProgress?.("Reading cards on the opened canvas…");
  const digest = await buildOpenedCanvasDigest(
    caseDef,
    session,
    sessions,
    activeArchiveId,
    true
  );

  const activeProvider = resolveActiveCliProvider(cliProviders, cliSettings);
  if (activeProvider.providerId && activeProvider.kind !== "offline") {
    onProgress?.(`Asking ${activeProvider.label}…`);
    const systemPrompt = [
      "You are SuperLearn's canvas-aware AI command engine.",
      "You receive the full content of the user's currently opened research canvas and a command.",
      "Respond with ONLY a valid JSON object (no surrounding commentary) matching this schema:",
      `{
  "summary": "1-2 sentence confirmation of what you created or answered",
  "actions": [
    {
      "type": "create_flashcard_deck",
      "title": "Deck title",
      "category": "Category name",
      "cards": [{ "front": "Question / prompt", "back": "Concise grounded answer" }],
      "sourceIds": ["existing-card-id"]
    },
    {
      "type": "create_note",
      "title": "Note title",
      "markdown": "## Heading\\n- Bullet point",
      "color": "sage",
      "asSubgoalAggregator": false,
      "sourceIds": ["existing-card-id"]
    },
    {
      "type": "create_goal",
      "title": "Goal title",
      "items": ["Actionable item 1", "Actionable item 2"],
      "sourceIds": ["existing-card-id"]
    },
    {
      "type": "search_sources",
      "query": "Concise external research topic",
      "papersOnly": false
    },
    {
      "type": "add_subgoals",
      "items": [{ "title": "Subgoal title", "description": "Optional context", "answer": "Optional answer" }]
    }
  ]
}`,
      "Rules:",
      "- Ground every flashcard, note, and checklist item in the supplied canvas cards whenever relevant.",
      "- Only include actions that directly fulfill the user's request.",
      "- For requests to find or append external reading material, emit search_sources with a concise search query, not guessed URLs. The app will retrieve real sources.",
      "- In notes, use LaTeX equations with single dollars for inline math and double dollars on their own lines for display math.",
      "- When asked for a flashcard stack/deck, emit a single `create_flashcard_deck` with comprehensive, accurate front/back pairs covering every relevant item on the canvas.",
      "- Reference real `id` values from the supplied cards in `sourceIds` when applicable.",
    ].join("\n");

    const prompt = `User command:\n${instruction.trim()}\n\nOpened canvas context:\n${digest.digestText}`;

    try {
      const response = await runSharedAiPrompt({
        providers: cliProviders,
        cliSettings,
        systemPrompt,
        prompt,
        temperature: 0.25,
        maxOutputTokens: 4000,
        timeoutSecs: 120,
      });
      if (response.ok && response.output) {
        const parsed = extractJsonObject(response.output);
        if (parsed) {
          const actions = normalizeExternalActions(parsed);
          const searches = Array.isArray(parsed.actions) ? parsed.actions.filter((action) =>
            action && typeof action === "object" && action.type === "search_sources" && typeof action.query === "string"
          ).slice(0, 2) : [];
          if (searches.length) {
            // Retrieve before applying; the model never supplies source URLs.
            const batches = await Promise.all(searches.map((search) =>
              discoverResearchArticles(search.query, appSettings, search.papersOnly === true, onProgress)));
            const articles = [...new Map(batches.flat().map((article) => [article.url, article])).values()].slice(0, 12);
            actions.push({ type: "add_sources", articles });
          }
          const summary =
            typeof parsed.summary === "string" && parsed.summary.trim()
              ? parsed.summary.trim()
              : `Completed AI command on "${digest.canvasTitle}".`;
          if (actions.length > 0 || summary) {
            return {
              digest,
              plan: {
                summary: searches.length ? `Found external sources for your request. ${summary}` : summary,
                engineLabel: activeProvider.label,
                usedExternalAi: true,
                actions,
              },
            };
          }
        }
      }
    } catch (error) {
      if (error instanceof Error && /No external sources found|Enter a research topic/.test(error.message)) throw error;
      // Fall back gracefully to Built-in Canvas AI
    }
  }

  onProgress?.("Synthesizing from opened canvas…");
  return {
    digest,
    plan: buildLocalCanvasCommandPlan(instruction, digest),
  };
}

function simpleMarkdownToNoteHtml(markdown: string): string {
  const lines = markdown.split(/\r?\n/);
  const blocks: string[] = [];
  let listType: "ul" | "task" | null = null;

  const closeList = () => {
    if (listType === "ul" || listType === "task") {
      blocks.push("</ul>");
      listType = null;
    }
  };

  const inline = (text: string) =>
    escapeHtml(text)
      .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
      .replace(/\*(.+?)\*/g, "<em>$1</em>")
      .replace(/`([^`]+)`/g, "<code>$1</code>");

  for (const raw of lines) {
    const trimmed = raw.trim();
    if (!trimmed) {
      closeList();
      continue;
    }
    const h2 = trimmed.match(/^#{1,3}\s+(.+)$/);
    if (h2) {
      closeList();
      blocks.push(`<h2>${inline(h2[1])}</h2>`);
      continue;
    }
    const task = trimmed.match(/^[-*+]\s+\[([ xX])\]\s+(.+)$/);
    if (task) {
      if (listType !== "task") {
        closeList();
        blocks.push('<ul data-type="taskList">');
        listType = "task";
      }
      blocks.push(
        `<li data-type="taskItem" data-checked="${task[1] !== " "}"><p>${inline(task[2])}</p></li>`
      );
      continue;
    }
    const bullet = trimmed.match(/^[-*+]\s+(.+)$/);
    if (bullet) {
      if (listType !== "ul") {
        closeList();
        blocks.push("<ul>");
        listType = "ul";
      }
      blocks.push(`<li><p>${inline(bullet[1])}</p></li>`);
      continue;
    }
    closeList();
    blocks.push(`<p>${inline(trimmed)}</p>`);
  }
  closeList();
  return blocks.join("") || `<p>${escapeHtml(markdown)}</p>`;
}

/**
 * Applies all actions from an `AiCanvasCommandPlan` onto the currently opened canvas.
 */
export function applyAiCanvasCommandPlan(
  plan: AiCanvasCommandPlan,
  originPos: { x: number; y: number }
): AppliedCanvasCommandItem[] {
  const store = useInvestigationStore.getState();
  const created: AppliedCanvasCommandItem[] = [];
  let offsetIndex = 0;

  const nextPos = () => {
    const pos = {
      x: Math.round(originPos.x + (offsetIndex % 3) * 360),
      y: Math.round(originPos.y + Math.floor(offsetIndex / 3) * 300),
    };
    offsetIndex++;
    return pos;
  };

  const validCardIds = getVisibleCardIdSet(
    store.getActiveSession(),
    store.activeArchiveId
  );

  for (const action of plan.actions) {
    if (action.type === "add_sources") {
      const sources = store.appendResearchArticles(action.articles, nextPos());
      for (const source of sources) {
        created.push({ id: source.id, kind: "source", title: source.title, detail: source.domain });
      }
    } else if (action.type === "create_flashcard_deck") {
      const pos = nextPos();
      const deck = store.createFlashcardDeck(
        action.title,
        action.category || store.getActiveCase().title,
        pos,
        action.cards
      );
      for (const srcId of (action.sourceIds || []).slice(0, 4)) {
        if (validCardIds.has(srcId)) {
          useInvestigationStore
            .getState()
            .addEvidenceEdge(srcId, deck.id, "DERIVES", "flashcards");
        }
      }
      created.push({
        id: deck.id,
        kind: "flashcard",
        title: deck.title,
        detail: `${deck.cards.length} flashcard${deck.cards.length === 1 ? "" : "s"}`,
      });
    } else if (action.type === "create_note") {
      const pos = nextPos();
      const note = store.createFieldNote(action.title, undefined, {
        ...pos,
        color: action.color || "sage",
      });
      const { markdown, hasMath } = prepareAiNoteMath(action.markdown);
      const html = simpleMarkdownToNoteHtml(markdown);
      useInvestigationStore.getState().updateFieldNote(note.id, { html, ...(hasMath ? { mathRenderer: "LaTeX" } : {}) });
      if (action.asSubgoalAggregator) {
        useInvestigationStore
          .getState()
          .configureSubgoalAggregator(note.id, { collapsible: true });
      }
      for (const srcId of (action.sourceIds || []).slice(0, 4)) {
        if (validCardIds.has(srcId)) {
          useInvestigationStore
            .getState()
            .addEvidenceEdge(srcId, note.id, "DERIVES", "synthesis");
        }
      }
      created.push({
        id: note.id,
        kind: "note",
        title: note.title,
        detail: "Synthesis note",
      });
    } else if (action.type === "create_goal") {
      const pos = nextPos();
      const goal = store.createGoalNode(action.title, action.items, pos);
      for (const srcId of (action.sourceIds || []).slice(0, 4)) {
        if (validCardIds.has(srcId)) {
          useInvestigationStore
            .getState()
            .addEvidenceEdge(srcId, goal.id, "DERIVES", "checklist");
        }
      }
      created.push({
        id: goal.id,
        kind: "goal",
        title: goal.title,
        detail: `${goal.items.length} item${goal.items.length === 1 ? "" : "s"}`,
      });
    } else if (action.type === "add_subgoals") {
      const archiveId = useInvestigationStore.getState().activeArchiveId;
      for (const item of action.items) {
        const sg = useInvestigationStore
          .getState()
          .addFolderSubgoal(
            item.title,
            { description: item.description, answer: item.answer },
            archiveId
          );
        created.push({
          id: sg.id,
          kind: "subgoal",
          title: sg.title,
          detail: "Folder subgoal",
        });
      }
      useInvestigationStore.getState().setSubgoalsHudOpen(true);
    }
  }

  return created;
}
