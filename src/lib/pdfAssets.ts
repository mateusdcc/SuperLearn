import * as pdfjsLib from "pdfjs-dist";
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

const IDB_NAME = "superlearn-pdf-blobs";
const IDB_STORE = "pdfs";
const memoryPdfCache = new Map<string, Uint8Array>();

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

async function putPdfInIdb(key: string, bytes: Uint8Array): Promise<void> {
  memoryPdfCache.set(key, bytes);
  const db = await openPdfDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, "readwrite");
      tx.objectStore(IDB_STORE).put(bytes, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function getPdfFromIdb(key: string): Promise<Uint8Array | null> {
  const cached = memoryPdfCache.get(key);
  if (cached) return cached;
  const db = await openPdfDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, "readonly");
      const req = tx.objectStore(IDB_STORE).get(key);
      req.onsuccess = () => {
        const val = req.result;
        if (val instanceof Uint8Array) {
          memoryPdfCache.set(key, val);
          resolve(val);
        } else if (val instanceof ArrayBuffer) {
          const u8 = new Uint8Array(val);
          memoryPdfCache.set(key, u8);
          resolve(u8);
        } else {
          resolve(null);
        }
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
    const bytes = await getPdfFromIdb(key);
    if (!bytes) throw new Error("PDF binary not found in local browser storage");
    return bytes;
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

export async function openPdfDocument(src: string): Promise<OpenedPdfDocument> {
  const rawBytes = await loadPdfBytes(src);
  // Copy buffer because pdf.js may transfer ownership to its worker
  const copy = new Uint8Array(rawBytes.byteLength);
  copy.set(rawBytes);
  const task = pdfjsLib.getDocument({ data: copy });
  const doc = await task.promise;
  return {
    doc,
    destroy: () => task.destroy(),
  };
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
  try {
    const probeCopy = new Uint8Array(bytes.byteLength);
    probeCopy.set(bytes);
    const task = pdfjsLib.getDocument({ data: probeCopy });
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
    await task.destroy();
  } catch {
    // Allow upload even if text extraction fails on a scanned PDF
  }

  let savedSrc: string;
  if (isTauriRuntime() && vaultPath) {
    const dataUrl = await uint8ToBase64DataUrl(bytes);
    savedSrc = await saveVaultImage(vaultPath, fileName, dataUrl);
  } else {
    const key = uid("pdfblob");
    await putPdfInIdb(key, bytes);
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
          const timer = setTimeout(() => resolve(null), 600);
          page.objs.get(arg, (obj: unknown) => {
            clearTimeout(timer);
            resolve((obj as typeof imgObj) || null);
          });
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
      if (raw.length === w * h * 4) {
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

const pdfPageTextCache = new Map<string, string[]>();

/**
 * Extracts and caches normalized plain text for EVERY page of a PDF document.
 * Subsequent queries across multi-hundred-page books run instantaneously from cache.
 */
export async function extractAllPdfPageTexts(src: string): Promise<string[]> {
  if (!src) return [];
  const cached = pdfPageTextCache.get(src);
  if (cached) return cached;

  const { doc, destroy } = await openPdfDocument(src);
  try {
    const pages: string[] = [];
    for (let p = 1; p <= doc.numPages; p++) {
      try {
        const page = await doc.getPage(p);
        const tc = await page.getTextContent();
        const text = tc.items
          .map((it) => ("str" in it ? it.str : ""))
          .join(" ")
          .replace(/\s+/g, " ")
          .trim();
        pages.push(text);
      } catch {
        pages.push("");
      }
    }
    pdfPageTextCache.set(src, pages);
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
  pdfs: Array<{
    id: string;
    title: string;
    fileName: string;
    src: string;
    extractedText?: string;
    highlights?: Array<{ id: string; page: number; text: string }>;
  }>,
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
    for (const hl of pdf.highlights || []) {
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
          });
        }
      }
    }

    // 2. Search across every page of the PDF document
    let pageTexts: string[] = [];
    try {
      pageTexts = await extractAllPdfPageTexts(pdf.src);
    } catch {
      if (pdf.extractedText) {
        pageTexts = [pdf.extractedText];
      }
    }

    for (let idx = 0; idx < pageTexts.length; idx++) {
      if (matches.length >= maxResults) break;
      const pageNum = idx + 1;
      const text = pageTexts[idx];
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
