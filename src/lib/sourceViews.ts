import { escapeHtml } from "@/lib/utils";
import type { EvidenceSource, PdfNodeModel, PdfPageRange } from "@/types/investigation";

export function getWikipediaChapters(source: EvidenceSource) {
  const chunks = source.markdown.split(/^(?=##[ \t]+\S)/m);
  if (chunks.length < 2) return [];
  return chunks.flatMap((chunk) => {
    const markdown = chunk.trim();
    if (!markdown) return [];
    const heading = markdown.match(/^##[ \t]+([^\n]+)/)?.[1];
    const title = heading ? heading.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1") : "Introduction";
    const excerpt = markdown.replace(/^##[^\n]+\n+/, "").slice(0, 260);
    const anchor = title.replace(/[*_`]/g, "").trim().replace(/\s+/g, "_");
    return [{
      title, markdown, excerpt,
      url: !heading ? source.url : `${source.url.split("#")[0]}#${encodeURIComponent(anchor)}`,
      wordCount: markdown.split(/\s+/).length,
      outboundLinks: source.outboundLinks?.filter((link) => markdown.includes(link.url)),
    }];
  });
}

export function readSourceView(source: EvidenceSource, original: EvidenceSource | undefined) {
  return source.sectionView?.showFull && original
    ? { ...source, markdown: original.markdown, outboundLinks: original.outboundLinks }
    : source;
}

export function getPdfBounds(pdf: PdfNodeModel, total = pdf.pageCount): PdfPageRange {
  const last = Math.max(1, total);
  const view = !pdf.showFullDocument ? pdf.pageRange : undefined;
  const start = Math.min(last, Math.max(1, view?.start ?? 1));
  return { start, end: Math.max(start, Math.min(last, view?.end ?? last)) };
}

export function parsePdfRanges(input: string, bounds: PdfPageRange): PdfPageRange[] | null {
  const ranges: PdfPageRange[] = [];
  for (const part of input.split(",")) {
    const match = part.trim().match(/^(\d+)(?:\s*[-–]\s*(\d+))?$/);
    if (!match) return null;
    const start = Number(match[1]);
    const end = Number(match[2] ?? match[1]);
    if (start > end || start < bounds.start || end > bounds.end) return null;
    ranges.push({ start, end });
  }
  return ranges;
}


export function renderCitedPassage(text: string, source?: EvidenceSource): string {
  if (!source) return escapeHtml(text);
  const links = new Map((source.outboundLinks ?? []).map(({ title, url }) => [title, url]));
  for (const match of source.markdown.matchAll(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g)) {
    if (!links.has(match[1])) links.set(match[1], match[2]);
  }
  const matches = Array.from(links, ([label, url]) => ({ label, url, start: text.indexOf(label) }))
    .filter(({ label, url, start }) => label && start >= 0 && /^https?:\/\//i.test(url))
    .sort((a, b) => a.start - b.start || b.label.length - a.label.length);
  let end = 0;
  let html = "";
  for (const { label, url, start } of matches) {
    if (start < end) continue;
    html += escapeHtml(text.slice(end, start));
    html += `<a href="${escapeHtml(url)}">${escapeHtml(label)}</a>`;
    end = start + label.length;
  }
  return html + escapeHtml(text.slice(end));
}
