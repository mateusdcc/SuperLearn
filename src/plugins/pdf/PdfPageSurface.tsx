import React, { useCallback, useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist";
import { Crop, Loader2, Quote, Trash2 } from "lucide-react";
import type {
  PdfFitMode,
  PdfHighlight,
  PdfHighlightRect,
  PdfReadingTint,
} from "@/types/investigation";
import { pdfjsLib } from "@/lib/pdfAssets";
import { cn } from "@/lib/utils";
import {
  OVERLAY_BY_COLOR,
  TINT_CANVAS_CLASS,
  type PendingSelection,
  type TextSpanItem,
} from "./constants";

export interface PdfPageSurfaceProps {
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
  onExtractQuote: (text: string, highlightId?: string) => void;
  onCopyHighlight: (highlight: PdfHighlight, embed?: boolean) => void;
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

export function PdfPageSurface({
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
  onCopyHighlight,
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
  const [renderFailed, setRenderFailed] = useState(false);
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
    setRenderFailed(false);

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
        if (!ctx) throw new Error("PDF canvas is unavailable");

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
        if (!cancelled) setRenderFailed(true);
      })
      .finally(() => {
        if (!cancelled) setRendering(false);
      });

    return () => {
      cancelled = true;
      onRegisterCanvas(pageNumber, null);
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
                      onExtractQuote(hl.text, hl.id);
                      onSetActiveHighlight(null);
                    }}
                    className="inline-flex items-center gap-1 rounded px-1 py-0.5 font-medium text-zinc-800 hover:bg-zinc-100"
                  >
                    <Quote className="h-2.5 w-2.5" />
                    To Note
                  </button>
                  <button type="button" title="Copy passage link" onClick={() => onCopyHighlight(hl)} className="rounded px-1 py-0.5 hover:bg-zinc-100">Link</button>
                  <button type="button" title="Copy passage embed" onClick={() => onCopyHighlight(hl, true)} className="rounded px-1 py-0.5 hover:bg-zinc-100">Embed</button>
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
        {renderFailed && (
          <div role="status" className="pointer-events-none absolute inset-0 z-30 grid place-items-center text-xs text-zinc-500">
            Could not render page {pageNumber}.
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

