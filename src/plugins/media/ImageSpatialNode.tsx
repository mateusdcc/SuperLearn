import React, { useState } from "react";
import { Handle, Node, NodeProps, NodeResizer, Position } from "@xyflow/react";
import {
  ChevronDown,
  ChevronUp,
  Image as ImageIcon,
  Link2,
  Maximize2,
  Palette,
  Trash2,
} from "lucide-react";
import type { CanvasImageModel, CardColor } from "@/types/investigation";
import { resolveVaultAssetUrl } from "@/services/tauriBridge";
import { cn } from "@/lib/utils";
import {
  CARD_PALETTES,
  CanvasReaderDetail,
  DebouncedInlineInput,
  NodeAction,
} from "@/components/spatial/nodes/shared";

export interface ImageNodeData extends Record<string, unknown> {
  image: CanvasImageModel;
  color: CardColor;
  collapsed?: boolean;
  isConnectSource?: boolean;
  onOpenInspector: (imageId: string) => void;
  onRename: (imageId: string, title: string) => void;
  onCycleColor: (imageId: string) => void;
  onToggleCollapse: (imageId: string) => void;
  onDelete: (imageId: string) => void;
}

export const ImageSpatialNode = React.memo(function ImageSpatialNode({
  data,
  selected,
}: NodeProps<Node<ImageNodeData>>) {
  const { image } = data;
  const palette = CARD_PALETTES[data.color] || CARD_PALETTES.white;
  const resolvedUrl = resolveVaultAssetUrl(image.src);

  return (
    <div
      onDoubleClick={() => data.onOpenInspector(image.id)}
      className={cn(
        "group flex h-full w-full flex-col overflow-hidden rounded-xl border shadow-xs transition-shadow",
        palette.card,
        selected && "ring-2 ring-zinc-900/20 shadow-md",
        data.isConnectSource && "ring-2 ring-blue-500"
      )}
    >
      <NodeResizer
        minWidth={180}
        minHeight={data.collapsed ? 48 : 140}
        isVisible={selected}
        lineClassName="!border-zinc-400"
        handleClassName="!h-2.5 !w-2.5 !rounded-xs !border !border-white !bg-zinc-700"
      />

      <Handle
        type="source"
        id="left"
        position={Position.Left}
        className="!h-2.5 !w-2.5 !border-2 !border-white !bg-zinc-700"
      />
      <Handle
        type="source"
        id="top"
        position={Position.Top}
        className="!h-2 !w-2 !border !border-white !bg-zinc-700"
      />
      <Handle
        type="source"
        id="right"
        position={Position.Right}
        className="!h-2.5 !w-2.5 !border-2 !border-white !bg-zinc-700"
      />
      <Handle
        type="source"
        id="bottom"
        position={Position.Bottom}
        className="!h-2 !w-2 !border !border-white !bg-zinc-700"
      />

      <div
        data-node-header
        className="flex h-8 shrink-0 cursor-grab items-center justify-between gap-1.5 px-3 pt-0.5 active:cursor-grabbing"
      >
        <div className="flex min-w-0 items-center gap-1.5">
          <ImageIcon className="h-3 w-3 shrink-0 text-zinc-500" />
          <DebouncedInlineInput
            value={image.title}
            onCommit={(val) => data.onRename(image.id, val)}
            onMouseDown={(e) => e.stopPropagation()}
            style={{
              width: `${Math.max(8, Math.min(26, image.title.length + 1))}ch`,
            }}
            className="nodrag max-w-full truncate bg-transparent text-xs font-semibold text-zinc-900 focus:outline-none"
          />
        </div>

        <div className="nodrag flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
          <NodeAction
            type="button"
            title="Cycle color (C)"
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              data.onCycleColor(image.id);
            }}
            className="rounded p-1 text-zinc-500 hover:bg-black/5 hover:text-zinc-900"
          >
            <Palette className="h-3 w-3" />
          </NodeAction>
          <NodeAction
            type="button"
            title={data.collapsed ? "Expand image (M)" : "Collapse image (M)"}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              data.onToggleCollapse(image.id);
            }}
            className="rounded p-1 text-zinc-500 hover:bg-black/5 hover:text-zinc-900"
          >
            {data.collapsed ? (
              <ChevronDown className="h-3 w-3" />
            ) : (
              <ChevronUp className="h-3 w-3" />
            )}
          </NodeAction>
          <NodeAction
            type="button"
            title="Inspect image"
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              data.onOpenInspector(image.id);
            }}
            className="rounded p-1 text-zinc-500 hover:bg-black/5 hover:text-zinc-900"
          >
            <Maximize2 className="h-3 w-3" />
          </NodeAction>
          <NodeAction
            type="button"
            title="Delete image"
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              data.onDelete(image.id);
            }}
            className="rounded p-1 text-zinc-500 hover:bg-red-50 hover:text-red-600"
          >
            <Trash2 className="h-3 w-3" />
          </NodeAction>
        </div>
      </div>

      {!data.collapsed && (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden px-2 pb-2">
          <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-lg bg-zinc-100/80">
            <img
              src={resolvedUrl}
              alt={image.title}
              draggable={false}
              className="max-h-full max-w-full object-contain select-none"
            />
          </div>
          {image.caption && (
            <p className="mt-1.5 line-clamp-2 px-1 text-[11px] leading-snug text-zinc-600">
              {image.caption}
            </p>
          )}
        </div>
      )}
    </div>
  );
}, (prev, next) =>
  prev.selected === next.selected &&
  prev.data.image === next.data.image &&
  prev.data.color === next.data.color &&
  prev.data.collapsed === next.data.collapsed &&
  prev.data.isConnectSource === next.data.isConnectSource
);

