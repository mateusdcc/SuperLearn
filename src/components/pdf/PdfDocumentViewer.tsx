import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist";
import {
  ChevronLeft,
  ChevronRight,
  Crop,
  FileUp,
  Highlighter,
  Image as ImageIcon,
  Images,
  Loader2,
  Maximize2,
  Quote,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { toast } from "sonner";
import type {
  HighlightColor,
  PdfHighlight,
  PdfHighlightRect,
  PdfNodeModel,
} from "@/types/investigation";
import {
  cropCanvasRegionToPngBlob,
  extractEmbeddedImagesFromPdfPage,
  extractPdfFilesFromDataTransfer,
  ingestPdfFileToVault,
  openPdfDocument,
  pdfjsLib,
} from "@/lib/pdfAssets";
import { ingestImageBlobToVault } from "@/lib/imageAssets";
import { cn } from "@/lib/utils";

const HIGHLIGHT_SWATCHES: {
  color: HighlightColor;
  label: string;
  bg: string;
  overlay: string;
}[] = [
  {
    color: "yellow",
    label: "Yellow",
    bg: "bg-amber-300 border-amber-400",
    overlay: "bg-amber-300/45",
  },
  {
    color: "green",
    label: "Green",
    bg: "bg-emerald-300 border-emerald-400",
    overlay: "bg-emerald-300/45",
  },
  {
    color: "blue",
    label: "Blue",
    bg: "bg-sky-300 border-sky-400",
    overlay: "bg-sky-300/45",
  },
  {
    color: "rose",
    label: "Rose",
    bg: "bg-rose-300 border-rose-400",
    overlay: "bg-rose-300/45",
  },
];

const OVERLAY_BY_COLOR: Record<HighlightColor, string> = {
  yellow: "bg-amber-300/45 hover:bg-amber-300/65",
  green: "bg-emerald-300/45 hover:bg-emerald-300/65",
  blue: "bg-sky-300/45 hover:bg-sky-300/65",
  rose: "bg-rose-300/45 hover:bg-rose-300/65",
};

interface TextSpanItem {
  id: string;
  str: string;
  left: number;
  top: number;
  fontSize: number;
  width: number;
  angle: number;
}

interface PendingSelection {
  text: string;
  rects: PdfHighlightRect[];
}

export interface PdfDocumentViewerProps {
  pdf: PdfNodeModel;
  vaultPath: string | null;
  compact?: boolean;
  onUpdatePdf: (
    pdfId: string,
    patch: Partial<
      Pick<
        PdfNodeModel,
        | "title"
        | "src"
        | "fileName"
        | "pageCount"
        | "currentPage"
        | "zoom"
        | "extractedText"
      >
    >
  ) => void;
  onAddHighlight: (
    pdfId: string,
    hl: Omit<PdfHighlight, "id" | "createdAt">
  ) => void;
  onRemoveHighlight: (pdfId: string, highlightId: string) => void;
  onExtractQuote: (pdfId: string, page: number, text: string) => void;
  onExtractImage: (
    pdfId: string,
    page: number,
    title: string,
    src: string,
    dims?: { naturalWidth?: number; naturalHeight?: number }
  ) => void;
  onOpenInspector?: (pdfId: string) => void;
}

export function PdfDocumentViewer({
  pdf,
  vaultPath,
  compact = false,
  onUpdatePdf,
  onAddHighlight,
  onRemoveHighlight,
  onExtractQuote,
  onExtractImage,
  onOpenInspector,
}: PdfDocumentViewerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const pageWrapperRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [loadingDoc, setLoadingDoc] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [renderingPage, setRenderingPage] = useState(false);
  const [containerWidth, setContainerWidth] = useState(compact ? 420 : 560);
  const [pageSize, setPageSize] = useState<{ width: number; height: number }>({
    width: 400,
    height: 520,
  });
  const [textSpans, setTextSpans] = useState<TextSpanItem[]>([]);
  const [pendingSel, setPendingSel] = useState<PendingSelection | null>(null);
  const [activeHighlightId, setActiveHighlightId] = useState<string | null>(null);

  // Interactive crop-to-image state
  const [cropMode, setCropMode] = useState(false);
  const [cropStart, setCropStart] = useState<{ x: number; y: number } | null>(null);
  const [cropRect, setCropRect] = useState<{ x: number; y: number; w: number; h: number } | null>(
    null
  );
  const [extractingImg, setExtractingImg] = useState(false);
  const [dragOver, setDragOver] = useState(false);

  // Right-click PDF Page context menu
  const [pageMenu, setPageMenu] = useState<{
    x: number;
    y: number;
    selection: PendingSelection | null;
  } | null>(null);

  const currentPageObjRef = useRef<PDFPageProxy | null>(null);
  const pageNum = Math.max(1, Math.min(pdf.pageCount || 1, pdf.currentPage || 1));
  const zoom = Math.max(0.6, Math.min(2.2, pdf.zoom || 1));

  // Track container width so PDF page scales responsively inside card or inspector
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width;
      if (w && w > 120) {
        setContainerWidth(Math.floor(w - 20));
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Load PDF document whenever pdf.src changes
  useEffect(() => {
    if (!pdf.src) {
      setDoc(null);
      setLoadError(null);
      return;
    }
    let cancelled = false;
    let destroyLoadedDoc: (() => Promise<void>) | null = null;
    setLoadingDoc(true);
    setLoadError(null);

    openPdfDocument(pdf.src)
      .then(({ doc: d, destroy }) => {
        if (cancelled) {
          void destroy();
          return;
        }
        destroyLoadedDoc = destroy;
        setDoc(d);
        if (d.numPages && d.numPages !== pdf.pageCount) {
          onUpdatePdf(pdf.id, { pageCount: d.numPages });
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setLoadError((err as Error).message || "Could not open PDF");
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingDoc(false);
      });

    return () => {
      cancelled = true;
      if (destroyLoadedDoc) {
        void destroyLoadedDoc();
      }
    };
  }, [pdf.src, pdf.id, pdf.pageCount, onUpdatePdf]);

  // Render active page + text layer onto canvas
  useEffect(() => {
    if (!doc || !canvasRef.current) return;
    let cancelled = false;
    let renderTask: ReturnType<PDFPageProxy["render"]> | null = null;

    setRenderingPage(true);
    setPendingSel(null);
    setActiveHighlightId(null);

    const safePage = Math.max(1, Math.min(doc.numPages, pageNum));
    doc
      .getPage(safePage)
      .then(async (page) => {
        if (cancelled || !canvasRef.current) return;
        currentPageObjRef.current = page;

        const baseViewport = page.getViewport({ scale: 1 });
        const fitScale = Math.max(0.45, Math.min(2.4, containerWidth / baseViewport.width));
        const cssScale = fitScale * zoom;
        const cssViewport = page.getViewport({ scale: cssScale });
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const renderViewport = page.getViewport({ scale: cssScale * dpr });

        const canvas = canvasRef.current;
        canvas.width = Math.max(1, Math.floor(renderViewport.width));
        canvas.height = Math.max(1, Math.floor(renderViewport.height));
        setPageSize({
          width: Math.max(1, Math.floor(cssViewport.width)),
          height: Math.max(1, Math.floor(cssViewport.height)),
        });

        const ctx = canvas.getContext("2d");
        if (!ctx) return;

        renderTask = page.render({
          canvasContext: ctx,
          viewport: renderViewport,
          canvas,
        });
        await renderTask.promise;
        if (cancelled) return;

        // Build selectable text overlay spans aligned directly to the PDF page
        try {
          const textContent = await page.getTextContent();
          if (cancelled) return;
          const spans: TextSpanItem[] = [];
          textContent.items.forEach((item, idx) => {
            if (!("str" in item) || !item.str) return;
            const tx = pdfjsLib.Util.transform(
              cssViewport.transform,
              item.transform
            );
            const fontSize = Math.max(6, Math.hypot(tx[2], tx[3]));
            const angle = Math.atan2(tx[1], tx[0]);
            const width = Math.max(2, (item.width || 0) * cssScale);
            spans.push({
              id: `t-${safePage}-${idx}`,
              str: item.str,
              left: tx[4],
              top: tx[5] - fontSize * 0.88,
              fontSize,
              width,
              angle,
            });
          });
          setTextSpans(spans);
        } catch {
          setTextSpans([]);
        }
      })
      .catch(() => {
        // ignore cancelled renders
      })
      .finally(() => {
        if (!cancelled) setRenderingPage(false);
      });

    return () => {
      cancelled = true;
      if (renderTask) {
        try {
          renderTask.cancel();
        } catch {
          // ignore
        }
      }
    };
  }, [doc, pageNum, containerWidth, zoom]);

  // Cancel crop mode on Escape
  useEffect(() => {
    if (!cropMode) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setCropMode(false);
        setCropStart(null);
        setCropRect(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [cropMode]);

  const handleUploadFile = useCallback(
    async (file: File) => {
      const toastId = toast.loading(`Loading PDF "${file.name}"...`);
      try {
        const saved = await ingestPdfFileToVault(file, vaultPath);
        onUpdatePdf(pdf.id, {
          title: saved.title,
          src: saved.src,
          fileName: saved.fileName,
          pageCount: saved.pageCount,
          currentPage: 1,
          extractedText: saved.extractedText,
        });
        toast.success(`Loaded "${saved.title}" (${saved.pageCount} pages)`, {
          id: toastId,
        });
      } catch (err) {
        toast.error((err as Error).message || "Could not load PDF", {
          id: toastId,
        });
      }
    },
    [onUpdatePdf, pdf.id, vaultPath]
  );

  // Capture current browser selection inside this PDF page wrapper
  const captureSelectionOnPage = useCallback((): PendingSelection | null => {
    const wrapper = pageWrapperRef.current;
    const sel = window.getSelection();
    if (!wrapper || !sel || sel.isCollapsed || sel.rangeCount === 0) return null;
    const text = sel.toString().replace(/\s+/g, " ").trim();
    if (text.length < 2) return null;
    const range = sel.getRangeAt(0);
    if (
      !wrapper.contains(range.startContainer) &&
      !wrapper.contains(range.endContainer)
    ) {
      return null;
    }

    const wRect = wrapper.getBoundingClientRect();
    if (wRect.width <= 0 || wRect.height <= 0) return null;

    const rects: PdfHighlightRect[] = [];
    for (const r of Array.from(range.getClientRects())) {
      if (r.width < 2 || r.height < 2) continue;
      const x = Math.max(0, Math.min(1, (r.left - wRect.left) / wRect.width));
      const y = Math.max(0, Math.min(1, (r.top - wRect.top) / wRect.height));
      const w = Math.max(0.005, Math.min(1 - x, r.width / wRect.width));
      const h = Math.max(0.005, Math.min(1 - y, r.height / wRect.height));
      rects.push({ x, y, w, h });
    }
    if (rects.length === 0) return null;
    return { text, rects };
  }, []);

  const handleTextMouseUp = () => {
    if (cropMode) return;
    const captured = captureSelectionOnPage();
    setPendingSel(captured);
  };

  const commitHighlight = (color: HighlightColor, explicit?: PendingSelection | null) => {
    const target = explicit || pendingSel || captureSelectionOnPage();
    if (!target) {
      toast.info("Select text inside the PDF page to highlight");
      return;
    }
    onAddHighlight(pdf.id, {
      page: pageNum,
      text: target.text,
      color,
      rects: target.rects,
    });
    window.getSelection()?.removeAllRanges();
    setPendingSel(null);
    toast.success("Highlighted PDF passage");
  };

  const handleCropRegionExtract = useCallback(
    async (rect?: { x: number; y: number; w: number; h: number }, labelSuffix?: string) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      setExtractingImg(true);
      try {
        const blob = await cropCanvasRegionToPngBlob(canvas, rect);
        const fileName = `${pdf.title.replace(/[^a-z0-9-_]+/gi, "-")}-p${pageNum}.png`;
        const saved = await ingestImageBlobToVault(blob, vaultPath, fileName);
        onExtractImage(
          pdf.id,
          pageNum,
          `${pdf.title} · ${labelSuffix || `Fig p.${pageNum}`}`,
          saved.src,
          {
            naturalWidth: saved.naturalWidth,
            naturalHeight: saved.naturalHeight,
          }
        );
        toast.success(`Extracted image from page ${pageNum} to canvas`);
      } catch (err) {
        toast.error((err as Error).message || "Could not extract image");
      } finally {
        setExtractingImg(false);
        setCropMode(false);
        setCropStart(null);
        setCropRect(null);
      }
    },
    [onExtractImage, pageNum, pdf.id, pdf.title, vaultPath]
  );

  const handleExtractEmbeddedImages = useCallback(async () => {
    const page = currentPageObjRef.current;
    if (!page) return;
    setExtractingImg(true);
    try {
      const blobs = await extractEmbeddedImagesFromPdfPage(page);
      if (blobs.length === 0) {
        toast.info(
          "No raster images embedded on this page — use 'Crop figure from page' or 'Capture full page' instead."
        );
        return;
      }
      let count = 0;
      for (const blob of blobs) {
        count++;
        const fileName = `${pdf.title.replace(/[^a-z0-9-_]+/gi, "-")}-p${pageNum}-img${count}.png`;
        const saved = await ingestImageBlobToVault(blob, vaultPath, fileName);
        onExtractImage(
          pdf.id,
          pageNum,
          `${pdf.title} · Image ${count} (p.${pageNum})`,
          saved.src,
          {
            naturalWidth: saved.naturalWidth,
            naturalHeight: saved.naturalHeight,
          }
        );
      }
      toast.success(
        `Extracted ${count} embedded image${count === 1 ? "" : "s"} from page ${pageNum}`
      );
    } catch {
      toast.error("Could not extract embedded images from this page");
    } finally {
      setExtractingImg(false);
    }
  }, [onExtractImage, pageNum, pdf.id, pdf.title, vaultPath]);

  // Crop marquee pointer handlers
  const getNormalizedPointer = (e: React.MouseEvent) => {
    const wRect = pageWrapperRef.current?.getBoundingClientRect();
    if (!wRect || wRect.width <= 0 || wRect.height <= 0) return null;
    return {
      x: Math.max(0, Math.min(1, (e.clientX - wRect.left) / wRect.width)),
      y: Math.max(0, Math.min(1, (e.clientY - wRect.top) / wRect.height)),
    };
  };

  const handleCropMouseDown = (e: React.MouseEvent) => {
    if (!cropMode || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const pt = getNormalizedPointer(e);
    if (!pt) return;
    setCropStart(pt);
    setCropRect({ x: pt.x, y: pt.y, w: 0, h: 0 });
  };

  const handleCropMouseMove = (e: React.MouseEvent) => {
    if (!cropMode || !cropStart) return;
    e.preventDefault();
    const pt = getNormalizedPointer(e);
    if (!pt) return;
    setCropRect({
      x: Math.min(cropStart.x, pt.x),
      y: Math.min(cropStart.y, pt.y),
      w: Math.abs(pt.x - cropStart.x),
      h: Math.abs(pt.y - cropStart.y),
    });
  };

  const handleCropMouseUp = () => {
    if (!cropMode || !cropStart || !cropRect) return;
    setCropStart(null);
    if (cropRect.w >= 0.03 && cropRect.h >= 0.03) {
      void handleCropRegionExtract(cropRect, `Crop p.${pageNum}`);
    } else {
      setCropRect(null);
    }
  };

  const pageHighlights = (pdf.highlights || []).filter(
    (h) => h.page === pageNum
  );

  return (
    <div
      className={cn(
        "nodrag nowheel relative flex min-h-0 flex-1 flex-col overflow-hidden bg-zinc-100/70",
        dragOver && "ring-2 ring-inset ring-rose-500 bg-rose-50/40"
      )}
      onDragOver={(e) => {
        if (
          e.dataTransfer?.types?.includes("Files") ||
          extractPdfFilesFromDataTransfer(e.dataTransfer).length > 0
        ) {
          e.preventDefault();
          e.stopPropagation();
          setDragOver(true);
        }
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        const pdfFiles = extractPdfFilesFromDataTransfer(e.dataTransfer);
        setDragOver(false);
        if (pdfFiles.length > 0) {
          e.preventDefault();
          e.stopPropagation();
          void handleUploadFile(pdfFiles[0]);
        }
      }}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="application/pdf,.pdf"
        aria-label={`Upload PDF for ${pdf.title}`}
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleUploadFile(f);
          e.target.value = "";
        }}
      />

      {/* Empty Drop/Upload State */}
      {!pdf.src ? (
        <div
          data-testid="pdf-upload-dropzone"
          className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center"
        >
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-rose-200 bg-rose-50 text-rose-600 shadow-2xs">
            <FileUp className="h-5 w-5" />
          </div>
          <div className="space-y-1">
            <p className="text-xs font-semibold text-zinc-900">
              Drop a PDF here or upload
            </p>
            <p className="max-w-[230px] text-[11px] leading-relaxed text-zinc-500">
              Read pages, highlight passages, and right-click to extract figures
              or images straight onto your canvas.
            </p>
          </div>
          <button
            type="button"
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              fileInputRef.current?.click();
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white shadow-xs transition-colors hover:bg-zinc-800"
          >
            <FileUp className="h-3.5 w-3.5" />
            Upload PDF
          </button>
        </div>
      ) : (
        <>
          {/* Compact PDF Controls Toolbar */}
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-1.5 border-b border-zinc-200/80 bg-white/95 px-2.5 py-1.5 text-[11px]">
            {/* Page Navigation */}
            <div className="flex items-center gap-1">
              <button
                type="button"
                title="Previous page"
                aria-label="Previous PDF page"
                disabled={pageNum <= 1}
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  onUpdatePdf(pdf.id, { currentPage: Math.max(1, pageNum - 1) });
                }}
                className="rounded p-1 text-zinc-600 hover:bg-zinc-100 disabled:opacity-35"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <span className="font-mono text-[10.5px] font-medium text-zinc-700">
                {pageNum} / {pdf.pageCount || "?"}
              </span>
              <button
                type="button"
                title="Next page"
                aria-label="Next PDF page"
                disabled={pageNum >= (pdf.pageCount || 1)}
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  onUpdatePdf(pdf.id, {
                    currentPage: Math.min(pdf.pageCount || 1, pageNum + 1),
                  });
                }}
                className="rounded p-1 text-zinc-600 hover:bg-zinc-100 disabled:opacity-35"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>

            {/* Zoom + Crop Extract + Upload */}
            <div className="flex items-center gap-1">
              <button
                type="button"
                title="Zoom out"
                aria-label="Zoom out PDF"
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  onUpdatePdf(pdf.id, {
                    zoom: Math.max(0.6, Number((zoom - 0.15).toFixed(2))),
                  });
                }}
                className="rounded p-1 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900"
              >
                <ZoomOut className="h-3 w-3" />
              </button>
              <span className="w-8 text-center font-mono text-[10px] text-zinc-500">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                title="Zoom in"
                aria-label="Zoom in PDF"
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  onUpdatePdf(pdf.id, {
                    zoom: Math.min(2.2, Number((zoom + 0.15).toFixed(2))),
                  });
                }}
                className="rounded p-1 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900"
              >
                <ZoomIn className="h-3 w-3" />
              </button>

              <div className="mx-0.5 h-3.5 w-px bg-zinc-200" />

              <button
                type="button"
                title="Crop region to Image card"
                aria-label="Crop image from PDF"
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  setCropMode((v) => !v);
                  setCropStart(null);
                  setCropRect(null);
                }}
                className={cn(
                  "inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10.5px] font-medium transition-colors",
                  cropMode
                    ? "bg-rose-600 text-white"
                    : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
                )}
              >
                <Crop className="h-3 w-3" />
                {cropMode ? "Cropping…" : "Extract img"}
              </button>
            </div>
          </div>

          {/* Floating Selection Highlight Bar */}
          {pendingSel && !cropMode && (
            <div
              data-testid="pdf-selection-toolbar"
              className="flex shrink-0 items-center justify-between gap-2 border-b border-amber-200 bg-amber-50/90 px-2.5 py-1.5 text-[11px]"
            >
              <div className="flex items-center gap-1.5">
                <Highlighter className="h-3.5 w-3.5 text-amber-700" />
                <span className="font-medium text-amber-950">Highlight:</span>
                {HIGHLIGHT_SWATCHES.map((sw) => (
                  <button
                    key={sw.color}
                    type="button"
                    aria-label={`Highlight PDF ${sw.label}`}
                    title={`Highlight ${sw.label}`}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => commitHighlight(sw.color)}
                    className={cn(
                      "h-4 w-4 rounded-full border transition-transform hover:scale-115",
                      sw.bg
                    )}
                  />
                ))}
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    onExtractQuote(pdf.id, pageNum, pendingSel.text);
                    window.getSelection()?.removeAllRanges();
                    setPendingSel(null);
                  }}
                  className="inline-flex items-center gap-1 rounded bg-zinc-900 px-2 py-0.5 text-[10.5px] font-medium text-white hover:bg-zinc-800"
                >
                  <Quote className="h-2.5 w-2.5" />
                  To Note
                </button>
                <button
                  type="button"
                  onClick={() => setPendingSel(null)}
                  className="rounded p-0.5 text-zinc-500 hover:bg-black/5"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            </div>
          )}

          {/* Active Crop Mode Banner */}
          {cropMode && (
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-rose-200 bg-rose-50 px-2.5 py-1 text-[10.5px] text-rose-900">
              <span>
                Drag over any figure or diagram on page {pageNum} to extract as
                an Image card.
              </span>
              <button
                type="button"
                onClick={() => {
                  setCropMode(false);
                  setCropStart(null);
                  setCropRect(null);
                }}
                className="font-medium underline"
              >
                Cancel
              </button>
            </div>
          )}

          {/* Scrollable PDF Page Viewport */}
          <div
            ref={containerRef}
            className="relative flex min-h-0 flex-1 items-start justify-center overflow-auto p-2.5"
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              const sel = captureSelectionOnPage();
              setPageMenu({
                x: e.clientX,
                y: e.clientY,
                selection: sel,
              });
            }}
          >
            {loadingDoc ? (
              <div className="flex flex-col items-center justify-center gap-2 py-12 text-xs text-zinc-500">
                <Loader2 className="h-5 w-5 animate-spin text-zinc-400" />
                Loading PDF…
              </div>
            ) : loadError ? (
              <div className="flex flex-col items-center justify-center gap-2 py-12 text-center">
                <p className="text-xs font-medium text-rose-600">{loadError}</p>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="rounded-md border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
                >
                  Re-upload PDF
                </button>
              </div>
            ) : (
              <div
                ref={pageWrapperRef}
                data-testid="pdf-page-surface"
                style={{
                  width: pageSize.width,
                  height: pageSize.height,
                }}
                onMouseUp={cropMode ? handleCropMouseUp : handleTextMouseUp}
                onMouseDown={cropMode ? handleCropMouseDown : undefined}
                onMouseMove={cropMode ? handleCropMouseMove : undefined}
                className={cn(
                  "relative shrink-0 overflow-hidden rounded-sm bg-white shadow-sm ring-1 ring-zinc-300/80",
                  cropMode && "cursor-crosshair select-none"
                )}
              >
                {/* Rendered PDF Canvas */}
                <canvas
                  ref={canvasRef}
                  style={{ width: pageSize.width, height: pageSize.height }}
                  className="block"
                />

                {/* Persistent Highlight Rectangles Overlay */}
                <div className="pointer-events-none absolute inset-0 z-10">
                  {pageHighlights.map((hl) => (
                    <React.Fragment key={hl.id}>
                      {hl.rects.map((r, rIdx) => (
                        <div
                          key={`${hl.id}-${rIdx}`}
                          data-pdf-highlight={hl.id}
                          title={`Highlight: ${hl.text.slice(0, 80)}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            setActiveHighlightId((prev) =>
                              prev === hl.id ? null : hl.id
                            );
                          }}
                          style={{
                            left: `${r.x * 100}%`,
                            top: `${r.y * 100}%`,
                            width: `${r.w * 100}%`,
                            height: `${r.h * 100}%`,
                          }}
                          className={cn(
                            "pointer-events-auto absolute cursor-pointer rounded-[2px] mix-blend-multiply transition-colors",
                            OVERLAY_BY_COLOR[hl.color] || OVERLAY_BY_COLOR.yellow,
                            activeHighlightId === hl.id &&
                              "ring-1 ring-zinc-900"
                          )}
                        />
                      ))}
                    </React.Fragment>
                  ))}
                </div>

                {/* Selectable Transparent Text Layer */}
                {!cropMode && (
                  <div
                    data-testid="pdf-text-layer"
                    className="absolute inset-0 z-20 select-text overflow-hidden leading-none"
                  >
                    {textSpans.map((sp) => (
                      <span
                        key={sp.id}
                        style={{
                          position: "absolute",
                          left: sp.left,
                          top: sp.top,
                          fontSize: `${sp.fontSize}px`,
                          width: sp.width,
                          transform: sp.angle ? `rotate(${sp.angle}rad)` : undefined,
                          transformOrigin: "0 0",
                          color: "transparent",
                          whiteSpace: "pre",
                          lineHeight: 1,
                        }}
                      >
                        {sp.str}
                      </span>
                    ))}
                  </div>
                )}

                {/* Rubber-band Crop Selection Box */}
                {cropMode && cropRect && (
                  <div
                    style={{
                      left: `${cropRect.x * 100}%`,
                      top: `${cropRect.y * 100}%`,
                      width: `${cropRect.w * 100}%`,
                      height: `${cropRect.h * 100}%`,
                    }}
                    className="pointer-events-none absolute z-30 border-2 border-dashed border-rose-600 bg-rose-500/15"
                  />
                )}

                {/* Active Highlight Mini Action Pill */}
                {activeHighlightId && (() => {
                  const hl = pageHighlights.find((x) => x.id === activeHighlightId);
                  if (!hl || hl.rects.length === 0) return null;
                  const first = hl.rects[0];
                  return (
                    <div
                      style={{
                        left: `${Math.min(72, Math.max(2, first.x * 100))}%`,
                        top: `${Math.max(2, first.y * 100 - 8)}%`,
                      }}
                      onClick={(e) => e.stopPropagation()}
                      className="absolute z-40 flex items-center gap-1 rounded-lg border border-zinc-200 bg-white px-2 py-1 text-[10.5px] shadow-md"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          onExtractQuote(pdf.id, hl.page, hl.text);
                          setActiveHighlightId(null);
                        }}
                        className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-medium text-zinc-700 hover:bg-zinc-100"
                      >
                        <Quote className="h-3 w-3 text-emerald-600" />
                        To Note
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onRemoveHighlight(pdf.id, hl.id);
                          setActiveHighlightId(null);
                        }}
                        className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-medium text-rose-600 hover:bg-rose-50"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  );
                })()}

                {(renderingPage || extractingImg) && (
                  <div className="pointer-events-none absolute right-2 top-2 z-40 rounded-md bg-white/90 px-2 py-1 text-[10px] font-medium text-zinc-600 shadow-xs">
                    {extractingImg ? "Extracting image…" : "Rendering…"}
                  </div>
                )}
              </div>
            )}
          </div>
        </>
      )}

      {/* Right-Click PDF Page Context Menu (Portal so zero transform offset) */}
      {pageMenu && (
        <PdfPageContextMenu
          x={pageMenu.x}
          y={pageMenu.y}
          pageNum={pageNum}
          selection={pageMenu.selection}
          hasOpenInspector={Boolean(onOpenInspector)}
          onClose={() => setPageMenu(null)}
          onHighlight={(color) => {
            commitHighlight(color, pageMenu.selection);
            setPageMenu(null);
          }}
          onExtractQuote={() => {
            if (pageMenu.selection) {
              onExtractQuote(pdf.id, pageNum, pageMenu.selection.text);
              window.getSelection()?.removeAllRanges();
              setPendingSel(null);
            }
            setPageMenu(null);
          }}
          onStartCropImage={() => {
            setPageMenu(null);
            setCropMode(true);
            setCropStart(null);
            setCropRect(null);
            toast.info(`Drag a box on page ${pageNum} to extract as an Image card`);
          }}
          onExtractEmbeddedImages={() => {
            setPageMenu(null);
            void handleExtractEmbeddedImages();
          }}
          onCaptureFullPage={() => {
            setPageMenu(null);
            void handleCropRegionExtract(undefined, `Page ${pageNum}`);
          }}
          onReplacePdf={() => {
            setPageMenu(null);
            fileInputRef.current?.click();
          }}
          onOpenInspector={() => {
            setPageMenu(null);
            onOpenInspector?.(pdf.id);
          }}
        />
      )}
    </div>
  );
}

function PdfPageContextMenu({
  x,
  y,
  pageNum,
  selection,
  hasOpenInspector,
  onClose,
  onHighlight,
  onExtractQuote,
  onStartCropImage,
  onExtractEmbeddedImages,
  onCaptureFullPage,
  onReplacePdf,
  onOpenInspector,
}: {
  x: number;
  y: number;
  pageNum: number;
  selection: PendingSelection | null;
  hasOpenInspector: boolean;
  onClose: () => void;
  onHighlight: (color: HighlightColor) => void;
  onExtractQuote: () => void;
  onStartCropImage: () => void;
  onExtractEmbeddedImages: () => void;
  onCaptureFullPage: () => void;
  onReplacePdf: () => void;
  onOpenInspector: () => void;
}) {
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y });

  useLayoutEffect(() => {
    const el = menuRef.current;
    const w = el?.offsetWidth || 240;
    const h = el?.offsetHeight || 260;
    const pad = 10;
    setPos({
      left: Math.max(pad, Math.min(x, window.innerWidth - w - pad)),
      top: Math.max(pad, Math.min(y, window.innerHeight - h - pad)),
    });
  }, [x, y]);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("mousedown", onDown, true);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      aria-label="PDF page context menu"
      style={{ left: pos.left, top: pos.top }}
      onContextMenu={(e) => e.preventDefault()}
      className="fixed z-[100] min-w-[238px] rounded-xl border border-zinc-200 bg-white/98 p-1.5 text-zinc-800 shadow-xl backdrop-blur-md"
    >
      {selection && (
        <>
          <div className="flex items-center justify-between px-2 py-1.5">
            <span className="flex items-center gap-1.5 text-[11px] font-medium text-zinc-600">
              <Highlighter className="h-3.5 w-3.5 text-amber-500" />
              Highlight selection
            </span>
            <div className="flex items-center gap-1.5">
              {HIGHLIGHT_SWATCHES.map((sw) => (
                <button
                  key={sw.color}
                  type="button"
                  title={`Highlight ${sw.label}`}
                  aria-label={`Context highlight ${sw.label}`}
                  onClick={() => onHighlight(sw.color)}
                  className={cn(
                    "h-4 w-4 rounded-full border transition-transform hover:scale-115",
                    sw.bg
                  )}
                />
              ))}
            </div>
          </div>
          <PdfMenuItem
            icon={<Quote className="h-3.5 w-3.5 text-emerald-600" />}
            label="Extract quote to linked note"
            onClick={onExtractQuote}
          />
          <div className="my-1 h-px bg-zinc-100" />
        </>
      )}

      <PdfMenuItem
        icon={<Crop className="h-3.5 w-3.5 text-rose-600" />}
        label={`Crop figure from page ${pageNum} to image`}
        onClick={onStartCropImage}
      />
      <PdfMenuItem
        icon={<Images className="h-3.5 w-3.5 text-sky-600" />}
        label={`Extract embedded images (page ${pageNum})`}
        onClick={onExtractEmbeddedImages}
      />
      <PdfMenuItem
        icon={<ImageIcon className="h-3.5 w-3.5 text-zinc-600" />}
        label={`Capture full page ${pageNum} as image`}
        onClick={onCaptureFullPage}
      />

      <div className="my-1 h-px bg-zinc-100" />

      {hasOpenInspector && (
        <PdfMenuItem
          icon={<Maximize2 className="h-3.5 w-3.5 text-zinc-500" />}
          label="Open in full PDF reader"
          onClick={onOpenInspector}
        />
      )}
      <PdfMenuItem
        icon={<FileUp className="h-3.5 w-3.5 text-zinc-500" />}
        label="Upload / replace PDF…"
        onClick={onReplacePdf}
      />
    </div>,
    document.body
  );
}

function PdfMenuItem({
  icon,
  label,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-zinc-700 transition-colors hover:bg-zinc-100 hover:text-zinc-950"
    >
      <span className="shrink-0">{icon}</span>
      <span className="truncate">{label}</span>
    </button>
  );
}
