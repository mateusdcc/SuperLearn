import React, { useState } from "react";
import { Node, NodeProps, NodeResizer } from "@xyflow/react";
import { Layers, Maximize2, Palette, Trash2, Ungroup } from "lucide-react";
import type { CardColor } from "@/types/investigation";
import { cn } from "@/lib/utils";
import {
  CARD_PALETTES,
  CanvasReaderDetail,
  DebouncedInlineInput,
  NodeAction,
} from "@/components/spatial/nodes/shared";

export interface GroupNodeData extends Record<string, unknown> {
  groupId: string;
  title: string;
  color: CardColor;
  memberCount: number;
  onRename: (groupId: string, title: string) => void;
  onCycleColor: (groupId: string) => void;
  onDelete: (groupId: string) => void;
}

export const GroupSectionNode = React.memo(function GroupSectionNode({
  data,
  selected,
}: NodeProps<Node<GroupNodeData>>) {
  const palette = CARD_PALETTES[data.color] || CARD_PALETTES.sky;

  return (
    <div
      className={cn(
        "group relative h-full w-full rounded-xl border transition-colors",
        palette.group,
        selected && "ring-2 ring-zinc-900/20"
      )}
    >
      <NodeResizer
        minWidth={300}
        minHeight={220}
        isVisible={selected}
        lineClassName="!border-zinc-400"
        handleClassName="!h-2.5 !w-2.5 !rounded-xs !border !border-white !bg-zinc-700"
      />

      <div data-node-header className="absolute -top-3.5 left-3 flex items-center gap-1.5">
        <DebouncedInlineInput
          value={data.title}
          onCommit={(val) => data.onRename(data.groupId, val)}
          onMouseDown={(e) => e.stopPropagation()}
          className={cn(
            "nodrag rounded-md px-2.5 py-0.5 text-xs font-medium shadow-xs focus:outline-none focus:ring-2 focus:ring-zinc-900/25",
            palette.chip
          )}
          style={{
            width: `${Math.max(12, Math.min(34, data.title.length + 2))}ch`,
          }}
        />
        <span className="rounded bg-white/90 px-1.5 py-0.5 font-mono text-[10px] text-zinc-500 shadow-2xs">
          {data.memberCount}
        </span>
      </div>

      <div className="absolute right-2.5 top-2 flex items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
        <NodeAction
          type="button"
          title="Cycle color (C)"
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            data.onCycleColor(data.groupId);
          }}
          className="nodrag rounded p-1 text-zinc-500 hover:bg-white/80 hover:text-zinc-900"
        >
          <Palette className="h-3.5 w-3.5" />
        </NodeAction>
        <NodeAction
          type="button"
          title="Ungroup section (keeps cards)"
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            data.onDelete(data.groupId);
          }}
          className="nodrag rounded p-1 text-zinc-500 hover:bg-white/80 hover:text-red-600"
        >
          <Ungroup className="h-3.5 w-3.5" />
        </NodeAction>
      </div>
    </div>
  );
}, (prev, next) =>
  prev.selected === next.selected &&
  prev.data.groupId === next.data.groupId &&
  prev.data.title === next.data.title &&
  prev.data.color === next.data.color &&
  prev.data.memberCount === next.data.memberCount
);

