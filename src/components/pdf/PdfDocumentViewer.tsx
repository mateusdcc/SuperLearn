import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist";
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Columns2,
  Crop,
  FileText,
  FileUp,
  Highlighter,
  Image as ImageIcon,
  Images,
  Loader2,
  Maximize2,
  Quote,
  Rows3,
  SlidersHorizontal,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { toast } from "sonner";
import type {
  HighlightColor,
  PdfFitMode,
  PdfHighlight,
  PdfHighlightRect,
  PdfNodeModel,
  PdfPageGap,
  PdfReadingTint,
  PdfScrollMode,
  PdfViewSettings,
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

export const DEFAULT_PDF_VIEW_SETTINGS: PdfViewSettings = {
  scrollMode: "paginated",
  fitMode: "fit-width",
  pageGap: "normal",
  readingTint: "paper",
  showHighlights: true,
  showPageNumbers: true,
  rememberScrollPosition: true,
};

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

const TINT_CANVAS_CLASS: Record<PdfReadingTint, string> = {
  paper: "",
  sepia: "[filter:sepia(0.32)_brightness(0.97)_contrast(0.98)]",
  night: "[filter:invert(0.88)_hue-rotate(180deg)_contrast(0.95)]",
};

const TINT_BG_CLASS: Record<PdfReadingTint, string> = {
  paper: "bg-zinc-100/80",
  sepia: "bg-[#ede4d3]",
  night: "bg-zinc-900",
};

const PAGE_GAP_CLASS: Record<PdfPageGap, string> = {
  compact: "gap-2",
  normal: "gap-4",
  spacious: "gap-7",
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
  page: number;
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
        | "viewSettings"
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
  const fileInputRef = useRef<HTMLInputElement>(null);
  const canvasMapRef = useRef<Map<number, HTMLCanvasElement>>(new Map());
  const pageProxyMapRef = useRef<Map<number, PDFPageProxy>>(new Map());
  const pageElMapRef = useRef<Map<number, HTMLDivElement>>(new Map());
  const scrollSyncTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const programmaticScrollRef = useRef(false);
  const restoredScrollRef = useRef(false);

  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [loadingDoc, setLoadingDoc] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [containerSize, setContainerSize] = useState<{ width: number; height: number }>({
    width: compact ? 420 : 560,
    height: compact ? 440 : 620,
  });
  const [pendingSel, setPendingSel] = useState<PendingSelection | null>(null);
  const [activeHighlightId, setActiveHighlightId] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [pageInputDraft, setPageInputDraft] = useState<string | null>(null);

  // Interactive crop-to-image mode
  const [cropMode, setCropMode] = useState(false);
  const [extractingImg, setExtractingImg] = useState(false);
  const [dragOver, setDragOver] = useState(false);

  // Right-click PDF Page context menu
  const [pageMenu, setPageMenu] = useState<{
    page: number;
    x: number;
    y: number;
    selection: PendingSelection | null;
  } | null>(null);

  const viewSettings: PdfViewSettings = useMemo(
    () => ({
      ...DEFAULT_PDF_VIEW_SETTINGS,
      ...(pdf.viewSettings || {}),
    }),
    [pdf.viewSettings]
  );

  const updateViewSettings = useCallback(
    (patch: Partial<PdfViewSettings>) => {
      onUpdatePdf(pdf.id, {
        viewSettings: {
          ...viewSettings,
          ...patch,
        },
      });
    },
    [onUpdatePdf, pdf.id, viewSettings]
  );

  const totalPages = Math.max(1, doc?.numPages || pdf.pageCount || 1);
  const pageNum = Math.max(1, Math.min(totalPages, pdf.currentPage || 1));
  const zoom = Math.max(0.6, Math.min(2.2, pdf.zoom || 1));

  // Track container dimensions so PDF pages scale responsively for fit-width and fit-page
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect && rect.width > 120) {
        setContainerSize({
          width: Math.floor(rect.width - 20),
          height: Math.max(220, Math.floor(rect.height - 20)),
        });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Load PDF document whenever pdf.src changes
  useEffect(() => {
    restoredScrollRef.current = false;
    if (!pdf.src) {
      setDoc(null);
      setLoadError(null);
      return;
    }
    let cancelled = false;
    let destroyLoadedDoc: (() => Promise<void>) | null = null;
    setLoadingDoc(true);
    setLoadError(null);
    canvasMapRef.current.clear();
    pageProxyMapRef.current.clear();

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

  // Restore saved scroll position in continuous mode on initial mount
  useEffect(() => {
    if (
      !doc ||
      viewSettings.scrollMode !== "continuous" ||
      !viewSettings.rememberScrollPosition ||
      restoredScrollRef.current
    ) {
      return;
    }
    restoredScrollRef.current = true;
    const el = containerRef.current;
    if (!el) return;
    const targetRatio = viewSettings.lastScrollRatio;
    if (typeof targetRatio === "number" && targetRatio > 0.01) {
      requestAnimationFrame(() => {
        const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight);
        if (maxScroll > 0) {
          programmaticScrollRef.current = true;
          el.scrollTop = Math.round(maxScroll * targetRatio);
          setTimeout(() => {
            programmaticScrollRef.current = false;
          }, 120);
        }
      });
    }
  }, [
    doc,
    viewSettings.scrollMode,
    viewSettings.rememberScrollPosition,
    viewSettings.lastScrollRatio,
  ]);

  // Scroll to target page when currentPage changes in continuous mode (e.g. jump from search/highlight/buttons)
  const scrollToPage = useCallback((targetPage: number) => {
    const pageEl = pageElMapRef.current.get(targetPage);
    if (!pageEl) return;
    programmaticScrollRef.current = true;
    pageEl.scrollIntoView({ behavior: "smooth", block: "start" });
    setTimeout(() => {
      programmaticScrollRef.current = false;
    }, 350);
  }, []);

  const lastExternalPageRef = useRef<number>(pageNum);
  useEffect(() => {
    if (
      viewSettings.scrollMode === "continuous" &&
      lastExternalPageRef.current !== pageNum
    ) {
      lastExternalPageRef.current = pageNum;
      scrollToPage(pageNum);
    } else {
      lastExternalPageRef.current = pageNum;
    }
  }, [pageNum, viewSettings.scrollMode, scrollToPage]);

  // Track visible page & optional scroll ratio while scrolling in Infinite Vertical mode
  const handleContainerScroll = useCallback(() => {
    if (
      viewSettings.scrollMode !== "continuous" ||
      programmaticScrollRef.current
    ) {
      return;
    }
    const container = containerRef.current;
    if (!container) return;

    if (scrollSyncTimeoutRef.current) {
      clearTimeout(scrollSyncTimeoutRef.current);
    }
    scrollSyncTimeoutRef.current = setTimeout(() => {
      const cRect = container.getBoundingClientRect();
      const midY = cRect.top + cRect.height * 0.35;
      let closestPage = pageNum;
      let bestDist = Infinity;
      for (const [p, el] of pageElMapRef.current.entries()) {
        const r = el.getBoundingClientRect();
        const dist = Math.abs(r.top - midY);
        if (r.top <= midY && r.bottom >= midY) {
          closestPage = p;
          break;
        }
        if (dist < bestDist) {
          bestDist = dist;
          closestPage = p;
        }
      }
      const maxScroll = Math.max(1, container.scrollHeight - container.clientHeight);
      const ratio = Math.max(0, Math.min(1, container.scrollTop / maxScroll));

      const patch: Partial<Pick<PdfNodeModel, "currentPage" | "viewSettings">> =
        {};
      if (closestPage !== pageNum) {
        lastExternalPageRef.current = closestPage;
        patch.currentPage = closestPage;
      }
      if (viewSettings.rememberScrollPosition) {
        patch.viewSettings = {
          ...viewSettings,
          lastScrollRatio: Math.round(ratio * 1000) / 1000,
        };
      }
      if (Object.keys(patch).length > 0) {
        onUpdatePdf(pdf.id, patch);
      }
    }, 180);
  }, [
    viewSettings,
    pageNum,
    onUpdatePdf,
    pdf.id,
  ]);

  useEffect(() => {
    return () => {
      if (scrollSyncTimeoutRef.current) {
        clearTimeout(scrollSyncTimeoutRef.current);
      }
    };
  }, []);

  // Cancel crop mode on Escape
  useEffect(() => {
    if (!cropMode) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setCropMode(false);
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

  const commitHighlight = useCallback(
    (color: HighlightColor, explicitSel?: PendingSelection | null) => {
      const target = explicitSel ?? pendingSel;
      if (!target || !target.text) return;
      onAddHighlight(pdf.id, {
        page: target.page,
        text: target.text,
        color,
        rects: target.rects,
      });
      window.getSelection()?.removeAllRanges();
      setPendingSel(null);
      toast.success(`Highlighted on page ${target.page}`);
    },
    [pendingSel, onAddHighlight, pdf.id]
  );

  // Extract full page OR cropped region as a linked Image card
  const extractRegionAsImage = useCallback(
    async (
      targetPage: number,
      rect?: { x: number; y: number; w: number; h: number }
    ) => {
      const canvas = canvasMapRef.current.get(targetPage);
      if (!canvas) {
        toast.error(`Page ${targetPage} is still rendering — try again`);
        return;
      }
      setExtractingImg(true);
      const toastId = toast.loading(
        rect
          ? `Cropping figure from page ${targetPage}...`
          : `Capturing page ${targetPage} as image...`
      );
      try {
        const blob = await cropCanvasRegionToPngBlob(canvas, rect);
        const safeBase = (pdf.title || "pdf")
          .replace(/[^a-z0-9-_]+/gi, "-")
          .slice(0, 32);
        const fileName = `${safeBase}-p${targetPage}-${rect ? "crop" : "page"}.png`;
        const saved = await ingestImageBlobToVault(
          blob,
          fileName,
          vaultPath ?? undefined
        );
        onExtractImage(
          pdf.id,
          targetPage,
          rect
            ? `${pdf.title} · Figure (p. ${targetPage})`
            : `${pdf.title} · Page ${targetPage}`,
          saved.src,
          {
            naturalWidth: saved.naturalWidth,
            naturalHeight: saved.naturalHeight,
          }
        );
        toast.success(
          rect
            ? `Extracted figure from page ${targetPage} to canvas`
            : `Extracted page ${targetPage} as Image card`,
          { id: toastId }
        );
      } catch (err) {
        toast.error((err as Error).message || "Could not extract image", {
          id: toastId,
        });
      } finally {
        setExtractingImg(false);
        setCropMode(false);
      }
    },
    [onExtractImage, pdf.id, pdf.title, vaultPath]
  );

  // Extract embedded raster images directly from a PDF page
  const extractEmbeddedImages = useCallback(
    async (targetPage: number) => {
      let page = pageProxyMapRef.current.get(targetPage) || null;
      if (!page && doc) {
        try {
          page = await doc.getPage(targetPage);
        } catch {
          page = null;
        }
      }
      if (!page) {
        toast.error("PDF page not loaded yet");
        return;
      }
      setExtractingImg(true);
      const toastId = toast.loading(
        `Scanning page ${targetPage} for embedded images...`
      );
      try {
        const found = await extractEmbeddedImagesFromPdfPage(page);
        if (found.length === 0) {
          toast.info(
            `No separate raster images on page ${targetPage} — use "Crop figure" or "Capture full page" instead.`,
            { id: toastId }
          );
          return;
        }
        const safeBase = (pdf.title || "pdf")
          .replace(/[^a-z0-9-_]+/gi, "-")
          .slice(0, 32);
        for (let i = 0; i < found.length; i++) {
          const item = found[i];
          const saved = await ingestImageBlobToVault(
            item.blob,
            `${safeBase}-p${targetPage}-img${i + 1}.png`,
            vaultPath ?? undefined
          );
          onExtractImage(
            pdf.id,
            targetPage,
            `${pdf.title} · Image ${i + 1} (p. ${targetPage})`,
            saved.src,
            { naturalWidth: item.width, naturalHeight: item.height }
          );
        }
        toast.success(
          `Extracted ${found.length} embedded image${found.length === 1 ? "" : "s"} from page ${targetPage}`,
          { id: toastId }
        );
      } catch (err) {
        toast.error(
          (err as Error).message || "Could not extract embedded images",
          { id: toastId }
        );
      } finally {
        setExtractingImg(false);
      }
    },
    [doc, onExtractImage, pdf.id, pdf.title, vaultPath]
  );

  // Pages to display according to the PDF node's saved scroll/pagination mode
  const visiblePages = useMemo(() => {
    if (!doc) return [pageNum];
    if (viewSettings.scrollMode === "continuous") {
      return Array.from({ length: totalPages }, (_, i) => i + 1);
    }
    if (viewSettings.scrollMode === "two-page") {
      const left = pageNum % 2 === 0 && pageNum > 1 ? pageNum - 1 : pageNum;
      return left + 1 <= totalPages ? [left, left + 1] : [left];
    }
    return [pageNum];
  }, [doc, viewSettings.scrollMode, totalPages, pageNum]);

  const pageStep = viewSettings.scrollMode === "two-page" ? 2 : 1;
  const goToPage = useCallback(
    (nextPage: number) => {
      const clamped = Math.max(1, Math.min(totalPages, nextPage));
      onUpdatePdf(pdf.id, { currentPage: clamped });
      if (viewSettings.scrollMode === "continuous") {
        scrollToPage(clamped);
      }
    },
    [totalPages, onUpdatePdf, pdf.id, viewSettings.scrollMode, scrollToPage]
  );

  const registerPageCanvas = useCallback(
    (p: number, canvas: HTMLCanvasElement | null) => {
      if (canvas) canvasMapRef.current.set(p, canvas);
      else canvasMapRef.current.delete(p);
    },
    []
  );

  const registerPageProxy = useCallback(
    (p: number, proxy: PDFPageProxy | null) => {
      if (proxy) pageProxyMapRef.current.set(p, proxy);
      else pageProxyMapRef.current.delete(p);
    },
    []
  );

  const registerPageEl = useCallback(
    (p: number, el: HTMLDivElement | null) => {
      if (el) pageElMapRef.current.set(p, el);
      else pageElMapRef.current.delete(p);
    },
    []
  );

  const effectivePageWidth =
    viewSettings.scrollMode === "two-page"
      ? Math.max(160, Math.floor((containerSize.width - 16) / 2))
      : containerSize.width;

  return (
    <div
      className="flex h-full min-h-0 flex-col bg-zinc-50/70"
      data-pdf-scroll-mode={viewSettings.scrollMode}
      data-pdf-tint={viewSettings.readingTint}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("Files")) {
          e.preventDefault();
          e.stopPropagation();
          setDragOver(true);
        }
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        const files = extractPdfFilesFromDataTransfer(e.dataTransfer);
        if (files.length > 0) {
          e.preventDefault();
          e.stopPropagation();
          setDragOver(false);
          void handleUploadFile(files[0]);
        } else {
          setDragOver(false);
        }
      }}
    >
      {/* Hidden file input for upload / replace */}
      <input
        ref={fileInputRef}
        type="file"
        accept="application/pdf,.pdf"
        aria-label={`Upload PDF for ${pdf.title}`}
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void handleUploadFile(file);
        }}
      />

      {/* Empty Upload Drop Zone when no PDF is attached yet */}
      {!pdf.src ? (
        <div
          data-testid="pdf-upload-dropzone"
          className={cn(
            "flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center transition-colors",
            dragOver ? "bg-rose-50/80" : "bg-white"
          )}
        >
          <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-rose-200 bg-rose-50 text-rose-600">
            <FileUp className="h-6 w-6" />
          </div>
          <div className="space-y-1">
            <p className="text-xs font-semibold text-zinc-900">
              Drop a PDF here or click to upload
            </p>
            <p className="max-w-[240px] text-[11px] leading-relaxed text-zinc-500">
              Read in single-page, infinite scroll, or book spread — highlight text,
              extract quotes, and right-click to extract figures.
            </p>
          </div>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-md bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-zinc-800"
          >
            <FileUp className="h-3.5 w-3.5" />
            Upload PDF
          </button>
        </div>
      ) : (
        <>
          {/* Compact Interactive PDF Toolbar */}
          <div className="relative flex shrink-0 flex-wrap items-center justify-between gap-1.5 border-b border-zinc-200 bg-white px-2.5 py-1.5 text-[11px]">
            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label="Previous PDF page"
                disabled={pageNum <= 1}
                onClick={() => goToPage(pageNum - pageStep)}
                className="flex h-6 w-6 items-center justify-center rounded border border-zinc-200 text-zinc-600 hover:bg-zinc-100 disabled:opacity-35"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <div className="flex items-center gap-0.5 font-mono text-[10.5px] text-zinc-700">
                <input
                  type="text"
                  inputMode="numeric"
                  aria-label="Current PDF page"
                  value={pageInputDraft ?? String(pageNum)}
                  onFocus={() => setPageInputDraft(String(pageNum))}
                  onChange={(e) =>
                    setPageInputDraft(e.target.value.replace(/[^0-9]/g, ""))
                  }
                  onBlur={() => {
                    if (pageInputDraft) {
                      const n = parseInt(pageInputDraft, 10);
                      if (!Number.isNaN(n)) goToPage(n);
                    }
                    setPageInputDraft(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.currentTarget.blur();
                    } else if (e.key === "Escape") {
                      setPageInputDraft(null);
                      e.currentTarget.blur();
                    }
                  }}
                  className="w-8 rounded border border-transparent bg-zinc-100/80 px-1 py-0.5 text-center font-mono text-[10.5px] text-zinc-900 focus:border-zinc-400 focus:bg-white focus:outline-none"
                />
                <span className="text-zinc-400">/ {totalPages}</span>
              </div>
              <button
                type="button"
                aria-label="Next PDF page"
                disabled={pageNum >= totalPages}
                onClick={() => goToPage(pageNum + pageStep)}
                className="flex h-6 w-6 items-center justify-center rounded border border-zinc-200 text-zinc-600 hover:bg-zinc-100 disabled:opacity-35"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label="Zoom out PDF"
                title="Zoom out"
                onClick={() =>
                  onUpdatePdf(pdf.id, {
                    zoom: Math.max(0.6, Math.round((zoom - 0.15) * 100) / 100),
                  })
                }
                className="flex h-6 w-6 items-center justify-center rounded text-zinc-600 hover:bg-zinc-100"
              >
                <ZoomOut className="h-3.5 w-3.5" />
              </button>
              <span className="w-9 text-center font-mono text-[10px] text-zinc-500">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                aria-label="Zoom in PDF"
                title="Zoom in"
                onClick={() =>
                  onUpdatePdf(pdf.id, {
                    zoom: Math.min(2.2, Math.round((zoom + 0.15) * 100) / 100),
                  })
                }
                className="flex h-6 w-6 items-center justify-center rounded text-zinc-600 hover:bg-zinc-100"
              >
                <ZoomIn className="h-3.5 w-3.5" />
              </button>

              <span className="mx-0.5 h-3.5 w-px bg-zinc-200" />

              <button
                type="button"
                aria-label="Crop image from PDF"
                title="Drag a rectangle on the page to extract a figure as an Image card"
                onClick={() => setCropMode((v) => !v)}
                className={cn(
                  "inline-flex h-6 items-center gap-1 rounded border px-1.5 text-[10.5px] font-medium transition-colors",
                  cropMode
                    ? "border-rose-500 bg-rose-600 text-white"
                    : "border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-100"
                )}
              >
                <Crop className="h-3 w-3" />
                {!compact && <span>{cropMode ? "Cropping…" : "Crop"}</span>}
              </button>

              <button
                type="button"
                aria-label="PDF view settings"
                aria-expanded={settingsOpen}
                title="PDF reading settings (scroll mode, pagination, fit, theme)"
                onClick={() => setSettingsOpen((v) => !v)}
                className={cn(
                  "inline-flex h-6 items-center gap-1 rounded border px-1.5 text-[10.5px] font-medium transition-colors",
                  settingsOpen
                    ? "border-zinc-900 bg-zinc-900 text-white"
                    : "border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-100"
                )}
              >
                <SlidersHorizontal className="h-3 w-3" />
                {!compact && <span>View</span>}
              </button>

              <button
                type="button"
                title="Replace PDF file"
                onClick={() => fileInputRef.current?.click()}
                className="flex h-6 w-6 items-center justify-center rounded text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900"
              >
                <FileUp className="h-3.5 w-3.5" />
              </button>
            </div>

            {/* Per-PDF Metadata View Settings Popover */}
            {settingsOpen && (
              <div
                data-testid="pdf-settings-popover"
                onMouseDown={(e) => e.stopPropagation()}
                className="nodrag nopan nowheel absolute right-2 top-full z-40 mt-1 w-64 rounded-xl border border-zinc-200 bg-white p-3 text-left shadow-xl"
              >
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-zinc-900">
                    PDF View Settings
                  </span>
                  <button
                    type="button"
                    aria-label="Close PDF view settings"
                    onClick={() => setSettingsOpen(false)}
                    className="rounded p-0.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>

                {/* Reading / Pagination Mode */}
                <div className="space-y-1">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                    Scrolling &amp; Pagination
                  </p>
                  <div className="grid grid-cols-3 gap-1">
                    {(
                      [
                        {
                          id: "paginated" as PdfScrollMode,
                          label: "Single",
                          Icon: FileText,
                        },
                        {
                          id: "continuous" as PdfScrollMode,
                          label: "Infinite",
                          Icon: Rows3,
                        },
                        {
                          id: "two-page" as PdfScrollMode,
                          label: "2-Page",
                          Icon: Columns2,
                        },
                      ] as const
                    ).map(({ id, label, Icon }) => {
                      const active = viewSettings.scrollMode === id;
                      return (
                        <button
                          key={id}
                          type="button"
                          aria-pressed={active}
                          aria-label={`PDF layout ${label}`}
                          onClick={() => updateViewSettings({ scrollMode: id })}
                          className={cn(
                            "flex flex-col items-center gap-0.5 rounded-md border px-1.5 py-1.5 text-[10px] font-medium transition-colors",
                            active
                              ? "border-zinc-900 bg-zinc-900 text-white"
                              : "border-zinc-200 bg-zinc-50 text-zinc-600 hover:border-zinc-300 hover:text-zinc-900"
                          )}
                        >
                          <Icon className="h-3.5 w-3.5" />
                          <span>{label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Page Fit Mode */}
                <div className="mt-2.5 space-y-1">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                    Page Sizing
                  </p>
                  <div className="grid grid-cols-3 gap-1">
                    {(
                      [
                        ["fit-width", "Fit width"],
                        ["fit-page", "Fit page"],
                        ["manual", "Manual"],
                      ] as [PdfFitMode, string][]
                    ).map(([id, label]) => {
                      const active = viewSettings.fitMode === id;
                      return (
                        <button
                          key={id}
                          type="button"
                          aria-pressed={active}
                          onClick={() => updateViewSettings({ fitMode: id })}
                          className={cn(
                            "rounded-md border px-1.5 py-1 text-[10px] font-medium transition-colors",
                            active
                              ? "border-zinc-900 bg-zinc-900 text-white"
                              : "border-zinc-200 bg-white text-zinc-600 hover:text-zinc-900"
                          )}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Reading Tint */}
                <div className="mt-2.5 space-y-1">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                    Reading Theme
                  </p>
                  <div className="grid grid-cols-3 gap-1">
                    {(
                      [
                        ["paper", "Paper"],
                        ["sepia", "Sepia"],
                        ["night", "Night"],
                      ] as [PdfReadingTint, string][]
                    ).map(([id, label]) => {
                      const active = viewSettings.readingTint === id;
                      return (
                        <button
                          key={id}
                          type="button"
                          aria-pressed={active}
                          aria-label={`PDF theme ${label}`}
                          onClick={() => updateViewSettings({ readingTint: id })}
                          className={cn(
                            "rounded-md border px-1.5 py-1 text-[10px] font-medium transition-colors",
                            active
                              ? "border-zinc-900 bg-zinc-900 text-white"
                              : "border-zinc-200 bg-white text-zinc-600 hover:text-zinc-900"
                          )}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Page Gap (continuous / two-page) */}
                {viewSettings.scrollMode !== "paginated" && (
                  <div className="mt-2.5 space-y-1">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                      Page Spacing
                    </p>
                    <div className="grid grid-cols-3 gap-1">
                      {(
                        [
                          ["compact", "Compact"],
                          ["normal", "Normal"],
                          ["spacious", "Spacious"],
                        ] as [PdfPageGap, string][]
                      ).map(([id, label]) => {
                        const active = viewSettings.pageGap === id;
                        return (
                          <button
                            key={id}
                            type="button"
                            aria-pressed={active}
                            onClick={() => updateViewSettings({ pageGap: id })}
                            className={cn(
                              "rounded-md border px-1.5 py-1 text-[10px] font-medium transition-colors",
                              active
                                ? "border-zinc-900 bg-zinc-900 text-white"
                                : "border-zinc-200 bg-white text-zinc-600 hover:text-zinc-900"
                            )}
                          >
                            {label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Display Toggles */}
                <div className="mt-2.5 space-y-1.5 border-t border-zinc-100 pt-2">
                  <label className="flex cursor-pointer items-center justify-between text-[11px] text-zinc-700">
                    <span>Show highlights</span>
                    <input
                      type="checkbox"
                      checked={viewSettings.showHighlights}
                      onChange={(e) =>
                        updateViewSettings({ showHighlights: e.target.checked })
                      }
                      className="h-3.5 w-3.5 accent-zinc-900"
                    />
                  </label>
                  <label className="flex cursor-pointer items-center justify-between text-[11px] text-zinc-700">
                    <span>Show page numbers</span>
                    <input
                      type="checkbox"
                      checked={viewSettings.showPageNumbers}
                      onChange={(e) =>
                        updateViewSettings({
                          showPageNumbers: e.target.checked,
                        })
                      }
                      className="h-3.5 w-3.5 accent-zinc-900"
                    />
                  </label>
                  <label className="flex cursor-pointer items-center justify-between text-[11px] text-zinc-700">
                    <span>Remember scroll offset</span>
                    <input
                      type="checkbox"
                      checked={viewSettings.rememberScrollPosition}
                      onChange={(e) =>
                        updateViewSettings({
                          rememberScrollPosition: e.target.checked,
                        })
                      }
                      className="h-3.5 w-3.5 accent-zinc-900"
                    />
                  </label>
                </div>

                <p className="mt-2 text-[9.5px] text-zinc-400">
                  Saved automatically on this PDF&rsquo;s metadata.
                </p>
              </div>
            )}
          </div>

          {/* Selection Highlight Bar (appears when text is selected inside any PDF page) */}
          {pendingSel && (
            <div
              data-testid="pdf-selection-toolbar"
              className="flex shrink-0 items-center justify-between gap-2 border-b border-amber-200 bg-amber-50/90 px-2.5 py-1.5 text-[11px]"
            >
              <div className="flex items-center gap-1.5">
                <Highlighter className="h-3.5 w-3.5 text-amber-700" />
                <span className="font-medium text-amber-950">
                  Highlight (p.{pendingSel.page}):
                </span>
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
                    onExtractQuote(pdf.id, pendingSel.page, pendingSel.text);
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
                Drag over any figure or diagram on any page to extract as an
                Image card.
              </span>
              <button
                type="button"
                onClick={() => setCropMode(false)}
                className="rounded px-1.5 py-0.5 font-medium text-rose-700 hover:bg-rose-100"
              >
                Cancel
              </button>
            </div>
          )}

          {/* Scrollable PDF Viewport */}
          <div
            ref={containerRef}
            onScroll={handleContainerScroll}
            onClick={() => {
              if (settingsOpen) setSettingsOpen(false);
            }}
            className={cn(
              "nodrag nopan nowheel relative flex-1 overflow-auto p-2.5 transition-colors",
              TINT_BG_CLASS[viewSettings.readingTint]
            )}
          >
            {loadingDoc ? (
              <div className="flex h-full min-h-[200px] items-center justify-center gap-2 text-xs text-zinc-500">
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Rendering PDF…</span>
              </div>
            ) : loadError ? (
              <div className="flex h-full min-h-[200px] flex-col items-center justify-center gap-2 p-4 text-center">
                <p className="text-xs font-medium text-rose-600">{loadError}</p>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="rounded border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
                >
                  Re-upload PDF
                </button>
              </div>
            ) : (
              <div
                className={cn(
                  "mx-auto flex items-center",
                  viewSettings.scrollMode === "two-page"
                    ? cn("flex-row flex-wrap justify-center", PAGE_GAP_CLASS[viewSettings.pageGap])
                    : cn("flex-col", PAGE_GAP_CLASS[viewSettings.pageGap])
                )}
              >
                {visiblePages.map((p) => (
                  <PdfPageSurface
                    key={`${pdf.id}-p-${p}`}
                    doc={doc}
                    pageNumber={p}
                    totalPages={totalPages}
                    containerWidth={effectivePageWidth}
                    containerHeight={containerSize.height}
                    zoom={zoom}
                    fitMode={viewSettings.fitMode}
                    readingTint={viewSettings.readingTint}
                    showHighlights={viewSettings.showHighlights}
                    showPageNumber={
                      viewSettings.showPageNumbers &&
                      viewSettings.scrollMode !== "paginated"
                    }
                    lazy={viewSettings.scrollMode === "continuous"}
                    cropMode={cropMode}
                    highlights={(pdf.highlights || []).filter(
                      (h) => h.page === p
                    )}
                    activeHighlightId={activeHighlightId}
                    onSetActiveHighlight={setActiveHighlightId}
                    onSelectionCaptured={setPendingSel}
                    onCropComplete={(rect) => void extractRegionAsImage(p, rect)}
                    onExtractQuote={(text) => onExtractQuote(pdf.id, p, text)}
                    onRemoveHighlight={(hlId) =>
                      onRemoveHighlight(pdf.id, hlId)
                    }
                    onOpenContextMenu={(x, y, sel) => {
                      if (sel) setPendingSel(sel);
                      setPageMenu({ page: p, x, y, selection: sel });
                    }}
                    onRegisterCanvas={registerPageCanvas}
                    onRegisterPageProxy={registerPageProxy}
                    onRegisterPageEl={registerPageEl}
                  />
                ))}
              </div>
            )}

            {extractingImg && (
              <div className="pointer-events-none fixed bottom-4 right-4 z-50 flex items-center gap-1.5 rounded-full bg-zinc-900 px-3 py-1.5 text-xs text-white shadow-lg">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>Extracting image…</span>
              </div>
            )}
          </div>
        </>
      )}

      {/* Right-Click PDF Page Context Menu */}
      {pageMenu && (
        <PdfPageContextMenu
          x={pageMenu.x}
          y={pageMenu.y}
          pageNum={pageMenu.page}
          selection={pageMenu.selection}
          scrollMode={viewSettings.scrollMode}
          onClose={() => setPageMenu(null)}
          onHighlight={(color) => {
            if (pageMenu.selection) {
              commitHighlight(color, pageMenu.selection);
            }
            setPageMenu(null);
          }}
          onExtractQuote={() => {
            if (pageMenu.selection) {
              onExtractQuote(pdf.id, pageMenu.page, pageMenu.selection.text);
              window.getSelection()?.removeAllRanges();
              setPendingSel(null);
            }
            setPageMenu(null);
          }}
          onStartCrop={() => {
            setPageMenu(null);
            setCropMode(true);
            toast.info(
              `Drag over any figure on page ${pageMenu.page} to extract it as an Image card`
            );
          }}
          onExtractEmbeddedImages={() => {
            const p = pageMenu.page;
            setPageMenu(null);
            void extractEmbeddedImages(p);
          }}
          onCaptureFullPage={() => {
            const p = pageMenu.page;
            setPageMenu(null);
            void extractRegionAsImage(p);
          }}
          onToggleContinuous={() => {
            updateViewSettings({
              scrollMode:
                viewSettings.scrollMode === "continuous"
                  ? "paginated"
                  : "continuous",
            });
            setPageMenu(null);
          }}
          onOpenInspector={
            onOpenInspector
              ? () => {
                  setPageMenu(null);
                  onOpenInspector(pdf.id);
                }
              : undefined
          }
          onReplacePdf={() => {
            setPageMenu(null);
            fileInputRef.current?.click();
          }}
        />
      )}
    </div>
  );
}

interface PdfPageSurfaceProps {
  doc: PDFDocumentProxy | null;
  pageNumber: number;
  totalPages: number;
  containerWidth: number;
  containerHeight: number;
  zoom: number;
  fitMode: PdfFitMode;
  readingTint: PdfReadingTint;
  showHighlights: boolean;
  showPageNumber: boolean;
  lazy: boolean;
  cropMode: boolean;
  highlights: PdfHighlight[];
  activeHighlightId: string | null;
  onSetActiveHighlight: (id: string | null) => void;
  onSelectionCaptured: (sel: PendingSelection | null) => void;
  onCropComplete: (rect: { x: number; y: number; w: number; h: number }) => void;
  onExtractQuote: (text: string) => void;
  onRemoveHighlight: (hlId: string) => void;
  onOpenContextMenu: (
    x: number,
    y: number,
    sel: PendingSelection | null
  ) => void;
  onRegisterCanvas: (page: number, canvas: HTMLCanvasElement | null) => void;
  onRegisterPageProxy: (page: number, proxy: PDFPageProxy | null) => void;
  onRegisterPageEl: (page: number, el: HTMLDivElement | null) => void;
}

function PdfPageSurface({
  doc,
  pageNumber,
  totalPages,
  containerWidth,
  containerHeight,
  zoom,
  fitMode,
  readingTint,
  showHighlights,
  showPageNumber,
  lazy,
  cropMode,
  highlights,
  activeHighlightId,
  onSetActiveHighlight,
  onSelectionCaptured,
  onCropComplete,
  onExtractQuote,
  onRemoveHighlight,
  onOpenContextMenu,
  onRegisterCanvas,
  onRegisterPageProxy,
  onRegisterPageEl,
}: PdfPageSurfaceProps) {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const [inView, setInView] = useState(!lazy || pageNumber <= 3);
  const [rendering, setRendering] = useState(false);
  const [pageSize, setPageSize] = useState<{ width: number; height: number }>({
    width: Math.max(240, Math.min(containerWidth, 520)),
    height: Math.round(Math.max(240, Math.min(containerWidth, 520)) * 1.29),
  });
  const [textSpans, setTextSpans] = useState<TextSpanItem[]>([]);
  const [cropStart, setCropStart] = useState<{ x: number; y: number } | null>(
    null
  );
  const [cropRect, setCropRect] = useState<{
    x: number;
    y: number;
    w: number;
    h: number;
  } | null>(null);

  useEffect(() => {
    onRegisterPageEl(pageNumber, wrapperRef.current);
    return () => onRegisterPageEl(pageNumber, null);
  }, [pageNumber, onRegisterPageEl]);

  useEffect(() => {
    if (!lazy) {
      setInView(true);
      return;
    }
    const el = wrapperRef.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setInView(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setInView(true);
        }
      },
      { rootMargin: "450px 0px" }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [lazy]);

  useEffect(() => {
    if (!doc || !inView || !canvasRef.current) return;
    let cancelled = false;
    let renderTask: ReturnType<PDFPageProxy["render"]> | null = null;
    setRendering(true);

    doc
      .getPage(pageNumber)
      .then(async (page) => {
        if (cancelled || !canvasRef.current) return;
        onRegisterPageProxy(pageNumber, page);

        const baseViewport = page.getViewport({ scale: 1 });
        let baseScale = 1;
        if (fitMode === "fit-width") {
          baseScale = Math.max(
            0.4,
            Math.min(2.4, containerWidth / baseViewport.width)
          );
        } else if (fitMode === "fit-page") {
          const sx = containerWidth / baseViewport.width;
          const sy = containerHeight / baseViewport.height;
          baseScale = Math.max(0.35, Math.min(2.4, Math.min(sx, sy)));
        } else {
          baseScale = 1;
        }
        const cssScale = baseScale * zoom;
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
        onRegisterCanvas(pageNumber, canvas);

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
              id: `t-${pageNumber}-${idx}`,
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
        if (!cancelled) setRendering(false);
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
  }, [
    doc,
    inView,
    pageNumber,
    containerWidth,
    containerHeight,
    zoom,
    fitMode,
    onRegisterCanvas,
    onRegisterPageProxy,
  ]);

  const captureSelectionOnPage = useCallback((): PendingSelection | null => {
    const wrapper = wrapperRef.current;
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
      if (r.width < 1 || r.height < 1) continue;
      const x = Math.max(0, Math.min(1, (r.left - wRect.left) / wRect.width));
      const y = Math.max(0, Math.min(1, (r.top - wRect.top) / wRect.height));
      const w = Math.max(0.005, Math.min(1 - x, r.width / wRect.width));
      const h = Math.max(0.008, Math.min(1 - y, r.height / wRect.height));
      rects.push({ x, y, w, h });
    }
    if (rects.length === 0) {
      const b = range.getBoundingClientRect();
      if (b.width > 0 && b.height > 0) {
        rects.push({
          x: Math.max(0, Math.min(1, (b.left - wRect.left) / wRect.width)),
          y: Math.max(0, Math.min(1, (b.top - wRect.top) / wRect.height)),
          w: Math.max(0.02, Math.min(1, b.width / wRect.width)),
          h: Math.max(0.015, Math.min(1, b.height / wRect.height)),
        });
      }
    }
    return { page: pageNumber, text, rects };
  }, [pageNumber]);

  const getNormalizedPoint = (e: React.MouseEvent): { x: number; y: number } => {
    const wrapper = wrapperRef.current;
    if (!wrapper) return { x: 0, y: 0 };
    const r = wrapper.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (e.clientX - r.left) / Math.max(1, r.width))),
      y: Math.max(0, Math.min(1, (e.clientY - r.top) / Math.max(1, r.height))),
    };
  };

  return (
    <div className="flex flex-col items-center gap-1">
      <div
        ref={wrapperRef}
        data-testid="pdf-page-surface"
        data-pdf-page={pageNumber}
        style={{ width: pageSize.width, height: pageSize.height }}
        className={cn(
          "relative shrink-0 select-text overflow-hidden rounded-sm bg-white shadow-sm ring-1 ring-zinc-300/80",
          cropMode && "cursor-crosshair select-none"
        )}
        onMouseDown={(e) => {
          if (cropMode && e.button === 0) {
            e.preventDefault();
            e.stopPropagation();
            const pt = getNormalizedPoint(e);
            setCropStart(pt);
            setCropRect({ x: pt.x, y: pt.y, w: 0, h: 0 });
          } else if (e.button === 0) {
            onSetActiveHighlight(null);
          }
        }}
        onMouseMove={(e) => {
          if (!cropMode || !cropStart) return;
          e.preventDefault();
          const pt = getNormalizedPoint(e);
          setCropRect({
            x: Math.min(cropStart.x, pt.x),
            y: Math.min(cropStart.y, pt.y),
            w: Math.abs(pt.x - cropStart.x),
            h: Math.abs(pt.y - cropStart.y),
          });
        }}
        onMouseUp={(e) => {
          if (cropMode && cropStart) {
            e.preventDefault();
            e.stopPropagation();
            const finalRect = cropRect;
            setCropStart(null);
            setCropRect(null);
            if (finalRect && finalRect.w > 0.02 && finalRect.h > 0.02) {
              onCropComplete(finalRect);
            }
            return;
          }
          setTimeout(() => {
            const captured = captureSelectionOnPage();
            if (captured) onSelectionCaptured(captured);
          }, 0);
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          const captured = captureSelectionOnPage();
          onOpenContextMenu(e.clientX, e.clientY, captured);
        }}
      >
        {/* Rendered PDF Page Canvas */}
        <canvas
          ref={canvasRef}
          className={cn(
            "block h-full w-full",
            TINT_CANVAS_CLASS[readingTint]
          )}
        />

        {/* Persistent Highlight Overlays */}
        {showHighlights &&
          highlights.map((hl) => (
            <React.Fragment key={hl.id}>
              {hl.rects.map((r, ri) => (
                <div
                  key={`${hl.id}-${ri}`}
                  data-pdf-highlight={hl.id}
                  title={hl.text}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSetActiveHighlight(
                      activeHighlightId === hl.id ? null : hl.id
                    );
                  }}
                  style={{
                    left: `${r.x * 100}%`,
                    top: `${r.y * 100}%`,
                    width: `${r.w * 100}%`,
                    height: `${r.h * 100}%`,
                  }}
                  className={cn(
                    "absolute z-10 cursor-pointer rounded-[2px] mix-blend-multiply transition-colors",
                    OVERLAY_BY_COLOR[hl.color]
                  )}
                />
              ))}
              {activeHighlightId === hl.id && hl.rects[0] && (
                <div
                  style={{
                    left: `${Math.min(72, hl.rects[0].x * 100)}%`,
                    top: `${Math.max(2, hl.rects[0].y * 100 - 8)}%`,
                  }}
                  onClick={(e) => e.stopPropagation()}
                  className="absolute z-30 flex items-center gap-1 rounded-md border border-zinc-200 bg-white px-1.5 py-0.5 text-[10px] shadow-md"
                >
                  <button
                    type="button"
                    onClick={() => {
                      onExtractQuote(hl.text);
                      onSetActiveHighlight(null);
                    }}
                    className="inline-flex items-center gap-1 rounded px-1 py-0.5 font-medium text-zinc-800 hover:bg-zinc-100"
                  >
                    <Quote className="h-2.5 w-2.5" />
                    To Note
                  </button>
                  <button
                    type="button"
                    aria-label="Delete PDF highlight"
                    onClick={() => {
                      onRemoveHighlight(hl.id);
                      onSetActiveHighlight(null);
                    }}
                    className="rounded p-0.5 text-rose-600 hover:bg-rose-50"
                  >
                    <Trash2 className="h-2.5 w-2.5" />
                  </button>
                </div>
              )}
            </React.Fragment>
          ))}

        {/* Transparent Selectable Text Layer */}
        {!cropMode && (
          <div
            data-testid="pdf-text-layer"
            className="absolute inset-0 z-20 overflow-hidden select-text"
          >
            {textSpans.map((sp) => (
              <span
                key={sp.id}
                style={{
                  position: "absolute",
                  left: `${sp.left}px`,
                  top: `${sp.top}px`,
                  fontSize: `${sp.fontSize}px`,
                  lineHeight: 1,
                  whiteSpace: "pre",
                  color: "transparent",
                  transformOrigin: "0% 0%",
                  transform: sp.angle ? `rotate(${sp.angle}rad)` : undefined,
                  cursor: "text",
                }}
                className="selection:bg-amber-300/50 selection:text-transparent"
              >
                {sp.str}
              </span>
            ))}
          </div>
        )}

        {/* Rubber-band Crop Overlay */}
        {cropMode && cropRect && (
          <div
            style={{
              left: `${cropRect.x * 100}%`,
              top: `${cropRect.y * 100}%`,
              width: `${cropRect.w * 100}%`,
              height: `${cropRect.h * 100}%`,
            }}
            className="pointer-events-none absolute z-30 border-2 border-rose-500 bg-rose-400/15 shadow-sm"
          />
        )}

        {rendering && (
          <div className="pointer-events-none absolute right-2 top-2 z-30 rounded bg-white/85 p-1 shadow-xs">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-zinc-500" />
          </div>
        )}
      </div>

      {showPageNumber && (
        <span
          className={cn(
            "font-mono text-[10px]",
            readingTint === "night" ? "text-zinc-400" : "text-zinc-500"
          )}
        >
          Page {pageNumber} of {totalPages}
        </span>
      )}
    </div>
  );
}

interface PdfPageContextMenuProps {
  x: number;
  y: number;
  pageNum: number;
  selection: PendingSelection | null;
  scrollMode: PdfScrollMode;
  onClose: () => void;
  onHighlight: (color: HighlightColor) => void;
  onExtractQuote: () => void;
  onStartCrop: () => void;
  onExtractEmbeddedImages: () => void;
  onCaptureFullPage: () => void;
  onToggleContinuous: () => void;
  onOpenInspector?: () => void;
  onReplacePdf: () => void;
}

function PdfPageContextMenu({
  x,
  y,
  pageNum,
  selection,
  scrollMode,
  onClose,
  onHighlight,
  onExtractQuote,
  onStartCrop,
  onExtractEmbeddedImages,
  onCaptureFullPage,
  onToggleContinuous,
  onOpenInspector,
  onReplacePdf,
}: PdfPageContextMenuProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y });

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const pad = 10;
    setPos({
      left: Math.max(pad, Math.min(x, window.innerWidth - rect.width - pad)),
      top: Math.max(pad, Math.min(y, window.innerHeight - rect.height - pad)),
    });
  }, [x, y]);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("mousedown", onDown, true);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("mousedown", onDown, true);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [onClose]);

  return createPortal(
    <div
      ref={ref}
      role="menu"
      aria-label="PDF page context menu"
      style={{ left: pos.left, top: pos.top }}
      onContextMenu={(e) => e.preventDefault()}
      className="fixed z-[160] w-64 rounded-xl border border-zinc-200 bg-white/98 p-1.5 text-zinc-900 shadow-2xl backdrop-blur-md"
    >
      {selection && (
        <>
          <div className="px-2 py-1">
            <p className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
              Highlight selection
            </p>
            <div className="flex items-center gap-1.5">
              {HIGHLIGHT_SWATCHES.map((sw) => (
                <button
                  key={sw.color}
                  type="button"
                  aria-label={`Context highlight ${sw.label}`}
                  onClick={() => onHighlight(sw.color)}
                  className={cn(
                    "h-5 w-5 rounded-full border transition-transform hover:scale-110",
                    sw.bg
                  )}
                />
              ))}
            </div>
          </div>
          <button
            type="button"
            role="menuitem"
            onClick={onExtractQuote}
            className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-zinc-800 hover:bg-zinc-100"
          >
            <Quote className="h-3.5 w-3.5 text-amber-600" />
            <span>Extract quote to linked note</span>
          </button>
          <div className="my-1 h-px bg-zinc-100" />
        </>
      )}

      <p className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
        Extract Image · Page {pageNum}
      </p>
      <button
        type="button"
        role="menuitem"
        onClick={onStartCrop}
        className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-zinc-800 hover:bg-zinc-100"
      >
        <Crop className="h-3.5 w-3.5 text-rose-600" />
        <span>Crop figure from page {pageNum} to image</span>
      </button>
      <button
        type="button"
        role="menuitem"
        onClick={onExtractEmbeddedImages}
        className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-zinc-800 hover:bg-zinc-100"
      >
        <Images className="h-3.5 w-3.5 text-emerald-600" />
        <span>Extract embedded images (page {pageNum})</span>
      </button>
      <button
        type="button"
        role="menuitem"
        onClick={onCaptureFullPage}
        className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-zinc-800 hover:bg-zinc-100"
      >
        <ImageIcon className="h-3.5 w-3.5 text-sky-600" />
        <span>Capture full page {pageNum} as image</span>
      </button>

      <div className="my-1 h-px bg-zinc-100" />

      <button
        type="button"
        role="menuitem"
        onClick={onToggleContinuous}
        className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-zinc-800 hover:bg-zinc-100"
      >
        <BookOpen className="h-3.5 w-3.5 text-zinc-500" />
        <span>
          {scrollMode === "continuous"
            ? "Switch to single-page mode"
            : "Switch to infinite vertical scroll"}
        </span>
      </button>
      {onOpenInspector && (
        <button
          type="button"
          role="menuitem"
          onClick={onOpenInspector}
          className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-zinc-800 hover:bg-zinc-100"
        >
          <Maximize2 className="h-3.5 w-3.5 text-zinc-500" />
          <span>Open in full PDF reader</span>
        </button>
      )}
      <button
        type="button"
        role="menuitem"
        onClick={onReplacePdf}
        className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-zinc-800 hover:bg-zinc-100"
      >
        <FileUp className="h-3.5 w-3.5 text-zinc-500" />
        <span>Upload / replace PDF…</span>
      </button>
    </div>,
    document.body
  );
}
