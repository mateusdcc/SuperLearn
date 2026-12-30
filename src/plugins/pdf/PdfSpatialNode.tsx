import React, { useState } from "react";
import { Handle, Node, NodeProps, NodeResizer, Position } from "@xyflow/react";
import {
  ChevronDown,
  ChevronUp,
  FileText,
  Highlighter,
  Link2,
  Maximize2,
  Palette,
  PanelRight,
  Trash2,
} from "lucide-react";
import type { CardColor, PdfHighlight, PdfNodeModel } from "@/types/investigation";
import { PdfDocumentViewer } from "@/components/pdf/PdfDocumentViewer";
import { cn } from "@/lib/utils";
import {
  CARD_PALETTES,
  CanvasReaderDetail,
  DebouncedInlineInput,
  NodeAction,
} from "@/components/spatial/nodes/shared";

export interface PdfNodeData extends Record<string, unknown> {
  pdf: PdfNodeModel;
  color: CardColor;
  collapsed?: boolean;
  isConnectSource?: boolean;
  vaultPath?: string | null;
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
  ) => PdfHighlight | null;
  onRemoveHighlight: (pdfId: string, highlightId: string) => void;
  onExtractQuote: (pdfId: string, page: number, text: string, anchor?: { highlightId?: string; rects?: PdfHighlight["rects"] }) => void;
  onExtractImage: (
    pdfId: string,
    page: number,
    title: string,
    src: string,
    dims?: { naturalWidth?: number; naturalHeight?: number }
  ) => void;
  onOpenInspector: (pdfId: string) => void;
  onCycleColor: (pdfId: string) => void;
  onToggleCollapse: (pdfId: string) => void;
  onDelete: (pdfId: string) => void;
}

export const PdfSpatialNode = React.memo(function PdfSpatialNode({
  data,
  selected,
}: NodeProps<Node<PdfNodeData>>) {
  const { pdf } = data;
  const palette = CARD_PALETTES[data.color || "white"] || CARD_PALETTES.white;
  const hlCount = (pdf.highlights || []).length;

  return (
    <div
      data-pdf-node="true"
      data-pdf-id={pdf.id}
      className={cn(
        "group relative flex h-full w-full flex-col rounded-xl border shadow-xs transition-shadow",
        palette.card,
        selected && "ring-2 ring-zinc-900/20 shadow-md",
        data.isConnectSource && "ring-2 ring-blue-500"
      )}
    >
      <NodeResizer
        minWidth={320}
        minHeight={data.collapsed ? 48 : 300}
        isVisible={selected}
        lineClassName="!border-zinc-400"
        handleClassName="!h-2.5 !w-2.5 !rounded-xs !border !border-white !bg-zinc-700"
      />

      <Handle
        type="source"
        id="left"
        position={Position.Left}
        className="!h-2.5 !w-2.5 !border-2 !border-white !bg-rose-600"
      />
      <Handle
        type="source"
        id="top"
        position={Position.Top}
        className="!h-2 !w-2 !border !border-white !bg-rose-600"
      />
      <Handle
        type="source"
        id="right"
        position={Position.Right}
        className="!h-2.5 !w-2.5 !border-2 !border-white !bg-rose-600"
      />
      <Handle
        type="source"
        id="bottom"
        position={Position.Bottom}
        className="!h-2 !w-2 !border !border-white !bg-rose-600"
      />

      {/* PDF Card Header */}
      <div
        data-node-header
        className="flex shrink-0 cursor-grab items-center justify-between gap-2 border-b border-black/5 px-3 py-2 active:cursor-grabbing"
      >
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          <span className="inline-flex shrink-0 items-center rounded bg-rose-100 px-1.5 py-0.5 font-mono text-[9.5px] font-bold uppercase text-rose-700">
            PDF
          </span>
          <DebouncedInlineInput
            value={pdf.title}
            onCommit={(val) => data.onUpdatePdf(pdf.id, { title: val })}
            onMouseDown={(e) => e.stopPropagation()}
            placeholder="PDF title..."
            className="nodrag min-w-0 flex-1 truncate bg-transparent text-xs font-semibold text-zinc-900 focus:outline-none"
          />
        </div>

        <div className="nodrag flex shrink-0 items-center gap-0.5">
          {hlCount > 0 && (
            <span
              title={`${hlCount} highlight${hlCount === 1 ? "" : "s"}`}
              className="mr-0.5 inline-flex items-center gap-0.5 rounded bg-amber-100 px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-amber-800"
            >
              <Highlighter className="h-2.5 w-2.5" />
              {hlCount}
            </span>
          )}
          <NodeAction
            type="button"
            title="Open in full PDF reader"
            aria-label="Open PDF in inspector"
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              data.onOpenInspector(pdf.id);
            }}
            className="rounded p-1 text-zinc-500 hover:bg-black/5 hover:text-zinc-900"
          >
            <Maximize2 className="h-3 w-3" />
          </NodeAction>
          <NodeAction
            type="button"
            title="Cycle color (C)"
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              data.onCycleColor(pdf.id);
            }}
            className="rounded p-1 text-zinc-500 opacity-0 transition-opacity hover:bg-black/5 hover:text-zinc-900 group-hover:opacity-100"
          >
            <Palette className="h-3 w-3" />
          </NodeAction>
          <NodeAction
            type="button"
            title={data.collapsed ? "Expand PDF (M)" : "Collapse PDF (M)"}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              data.onToggleCollapse(pdf.id);
            }}
            className="rounded p-1 text-zinc-500 opacity-0 transition-opacity hover:bg-black/5 hover:text-zinc-900 group-hover:opacity-100"
          >
            {data.collapsed ? (
              <ChevronDown className="h-3 w-3" />
            ) : (
              <ChevronUp className="h-3 w-3" />
            )}
          </NodeAction>
          <NodeAction
            type="button"
            title="Delete PDF node"
            aria-label="Delete PDF node"
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              data.onDelete(pdf.id);
            }}
            className="rounded p-1 text-zinc-500 opacity-0 transition-opacity hover:bg-red-50 hover:text-red-600 group-hover:opacity-100"
          >
            <Trash2 className="h-3 w-3" />
          </NodeAction>
        </div>
      </div>

      {/* Interactive PDF Viewer Body */}
      {!data.collapsed && (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-b-xl">
        <PdfDocumentViewer
          pdf={pdf}
          vaultPath={data.vaultPath ?? null}
          compact
          onUpdatePdf={data.onUpdatePdf}
          onAddHighlight={data.onAddHighlight}
          onRemoveHighlight={data.onRemoveHighlight}
          onExtractQuote={data.onExtractQuote}
          onExtractImage={data.onExtractImage}
          onOpenInspector={data.onOpenInspector}
        />
        </div>
      )}
    </div>
  );
}, (prev, next) =>
  prev.selected === next.selected &&
  prev.data.pdf === next.data.pdf &&
  prev.data.color === next.data.color &&
  prev.data.collapsed === next.data.collapsed &&
  prev.data.isConnectSource === next.data.isConnectSource &&
  prev.data.vaultPath === next.data.vaultPath
);
