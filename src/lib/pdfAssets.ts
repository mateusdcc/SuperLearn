import type { PassageReference } from "@/types/passages";
import { getPdfBounds } from "@/lib/sourceViews";
import type { PdfNodeModel, PdfPageRange } from "@/types/investigation";
import * as pdfjsLib from "pdfjs-dist";
import type { DocumentInitParameters } from "pdfjs-dist/types/src/display/api";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import {
  isTauriRuntime,
  resolveVaultAssetUrl,
  saveVaultImage,
} from "@/services/tauriBridge";
import { uid } from "@/lib/utils";

// Configure local Vite-bundled PDF.js worker (zero external CDN needed)
if (typeof window !== "undefined") {
  pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
}

export { pdfjsLib };

function getPdfDocument(options: DocumentInitParameters) {
  const decoderPath = import.meta.env.DEV ? "node_modules/pdfjs-dist/wasm/" : "pdfjs-wasm/";
  const wasmUrl = new URL(`${import.meta.env.BASE_URL}${decoderPath}`, document.baseURI).href;
  return pdfjsLib.getDocument({ ...options, wasmUrl });
}

const IDB_NAME = "superlearn-pdf-blobs";
const IDB_STORE = "pdfs";
const memoryPdfCache = new Map<string, Blob>();

function openPdfDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function putPdfInIdb(key: string, blob: Blob): Promise<void> {
  memoryPdfCache.set(key, blob);
  const db = await openPdfDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, "readwrite");
      tx.objectStore(IDB_STORE).put(blob, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function getPdfFromIdb(key: string): Promise<Blob | null> {
  const cached = memoryPdfCache.get(key);
  if (cached) return cached;
  const db = await openPdfDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, "readonly");
      const req = tx.objectStore(IDB_STORE).get(key);
      req.onsuccess = () => {
        const value: unknown = req.result;
        // Older browser vaults stored typed arrays directly.
        const blob = value instanceof Blob ? value
          : value instanceof Uint8Array || value instanceof ArrayBuffer
            ? new Blob([value as ArrayBuffer], { type: "application/pdf" })
            : null;
        if (blob) memoryPdfCache.set(key, blob);
        resolve(blob);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function uint8ToBase64DataUrl(bytes: Uint8Array): Promise<string> {
  return new Promise((resolve, reject) => {
    const blob = new Blob([bytes.buffer as ArrayBuffer], {
      type: "application/pdf",
    });
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") resolve(reader.result);
      else reject(new Error("Could not encode PDF"));
    };
    reader.onerror = () => reject(reader.error || new Error("PDF encode failed"));
    reader.readAsDataURL(blob);
  });
}

export async function loadPdfBytes(src: string): Promise<Uint8Array> {
  if (!src) throw new Error("Empty PDF source");

  if (src.startsWith("idb-pdf://")) {
    const key = src.slice("idb-pdf://".length);
    const blob = await getPdfFromIdb(key);
    if (!blob) throw new Error("PDF binary not found in local browser storage");
    return new Uint8Array(await blob.arrayBuffer());
  }

  if (src.startsWith("data:")) {
    const resp = await fetch(src);
    const buf = await resp.arrayBuffer();
    return new Uint8Array(buf);
  }

  const url = resolveVaultAssetUrl(src);
  const resp = await fetch(url);
  if (!resp.ok) {
    throw new Error(`Could not load PDF (${resp.status})`);
  }
  const buf = await resp.arrayBuffer();
  return new Uint8Array(buf);
}

export interface OpenedPdfDocument {
  doc: pdfjsLib.PDFDocumentProxy;
  destroy: () => Promise<void>;
}

const PDF_CHUNK_SIZE = 64 * 1024;

async function createPdfLoadingTask(src: string) {
  const options = { disableStream: true, disableAutoFetch: true, rangeChunkSize: PDF_CHUNK_SIZE };
  if (/^(https?:|blob:)/i.test(src)) return getPdfDocument({ ...options, url: src });

  if (src.startsWith("idb-pdf://")) {
    const blob = await getPdfFromIdb(src.slice("idb-pdf://".length));
    if (!blob) throw new Error("PDF binary not found in local browser storage");
    const initial = new Uint8Array(await blob.slice(0, PDF_CHUNK_SIZE).arrayBuffer());
    const range = new pdfjsLib.PDFDataRangeTransport(blob.size, initial, true);
    const task = getPdfDocument({ ...options, range });
    let aborted = false;
    range.abort = () => { aborted = true; };
    range.requestDataRange = (start, end) => {
      void blob.slice(start, end).arrayBuffer().then((buffer) => {
        if (!aborted) range.onDataRange(start, new Uint8Array(buffer));
      }).catch(() => { if (!aborted) void task.destroy(); });
    };
    return task;
  }

  if (isTauriRuntime() && !src.startsWith("data:")) {
    const url = resolveVaultAssetUrl(src);
    const controller = new AbortController();
    const fetchRange = (start: number, end: number) => fetch(url, {
      headers: { Range: `bytes=${start}-${end - 1}` }, signal: controller.signal,
    });
    const initial = await fetchRange(0, PDF_CHUNK_SIZE);
    if (!initial.ok) throw new Error(`Could not open PDF (${initial.status})`);
    const bytes = new Uint8Array(await initial.arrayBuffer());
    const size = Number(initial.headers.get("Content-Range")?.split("/").pop());
    if (initial.status !== 206 || !size) {
      if (initial.status === 206) throw new Error("The PDF size is missing from the range response");
      return getPdfDocument({ data: bytes });
    }
    const range = new pdfjsLib.PDFDataRangeTransport(size, bytes, true);
    const task = getPdfDocument({ ...options, range });
    range.abort = () => controller.abort();
    range.requestDataRange = (start, end) => {
      void fetchRange(start, end).then(async (response) => {
        if (response.status !== 206) throw new Error("The PDF range could not be read");
        const chunk = new Uint8Array(await response.arrayBuffer());
        if (chunk.length !== end - start) throw new Error("Incomplete PDF range");
        range.onDataRange(start, chunk);
      }).catch(() => {
        if (!controller.signal.aborted) void task.destroy();
      });
    };
    return task;
  }

  return getPdfDocument({ data: (await loadPdfBytes(src)).slice() });
}

interface SharedPdf {
  task: ReturnType<typeof createPdfLoadingTask>;
  users: number;
  dispose?: ReturnType<typeof setTimeout>;
}

const openPdfs = new Map<string, SharedPdf>();

export async function openPdfDocument(src: string): Promise<OpenedPdfDocument> {
  if (!src) throw new Error("Empty PDF source");
  let entry = openPdfs.get(src);
  if (!entry) {
    entry = { task: createPdfLoadingTask(src), users: 0 };
    openPdfs.set(src, entry);
  }
  const shared = entry;
  clearTimeout(shared.dispose);
  shared.users++;
  try {
    const task = await shared.task;
    const doc = await task.promise;
    let released = false;
    return {
      doc,
      destroy: async () => {
        if (released) return;
        released = true;
        if (--shared.users > 0) return;
        shared.dispose = setTimeout(() => {
          if (openPdfs.get(src) === shared) openPdfs.delete(src);
          void task.destroy();
        }, 5000);
      },
    };
  } catch (error) {
    if (openPdfs.get(src) === shared) openPdfs.delete(src);
    void shared.task.then((task) => task.destroy()).catch(() => undefined);
    throw error;
  }
}

export interface SavedPdfResult {
  src: string;
  title: string;
  fileName: string;
  pageCount: number;
  extractedText: string;
}

export async function ingestPdfFileToVault(
  file: File,
  vaultPath: string | null
): Promise<SavedPdfResult> {
  const buf = await file.arrayBuffer();
  const bytes = new Uint8Array(buf);
  const fileName = file.name?.trim() || "document.pdf";
  const title = fileName.replace(/\.pdf$/i, "").trim() || "PDF Document";

  // Inspect PDF metadata & first pages' text via pdf.js
  let pageCount = 1;
  let extractedText = "";
  let task: ReturnType<typeof getPdfDocument> | undefined;
  try {
    task = getPdfDocument({ data: bytes.slice() });
    const doc = await task.promise;
    pageCount = doc.numPages || 1;
    const samplePages = Math.min(pageCount, 3);
    const chunks: string[] = [];
    for (let p = 1; p <= samplePages; p++) {
      const page = await doc.getPage(p);
      const tc = await page.getTextContent();
      const pageStr = tc.items
        .map((it) => ("str" in it ? it.str : ""))
        .join(" ")
        .replace(/\s+/g, " ")
        .trim();
      if (pageStr) chunks.push(pageStr);
    }
    extractedText = chunks.join("\n").slice(0, 2400);
  } catch {
    // Allow upload even if text extraction fails on a scanned PDF
  } finally {
    await task?.destroy().catch(() => undefined);
  }

  let savedSrc: string;
  if (isTauriRuntime() && vaultPath) {
    const dataUrl = await uint8ToBase64DataUrl(bytes);
    savedSrc = await saveVaultImage(vaultPath, fileName, dataUrl);
  } else {
    const key = uid("pdfblob");
    await putPdfInIdb(key, file);
    savedSrc = `idb-pdf://${key}`;
  }

  return {
    src: savedSrc,
    title,
    fileName,
    pageCount,
    extractedText,
  };
}

export function extractPdfFilesFromDataTransfer(
  dt: DataTransfer | null | undefined
): File[] {
  if (!dt) return [];
  const files: File[] = [];
  if (dt.items && dt.items.length > 0) {
    for (const item of Array.from(dt.items)) {
      if (item.kind === "file") {
        const f = item.getAsFile();
        if (
          f &&
          (f.type === "application/pdf" || /\.pdf$/i.test(f.name))
        ) {
          files.push(f);
        }
      }
    }
  }
  if (files.length === 0 && dt.files && dt.files.length > 0) {
    for (const f of Array.from(dt.files)) {
      if (f.type === "application/pdf" || /\.pdf$/i.test(f.name)) {
        files.push(f);
      }
    }
  }
  return files;
}

/**
 * Crops a normalized (0..1) region from a rendered PDF canvas into a PNG Blob.
 */
export function cropCanvasRegionToPngBlob(
  sourceCanvas: HTMLCanvasElement,
  rect?: { x: number; y: number; w: number; h: number }
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const sx = rect ? Math.max(0, Math.round(rect.x * sourceCanvas.width)) : 0;
    const sy = rect ? Math.max(0, Math.round(rect.y * sourceCanvas.height)) : 0;
    const sw = rect
      ? Math.max(8, Math.min(sourceCanvas.width - sx, Math.round(rect.w * sourceCanvas.width)))
      : sourceCanvas.width;
    const sh = rect
      ? Math.max(8, Math.min(sourceCanvas.height - sy, Math.round(rect.h * sourceCanvas.height)))
      : sourceCanvas.height;

    const out = document.createElement("canvas");
    out.width = sw;
    out.height = sh;
    const ctx = out.getContext("2d");
    if (!ctx) {
      reject(new Error("Canvas context unavailable"));
      return;
    }
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, sw, sh);
    ctx.drawImage(sourceCanvas, sx, sy, sw, sh, 0, 0, sw, sh);
    out.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error("Could not encode cropped PNG"));
      },
      "image/png",
      0.95
    );
  });
}

/**
 * Extracts embedded raster images from a PDF page via PDF.js operator list.
 */
export async function extractEmbeddedImagesFromPdfPage(
  page: pdfjsLib.PDFPageProxy
): Promise<{ blob: Blob; width: number; height: number }[]> {
  const opList = await page.getOperatorList();
  const seenNames = new Set<string>();
  const results: { blob: Blob; width: number; height: number }[] = [];

  for (let i = 0; i < opList.fnArray.length; i++) {
    const fn = opList.fnArray[i];
    if (
      fn !== pdfjsLib.OPS.paintImageXObject &&
      fn !== pdfjsLib.OPS.paintImageXObjectRepeat &&
      fn !== pdfjsLib.OPS.paintInlineImageXObject
    ) {
      continue;
    }
    const arg = opList.argsArray[i]?.[0];
    if (!arg) continue;

    let imgObj:
      | {
          width?: number;
          height?: number;
          data?: Uint8ClampedArray | Uint8Array;
          bitmap?: ImageBitmap;
          kind?: number;
        }
      | null = null;

    if (typeof arg === "string") {
      if (seenNames.has(arg)) continue;
      seenNames.add(arg);
      try {
        imgObj = await new Promise((resolve) => {
          const objects = arg.startsWith("g_") ? page.commonObjs : page.objs;
          const finish = (obj: unknown) => {
            clearTimeout(timer);
            resolve((obj as typeof imgObj) || null);
          };
          const timer = setTimeout(() => finish(null), 5000);
          objects.get(arg, finish, () => finish(null));
        });
      } catch {
        imgObj = null;
      }
    } else if (typeof arg === "object") {
      imgObj = arg as typeof imgObj;
    }

    if (!imgObj || !imgObj.width || !imgObj.height) continue;
    // Skip tiny 1px spacer/mask images
    if (imgObj.width < 24 || imgObj.height < 24) continue;

    const canvas = document.createElement("canvas");
    canvas.width = imgObj.width;
    canvas.height = imgObj.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) continue;

    if (imgObj.bitmap) {
      ctx.drawImage(imgObj.bitmap, 0, 0);
    } else if (imgObj.data) {
      const w = imgObj.width;
      const h = imgObj.height;
      const raw = imgObj.data;
      const rgba = new Uint8ClampedArray(w * h * 4);
      if (imgObj.kind === pdfjsLib.ImageKind.GRAYSCALE_1BPP) {
        const rowBytes = Math.ceil(w / 8);
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const gray = raw[y * rowBytes + (x >> 3)] & (128 >> (x % 8)) ? 255 : 0;
            const offset = (y * w + x) * 4;
            rgba.fill(gray, offset, offset + 3);
            rgba[offset + 3] = 255;
          }
        }
      } else if (raw.length === w * h * 4) {
        rgba.set(raw);
      } else if (raw.length === w * h * 3) {
        for (let p = 0, q = 0; p < raw.length; p += 3, q += 4) {
          rgba[q] = raw[p];
          rgba[q + 1] = raw[p + 1];
          rgba[q + 2] = raw[p + 2];
          rgba[q + 3] = 255;
        }
      } else if (raw.length === w * h) {
        for (let p = 0, q = 0; p < raw.length; p++, q += 4) {
          rgba[q] = raw[p];
          rgba[q + 1] = raw[p];
          rgba[q + 2] = raw[p];
          rgba[q + 3] = 255;
        }
      } else {
        continue;
      }
      ctx.putImageData(new ImageData(rgba, w, h), 0, 0);
    } else {
      continue;
    }

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), "image/png", 0.95)
    );
    if (blob) {
      results.push({ blob, width: canvas.width, height: canvas.height });
    }
    if (results.length >= 8) break;
  }

  return results;
}

const pdfPageTextCache = new Map<string, Map<number, Promise<string>>>();

async function extractPdfPageTexts(src: string, view?: PdfPageRange) {
  const { doc, destroy } = await openPdfDocument(src);
  try {
    const cached = pdfPageTextCache.get(src) ?? new Map<number, Promise<string>>();
    pdfPageTextCache.set(src, cached);
    const pages = new Map<number, string>();
    const start = Math.max(1, view?.start ?? 1);
    const end = Math.min(doc.numPages, view?.end ?? doc.numPages);
    for (let page = start; page <= end; page++) {
      let text = cached.get(page);
      if (!text) {
        text = doc.getPage(page).then((proxy) => proxy.getTextContent()).then((content) =>
          content.items.map((item) => ("str" in item ? item.str : "")).join(" ").replace(/\s+/g, " ").trim()
        );
        cached.set(page, text);
      }
      try {
        pages.set(page, await text);
      } catch {
        cached.delete(page);
      }
    }
    return pages;
  } finally {
    await destroy();
  }
}

export interface PdfSearchMatch {
  id: string;
  pdfId: string;
  pdfTitle: string;
  fileName: string;
  page: number;
  excerpt: string;
  isHighlight?: boolean;
  highlightId?: string;
  matchOffset?: number;
  matchLength?: number;
}

export function pdfMatchReference(match: PdfSearchMatch): PassageReference {
  return { kind: "pdf", cardId: match.pdfId, type: match.highlightId ? "highlight" : "page",
    anchorId: match.highlightId || `page-${match.page}-${match.matchOffset ?? 0}`, page: match.page,
    quote: match.excerpt, offset: match.matchOffset, length: match.matchLength };
}

function extractContextSnippet(text: string, matchStart: number, queryLen: number): string {
  // Try to expand to natural sentence boundaries around the match
  const beforeStart = Math.max(0, matchStart - 110);
  const afterEnd = Math.min(text.length, matchStart + queryLen + 130);
  let slice = text.slice(beforeStart, afterEnd).trim();
  if (beforeStart > 0) {
    const firstSpace = slice.indexOf(" ");
    if (firstSpace > 0 && firstSpace < 24) slice = slice.slice(firstSpace + 1);
    slice = `…${slice}`;
  }
  if (afterEnd < text.length) {
    const lastSpace = slice.lastIndexOf(" ");
    if (lastSpace > slice.length - 24 && lastSpace > 20) {
      slice = slice.slice(0, lastSpace);
    }
    slice = `${slice}…`;
  }
  return slice;
}

/**
 * Search across all pages (and highlights) of the selected PDF nodes on the canvas.
 */
export async function searchAcrossCanvasPdfs(
  pdfs: PdfNodeModel[],
  selectedPdfIds: Set<string>,
  rawQuery: string,
  maxResults = 40
): Promise<PdfSearchMatch[]> {
  const query = rawQuery.trim();
  if (query.length < 2) return [];
  const qLower = query.toLowerCase();

  const activePdfs = pdfs.filter((p) => p.src && selectedPdfIds.has(p.id));
  const matches: PdfSearchMatch[] = [];

  for (const pdf of activePdfs) {
    if (matches.length >= maxResults) break;

    // 1. Check saved highlights first (high-signal passages)
    const seenKeys = new Set<string>();
    const bounds = getPdfBounds(pdf);
    for (const hl of pdf.highlights || []) {
      if (pdf.pageRange && (hl.page < bounds.start || hl.page > bounds.end)) continue;
      if (hl.text.toLowerCase().includes(qLower)) {
        const key = `${hl.page}:${hl.text.slice(0, 48).toLowerCase()}`;
        if (!seenKeys.has(key)) {
          seenKeys.add(key);
          matches.push({
            id: `pdfhl-${pdf.id}-${hl.id}`,
            pdfId: pdf.id,
            pdfTitle: pdf.title || pdf.fileName || "PDF",
            fileName: pdf.fileName,
            page: hl.page,
            excerpt: hl.text,
            isHighlight: true,
            highlightId: hl.id,
          });
        }
      }
    }

    // 2. Search across every page of the PDF document
    let pageTexts = new Map<number, string>();
    try {
      pageTexts = await extractPdfPageTexts(pdf.src, pdf.pageRange && !pdf.showFullDocument ? bounds : undefined);
    } catch {
      if (pdf.extractedText && bounds.start === 1) pageTexts.set(1, pdf.extractedText);
    }

    for (const [pageNum, text] of pageTexts) {
      if (matches.length >= maxResults) break;
      if (!text) continue;

      const lower = text.toLowerCase();
      let searchFrom = 0;
      let pageMatchCount = 0;
      while (searchFrom < lower.length && pageMatchCount < 3 && matches.length < maxResults) {
        const pos = lower.indexOf(qLower, searchFrom);
        if (pos === -1) break;
        const excerpt = extractContextSnippet(text, pos, qLower.length);
        const dedupKey = `${pageNum}:${excerpt.slice(0, 48).toLowerCase()}`;
        if (!seenKeys.has(dedupKey)) {
          seenKeys.add(dedupKey);
          matches.push({
            id: `pdfm-${pdf.id}-p${pageNum}-${pos}`,
            pdfId: pdf.id,
            pdfTitle: pdf.title || pdf.fileName || "PDF",
            fileName: pdf.fileName,
            page: pageNum,
            excerpt,
            matchOffset: pos,
            matchLength: qLower.length,
          });
          pageMatchCount++;
        }
        // Jump ahead past this snippet so we don't produce overlapping duplicates
        searchFrom = pos + Math.max(qLower.length, 90);
      }
    }
  }

  return matches;
}
