import { ensurePassageAnchors } from "@/lib/passageAnchors";
import type { CaseDefinition, CaseSessionState, HighlightColor } from "@/types/investigation";
import type { PassageReference } from "@/types/passages";
import { escapeHtml } from "@/lib/utils";
import { getCardOwnerArchiveId } from "@/lib/archiveUtils";

const kinds = ["note", "archive", "source", "pdf"];
const types = ["block", "highlight", "page"];
export const blockSelector = "[data-passage-block]";
export const referenceSelector = "[data-passage-link]";

export function passageLink(ref: PassageReference): string {
  const params = new URLSearchParams({
    kind: ref.kind, card: ref.cardId, anchor: ref.anchorId, type: ref.type,
  });
  if (ref.page) params.set("page", String(ref.page));
  if (ref.offset !== undefined && ref.length) { params.set("offset", String(ref.offset)); params.set("length", String(ref.length)); }
  if (ref.resultId) params.set("result", ref.resultId);
  if (ref.quote) params.set("quote", ref.quote.slice(0, 600));
  return "superlearn://passage?" + params.toString();
}

export function parsePassageLink(value: string): PassageReference | null {
  if (!value.startsWith("superlearn://passage?")) return null;
  try {
    const params = new URL(value).searchParams;
    const kind = params.get("kind");
    const type = params.get("type");
    const cardId = params.get("card");
    const anchorId = params.get("anchor");
    if (!kind || !kinds.includes(kind) || !type || !types.includes(type) || !cardId || !anchorId) return null;
    const page = Number(params.get("page"));
    const offset = Number(params.get("offset"));
    const length = Number(params.get("length"));
    return {
      kind: kind as PassageReference["kind"], type: type as PassageReference["type"], cardId, anchorId,
      page: Number.isSafeInteger(page) && page > 0 ? page : undefined,
      offset: params.has("offset") && Number.isSafeInteger(offset) && offset >= 0 ? offset : undefined,
      length: Number.isSafeInteger(length) && length > 0 ? length : undefined,
      resultId: params.get("result") || undefined, quote: params.get("quote") || undefined,
    };
  } catch {
    return null;
  }
}

export function passageLabel(ref: PassageReference) {
  return ref.quote || (ref.page ? `Page ${ref.page}` : "Referenced passage");
}

export function passageReferenceHtml(ref: PassageReference, embed = false) {
  return `<span data-passage-link="${escapeHtml(passageLink(ref))}" data-passage-embed="${embed}">${escapeHtml(passageLabel(ref))}</span>`;
}

export async function copyPassage(ref: PassageReference, embed = false) {
  const href = passageLink(ref);
  const value = embed ? "!" + href : href;
  if (navigator.clipboard?.writeText) {
    try { await navigator.clipboard.writeText(value); return; } catch { /* WebViews may deny the async clipboard API. */ }
  }
  const input = document.createElement("textarea");
  input.value = value;
  input.style.position = "fixed";
  input.style.opacity = "0";
  document.body.append(input);
  input.select();
  const copied = document.execCommand("copy");
  input.remove();
  if (!copied) throw new Error("Clipboard unavailable");
}

export interface PassageOwner {
  caseId: string;
  caseTitle: string;
  archiveId: string | null;
  title: string;
  html?: string;
}

export interface PassageEntry extends PassageOwner {
  ref: PassageReference;
  text: string;
  color?: HighlightColor;
  createdAt: string;
}

type Sessions = Record<string, CaseSessionState>;

export function findPassageOwner(ref: PassageReference, cases: CaseDefinition[], sessions: Sessions): PassageOwner | undefined {
  for (const folder of cases) {
    const session = sessions[folder.id];
    if (!session) continue;
    const card = ref.kind === "note" ? session.notes.find(n => n.id === ref.cardId)
      : ref.kind === "archive" ? session.archives.find(n => n.id === ref.cardId)
      : ref.kind === "source" ? session.sources.find(n => n.id === ref.cardId)
      : session.pdfs.find(n => n.id === ref.cardId);
    if (!card) continue;
    return {
      caseId: folder.id, caseTitle: folder.title, title: card.title,
      archiveId: ref.kind === "archive" ? card.id : getCardOwnerArchiveId(card.id, session.archives),
      html: "html" in card ? card.html : undefined,
    };
  }
}

function readHtml(html: string) {
  return new DOMParser().parseFromString(html, "text/html").body;
}

export function passageEntries(cases: CaseDefinition[], sessions: Sessions, includeBlocks = false): PassageEntry[] {
  const entries: PassageEntry[] = [];
  for (const folder of cases) {
    const session = sessions[folder.id];
    if (!session) continue;
    const owner = (cardId: string, title: string, archive = false): PassageOwner => ({
      caseId: folder.id, caseTitle: folder.title, title,
      archiveId: archive ? cardId : getCardOwnerArchiveId(cardId, session.archives),
    });
    for (const pdf of session.pdfs) {
      for (const highlight of pdf.highlights || []) {
        entries.push({ ...owner(pdf.id, pdf.title), text: highlight.text, color: highlight.color,
          createdAt: highlight.createdAt,
          ref: { kind: "pdf", cardId: pdf.id, anchorId: highlight.id, type: "highlight", page: highlight.page, quote: highlight.text } });
      }
    }
    for (const source of session.sources) {
      const results = source.chat?.results;
      const groups = results?.length
        ? results.map((r, i) => ({ id: r.id, highlights: i === (source.chat?.activeResultIndex ?? results.length - 1) ? source.highlights ?? r.highlights : r.highlights }))
        : [{ id: undefined, highlights: source.highlights }];
      for (const result of groups) {
        for (const highlight of result.highlights || []) {
          entries.push({ ...owner(source.id, source.title), text: highlight.text, color: highlight.color,
            createdAt: highlight.createdAt, ref: { kind: "source", cardId: source.id, anchorId: highlight.id, type: "highlight", resultId: result.id, quote: highlight.text } });
        }
      }
    }
    for (const [kind, documents] of [["note", session.notes], ["archive", session.archives]] as const) {
      for (const doc of documents) {
        const root = readHtml(ensurePassageAnchors(doc.html));
        const location = owner(doc.id, doc.title, kind === "archive");
        const marks = new Map<string, PassageEntry>();
        root.querySelectorAll("mark").forEach((mark, index) => {
          const text = mark.textContent || "";
          if (!text.trim()) return;
          const id = mark.getAttribute("data-passage-highlight") || `legacy-${index}`;
          const previous = marks.get(id);
          if (previous) {
            previous.text += text;
            previous.ref.quote = previous.text;
            return;
          }
          marks.set(id, { ...location, text, color: (mark.getAttribute("data-passage-color") || "yellow") as HighlightColor,
            createdAt: mark.getAttribute("data-passage-created") || "",
            ref: { kind, cardId: doc.id, type: "highlight", anchorId: id, quote: text } });
        });
        entries.push(...marks.values());
        if (includeBlocks) {
          root.querySelectorAll(blockSelector).forEach(block => {
            const text = block.textContent?.trim();
            if (text) entries.push({ ...location, text, createdAt: "",
              ref: { kind, cardId: doc.id, anchorId: block.getAttribute("data-passage-block")!, type: "block", quote: text } });
          });
        }
      }
    }
  }
  return entries;
}

export function resolvePassageText(ref: PassageReference, cases: CaseDefinition[], sessions: Sessions): string | undefined {
  const owner = findPassageOwner(ref, cases, sessions);
  if (!owner) return;
  if (ref.type === "page") return ref.quote;
  const session = sessions[owner.caseId];
  if (ref.kind === "pdf") return session.pdfs.find(p => p.id === ref.cardId)?.highlights.find(h => h.id === ref.anchorId)?.text;
  if (ref.kind === "source") {
    const source = session.sources.find(s => s.id === ref.cardId);
    const result = source?.chat?.results?.find(r => r.id === ref.resultId);
    if (ref.resultId && source?.chat?.results?.length && !result) return;
    const highlights = result?.highlights ?? source?.highlights;
    const highlight = highlights?.find(h => h.id === ref.anchorId);
    if (highlight?.stackEntryId && !source?.stackEntries?.some(entry => entry.id === highlight.stackEntryId)) return;
    return highlight?.text;
  }
  const root = readHtml(ensurePassageAnchors(owner.html || ""));
  if (ref.type === "block") return root.querySelector(`[data-passage-block="${CSS.escape(ref.anchorId)}"]`)?.textContent || undefined;
  const marks = root.querySelectorAll(`[data-passage-highlight="${CSS.escape(ref.anchorId)}"]`);
  if (marks.length) return Array.from(marks).map(m => m.textContent).join("");
  if (ref.anchorId.startsWith("legacy-")) return root.querySelectorAll("mark")[Number(ref.anchorId.slice(7))]?.textContent || undefined;
}

export interface BacklinkEntry extends PassageOwner {
  cardId: string;
  kind: PassageReference["kind"] | "canvas";
  snippet: string;
  location?: PassageReference;
  resultId?: string;
  label: string;
}

export function findBacklinks(targetId: string, cases: CaseDefinition[], sessions: Sessions, anchorId?: string) {
  const items: BacklinkEntry[] = [];
  for (const folder of cases) {
    const session = sessions[folder.id];
    if (!session) continue;
    for (const [kind, docs] of [["note", session.notes], ["archive", session.archives]] as const) {
      for (const doc of docs) {
        const root = readHtml(ensurePassageAnchors(doc.html));
        root.querySelectorAll(`${referenceSelector}, [data-vault-mention], [data-archive-mention]`).forEach(el => {
          const ref = parsePassageLink(el.getAttribute("data-passage-link") || "");
          const id = ref?.cardId || el.getAttribute("data-vault-mention") || el.getAttribute("data-archive-mention");
          if (id !== targetId || (anchorId && ref?.anchorId !== anchorId)) return;
          const block = el.closest(blockSelector);
          const snippet = (block || el.parentElement || el).textContent || "";
          items.push({
            caseId: folder.id, caseTitle: folder.title, archiveId: kind === "archive" ? doc.id : getCardOwnerArchiveId(doc.id, session.archives),
            cardId: doc.id, title: doc.title, kind, snippet, label: ref ? (el.getAttribute("data-passage-embed") === "true" ? "Embed" : "Passage link") : "Mention",
            location: block ? { kind, cardId: doc.id, type: "block", anchorId: block.getAttribute("data-passage-block")!, quote: snippet } : undefined,
          });
        });
        if (!anchorId && "citedSourceIds" in doc && doc.citedSourceIds.includes(targetId) && !items.some(i => i.cardId === doc.id)) {
          items.push({ caseId: folder.id, caseTitle: folder.title, archiveId: getCardOwnerArchiveId(doc.id, session.archives),
            cardId: doc.id, title: doc.title, kind, snippet: doc.plainText, label: "Cited source" });
        }
      }
    }
    for (const source of session.sources) {
      const results = source.chat?.results?.length ? source.chat.results : [{ title: source.title, markdown: source.markdown, id: undefined }];
      for (const result of results) {
        for (const match of result.markdown.matchAll(/\]\((superlearn:\/\/passage\?[^)]+)\)/g)) {
          const ref = parsePassageLink(match[1]);
          if (ref?.cardId !== targetId || (anchorId && ref.anchorId !== anchorId)) continue;
          const snippet = result.markdown.slice(Math.max(0, match.index! - 90), match.index!).split("\n").pop() || result.title;
          items.push({ caseId: folder.id, caseTitle: folder.title, archiveId: getCardOwnerArchiveId(source.id, session.archives),
            cardId: source.id, title: result.title, kind: "source", snippet, label: "AI citation", resultId: result.id });
        }
      }
    }
    if (!anchorId) {
      for (const edge of session.edges) {
        if (edge.target !== targetId || items.some(item => item.cardId === edge.source)) continue;
        const cards = [...session.notes, ...session.sources, ...session.pdfs, ...session.archives, ...session.goals,
          ...session.images, ...session.flashcards, ...(session.graphs || [])];
        const card = cards.find(card => card.id === edge.source);
        if (!card) continue;
        const kind: BacklinkEntry["kind"] = session.notes.some(n => n.id === card.id) ? "note"
          : session.sources.some(n => n.id === card.id) ? "source"
          : session.pdfs.some(n => n.id === card.id) ? "pdf"
          : session.archives.some(n => n.id === card.id) ? "archive" : "canvas";
        items.push({ caseId: folder.id, caseTitle: folder.title, archiveId: getCardOwnerArchiveId(card.id, session.archives),
          cardId: card.id, title: card.title, kind, snippet: edge.label || edge.kind.toLowerCase(), label: "Canvas connection" });
      }
      for (const link of session.symlinks.filter(s => s.targetId === targetId)) {
        items.push({ caseId: folder.id, caseTitle: folder.title, archiveId: getCardOwnerArchiveId(link.id, session.archives),
          cardId: link.id, title: link.alias || "Linked card", kind: "canvas", snippet: folder.title, label: "Canvas placement" });
      }
    }
  }
  return items;
}
