import { createContext, useContext, useLayoutEffect } from "react";
import { Handle, NodeResizer, Position, useUpdateNodeInternals, type Node, type NodeProps } from "@xyflow/react";
import { ChevronLeft, ChevronRight, Layers, Lock, Unlock, X } from "lucide-react";
import type { ArchiveNodeModel } from "@/types/investigation";
import { cn } from "@/lib/utils";

export const StackRingContext = createContext<{ id: string; unlocked: boolean } | null>(null);

export interface StackMember {
  id: string;
  title: string;
  hidden: boolean;
}

export interface StackNoteData extends Record<string, unknown> {
  stack: ArchiveNodeModel;
  members: StackMember[];
  activeId?: string;
  onLock: (id: string, unlocked: boolean) => void;
  onSelect: (stackId: string, cardId: string) => void;
  onRelease: (stackId: string, cardId: string) => void;
}

export function StackNoteNode({ id, selected, data }: NodeProps<Node<StackNoteData>>) {
  const { stack, members, activeId, onLock, onSelect, onRelease } = data;
  const ring = useContext(StackRingContext);
  const unlocked = ring?.id === id ? ring.unlocked : selected;
  const updateInternals = useUpdateNodeInternals();
  const index = members.findIndex((item) => item.id === activeId);
  const outputs = members.filter((item) => !item.hidden);
  const outputsKey = outputs.map(({ id, title }) => `${id}:${title}`).join("|");

  function flip(delta: number) {
    if (members.length < 2) return;
    onSelect(id, members[(index + delta + members.length) % members.length].id);
  }

  useLayoutEffect(() => {
    updateInternals(id);
  }, [id, outputsKey, updateInternals]);


  return (
    <div data-stack-id={id} data-stack-unlocked={unlocked} data-testid={`stack-note-${id}`}
      className={cn("stack-note nowheel relative flex h-full flex-col rounded-xl border bg-zinc-50 shadow-sm",
        unlocked ? "border-zinc-500 ring-2 ring-zinc-300/80" : selected ? "border-zinc-600" : "border-zinc-300")}>
      <NodeResizer isVisible={selected} minWidth={335} minHeight={300} />
      <Handle type="target" id="left" position={Position.Left} />
      <Handle type="target" id="top" position={Position.Top} />
      <Handle type="source" id="right" position={Position.Right} />
      <div data-stack-header className="nowheel relative z-10 flex h-12 shrink-0 items-center gap-2 rounded-t-xl border-b border-zinc-200 bg-white px-3 text-zinc-800">
        <Layers className="size-4 shrink-0 text-zinc-500" />
        <span className="min-w-0 flex-1 truncate text-xs font-semibold">{stack.title}</span>
        <button type="button" className="nodrag p-1" aria-label="Previous stack card" disabled={members.length < 2}
          onClick={() => flip(-1)}><ChevronLeft className="size-4" /></button>
        <span className="min-w-8 text-center font-mono text-[10px]">{index + 1}/{members.length}</span>
        <button type="button" className="nodrag p-1" aria-label="Next stack card" disabled={members.length < 2}
          onClick={() => flip(1)}><ChevronRight className="size-4" /></button>
        {activeId && <button type="button" className="nodrag p-1" aria-label="Remove card from stack"
          title="Move current card out onto the canvas" onClick={() => onRelease(id, activeId)}><X className="size-3.5" /></button>}
        <button type="button" className="nodrag p-1" aria-label={unlocked ? "Lock stack" : "Unlock stack"}
          aria-pressed={unlocked} onClick={(event) => { event.stopPropagation(); onLock(id, !unlocked); }}>
          {unlocked ? <Unlock className="size-4 text-zinc-500" /> : <Lock className="size-4" />}
        </button>
      </div>
      <div className="relative flex min-h-0 flex-1 items-center justify-center">
        {members.length > 1 && <div className="stack-card-depth" aria-hidden="true" />}
        {members.length === 0 && <span className="text-xs text-zinc-500">Drop a canvas card into this stack</span>}
      </div>
      {outputs.length > 0 && (
        <div className={cn("nowheel relative z-10 grid h-10 shrink-0 border-t border-zinc-200 bg-white/90 px-1", outputs.length > 8 && "overflow-x-auto overflow-y-hidden")}
          style={{ gridTemplateColumns: `repeat(${outputs.length}, minmax(${outputs.length > 8 ? "72px" : "0"}, 1fr))` }}>
          {outputs.map((item) => (
            <div key={item.id} className="relative flex min-w-0 items-center justify-center">
              <button type="button" title={item.title} onClick={() => onSelect(id, item.id)}
                className="nodrag w-full truncate px-1 pb-1 text-[9px] text-zinc-700 hover:text-zinc-950">{item.title}</button>
              <Handle type="source" id={`stack-${item.id}`} position={Position.Bottom} style={{ left: "50%", bottom: outputs.length > 8 ? 2 : -3 }}
                aria-label={`Output ${item.title}`} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
