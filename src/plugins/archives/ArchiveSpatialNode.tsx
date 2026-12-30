import { useLivePassageHtml } from "@/plugins/passages/useLivePassageHtml";
import { parsePassageLink } from "@/plugins/passages/passageModel";
import { openPassage } from "@/plugins/passages/passageNavigation";
import React, { useRef, useState } from "react";
import { Handle, Node, NodeProps, NodeResizer, Position } from "@xyflow/react";
import {
  Archive,
  ArrowUpRight,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  FolderOpen,
  Link2,
  Maximize2,
  Palette,
  Plus,
  Trash2,
  Ungroup,
  X,
} from "lucide-react";
import type {
  ArchiveNodeModel,
  CardColor,
  ResolvedArchiveOutput,
} from "@/types/investigation";
import { resolveHtmlVaultAssets } from "@/services/tauriBridge";
import { cn } from "@/lib/utils";
import {
  CARD_PALETTES,
  CanvasReaderDetail,
  DebouncedInlineInput,
  NodeAction,
} from "@/components/spatial/nodes/shared";

export interface ArchiveNodeData extends Record<string, unknown> {
  archive: ArchiveNodeModel;
  visibleOutputs: ResolvedArchiveOutput[];
  inheritedOutputCount: number;
  totalItemCount: number;
  nestedFolderCount: number;
  isConnectSource?: boolean;
  onZoomIntoArchive: (archiveId: string) => void;
  onOpenEditor: (archiveId: string) => void;
  onRename: (archiveId: string, title: string) => void;
  onAddOutput: (archiveId: string, label: string) => void;
  onRenameOutput: (archiveId: string, outputId: string, label: string) => void;
  onDeleteOutput: (archiveId: string, outputId: string) => void;
  onToggleInheritedOutputs: (archiveId: string, show: boolean) => void;
  onPushNoteFromOutput: (archiveId: string, outputId: string) => void;
  onUnarchive: (archiveId: string) => void;
}

export const ArchiveSpatialNode = React.memo(function ArchiveSpatialNode({
  data,
  selected,
}: NodeProps<Node<ArchiveNodeData>>) {
  const { archive, visibleOutputs, inheritedOutputCount, totalItemCount } = data;
  const previewHtml = useLivePassageHtml(archive.html);
  const [newOutputText, setNewOutputText] = useState("");
  const pointerDownRef = useRef<{ x: number; y: number } | null>(null);

  const submitNewOutput = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newOutputText.trim()) return;
    data.onAddOutput(archive.id, newOutputText.trim());
    setNewOutputText("");
  };

  return (
    <div
      data-archive-node={archive.id}
      className="group relative flex h-full w-full flex-col"
    >
      <NodeResizer
        minWidth={320}
        minHeight={240}
        isVisible={selected}
        lineClassName="!border-zinc-400"
        handleClassName="!h-2.5 !w-2.5 !rounded-xs !border !border-white !bg-zinc-700"
      />

      {/* Top/Bottom/Left/Right default card handles */}
      <Handle
        type="source"
        id="left"
        position={Position.Left}
        className="!z-20 !h-2.5 !w-2.5 !border-2 !border-white !bg-zinc-500"
      />
      <Handle
        type="source"
        id="top"
        position={Position.Top}
        className="!z-20 !h-2 !w-2 !border !border-white !bg-zinc-500"
      />
      <Handle
        type="source"
        id="right"
        position={Position.Right}
        className="!z-20 !h-2.5 !w-2.5 !border-2 !border-white !bg-zinc-700"
      />
      <Handle
        type="source"
        id="bottom"
        position={Position.Bottom}
        className="!z-20 !h-2 !w-2 !border !border-white !bg-zinc-500"
      />

      <div
        data-card-surface="archive"
        className={cn(
          "relative z-10 flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-zinc-200 bg-white shadow-sm transition-shadow",
          selected && "ring-2 ring-zinc-400/40 shadow-md",
          data.isConnectSource && "ring-2 ring-blue-500"
        )}
      >
        {/* Header Bar */}
        <div data-node-header className="flex shrink-0 cursor-grab items-center justify-between gap-2 border-b border-zinc-100 px-3 py-2 active:cursor-grabbing">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <Archive className="h-4 w-4 shrink-0 text-zinc-500" />
            <div className="min-w-0 flex-1">
              <DebouncedInlineInput
                aria-label={`Archive title for ${archive.title}`}
                value={archive.title}
                onCommit={(value) => data.onRename(archive.id, value || "Untitled Archive")}
                onMouseDown={(event) => event.stopPropagation()}
                placeholder="Archive title"
                className="nodrag block w-full truncate bg-transparent text-xs font-semibold text-zinc-900 focus:outline-none"
              />
              <p className="truncate text-[10px] text-zinc-500">
                Archive · {totalItemCount} item{totalItemCount === 1 ? "" : "s"}
                {data.nestedFolderCount > 0 && (
                  ` · ${data.nestedFolderCount} folder${data.nestedFolderCount === 1 ? "" : "s"}`
                )}
              </p>
            </div>
          </div>

          <div className="nodrag flex shrink-0 items-center gap-1">
            <NodeAction
              type="button"
              aria-label={`Zoom into archive ${archive.title}`}
              title="Zoom inside archive folder"
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                data.onZoomIntoArchive(archive.id);
              }}
              className="inline-flex items-center gap-1 rounded px-1.5 py-1 text-[10px] font-medium text-zinc-700 hover:bg-zinc-100 hover:text-zinc-950"
            >
              <FolderOpen className="h-3 w-3" />
              Open
            </NodeAction>

            <NodeAction
              type="button"
              aria-label={`Edit summary for ${archive.title}`}
              title="Edit archive summary & metadata (Enter)"
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                data.onOpenEditor(archive.id);
              }}
              className="rounded p-1 text-zinc-500 hover:bg-black/5 hover:text-zinc-900"
            >
              <Maximize2 className="h-3 w-3" />
            </NodeAction>

            <NodeAction
              type="button"
              aria-label={`Unarchive ${archive.title}`}
              title="Unarchive (restore items to canvas)"
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                data.onUnarchive(archive.id);
              }}
              className="rounded p-1 text-zinc-400 opacity-0 transition-opacity hover:bg-black/5 hover:text-zinc-900 group-hover:opacity-100"
            >
              <Ungroup className="h-3 w-3" />
            </NodeAction>
          </div>
        </div>

        {/* Front Summarization Note Preview (click to edit full TipTap summary with @mentions) */}
        <div
          className="nowheel min-h-[58px] flex-1 cursor-pointer overflow-y-auto px-3 py-2 text-[12px] leading-relaxed text-zinc-700 [&_code]:rounded [&_code]:bg-zinc-100 [&_code]:px-1 [&_p]:my-1 [&_span[data-archive-mention]]:inline-flex [&_span[data-archive-mention]]:items-center [&_span[data-archive-mention]]:rounded [&_span[data-archive-mention]]:bg-zinc-100 [&_span[data-archive-mention]]:px-1 [&_span[data-archive-mention]]:font-medium [&_span[data-archive-mention]]:text-zinc-800 [&_ul]:list-disc [&_ul]:pl-4"
          onMouseDown={(e) => {
            pointerDownRef.current = { x: e.clientX, y: e.clientY };
          }}
          onClick={(e) => {
            const p = pointerDownRef.current;
            if (p && Math.hypot(e.clientX - p.x, e.clientY - p.y) > 5) return;
          const passageElement = (e.target as HTMLElement | null)?.closest("[data-passage-link]");
          const passage = parsePassageLink(passageElement?.getAttribute("data-passage-link") || "");
          if (passage) { e.stopPropagation(); openPassage(passage); return; }
            data.onOpenEditor(archive.id);
          }}
          dangerouslySetInnerHTML={archive.plainText?.trim()
            ? { __html: previewHtml }
            : { __html: '<p class="text-zinc-400">Add a summary</p>' }}
        />

        {/* Typed Output Ports Strip (Own + Toggleable Inherited Child Outputs) */}
        <div className="shrink-0 border-t border-zinc-100">
          <div className="nodrag flex items-center justify-between px-3 py-1">
            <span className="text-[10px] font-medium text-zinc-500">
              Outputs
            </span>

            {inheritedOutputCount > 0 && (
              <button
                type="button"
                aria-label={`Toggle inherited outputs for ${archive.title}`}
                aria-pressed={archive.showInheritedOutputs}
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  data.onToggleInheritedOutputs(
                    archive.id,
                    !archive.showInheritedOutputs
                  );
                }}
                title="Show or hide inherited outputs"
                className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] text-zinc-500 hover:bg-zinc-100"
              >
                {archive.showInheritedOutputs ? (
                  <Eye className="h-2.5 w-2.5" />
                ) : (
                  <EyeOff className="h-2.5 w-2.5" />
                )}
                Inherited ({inheritedOutputCount})
              </button>
            )}
          </div>

          <div className="pb-1">
            {visibleOutputs.map((port) => (
              <div
                key={`${port.fromArchiveId}-${port.id}`}
                data-archive-output={port.id}
                data-inherited={port.inherited ? "true" : "false"}
                className="group/out relative flex items-center justify-between gap-1.5 px-3 py-1 transition-colors hover:bg-zinc-50"
              >
                {/* Left & Right Output Port Handles */}
                <Handle
                  type="source"
                  id={`out-left-${port.id}`}
                  position={Position.Left}
                  className={cn(
                    "!h-2.5 !w-2.5 !border-2 !border-white",
                    port.inherited ? "!bg-sky-600" : "!bg-zinc-500"
                  )}
                />
                <Handle
                  type="source"
                  id={`out-right-${port.id}`}
                  position={Position.Right}
                  className={cn(
                    "!h-2.5 !w-2.5 !border-2 !border-white",
                    port.inherited ? "!bg-sky-600" : "!bg-zinc-500"
                  )}
                />

                <div className="nodrag flex min-w-0 flex-1 items-center gap-1.5">
                  {port.inherited ? (
                    <div className="flex min-w-0 flex-1 items-center gap-1.5">
                      <span className="truncate text-[11px] font-medium text-zinc-800">
                        {port.label}
                      </span>
                      <span className="max-w-[45%] truncate text-[9px] text-zinc-500">
                        ↳ {port.fromArchiveTitle}
                      </span>
                    </div>
                  ) : (
                    <DebouncedInlineInput
                      aria-label={`Output port ${port.label}`}
                      value={port.label}
                      onCommit={(val) =>
                        data.onRenameOutput(
                          archive.id,
                          port.id,
                          val.trim() || "Output"
                        )
                      }
                      onMouseDown={(e) => e.stopPropagation()}
                      className="min-w-0 flex-1 truncate bg-transparent text-[11px] font-medium text-zinc-800 focus:outline-none"
                    />
                  )}
                </div>

                <div className="nodrag flex shrink-0 items-center gap-0.5">
                  <button
                    type="button"
                    aria-label={`Push note from output ${port.label}`}
                    title={`Spawn linked note from "${port.label}"`}
                    onMouseDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      data.onPushNoteFromOutput(archive.id, port.id);
                    }}
                    className="rounded p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-900"
                  >
                    <ArrowUpRight className="h-3 w-3" />
                  </button>
                  {!port.inherited && (
                    <button
                      type="button"
                      aria-label={`Remove output ${port.label}`}
                      onMouseDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        data.onDeleteOutput(archive.id, port.id);
                      }}
                      className="rounded p-0.5 text-zinc-400 opacity-0 transition-opacity hover:bg-red-50 hover:text-red-600 group-hover/out:opacity-100"
                    >
                      <X className="h-2.5 w-2.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          {/* Add new named output port inline */}
          <form
            onSubmit={submitNewOutput}
            onMouseDown={(e) => e.stopPropagation()}
            className="nodrag flex items-center gap-1 border-t border-zinc-100 px-3 py-1.5"
          >
            <Plus className="h-3 w-3 shrink-0 text-zinc-400" />
            <input
              aria-label={`Add output port for ${archive.title}`}
              value={newOutputText}
              onChange={(e) => setNewOutputText(e.target.value)}
              onKeyDown={(e) => e.stopPropagation()}
              placeholder="Add output…"
              className="min-w-0 flex-1 bg-transparent text-[11px] text-zinc-800 placeholder:text-zinc-400 focus:outline-none"
            />
          </form>
        </div>
      </div>
    </div>
  );
}, (prev, next) =>
  prev.selected === next.selected &&
  prev.data.archive === next.data.archive &&
  prev.data.visibleOutputs.length === next.data.visibleOutputs.length &&
  prev.data.visibleOutputs.every(
    (o, i) =>
      o.id === next.data.visibleOutputs[i]?.id &&
      o.label === next.data.visibleOutputs[i]?.label
  ) &&
  prev.data.inheritedOutputCount === next.data.inheritedOutputCount &&
  prev.data.totalItemCount === next.data.totalItemCount &&
  prev.data.nestedFolderCount === next.data.nestedFolderCount &&
  prev.data.isConnectSource === next.data.isConnectSource
);

