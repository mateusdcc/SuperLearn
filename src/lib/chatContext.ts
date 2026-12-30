import { passageLink } from "@/plugins/passages/passageModel";
import { ensurePassageAnchors } from "@/lib/passageAnchors";
import { resolveSymlinkTarget } from "@/lib/bookmarks";
import { getPdfBounds } from "@/lib/sourceViews";
import { openPdfDocument } from "@/lib/pdfAssets";
import { readNoteTasks } from "@/lib/noteSubgoals";
import { ChatImageReadError, loadChatImage } from "@/lib/chatImages";
import type { AiPromptImage } from "@/types/ai";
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
  kind: SymlinkTargetKind | "symlink" | "graph";
  sourceKind?: string;
  targetKey?: string;
}

const childMarker = /(?:^|\s)@child:\s*(?:"([^"\n]+)"|([^\n]*?)(?=\s+@child:|\s+@"|\r?$))/gim;
const referenceMarker = /(?:^|[^\w@])@(?:"([^"\n]+)"|\[([^\]\n]+)\]|([\p{Letter}\p{Number}_-]+))/gu;
const slug = (value: string) => value.normalize("NFKD").replace(/\p{Mark}/gu, "").toLowerCase()
  .replace(/[^\p{Letter}\p{Number}]+/gu, "-").replace(/^-|-$/g, "");

export function getChatReferences(session: CaseSessionState, sessions: Record<string, CaseSessionState> = { [session.caseId]: session }): ChatReference[] {
  return [
    ...session.sources.map((source) => ({ id: source.id, title: source.title, kind: "source" as const, sourceKind: source.sourceKind })),
    ...session.notes.map(({ id, title }) => ({ id, title, kind: "note" as const })),
    ...session.pdfs.map(({ id, title }) => ({ id, title, kind: "pdf" as const })),
    ...(session.graphs || []).map(({ id, title }) => ({ id, title, kind: "graph" as const })),
    ...session.goals.map(({ id, title }) => ({ id, title, kind: "goal" as const })),
    ...session.images.map(({ id, title }) => ({ id, title, kind: "image" as const })),
    ...session.flashcards.map(({ id, title }) => ({ id, title, kind: "flashcard" as const })),
    ...session.archives.map(({ id, title }) => ({ id, title, kind: "archive" as const })),
    ...session.symlinks.map((link) => {
      const target = resolveSymlinkTarget(link, sessions);
      return { id: link.id, title: link.bookmark ? `${target?.title || "Missing original"} (bookmark)` : link.alias || link.targetId, kind: "symlink" as const, targetKey: link.bookmark && target ? `${target.caseId}:${target.id}` : undefined };
    }),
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
    if (matches.length === 1 || (matches[0]?.targetKey && matches.every((item) => item.targetKey === matches[0].targetKey))) mentioned.add(matches[0].id);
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
      source.id === edge.target && source.aiDescription?.parentChatId === id)) {
      return [edge.targetHandle?.startsWith("stack-") ? edge.targetHandle.slice(6) : edge.target];
    }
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
  const chat = session.sources.find((item) => item.id === chatId);
  const stack = session.archives.find((item) => item.stack && item.memberIds.includes(chatId));
  const researchInputs = chat?.chat?.contextIds.filter((id) =>
    stack?.memberIds.includes(id) && session.sources.some((source) => source.id === id && source.url)) ?? [];
  [...linked(chatId, true), ...(stack ? linked(stack.id, false) : []), ...researchInputs, ...mentioned].forEach(visit);
  return [...ids];
}

async function readPdf(pdf: PdfNodeModel, pageLimit: number, budget: number) {
  if (!pdf.src) return "";
  const { doc, destroy } = await openPdfDocument(pdf.src);
  try {
    // The reader can temporarily show the full file, but the card still represents its range.
    const bounds = getPdfBounds({ ...pdf, showFullDocument: false }, doc.numPages);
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
      if (text) sections.push(`Page ${page}: ${text.slice(0, perPage)}
Citation: ${passageLink({ kind: "pdf", cardId: pdf.id, type: "page", anchorId: `page-${page}`, page })}`);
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
  const images = new Map<string, AiPromptImage>();

  async function attachImage(src: string, title: string): Promise<string> {
    let attachment = images.get(src);
    if (!attachment) {
      try {
        attachment = await loadChatImage(src, "Image " + (images.size + 1) + ": " + title);
      } catch {
        throw new ChatImageReadError("Could not attach image from " + title + ". Check that the image is accessible and retry.");
      }
      images.set(src, attachment);
    }
    return "[Attached " + attachment.label + "]";
  }

  async function attachNoteImages(root: Document, title: string): Promise<string> {
    const markers: string[] = [];
    for (const image of root.querySelectorAll("img[src]")) {
      const src = image.getAttribute("src")?.trim();
      if (!src) continue;
      const alt = image.getAttribute("alt")?.trim();
      markers.push(await attachImage(src, alt ? title + " — " + alt : title));
    }
    return markers.join("\n");
  }

  async function read(scope: CaseSessionState, id: string, visited: Set<string>): Promise<string> {
    const key = `${scope.caseId}:${id}`;
    if (visited.has(key)) return "";
    visited.add(key);
    const src = scope.sources.find((item) => item.id === id);
    if (src) {
      // A section's stored markdown is its content even when the reader shows the original article.
      const content = src.stackEntries?.length
        ? src.stackEntries.map((entry) => `${entry.title} (${entry.url})\n${entry.sentence}`).join("\n")
        : src.markdown;
      const highlights = (src.highlights || []).filter(h => !src.sectionView || !h.fullArticle || content.includes(h.text)).map(h => `${h.text}
Citation: ${passageLink({ kind: "source", cardId: src.id, type: "highlight", anchorId: h.id,
        resultId: getChatResults(src)[getActiveChatResultIndex(src)]?.id })}`);
      const original = src.sectionView && scope.sources.find(item => item.id === src.sectionView?.originalId);
      const note = original?.userNote === src.userNote ? undefined : src.userNote;
      return [src.url, highlights.join("\n"), content, note].filter(Boolean).join("\n\n");
    }
    const note = scope.notes.find((item) => item.id === id);
    if (note) {
      const tasks = readNoteTasks(note.html);
      const root = new DOMParser().parseFromString(ensurePassageAnchors(note.html), "text/html");
      const blocks = Array.from(root.querySelectorAll("[data-passage-block]")).map(block =>
        `${block.textContent || ""}
Citation: ${passageLink({ kind: "note", cardId: note.id, type: "block", anchorId: block.getAttribute("data-passage-block")! })}`);
      const content = blocks.length ? blocks.join("\n") : note.plainText;
      const attachments = await attachNoteImages(root, note.title);
      return [content, tasks.length ? "Checklist: " + tasks.map((task) => task.title).join(", ") : "", attachments].filter(Boolean).join("\n");
    }
    const pdf = scope.pdfs.find((item) => item.id === id);
    if (pdf) return readPdf(pdf, config.pdfPages, perSource);
    const image = scope.images.find((item) => item.id === id);
    if (image) return "Image caption: " + (image.caption || image.title) + "\n" + await attachImage(image.src, image.title);
    const graph = (scope.graphs || []).find((item) => item.id === id);
    if (graph) return JSON.stringify({ chartType: graph.chartType, xAxisLabel: graph.presentation?.xAxisLabel,
      yAxisLabel: graph.presentation?.yAxisLabel, seriesLabel: graph.presentation?.seriesLabel, valueUnit: graph.presentation?.valueUnit,
      rows: graph.rows.filter((row) => row.label.trim() || row.value.trim()).map(({ label, value }) => ({ label, value })) });
    const goal = scope.goals.find((item) => item.id === id);
    if (goal) return goal.items.map((item) => `[${item.completed ? "x" : " "}] ${item.text}`).join("\n");
    const deck = scope.flashcards.find((item) => item.id === id);
    if (deck) return deck.cards.map((card) => `${card.front}\n${card.back}`).join("\n\n");
    const archive = scope.archives.find((item) => item.id === id);
    const group = scope.groups.find((item) => item.id === id);
    if (archive || group) {
      const summary = archive && [
        archive.plainText,
        archive.metadata?.description,
        await attachNoteImages(new DOMParser().parseFromString(archive.html, "text/html"), archive.title),
      ].filter(Boolean).join("\n");
      if (archive && !archive.stack) return summary || "";
      const memberIds = archive ? archive.memberIds : Object.entries(scope.cardLayouts)
        .filter(([, layout]) => layout.groupId === id).map(([memberId]) => memberId);
      const parts = [summary || `${archive?.stack ? "Stack" : archive ? "Archive" : "Section"}: ${archive?.title || group?.title}`];
      const memberBudget = Math.max(100, Math.floor(perSource / Math.max(1, memberIds.length)));
      let length = parts[0].length;
      for (const memberId of memberIds) {
        if (length >= perSource) break;
        const content = await read(scope, memberId, visited);
        if (content) {
          const chunk = content.slice(0, Math.min(memberBudget, perSource - length));
          parts.push(chunk);
          length += chunk.length + 1;
        }
      }
      return parts.join("\n");
    }
    const link = scope.symlinks.find((item) => item.id === id);
    const target = link && resolveSymlinkTarget(link, { ...sessions, [scope.caseId]: scope });
    const targetScope = target && (target.caseId === scope.caseId ? scope : sessions[target.caseId]);
    return target && targetScope ? read(targetScope, target.id, visited) : "";
  }

  const references = new Map(getChatReferences(session, sessions).map((item) => [item.id, item]));
  const failures: string[] = [];
  const included = new Set<string>();
  for (const id of ids) {
    const reference = references.get(id);
    if (!reference) continue;
    try {
      const link = session.symlinks.find((item) => item.id === id);
      const target = link && resolveSymlinkTarget(link, { ...sessions, [session.caseId]: session });
      const key = target ? `${target.caseId}:${target.id}` : `${session.caseId}:${id}`;
      if (included.has(key)) continue;
      const content = await read(session, id, new Set());
      if (!content.trim()) { failures.push(reference.title); continue; }
      included.add(key);
      chunks.push(JSON.stringify({ card: target?.title || reference.title, kind: target?.kind || reference.kind, text: content.slice(0, perSource) }));
      usedIds.push(id);
    } catch (error) {
      if (error instanceof ChatImageReadError) throw error;
      failures.push(reference.title);
    }
  }
  return { context: chunks.join("\n"), usedIds, failures, images: [...images.values()] };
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
