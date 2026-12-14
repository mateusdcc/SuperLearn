import React, { useEffect, useRef, useState } from "react";
import {
  BaseEdge,
  Edge,
  EdgeLabelRenderer,
  EdgeProps,
  getBezierPath,
} from "@xyflow/react";
import { ArrowLeftRight, Check, Pencil, Trash2 } from "lucide-react";
import { EvidenceEdgeKind } from "@/types/investigation";
import { cn } from "@/lib/utils";

export interface SemanticEdgeData extends Record<string, unknown> {
  label: string;
  kind: EvidenceEdgeKind;
  resolvedHandles?: string;
  forceEditing?: boolean;
  onDoneEditing?: () => void;
  onOpenContextMenu?: (e: React.MouseEvent, edgeId: string) => void;
  onRename: (edgeId: string, label: string) => void;
  onChangeKind: (edgeId: string, kind: EvidenceEdgeKind) => void;
  onReverse: (edgeId: string) => void;
  onDelete: (edgeId: string) => void;
}

const KINDS: { kind: EvidenceEdgeKind; dot: string; label: string }[] = [
  { kind: "SUPPORTS", dot: "bg-emerald-500", label: "Supports" },
  { kind: "PROVES", dot: "bg-zinc-900", label: "Proves" },
  { kind: "DERIVES", dot: "bg-indigo-500", label: "Derives" },
  { kind: "CITES", dot: "bg-blue-500", label: "Cites" },
  { kind: "CONTRADICTS", dot: "bg-red-500", label: "Contradicts" },
];

export const SemanticEdge = React.memo(function SemanticEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  style,
  markerEnd,
  selected,
  data,
}: EdgeProps<Edge<SemanticEdgeData>>) {
  const [edgePath, labelX, labelY] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
  });

  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(data?.label || "");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setDraft(data?.label || "");
  }, [data?.label]);

  useEffect(() => {
    if (data?.forceEditing) {
      setEditing(true);
    }
  }, [data?.forceEditing]);

  useEffect(() => {
    if (!selected && !data?.forceEditing) setEditing(false);
  }, [selected, data?.forceEditing]);

  useEffect(() => {
    if (editing) {
      setTimeout(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      }, 15);
    }
  }, [editing]);

  const finishEdit = () => {
    setEditing(false);
    data?.onDoneEditing?.();
  };

  const commit = () => {
    const trimmed = draft.trim();
    if (trimmed && trimmed !== data?.label) {
      data?.onRename(id, trimmed);
    }
    finishEdit();
  };

  return (
    <>
      <BaseEdge id={id} path={edgePath} style={style} markerEnd={markerEnd} />
      <EdgeLabelRenderer>
        <div
          data-testid={`edge-label-${id}`}
          data-edge-handles={data?.resolvedHandles || ""}
          style={{
            position: "absolute",
            transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
            pointerEvents: "all",
          }}
          className="nodrag nopan z-30"
        >
          {editing ? (
            <div
              onClick={(e) => e.stopPropagation()}
              onMouseDown={(e) => e.stopPropagation()}
              className="flex flex-col gap-1.5 rounded-lg border border-zinc-300 bg-white p-2 shadow-lg"
            >
              <div className="flex items-center gap-1">
                <input
                  ref={inputRef}
                  aria-label="Link label"
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === "Enter") {
                      e.preventDefault();
                      commit();
                    } else if (e.key === "Escape") {
                      setDraft(data?.label || "");
                      finishEdit();
                    }
                  }}
                  placeholder="Describe how these connect..."
                  className="h-6 w-48 rounded border border-zinc-200 px-2 text-[11px] text-zinc-900 focus:border-zinc-500 focus:outline-none"
                />
                <button
                  type="button"
                  title="Save label"
                  onClick={commit}
                  className="rounded bg-zinc-900 p-1 text-white hover:bg-zinc-800"
                >
                  <Check className="h-3 w-3" />
                </button>
              </div>

              <div className="flex items-center justify-between gap-1">
                <div className="flex items-center gap-1">
                  {KINDS.map((k) => (
                    <button
                      key={k.kind}
                      type="button"
                      title={k.label}
                      onClick={() => data?.onChangeKind(id, k.kind)}
                      className={cn(
                        "flex h-4 w-4 items-center justify-center rounded-full border transition-transform hover:scale-110",
                        data?.kind === k.kind
                          ? "border-zinc-900 ring-1 ring-zinc-400"
                          : "border-transparent"
                      )}
                    >
                      <span className={cn("h-2.5 w-2.5 rounded-full", k.dot)} />
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-0.5">
                  <button
                    type="button"
                    title="Reverse direction"
                    onClick={() => data?.onReverse(id)}
                    className="rounded p-1 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900"
                  >
                    <ArrowLeftRight className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    title="Delete link"
                    onClick={() => data?.onDelete(id)}
                    className="rounded p-1 text-zinc-500 hover:bg-red-50 hover:text-red-600"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                data?.onOpenContextMenu?.(e, id);
              }}
              onDoubleClick={(e) => {
                e.stopPropagation();
                setEditing(true);
              }}
              className={cn(
                "group inline-flex cursor-pointer items-center gap-1 rounded-full border bg-white/95 px-2 py-0.5 text-[10px] font-medium text-zinc-600 shadow-2xs transition-all",
                selected
                  ? "border-zinc-400 text-zinc-950 shadow-sm"
                  : "border-zinc-200/90 hover:border-zinc-300"
              )}
            >
              <span className="max-w-[170px] truncate">
                {data?.label || "link"}
              </span>

              {selected && (
                <span className="ml-0.5 inline-flex items-center gap-0.5 border-l border-zinc-200 pl-1">
                  <button
                    type="button"
                    aria-label="Edit link"
                    title="Rename or style link"
                    onMouseDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      setEditing(true);
                    }}
                    className="rounded p-0.5 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900"
                  >
                    <Pencil className="h-2.5 w-2.5" />
                  </button>
                  <button
                    type="button"
                    aria-label="Reverse link"
                    title="Reverse link direction"
                    onMouseDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      data?.onReverse(id);
                    }}
                    className="rounded p-0.5 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900"
                  >
                    <ArrowLeftRight className="h-2.5 w-2.5" />
                  </button>
                  <button
                    type="button"
                    aria-label="Delete link"
                    title="Delete link"
                    onMouseDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      data?.onDelete(id);
                    }}
                    className="rounded p-0.5 text-zinc-500 hover:bg-red-50 hover:text-red-600"
                  >
                    <Trash2 className="h-2.5 w-2.5" />
                  </button>
                </span>
              )}
            </div>
          )}
        </div>
      </EdgeLabelRenderer>
    </>
  );
}, (prev, next) =>
  prev.id === next.id &&
  prev.sourceX === next.sourceX &&
  prev.sourceY === next.sourceY &&
  prev.targetX === next.targetX &&
  prev.targetY === next.targetY &&
  prev.sourcePosition === next.sourcePosition &&
  prev.targetPosition === next.targetPosition &&
  prev.selected === next.selected &&
  prev.data?.label === next.data?.label &&
  prev.data?.kind === next.data?.kind &&
  prev.data?.resolvedHandles === next.data?.resolvedHandles &&
  prev.data?.forceEditing === next.data?.forceEditing
);
