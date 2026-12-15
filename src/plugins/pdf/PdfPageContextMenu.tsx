import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  BookOpen,
  Crop,
  FileUp,
  Highlighter,
  Image as ImageIcon,
  Images,
  Maximize2,
  Quote,
  Scissors,
  Trash2,
} from "lucide-react";
import type { HighlightColor, PdfScrollMode } from "@/types/investigation";
import { dispatchResearchCanvasAction } from "@/lib/commandActions";
import { cn } from "@/lib/utils";
import { HIGHLIGHT_SWATCHES, type PendingSelection } from "./constants";

export interface PdfPageContextMenuProps {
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

export function PdfPageContextMenu({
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
