import { openPdfDocument } from "@/lib/pdfAssets";
import type { PdfStructure, SplitHeading } from "./splitRules";

export async function readPdfStructure(src: string): Promise<PdfStructure> {
  const { doc, destroy } = await openPdfDocument(src);
  try {
    const outline = await doc.getOutline();
    const headings: SplitHeading[] = [];
    type OutlineEntry = NonNullable<typeof outline>[number];
    async function walk(items: OutlineEntry[], depth: number) {
      for (const item of items) {
        try {
          const dest = typeof item.dest === "string" ? await doc.getDestination(item.dest) : item.dest;
          if (dest?.length) {
            const ref = dest[0];
            const page = typeof ref === "number" ? ref + 1 : ref ? await doc.getPageIndex(ref) + 1 : 0;
            if (page >= 1 && page <= doc.numPages) headings.push({ title: item.title || `Page ${page}`, depth, offset: page });
          }
        } catch { /* External/broken destinations are not chapter boundaries. */ }
        if (item.items?.length) await walk(item.items, depth + 1);
      }
    }
    if (outline) await walk(outline, 1);
    return { pageCount: doc.numPages, headings };
  } finally {
    await destroy();
  }
}

/** Conservative fallback for PDFs without an embedded outline. Only recognizable
 * chapter/section labels or styled numbered headings are treated as candidates. */
export async function detectPdfHeadings(src: string, range: { start: number; end: number }, progress: (done: number, total: number) => void, cancelled: () => boolean): Promise<PdfStructure> {
  const { doc, destroy } = await openPdfDocument(src);
  const headings: SplitHeading[] = [];
  const seen = new Set<string>();
  try {
    const end = Math.min(range.end, doc.numPages);
    const start = Math.max(1, Math.min(range.start, end));
    for (let page = start; page <= end; page++) {
      if (cancelled()) throw new Error("Scan cancelled");
      const proxy = await doc.getPage(page);
      const content = await proxy.getTextContent();
      const lines: { text: string; size: number; y: number }[] = [];
      for (const item of content.items) {
        if (!("str" in item) || !item.str.trim()) continue;
        const size = Math.abs(item.height || item.transform[3] || 0);
        const y = item.transform[5];
        const last = lines[lines.length - 1];
        if (last && Math.abs(y - last.y) < Math.max(1.5, size * 0.2)) {
          last.text += " " + item.str;
          last.size = Math.max(last.size, size);
        } else lines.push({ text: item.str, size, y });
      }
      const sizes = lines.map((line) => line.size).filter(Boolean).sort((a,b) => a-b);
      const median = sizes[Math.floor(sizes.length / 2)] || 10;
      for (const line of lines) {
        const title = line.text.trim().replace(/\s+/g, " ");
        if (title.length > 140 || /\.{3,}\s*\d+$/.test(title)) continue;
        const chapter = /^(?:chapter|cap[ií]tulo|kapitel)\s+(?:\d+|[ivxlcdm]+)\b/i.test(title);
        const section = /^(?:section|se[cç][aã]o)\s+\d+(?:\.\d+)*\b/i.test(title);
        const numbered = title.match(/^(\d+(?:\.\d+)+|\d+\.)\s+\p{L}/u);
        // A trailing sentence period and body-sized numbers are usually prose or lists, not headings.
        if (!chapter && !section && (!numbered || line.size < median * 1.12 || /[.!?]$/.test(title))) continue;
        const key = title.toLocaleLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        const depth = chapter ? 1 : section ? 2 : Math.max(1, numbered![1].replace(/\.$/, "").split(".").length);
        headings.push({ title, offset: page, depth });
      }
      progress(page - start + 1, end - start + 1);
    }
    return { pageCount: doc.numPages, headings, inferred: true };
  } finally { await destroy(); }
}
