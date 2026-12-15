import React, { useState } from "react";
import { Handle, Node, NodeProps, NodeResizer, Position } from "@xyflow/react";
import {
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronUp,
  Link2,
  Palette,
  Plus,
  Target,
  Trash2,
  X,
} from "lucide-react";
import type { CardColor, GoalNodeModel } from "@/types/investigation";
import { cn } from "@/lib/utils";
import {
  CARD_PALETTES,
  CanvasReaderDetail,
  DebouncedInlineInput,
  NodeAction,
} from "@/components/spatial/nodes/shared";

export interface GoalNodeData extends Record<string, unknown> {
  goal: GoalNodeModel;
  color: CardColor;
  isConnectSource?: boolean;
  onRenameTitle: (goalId: string, title: string) => void;
  onAddItem: (goalId: string, text: string) => void;
  onToggleItem: (goalId: string, itemId: string, completed: boolean) => void;
  onEditItem: (goalId: string, itemId: string, text: string) => void;
  onDeleteItem: (goalId: string, itemId: string) => void;
  onPushNote: (goalId: string, itemId: string) => void;
  onCycleColor: (goalId: string) => void;
  onDeleteGoal: (goalId: string) => void;
}

export const GoalChecklistNode = React.memo(function GoalChecklistNode({
  data,
  selected,
}: NodeProps<Node<GoalNodeData>>) {
  const { goal } = data;
  const palette = CARD_PALETTES[data.color] || CARD_PALETTES.yellow;
  const [newItemText, setNewItemText] = useState("");

  const doneCount = goal.items.filter((it) => it.completed).length;

  const submitNewItem = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newItemText.trim()) return;
    data.onAddItem(goal.id, newItemText.trim());
    setNewItemText("");
  };

  return (
    <div
      className={cn(
        "group flex h-full w-full flex-col rounded-xl border shadow-xs transition-shadow",
        palette.card,
        selected && "ring-2 ring-zinc-900/20 shadow-md",
        data.isConnectSource && "ring-2 ring-blue-500"
      )}
    >
      <NodeResizer
        minWidth={280}
        minHeight={180}
        isVisible={selected}
        lineClassName="!border-zinc-400"
        handleClassName="!h-2.5 !w-2.5 !rounded-xs !border !border-white !bg-zinc-700"
      />

      <Handle
        type="source"
        id="left"
        position={Position.Left}
        className="!h-2 !w-2 !border !border-white !bg-amber-600"
      />
      <Handle
        type="source"
        id="right"
        position={Position.Right}
        className="!h-2 !w-2 !border !border-white !bg-amber-600"
      />
      <Handle
        type="source"
        id="top"
        position={Position.Top}
        className="!h-2 !w-2 !border !border-white !bg-amber-600"
      />
      <Handle
        type="source"
        id="bottom"
        position={Position.Bottom}
        className="!h-2 !w-2 !border !border-white !bg-amber-600"
      />

      {/* Goal Header */}
      <div data-node-header className="flex shrink-0 cursor-grab items-center justify-between gap-2 border-b border-black/5 px-3 py-2 active:cursor-grabbing">
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          <Target className="h-3.5 w-3.5 shrink-0 text-amber-700" />
          <DebouncedInlineInput
            value={goal.title}
            onCommit={(val) => data.onRenameTitle(goal.id, val)}
            onMouseDown={(e) => e.stopPropagation()}
            placeholder="Goal title..."
            className="nodrag w-full truncate bg-transparent text-xs font-bold tracking-tight text-zinc-900 focus:outline-none"
          />
        </div>

        <div className="nodrag flex shrink-0 items-center gap-1">
          <span className="font-mono text-[10px] text-zinc-500">
            {doneCount}/{goal.items.length}
          </span>
          <NodeAction
            type="button"
            title="Cycle color (C)"
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              data.onCycleColor(goal.id);
            }}
            className="rounded p-1 text-zinc-500 opacity-0 transition-opacity hover:bg-black/5 hover:text-zinc-900 group-hover:opacity-100"
          >
            <Palette className="h-3 w-3" />
          </NodeAction>
          <NodeAction
            type="button"
            title="Delete goal node"
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              data.onDeleteGoal(goal.id);
            }}
            className="rounded p-1 text-zinc-500 opacity-0 transition-opacity hover:bg-red-50 hover:text-red-600 group-hover:opacity-100"
          >
            <Trash2 className="h-3 w-3" />
          </NodeAction>
        </div>
      </div>

      {/* Checklist Sub-items — EACH has its own Left + Right handles AND Push Note button! */}
      <div className="nodrag nowheel flex-1 space-y-1 overflow-y-auto py-2">
        {goal.items.map((item) => (
          <div
            key={item.id}
            className="group/item relative flex items-center gap-2 px-3 py-1 hover:bg-black/[0.03]"
          >
            {/* Dedicated left/right per-item handles so edges attach directly to the exact sub-goal! */}
            <Handle
              type="source"
              id={`item-left-${item.id}`}
              position={Position.Left}
              className="!-left-1.5 !h-2 !w-2 !border !border-white !bg-amber-600"
            />
            <Handle
              type="source"
              id={`item-right-${item.id}`}
              position={Position.Right}
              className="!-right-1.5 !h-2 !w-2 !border !border-white !bg-amber-600"
            />

            <button
              type="button"
              aria-label={`Check goal item ${item.text}`}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                data.onToggleItem(goal.id, item.id, !item.completed);
              }}
              className={cn(
                "flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded border transition-colors",
                item.completed
                  ? "border-zinc-900 bg-zinc-900 text-white"
                  : "border-zinc-400 bg-white/80 hover:border-zinc-700"
              )}
            >
              {item.completed && <Check className="h-2.5 w-2.5" />}
            </button>

            <DebouncedInlineInput
              value={item.text}
              onCommit={(val) => data.onEditItem(goal.id, item.id, val)}
              onMouseDown={(e) => e.stopPropagation()}
              className={cn(
                "min-w-0 flex-1 bg-transparent text-[11.5px] text-zinc-800 focus:outline-none",
                item.completed && "text-zinc-400 line-through"
              )}
            />

            <button
              type="button"
              aria-label={`Push note from ${item.text}`}
              title="Push linked note for this goal item"
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                data.onPushNote(goal.id, item.id);
              }}
              className="inline-flex shrink-0 items-center gap-0.5 rounded bg-white/85 px-1.5 py-0.5 text-[10px] font-medium text-zinc-600 shadow-2xs transition-colors hover:bg-zinc-900 hover:text-white"
            >
              <ArrowUpRight className="h-2.5 w-2.5" />
              Note
            </button>

            <button
              type="button"
              title="Remove item"
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                data.onDeleteItem(goal.id, item.id);
              }}
              className="rounded p-0.5 text-zinc-400 opacity-0 transition-opacity hover:text-red-600 group-hover/item:opacity-100"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        ))}
      </div>

      {/* Add new goal bullet */}
      <form
        onSubmit={submitNewItem}
        className="nodrag flex shrink-0 items-center gap-1.5 border-t border-black/5 px-3 py-1.5"
      >
        <Plus className="h-3 w-3 shrink-0 text-zinc-400" />
        <input
          value={newItemText}
          onChange={(e) => setNewItemText(e.target.value)}
          onMouseDown={(e) => e.stopPropagation()}
          placeholder="Add sub-question & press Enter..."
          className="h-5 flex-1 bg-transparent text-[11px] text-zinc-700 placeholder:text-zinc-400 focus:outline-none"
        />
      </form>
    </div>
  );
}, (prev, next) =>
  prev.selected === next.selected &&
  prev.data.goal === next.data.goal &&
  prev.data.color === next.data.color &&
  prev.data.isConnectSource === next.data.isConnectSource
);

