import { getPdfBounds, readSourceView } from "@/lib/sourceViews";
import { openPdfDocument } from "@/lib/pdfAssets";
import { readNoteTasks } from "@/lib/noteSubgoals";
import type { CaseSessionState, ChatResultEntry, ChatSettings, EvidenceSource, PdfNodeModel, SymlinkTargetKind } from "@/types/investigation";

export function getChatResults(source: EvidenceSource): ChatResultEntry[] {
  if (!source.chat) return [];
  if (source.chat.results && source.chat.results.length > 0) {
    return source.chat.results;
  }
  if (source.chat.prompt) {
    return [
      {
        id: `${source.id}-res-0`,
        prompt: source.chat.prompt,
        title: source.title,
        markdown: source.markdown,
        excerpt: source.excerpt,
        wordCount: source.wordCount,
        contextIds: source.chat.contextIds,
        highlights: source.highlights,
        createdAt: source.clippedAt,
      },
    ];
  }
  return [];
}

export function getActiveChatResultIndex(source: EvidenceSource): number {
  const results = getChatResults(source);
  if (results.length === 0) return 0;
  const raw = source.chat?.activeResultIndex ?? results.length - 1;
  return Math.min(Math.max(0, raw), results.length - 1);
}

interface ChatReference {
  id: string;
  title: string;
  kind: SymlinkTargetKind | "symlink";
  sourceKind?: string;
}

const childMarker = /(?:^|\s)@child:\s*(?:"([^"\n]+)"|([^\n]*?)(?=\s+@child:|\s+@"|\r?$))/gim;
const referenceMarker = /(?:^|[^\w@])@(?:"([^"\n]+)"|\[([^\]\n]+)\]|([\p{Letter}\p{Number}_-]+))/gu;
const slug = (value: string) => value.normalize("NFKD").replace(/\p{Mark}/gu, "").toLowerCase()
  .replace(/[^\p{Letter}\p{Number}]+/gu, "-").replace(/^-|-$/g, "");

export function getChatReferences(session: CaseSessionState): ChatReference[] {
  return [
    ...session.sources.map((source) => ({ id: source.id, title: source.title, kind: "source" as const, sourceKind: source.sourceKind })),
    ...session.notes.map(({ id, title }) => ({ id, title, kind: "note" as const })),
    ...session.pdfs.map(({ id, title }) => ({ id, title, kind: "pdf" as const })),
    ...session.goals.map(({ id, title }) => ({ id, title, kind: "goal" as const })),
    ...session.images.map(({ id, title }) => ({ id, title, kind: "image" as const })),
    ...session.flashcards.map(({ id, title }) => ({ id, title, kind: "flashcard" as const })),
    ...session.archives.map(({ id, title }) => ({ id, title, kind: "archive" as const })),
    ...session.symlinks.map(({ id, alias, targetId }) => ({ id, title: alias || targetId, kind: "symlink" as const })),
  ];
}

export function readChatModifiers(prompt: string, references: ChatReference[]) {
  const titles: string[] = [];
  const promptText = prompt.replace(childMarker, (_, quoted: string, plain: string) => {
    const title = (quoted ?? plain ?? "").trim().replace(/\s*(?:[,;.]|\band)\s*$/i, "").trim();
    if (!title) return "";
    titles.push(title.slice(0, 150));
    return ` [Requested child ${titles.length}: ${title}]`;
  });
  const mentioned = new Set<string>();
  const unresolved = new Set<string>();
  for (const match of promptText.matchAll(referenceMarker)) {
    const raw = match[1] ?? match[2] ?? match[3];
    if (raw.toLowerCase() === "child") continue;
    const key = slug(raw);
    const matches = references.filter(({ id, title, sourceKind }) =>
      slug(id) === key || slug(title) === key || (sourceKind && slug(`${sourceKind}-${title}`) === key));
    if (matches.length === 1) mentioned.add(matches[0].id);
    else unresolved.add(raw);
  }
  return { titles, promptText, mentioned: [...mentioned], unresolved: [...unresolved] };
}

export function collectChatContextIds(session: CaseSessionState, chatId: string, mentioned: string[]) {
  const ids = new Set<string>();
  const visited = new Set<string>([chatId]);
  const linked = (id: string, bothDirections: boolean) => session.edges.flatMap((edge) => {
    if (edge.target === id) return [edge.sourceHandle?.startsWith("stack-") ? edge.sourceHandle.slice(6) : edge.source];
    if (bothDirections && edge.source === id && !session.sources.some((source) =>
      source.id === edge.target && source.aiDescription?.parentChatId === id)) return [edge.target];
    return [];
  });

  function visit(id: string) {
    if (visited.has(id)) return;
    visited.add(id);
    ids.add(id);
    const source = session.sources.find((item) => item.id === id);
    if (source?.chat || source?.aiDescription) {
      const parent = source.aiDescription
        ? session.sources.find((item) => item.id === source.aiDescription?.parentChatId)
        : source;
      // Inherit what the upstream AI actually used. Before its first run, inherit incoming inputs only.
      const inherited = parent?.chat?.contextIds.length
        ? parent.chat.contextIds
        : linked(parent?.id ?? id, false);
      inherited.forEach(visit);
    }
  }
  [...linked(chatId, true), ...mentioned].forEach(visit);
  return [...ids];
}

async function readPdf(pdf: PdfNodeModel, pageLimit: number, budget: number) {
  if (!pdf.src) return "";
  const { doc, destroy } = await openPdfDocument(pdf.src);
  try {
    const bounds = getPdfBounds(pdf, doc.numPages);
    const count = bounds.end - bounds.start + 1;
    const take = Math.min(count, pageLimit);
    const indexes = Array.from({ length: take }, (_, index) =>
      take === 1 ? bounds.start : bounds.start + Math.round(index * (count - 1) / (take - 1)));
    const sections = [];
    const perPage = Math.max(200, Math.floor(budget / indexes.length) - 22);
    for (const page of indexes) {
      const proxy = await doc.getPage(page);
      const content = await proxy.getTextContent();
      const text = content.items.map((item) => "str" in item ? item.str : "").join(" ").trim();
      if (text) sections.push(`Page ${page}: ${text.slice(0, perPage)}`);
    }
    if (take < count) sections.push(`Sampled ${take} of ${count} pages across the available range.`);
    return sections.join("\n\n");
  } finally {
    await destroy();
  }
}

export async function buildChatContext(
  session: CaseSessionState,
  sessions: Record<string, CaseSessionState>,
  ids: string[],
  config: ChatSettings
) {
  const perSource = Math.max(100, Math.floor(config.contextCharacters / Math.max(1, ids.length)) - 160);
  const chunks: string[] = [];
  const usedIds: string[] = [];
  async function read(scope: CaseSessionState, id: string, followLink: boolean): Promise<string> {
    const src = scope.sources.find((item) => item.id === id);
    if (src) {
      const view = readSourceView(src, scope.sources.find((item) => item.id === src.sectionView?.originalId));
      const content = view.stackEntries?.length
        ? view.stackEntries.map((entry) => `${entry.title} (${entry.url})\n${entry.sentence}`).join("\n")
        : view.markdown;
      return [view.url, content, view.userNote].filter(Boolean).join("\n\n");
    }
    const note = scope.notes.find((item) => item.id === id);
    if (note) {
      const tasks = readNoteTasks(note.html);
      return tasks.length ? `${note.plainText}\nChecklist: ${tasks.map((task) => task.title).join(", ")}` : note.plainText;
    }
    const pdf = scope.pdfs.find((item) => item.id === id);
    if (pdf) return readPdf(pdf, config.pdfPages, perSource);
    const image = scope.images.find((item) => item.id === id);
    if (image) return `Image caption: ${image.caption || image.title}`;
    const goal = scope.goals.find((item) => item.id === id);
    if (goal) return goal.items.map((item) => `[${item.completed ? "x" : " "}] ${item.text}`).join("\n");
    const deck = scope.flashcards.find((item) => item.id === id);
    if (deck) return deck.cards.map((card) => `${card.front}\n${card.back}`).join("\n\n");
    const archive = scope.archives.find((item) => item.id === id);
    if (archive) return [archive.plainText, archive.metadata?.description].filter(Boolean).join("\n");
    const link = scope.symlinks.find((item) => item.id === id);
    return followLink && link && sessions[link.targetCaseId]
      ? read(sessions[link.targetCaseId], link.targetId, false) : "";
  }

  const references = new Map(getChatReferences(session).map((item) => [item.id, item]));
  const failures: string[] = [];
  for (const id of ids) {
    const reference = references.get(id);
    if (!reference) continue;
    try {
      const content = await read(session, id, true);
      if (!content.trim()) { failures.push(reference.title); continue; }
      chunks.push(JSON.stringify({ card: reference.title, kind: reference.kind, text: content.slice(0, perSource) }));
      usedIds.push(id);
    } catch {
      failures.push(reference.title);
    }
  }
  return { context: chunks.join("\n"), usedIds, failures };
}

const sectionMarker = /<!--\s*superlearn:child\s+(\d+)\s*-->/g;

export function parseChatAnswer(output: string, titles: string[]) {
  if (!titles.length) return { main: output.trim(), children: [] };
  const parts = Array.from(output.matchAll(sectionMarker));
  const main = output.slice(0, parts[0]?.index ?? output.length).replace(/<!--\s*superlearn:[^>]*$/, "").trim();
  const children = titles.flatMap((title, index) => {
    const part = parts.findIndex((marker) => Number(marker[1]) === index + 1);
    if (part < 0) return [];
    const markdown = output.slice(parts[part].index + parts[part][0].length, parts[part + 1]?.index).trim();
    return markdown ? [{ title, markdown }] : [];
  });
  return { main, children };
}

export function createChatDescription(parent: EvidenceSource, id: string, title: string, markdown: string): EvidenceSource {
  return { id, title, markdown, excerpt: markdown.slice(0, 240), url: "", domain: "SuperLearn AI",
    sourceKind: "primary", wordCount: markdown.split(/\s+/).length,
    clippedAt: new Date().toISOString(), linkedSubgoalIds: [], pinnedToCanvas: true, aiDescription: { parentChatId: parent.id } };
}
