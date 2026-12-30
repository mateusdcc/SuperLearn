import { useLivePassageHtml } from "@/plugins/passages/useLivePassageHtml";
import { parsePassageLink } from "@/plugins/passages/passageModel";
import { openPassage } from "@/plugins/passages/passageNavigation";
import { previewNoteMath } from "./math/previewNoteMath";
import React, { useLayoutEffect, useMemo, useRef } from "react";
import { Handle, Node, NodeProps, NodeResizer, Position } from "@xyflow/react";
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  FileText,
  Maximize2,
  Palette,
  Target,
  Trash2,
} from "lucide-react";
import type { CardColor, FieldNote } from "@/types/investigation";
import { useInvestigationStore } from "@/store/useInvestigationStore";
import {
  getNoteAggregators,
  getNoteBrokenAggregators,
  resolveAggregatorDestination,
} from "@/lib/aggregators";
import { normalizeMarkdownChecklists } from "@/lib/noteSubgoals";
import { navigateToVaultMention } from "@/lib/vaultMentions";
import { resolveHtmlVaultAssets } from "@/services/tauriBridge";
import { cn } from "@/lib/utils";
import {
  CARD_PALETTES,
  DebouncedInlineInput,
  NodeAction,
} from "@/components/spatial/nodes/shared";

export interface NoteNodeData extends Record<string, unknown> {
  note: FieldNote;
  color: CardColor;
  collapsed?: boolean;
  isConnectSource?: boolean;
  onOpenEditor: (noteId: string) => void;
  onRename: (noteId: string, title: string) => void;
  onCycleColor: (noteId: string) => void;
  onToggleCollapse: (noteId: string) => void;
  onDelete: (noteId: string) => void;
}

export const NoteSpatialNode = React.memo(function NoteSpatialNode({
  data,
  selected,
}: NodeProps<Node<NoteNodeData>>) {
  const { note } = data;
  const palette = CARD_PALETTES[data.color] || CARD_PALETTES.sage;
  const pointerDownRef = useRef<{ x: number; y: number } | null>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const math = useInvestigationStore((s) => s.appSettings.noteMath);
  const previewHtml = useLivePassageHtml(note.html, !data.collapsed);
  useLayoutEffect(() => {
    const content = contentRef.current;
    if (!content || data.collapsed) return;
    content.innerHTML = resolveHtmlVaultAssets(normalizeMarkdownChecklists(previewHtml));
    if (previewHtml.includes("$")) previewNoteMath(content, math, note.mathRenderer);
  }, [previewHtml, note.mathRenderer, math, data.collapsed]);

  const cases = useInvestigationStore((s) => s.cases);
  const sessions = useInvestigationStore((s) => s.sessions);
  const activeCaseId = useInvestigationStore((s) => s.activeCaseId);

  const aggregatorStatus = useMemo(() => {
    const atts = getNoteAggregators(note);
    if (atts.length === 0) return null;
    const broken = getNoteBrokenAggregators(note, activeCaseId, cases, sessions);
    if (broken.length > 0) {
      return { broken: true as const, items: broken };
    }
    const first = resolveAggregatorDestination(
      atts[0],
      note.id,
      activeCaseId,
      cases,
      sessions
    );
    return {
      broken: false as const,
      targetLabel:
        first.status === "valid"
          ? first.isCurrentCanvas
            ? "Current canvas"
            : first.destination.pathLabel
          : "",
      count: atts.length,
    };
  }, [note, activeCaseId, cases, sessions]);

  return (
    <div
      onDoubleClick={() => data.onOpenEditor(note.id)}
      className={cn(
        "group flex h-full w-full flex-col rounded-xl border shadow-xs transition-shadow",
        palette.card,
        selected && "ring-2 ring-zinc-900/20 shadow-md",
        data.isConnectSource && "ring-2 ring-blue-500"
      )}
    >
      <NodeResizer
        minWidth={220}
        minHeight={data.collapsed ? 52 : 150}
        isVisible={selected}
        lineClassName="!border-zinc-400"
        handleClassName="!h-2.5 !w-2.5 !rounded-xs !border !border-white !bg-zinc-700"
      />

      {/* Bidirectional handles on all 4 sides */}
      <Handle
        type="source"
        id="left"
        position={Position.Left}
        className="!h-2.5 !w-2.5 !border-2 !border-white !bg-emerald-600"
      />
      <Handle
        type="source"
        id="top"
        position={Position.Top}
        className="!h-2 !w-2 !border !border-white !bg-emerald-600"
      />
      <Handle
        type="source"
        id="right"
        position={Position.Right}
        className="!h-2.5 !w-2.5 !border-2 !border-white !bg-emerald-700"
      />
      <Handle
        type="source"
        id="bottom"
        position={Position.Bottom}
        className="!h-2 !w-2 !border !border-white !bg-emerald-700"
      />

      <div data-node-header className="flex h-8 shrink-0 cursor-grab items-center justify-between gap-1.5 px-3 pt-1 active:cursor-grabbing">
        <div className="flex min-w-0 items-center gap-1.5">
          <FileText className="h-3 w-3 shrink-0 text-emerald-700/75" />
          <DebouncedInlineInput
            value={note.title}
            onCommit={(val) => data.onRename(note.id, val)}
            onMouseDown={(e) => e.stopPropagation()}
            style={{
              width: `${Math.max(8, Math.min(26, note.title.length + 1))}ch`,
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
              data.onCycleColor(note.id);
            }}
            className="rounded p-1 text-zinc-500 hover:bg-black/5 hover:text-zinc-900"
          >
            <Palette className="h-3 w-3" />
          </NodeAction>
          <NodeAction
            type="button"
            title={data.collapsed ? "Expand note (M)" : "Collapse note (M)"}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              data.onToggleCollapse(note.id);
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
            title="Edit in note sheet (Enter)"
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              data.onOpenEditor(note.id);
            }}
            className="rounded p-1 text-zinc-500 hover:bg-black/5 hover:text-zinc-900"
          >
            <Maximize2 className="h-3 w-3" />
          </NodeAction>
          <NodeAction
            type="button"
            title="Delete note"
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              data.onDelete(note.id);
            }}
            className="rounded p-1 text-zinc-500 hover:bg-red-50 hover:text-red-600"
          >
            <Trash2 className="h-3 w-3" />
          </NodeAction>
        </div>
      </div>

      {aggregatorStatus && !data.collapsed && (
        <button
          type="button"
          data-testid={
            aggregatorStatus.broken
              ? "note-card-broken-aggregator"
              : "note-card-aggregator-badge"
          }
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            data.onOpenEditor(note.id);
            requestAnimationFrame(() =>
              window.dispatchEvent(
                new CustomEvent("superlearn:note-info", { detail: note.id })
              )
            );
          }}
          className={cn(
            "nodrag mx-3 mb-1 flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-left text-[10.5px] font-medium transition-colors",
            aggregatorStatus.broken
              ? "border-red-300 bg-red-50 text-red-800 hover:bg-red-100"
              : "border-zinc-200/80 bg-white/75 text-zinc-600 hover:bg-white"
          )}
        >
          {aggregatorStatus.broken ? (
            <>
              <AlertTriangle className="h-3 w-3 shrink-0 text-red-600" />
              <span className="truncate">
                Broken aggregator target ({aggregatorStatus.items[0].lastKnownTitle})
              </span>
            </>
          ) : (
            <>
              <Target className="h-3 w-3 shrink-0 text-emerald-700/80" />
              <span className="truncate">
                Aggregates → {aggregatorStatus.targetLabel}
              </span>
            </>
          )}
        </button>
      )}

      <div
        className={cn(
          "note-checklist-preview nowheel min-h-0 flex-1 cursor-grab overflow-y-auto rounded-b-xl px-3.5 pb-3 pt-1 text-[12px] leading-relaxed text-zinc-700 active:cursor-grabbing [&_blockquote]:border-l-2 [&_blockquote]:border-zinc-300 [&_blockquote]:pl-2.5 [&_code]:rounded [&_code]:bg-black/5 [&_code]:px-1 [&_img]:my-1.5 [&_img]:max-w-full [&_img]:rounded-lg [&_img]:border [&_img]:border-black/10 [&_mark]:rounded-xs [&_mark]:bg-[#fef08a] [&_mark]:px-0.5 [&_mark]:text-zinc-900 [&_p]:my-1 [&_ul]:list-disc [&_ul]:pl-4",
          data.collapsed && "hidden"
        )}
        onMouseDown={(e) => {
          pointerDownRef.current = { x: e.clientX, y: e.clientY };
        }}
        onClick={(e) => {
          const p = pointerDownRef.current;
          if (p && Math.hypot(e.clientX - p.x, e.clientY - p.y) > 5) return;
          const passageElement = (e.target as HTMLElement | null)?.closest("[data-passage-link]");
          const passage = parsePassageLink(passageElement?.getAttribute("data-passage-link") || "");
          if (passage) { e.stopPropagation(); openPassage(passage); return; }
          const mention = (e.target as HTMLElement | null)?.closest(
            "[data-vault-mention], [data-archive-mention]"
          ) as HTMLElement | null;
          if (mention) {
            e.stopPropagation();
            navigateToVaultMention({
              id:
                mention.getAttribute("data-vault-mention") ||
                mention.getAttribute("data-archive-mention") ||
                "",
              kind: mention.getAttribute("data-mention-kind"),
              caseId: mention.getAttribute("data-mention-case-id"),
              label: mention.getAttribute("data-mention-label"),
            });
            return;
          }
          data.onOpenEditor(note.id);
        }}
        ref={contentRef}
      />
    </div>
  );
}, (prev, next) =>
  prev.selected === next.selected &&
  prev.data.note === next.data.note &&
  prev.data.color === next.data.color &&
  prev.data.collapsed === next.data.collapsed &&
  prev.data.isConnectSource === next.data.isConnectSource
);

