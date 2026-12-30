import type { CaseSessionState, EvidenceSource, FieldNote, FunctionNodeModel, PdfNodeModel, PdfPageRange, SplitRule } from "@/types/investigation";
import { resolveSymlinkTarget } from "@/lib/bookmarks";
import { escapeHtml } from "@/lib/utils";
import { getPdfBounds, parsePdfRanges, readSourceView } from "@/lib/sourceViews";

export const SPLIT_WIDTH = 360;
export const SPLIT_HEIGHT = 426;
export const MAX_SPLIT_PARTS = 100;

export const SPLIT_RULES: { id: SplitRule; label: string; action: SplitRuleAction; description: string }[] = [
  { id: "chapters", label: "Chapters", action: "splitByChapters", description: "One part per top-level heading" },
  { id: "subchapters", label: "Subchapters", action: "splitBySubchapters", description: "Subsections; chapters without subdivisions stay whole" },
  { id: "both", label: "Chapters + subchapters", action: "splitByBoth", description: "Every chapter and subsection boundary, without overlap" },
  { id: "allHeadings", label: "All heading levels", action: "splitByAllHeadings", description: "Every available heading boundary" },
  { id: "pages", label: "Every N pages", action: "splitByPages", description: "Equal-sized page groups" },
  { id: "currentPage", label: "At current page", action: "splitAtCurrentPage", description: "Before and from the current page" },
  { id: "custom", label: "Custom ranges", action: "splitByCustomRanges", description: "Exact page ranges you choose" },
  { id: "paragraphs", label: "Every N paragraphs", action: "splitByParagraphs", description: "Group consecutive paragraphs or text blocks" },
];
export type SplitRuleAction = "splitByChapters" | "splitBySubchapters" | "splitByBoth" | "splitByAllHeadings" | "splitByPages" | "splitAtCurrentPage" | "splitByCustomRanges" | "splitByParagraphs";

export type SplitInput =
  | { kind: "pdf"; node: PdfNodeModel; caseId: string; inputId: string }
  | { kind: "source"; node: EvidenceSource; caseId: string; inputId: string; markdown: string }
  | { kind: "note"; node: FieldNote; caseId: string; inputId: string };

export type SplitPart =
  | { kind: "pdf"; title: string; range: PdfPageRange }
  | { kind: "source"; title: string; markdown: string }
  | { kind: "note"; title: string; html: string; plainText: string };

export interface SplitHeading { title: string; depth: number; offset: number }
export interface PdfStructure { pageCount: number; headings: SplitHeading[]; inferred?: boolean }

export function getSplitInput(session: CaseSessionState, sessions: Record<string, CaseSessionState>, id: string): { input?: SplitInput; error?: string } {
  const ids = [...new Set(session.edges.filter((edge) => edge.target === id && edge.source !== id)
    .map((edge) => edge.sourceHandle?.startsWith("stack-") ? edge.sourceHandle.slice(6) : edge.source))];
  if (!ids.length) return { error: "Connect a PDF, web source, AI response, or note to the input." };
  if (ids.length !== 1) return { error: `${session.functions?.find(node => node.id === id)?.kind === "select" ? "Select" : "Split"} takes one input. Keep just one incoming connection.` };
  const inputId = ids[0];
  const link = session.symlinks.find((link) => link.id === inputId);
  const target = link && resolveSymlinkTarget(link, sessions);
  const scope = target ? (target.caseId === session.caseId ? session : sessions[target.caseId]) : session;
  const targetId = target?.id ?? inputId;
  const pdf = scope?.pdfs.find((item) => item.id === targetId);
  if (pdf) return { input: { kind: "pdf", node: pdf, caseId: scope.caseId, inputId } };
  const source = scope?.sources.find((item) => item.id === targetId);
  if (source) return { input: { kind: "source", node: source, caseId: scope.caseId, inputId,
    markdown: readSourceView(source, scope.sources.find((item) => item.id === source.sectionView?.originalId)).markdown } };
  const note = scope?.notes.find((item) => item.id === targetId);
  if (note) return { input: { kind: "note", node: note, caseId: scope.caseId, inputId } };
  return { error: link && !target ? "The original bookmark source is missing." : "This input has no supported document or text content. Connect a PDF, source, note, or a specific stack output." };
}

const headingRules = ["chapters", "subchapters", "both", "allHeadings"] as const;
export function availableSplitRules(input: SplitInput | undefined) {
  if (!input) return [];
  return input.kind === "pdf" ? [...headingRules, "pages", "currentPage", "custom"] as SplitRule[]
    : [...headingRules, "paragraphs"] as SplitRule[];
}
export function effectiveRule(model: FunctionNodeModel, input: SplitInput | undefined): SplitRule {
  return availableSplitRules(input).includes(model.rule) ? model.rule : "chapters";
}
export function isHeadingRule(rule: SplitRule) {
  return (headingRules as readonly string[]).includes(rule);
}

function boundaries(headings: SplitHeading[], rule: SplitRule, start: number, end: number): SplitHeading[] {
  const valid = headings.filter((h) => h.offset <= end).sort((a, b) => a.offset - b.offset);
  if (!valid.length) return [];
  const top = Math.min(...valid.map((h) => h.depth));
  let selected: SplitHeading[];
  if (rule === "chapters") selected = valid.filter((h) => h.depth === top);
  else if (rule === "both") selected = valid.filter((h) => h.depth <= top + 1);
  else if (rule === "allHeadings") selected = valid;
  else {
    // Subchapter mode keeps each chapter covered (intro joins its first subsection).
    const chapters = valid.filter((h) => h.depth === top);
    selected = chapters.flatMap((chapter, i) => {
      const next = chapters[i + 1]?.offset ?? Infinity;
      const children = valid.filter((h) => h.depth === top + 1 && h.offset >= chapter.offset && h.offset < next);
      return children.length ? children.map((child, index) => ({
        ...child, offset: index === 0 ? chapter.offset : child.offset,
        title: `${chapter.title} / ${child.title}`,
      })) : [chapter];
    });
  }
  // PDF headings on the same page cannot produce distinct page views.
  const byOffset = new Map<number, SplitHeading>();
  for (const heading of selected) {
    const offset = Math.max(start, heading.offset);
    if (heading.offset < start && selected.some((next) => next.offset > heading.offset && next.offset <= start)) continue;
    const prev = byOffset.get(offset);
    byOffset.set(offset, prev ? { ...prev, title: `${prev.title} · ${heading.title}` } : { ...heading, offset });
  }
  const chosen = [...byOffset.values()];
  if (chosen.length && chosen[0].offset > start) chosen.unshift({ title: "Introduction / preceding content", depth: top, offset: start });
  return chosen;
}

/** A selected chapter includes its children up to the following heading at its own level. */
function selectionSpans(headings: SplitHeading[], rule: SplitRule, start: number, end: number) {
  const sorted = [...headings].sort((a, b) => a.offset - b.offset);
  if (!sorted.length) return [];
  const top = Math.min(...sorted.map(h => h.depth));
  const chosen = sorted.flatMap((heading, index) => {
    const include = rule === "chapters" ? heading.depth === top
      : rule === "subchapters" ? heading.depth === top + 1
      : rule === "both" ? heading.depth <= top + 1 : true;
    if (!include) return [];
    const next = sorted.slice(index + 1).find(h => h.depth <= heading.depth && h.offset > heading.offset);
    const from = Math.max(start, heading.offset);
    const to = Math.min(end, next?.offset ?? end);
    return from < to ? [{ title: heading.title, from, to }] : [];
  });
  if (rule === "chapters" && sorted[0].offset > start) chosen.unshift({ title: "Introduction", from: start, to: Math.min(sorted[0].offset, end) });
  return chosen;
}

export function selectPartKey(input: SplitInput, rule: SplitRule, part: SplitPart) {
  const text = part.kind === "pdf" ? `${part.range.start}:${part.range.end}` : part.kind === "note" ? part.html : part.markdown;
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  return [input.caseId, input.node.id, rule, part.title, hash >>> 0].join(":");
}

function markdownHeadings(markdown: string): SplitHeading[] {
  const headings: SplitHeading[] = [];
  let offset = 0;
  let fence = "";
  for (const line of markdown.split("\n")) {
    const marker = line.trimStart().match(/^(`{3,}|~{3,})/)?.[1];
    if (marker) {
      if (!fence) fence = marker[0];
      else if (fence === marker[0]) fence = "";
    } else if (!fence) {
      const match = line.match(/^ {0,3}(#{1,6})[ \t]+(.+?)\s*#*\s*$/);
      if (match) headings.push({ offset, depth: match[1].length, title: match[2].replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").trim() });
    }
    offset += line.length + 1;
  }
  // Markdown sources frequently start with a single document title (#). Treat its children as chapters.
  if (headings[0]?.offset === 0 && headings[0].depth === 1 && headings.filter((h) => h.depth === 1).length === 1 && headings.some((h) => h.depth === 2))
    return headings.slice(1);
  return headings;
}

function markdownBlocks(markdown: string): string[] {
  const blocks: string[] = [];
  let current: string[] = [];
  let fence = "";
  let math = false;
  const flush = () => {
    const block = current.join("\n").trim();
    if (block) blocks.push(block);
    current = [];
  };
  for (const line of markdown.split("\n")) {
    const marker = line.trimStart().match(/^(`{3,}|~{3,})/)?.[1];
    if (marker && !math) {
      if (!fence) fence = marker[0];
      else if (fence === marker[0]) fence = "";
    }
    if (!fence && line.trim() === "$$") math = !math;
    if (!line.trim() && !fence && !math) flush(); else current.push(line);
  }
  flush();
  return blocks;
}

function groups<T>(items: T[], size: number, maxParts = MAX_SPLIT_PARTS): T[][] {
  const result: T[][] = [];
  for (let i = 0; i < items.length && result.length <= maxParts; i += size) result.push(items.slice(i, i + size));
  return result;
}

export function buildSplitPlan(model: FunctionNodeModel, input: SplitInput, pdfStructure?: PdfStructure): { parts: SplitPart[]; error?: string; note?: string } {
  const rule = effectiveRule(model, input);
  const chunkSize = Number(model.chunkSize);
  if ((rule === "pages" || rule === "paragraphs") && (!Number.isInteger(chunkSize) || chunkSize < 1))
    return { parts: [], error: "Enter a whole number greater than zero." };
  let parts: SplitPart[] = [];
  let note: string | undefined;
  if (input.kind === "pdf") {
    if (!input.node.src) return { parts, error: "Upload or load a PDF first." };
    const count = pdfStructure?.pageCount || input.node.pageCount;
    if (!count) return { parts, error: "Waiting for the PDF page count." };
    const bounds = getPdfBounds(input.node, count);
    const makePart = (range: PdfPageRange, title?: string): SplitPart => ({
      kind: "pdf", title: title || (range.start === range.end ? `Page ${range.start}` : `Pages ${range.start}–${range.end}`), range,
    });
    if (isHeadingRule(rule)) {
      if (!pdfStructure) return { parts, error: "Reading the PDF's embedded outline…" };
      if (!pdfStructure.headings.length) return { parts, error: pdfStructure.inferred ? "No recognizable text headings were detected. Use page groups or custom ranges." : "No embedded chapter outline was found. Detect text headings or choose a page-based rule." };
      const headings = boundaries(pdfStructure.headings, rule, bounds.start, bounds.end);
      parts = model.kind === "select" ? selectionSpans(pdfStructure.headings, rule, bounds.start, bounds.end + 1).map(h => makePart({ start: h.from, end: h.to - 1 }, h.title))
        : headings.map((h, i) => makePart({ start: h.offset, end: (headings[i+1]?.offset ?? bounds.end + 1) - 1 }, h.title));
      note = pdfStructure.inferred ? "Estimated text headings. Review all page ranges; same-page headings are combined." : "Uses the PDF's embedded outline. Headings on the same page are combined.";
    } else if (rule === "custom") {
      const ranges = parsePdfRanges(model.customRanges ?? "", bounds);
      if (!ranges) return { parts, error: `Enter valid ranges within pages ${bounds.start}–${bounds.end}, e.g. ${bounds.start}–${Math.min(bounds.start + 2, bounds.end)}.` };
      parts = ranges.map((range) => makePart(range));
      note = "Custom ranges follow your exact order and may omit or repeat pages.";
    } else if (rule === "currentPage") {
      const page = Math.max(bounds.start, Math.min(bounds.end, input.node.currentPage));
      if (model.kind === "select") parts = [makePart({ start: page, end: page })];
      else {
      if (page <= bounds.start) return { parts, error: "Go to a later page in the input PDF first." };
      parts = [makePart({ start: bounds.start, end: page-1 }), makePart({ start: page, end: bounds.end })];
      }
    } else {
      for (let start = bounds.start; start <= bounds.end; start += chunkSize) {
        parts.push(makePart({ start, end: Math.min(start + chunkSize - 1, bounds.end) }));
        if (model.kind === "split" && parts.length > MAX_SPLIT_PARTS) break;
      }
    }
  } else if (input.kind === "source") {
    const markdown = input.markdown.trim();
    if (rule === "paragraphs") {
      const blocks = markdownBlocks(markdown);
      parts = groups(blocks, chunkSize, model.kind === "select" ? Infinity : MAX_SPLIT_PARTS).map((items, i) => ({ kind: "source", title: `Part ${i+1}`, markdown: items.join("\n\n") }));
    } else {
      const detected = markdownHeadings(markdown);
      if (!detected.length) return { parts: [], error: "No headings in the saved text. Try Every N paragraphs." };
      const headings = boundaries(detected, rule, 0, markdown.length - 1);
      parts = model.kind === "select" ? selectionSpans(detected, rule, 0, markdown.length).map(h => ({ kind: "source", title: h.title, markdown: markdown.slice(h.from, h.to).trim() }))
        : headings.map((h, i) => ({ kind: "source", title: h.title, markdown: markdown.slice(h.offset, headings[i+1]?.offset).trim() }));
      note = "Uses the headings in the saved text.";
    }
  } else {
    const doc = new DOMParser().parseFromString(input.node.html || `<p>${escapeHtml(input.node.plainText)}</p>`, "text/html");
    const blocks = Array.from(doc.body.children);
    if (!blocks.length && doc.body.textContent?.trim()) {
      const block = doc.createElement("p"); block.textContent = doc.body.textContent; blocks.push(block);
    }
    const makePart = (items: Element[], title: string): SplitPart => {
      const html = items.map((item) => item.outerHTML).join("");
      return { kind: "note", title, html, plainText: items.map((item) => item.textContent || "").join(" ").replace(/\s+/g, " ").trim() };
    };
    if (rule === "paragraphs") parts = groups(blocks, chunkSize, model.kind === "select" ? Infinity : MAX_SPLIT_PARTS).map((items, i) => makePart(items, `Part ${i+1}`));
    else {
      let headings = blocks.flatMap((item, index) => /^H[1-6]$/.test(item.tagName)
        ? [{ title: item.textContent?.trim() || "Untitled heading", depth: Number(item.tagName[1]), offset: index }] : []);
      if (headings[0]?.offset === 0 && headings[0].depth === 1 && headings.filter((h) => h.depth === 1).length === 1 && headings.some((h) => h.depth === 2)) headings = headings.slice(1);
      if (!headings.length) return { parts: [], error: "No heading blocks in this note. Try Every N paragraphs." };
      const selected = boundaries(headings, rule, 0, blocks.length - 1);
      parts = model.kind === "select" ? selectionSpans(headings, rule, 0, blocks.length).map(h => makePart(blocks.slice(h.from, h.to), h.title))
        : selected.map((h, i) => makePart(blocks.slice(h.offset, selected[i+1]?.offset), h.title));
      note = "Uses heading blocks in the note.";
    }
  }
  if (model.kind === "split" && parts.length > MAX_SPLIT_PARTS) return { parts: [], error: `This rule would produce over ${MAX_SPLIT_PARTS} cards. Use a broader rule or a larger group size.` };
  if (model.kind === "select" && !parts.length) return { parts, error: "No matching parts. Choose another selection rule.", note };
  if (model.kind === "split" && parts.length < 2) return { parts, error: "This rule produces fewer than two parts. Choose a finer rule or enter different ranges.", note };
  return { parts, note };
}

export function describeSplitPart(part: SplitPart) {
  if (part.kind === "pdf") return part.range.start === part.range.end ? `p. ${part.range.start}` : `pp. ${part.range.start}–${part.range.end}`;
  const text = part.kind === "note" ? part.plainText : part.markdown;
  return `${text.trim().split(/\s+/).filter(Boolean).length} words`;
}
