import React, { useContext } from "react";
import { Handle, Node, NodeProps, NodeResizer, Position } from "@xyflow/react";
import {
  Archive,
  Bookmark,
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronUp,
  FileText,
  Globe,
  Image as ImageIcon,
  Layers,
  Link2,
  Maximize2,
  Palette,
  Tag,
  Target,
  Trash2,
} from "lucide-react";
import { getReferenceTarget, resolveSymlinkTarget } from "@/lib/bookmarks";
import { dispatchResearchCanvasAction } from "@/lib/commandActions";
import { useInvestigationStore } from "@/store/useInvestigationStore";
import type {
  ArchiveNodeModel,
  CanvasImageModel,
  CardColor,
  EvidenceSource,
  FieldNote,
  FlashcardDeckNodeModel,
  GoalNodeModel,
  PdfNodeModel,
  SymlinkNodeModel,
} from "@/types/investigation";
import { RichMarkdown } from "@/components/markdown/RichMarkdown";
import { resolveHtmlVaultAssets, resolveVaultAssetUrl } from "@/services/tauriBridge";
import { cn } from "@/lib/utils";
import {
  CARD_PALETTES,
  CanvasReaderDetail,
  DebouncedInlineInput,
  NodeAction,
} from "@/components/spatial/nodes/shared";

export interface SymlinkNodeData extends Record<string, unknown> {
  symlink: SymlinkNodeModel;
  color: CardColor;
  collapsed?: boolean;
  isConnectSource?: boolean;
  vaultPath?: string | null;
  onJumpToOriginal: (symlinkId: string) => void;
  onOpenOriginal: (symlinkId: string) => void;
  onCycleColor: (symlinkId: string) => void;
  onToggleCollapse: (symlinkId: string) => void;
  onDelete: (symlinkId: string) => void;
}

export const SymlinkSpatialNode = React.memo(function SymlinkSpatialNode({
  data,
  selected,
}: NodeProps<Node<SymlinkNodeData>>) {
  const { symlink } = data;
  const palette = CARD_PALETTES[data.color || "lavender"] || CARD_PALETTES.lavender;

  // Live-subscribe to the target session so edits anywhere in the vault reflect instantly
  const resolvedCaseId = useInvestigationStore((s) =>
    resolveSymlinkTarget(symlink, s.sessions)?.caseId ?? symlink.targetCaseId
  );
  const targetSession = useInvestigationStore((s) => s.sessions[resolvedCaseId]);
  const resolvedTarget = getReferenceTarget(targetSession, symlink.targetId);
  const targetCaseTitle = useInvestigationStore(
    (s) => s.cases.find((c) => c.id === resolvedCaseId)?.title || "Folder"
  );
  const activeCaseId = useInvestigationStore((s) => s.activeCaseId);

  const targetNote =
    symlink.targetKind === "note"
      ? targetSession?.notes.find((n) => n.id === symlink.targetId)
      : undefined;
  const targetSource =
    symlink.targetKind === "source"
      ? targetSession?.sources.find((s) => s.id === symlink.targetId)
      : undefined;
  const targetGoal =
    symlink.targetKind === "goal"
      ? (targetSession?.goals || []).find((g) => g.id === symlink.targetId)
      : undefined;
  const targetFlashcard =
    symlink.targetKind === "flashcard"
      ? (targetSession?.flashcards || []).find((f) => f.id === symlink.targetId)
      : undefined;
  const targetImage =
    symlink.targetKind === "image"
      ? (targetSession?.images || []).find((i) => i.id === symlink.targetId)
      : undefined;
  const targetPdf =
    symlink.targetKind === "pdf"
      ? (targetSession?.pdfs || []).find((p) => p.id === symlink.targetId)
      : undefined;
  const targetArchive =
    symlink.targetKind === "archive"
      ? (targetSession?.archives || []).find((a) => a.id === symlink.targetId)
      : undefined;

  const ownerArchiveTitle = targetSession
    ? (targetSession.archives || []).find((a) =>
        a.memberIds.includes(symlink.targetId)
      )?.title
    : undefined;

  const resolvedTitle =
    symlink.alias ||
    targetNote?.title ||
    targetSource?.title ||
    targetGoal?.title ||
    targetFlashcard?.title ||
    targetImage?.title ||
    targetPdf?.title ||
    targetArchive?.title ||
    "Missing Target";

  const isMissing = !(
    targetNote ||
    targetSource ||
    targetGoal ||
    targetFlashcard ||
    targetImage ||
    targetPdf ||
    targetArchive
  );

  const locationLabel =
    symlink.targetCaseId === activeCaseId
      ? ownerArchiveTitle
        ? `In archive: ${ownerArchiveTitle}`
        : "Original on this canvas"
      : ownerArchiveTitle
        ? `${targetCaseTitle} / ${ownerArchiveTitle}`
        : `Folder: ${targetCaseTitle}`;

  const KindIcon =
    symlink.targetKind === "source"
      ? Globe
      : symlink.targetKind === "goal"
        ? Target
        : symlink.targetKind === "flashcard"
          ? Layers
          : symlink.targetKind === "image"
            ? ImageIcon
            : symlink.targetKind === "archive"
              ? Archive
              : FileText;

  const canOpenInspector =
    !isMissing &&
    (symlink.targetKind === "note" ||
      symlink.targetKind === "source" ||
      symlink.targetKind === "image" ||
      symlink.targetKind === "pdf" ||
      symlink.targetKind === "archive");

  if (symlink.bookmark) {
    return (
      <div data-bookmark-node="true" data-symlink-node="true" data-symlink-id={symlink.id}
        data-symlink-target-id={symlink.targetId} data-symlink-target-kind={symlink.targetKind}
        onDoubleClick={(event) => { event.stopPropagation(); if (resolvedTarget) dispatchResearchCanvasAction("bookmarkJump", symlink.id); }}
        className={cn("group relative flex h-full w-full flex-col justify-center gap-1 rounded-xl border border-dashed px-3 py-2 shadow-sm",
          resolvedTarget ? "border-amber-400 bg-amber-50" : "border-rose-400 bg-rose-50",
          selected && "ring-2 ring-amber-500/40", data.isConnectSource && "ring-2 ring-blue-500")}>
        {([["left", Position.Left], ["top", Position.Top], ["right", Position.Right], ["bottom", Position.Bottom]] as const).map(([id, position]) =>
          <Handle key={id} type="source" id={id} position={position} className="!h-2.5 !w-2.5 !border-2 !border-white !bg-amber-600" />
        )}
        <div data-node-header className="flex min-w-0 items-center gap-1.5">
          <Bookmark size={13} className="shrink-0 text-amber-700" />
          <span className="min-w-0 flex-1 truncate text-[12px] font-semibold text-zinc-800" title={resolvedTarget?.title}>{resolvedTarget?.title || "Original node missing"}</span>
          <button type="button" aria-label="Go to original bookmark node" title="Go to original" disabled={!resolvedTarget}
            className="nodrag shrink-0 rounded p-0.5 text-zinc-500 hover:bg-amber-100 hover:text-zinc-900 disabled:opacity-30"
            onClick={(event) => { event.stopPropagation(); dispatchResearchCanvasAction("bookmarkJump", symlink.id); }}><ArrowUpRight size={13} /></button>
          <button type="button" aria-label="Remove bookmark reference" title="Remove reference (keeps original)"
            className="nodrag shrink-0 rounded p-0.5 text-zinc-400 hover:bg-rose-100 hover:text-rose-700"
            onClick={(event) => { event.stopPropagation(); dispatchResearchCanvasAction("bookmarkDeleteReference", symlink.id); }}><Trash2 size={12} /></button>
        </div>
        {!data.collapsed && <div className="flex min-w-0 items-center gap-1.5 text-[10px] text-zinc-500">
          <Link2 size={11} className="shrink-0 text-amber-700" />
          <span className="truncate capitalize">{resolvedTarget ? `Bookmark · ${resolvedTarget.kind} · ${targetCaseTitle}` : "Broken bookmark reference"}</span>
        </div>}
      </div>
    );
  }

  return (
    <div
      data-symlink-node="true"
      data-symlink-id={symlink.id}
      data-symlink-target-id={symlink.targetId}
      data-symlink-target-kind={symlink.targetKind}
      onDoubleClick={(e) => {
        e.stopPropagation();
        if (!isMissing) data.onJumpToOriginal(symlink.id);
      }}
      className={cn(
        "group relative flex h-full w-full flex-col rounded-xl border-2 border-dashed shadow-xs transition-shadow",
        palette.card,
        isMissing
          ? "border-rose-400/90 bg-rose-50/60"
          : "border-indigo-400/85",
        selected && "ring-2 ring-indigo-500/35 shadow-md",
        data.isConnectSource && "ring-2 ring-blue-500"
      )}
    >
      <NodeResizer
        minWidth={240}
        minHeight={data.collapsed ? 64 : 150}
        isVisible={selected}
        lineClassName="!border-indigo-400"
        handleClassName="!h-2.5 !w-2.5 !rounded-xs !border !border-white !bg-indigo-600"
      />

      <Handle
        type="source"
        id="left"
        position={Position.Left}
        className="!h-2.5 !w-2.5 !border-2 !border-white !bg-indigo-600"
      />
      <Handle
        type="source"
        id="top"
        position={Position.Top}
        className="!h-2 !w-2 !border !border-white !bg-indigo-600"
      />
      <Handle
        type="source"
        id="right"
        position={Position.Right}
        className="!h-2.5 !w-2.5 !border-2 !border-white !bg-indigo-600"
      />
      <Handle
        type="source"
        id="bottom"
        position={Position.Bottom}
        className="!h-2 !w-2 !border !border-white !bg-indigo-600"
      />

      {/* Symlink Header */}
      <div
        data-node-header
        className="flex shrink-0 cursor-grab items-center justify-between gap-1.5 border-b border-indigo-500/15 px-3 py-2 active:cursor-grabbing"
      >
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          <span
            title="Symlinked node"
            className="inline-flex shrink-0 items-center gap-0.5 rounded-md border border-indigo-300/80 bg-indigo-50/90 px-1.5 py-0.5 text-[9.5px] font-semibold text-indigo-700"
          >
            <Link2 className="h-2.5 w-2.5" />
            Symlink
          </span>
          <KindIcon className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
          <span className="truncate text-xs font-semibold text-zinc-900">
            {resolvedTitle}
          </span>
        </div>

        <div className="nodrag flex shrink-0 items-center gap-0.5">
          {!isMissing && (
            <NodeAction
              type="button"
              title="Jump straight to original node"
              aria-label="Jump to original"
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                data.onJumpToOriginal(symlink.id);
              }}
              className="inline-flex items-center gap-0.5 rounded-md border border-indigo-200 bg-white/90 px-1.5 py-0.5 text-[10px] font-medium text-indigo-700 shadow-2xs transition-colors hover:bg-indigo-600 hover:text-white"
            >
              <ArrowUpRight className="h-3 w-3" />
              Jump
            </NodeAction>
          )}
          {canOpenInspector && (
            <NodeAction
              type="button"
              title="Open original in inspector"
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                data.onOpenOriginal(symlink.id);
              }}
              className="rounded p-1 text-zinc-500 opacity-0 transition-opacity hover:bg-black/5 hover:text-zinc-900 group-hover:opacity-100"
            >
              <Maximize2 className="h-3 w-3" />
            </NodeAction>
          )}
          <NodeAction
            type="button"
            title="Cycle color (C)"
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              data.onCycleColor(symlink.id);
            }}
            className="rounded p-1 text-zinc-500 opacity-0 transition-opacity hover:bg-black/5 hover:text-zinc-900 group-hover:opacity-100"
          >
            <Palette className="h-3 w-3" />
          </NodeAction>
          <NodeAction
            type="button"
            title={data.collapsed ? "Expand symlink (M)" : "Collapse symlink (M)"}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              data.onToggleCollapse(symlink.id);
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
            title="Remove symlink (keeps original)"
            aria-label="Remove symlink"
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              data.onDelete(symlink.id);
            }}
            className="rounded p-1 text-zinc-500 opacity-0 transition-opacity hover:bg-red-50 hover:text-red-600 group-hover:opacity-100"
          >
            <Trash2 className="h-3 w-3" />
          </NodeAction>
        </div>
      </div>

      {/* Live Preview Body */}
      {!data.collapsed && (
        <div className="nodrag nowheel flex min-h-0 flex-1 flex-col overflow-hidden px-3 py-2">
          {isMissing ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 text-center">
              <p className="text-[11px] font-medium text-rose-700">
                Original {symlink.targetKind} was deleted.
              </p>
              <button
                type="button"
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  data.onDelete(symlink.id);
                }}
                className="rounded-md bg-rose-600 px-2.5 py-1 text-[10.5px] font-medium text-white hover:bg-rose-700"
              >
                Remove broken symlink
              </button>
            </div>
          ) : targetNote ? (
            <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
              <div
                className="prose prose-xs max-w-none text-[11.5px] leading-relaxed text-zinc-700 [&_img]:max-h-32 [&_img]:rounded-md [&_p]:my-1"
                dangerouslySetInnerHTML={{
                  __html: resolveHtmlVaultAssets(
                    targetNote.html || `<p>${targetNote.plainText || "Empty note"}</p>`
                  ),
                }}
              />
              {targetNote.tags.length > 0 && (
                <div className="mt-auto flex flex-wrap gap-1 pt-2">
                  {targetNote.tags.slice(0, 4).map((t) => (
                    <span
                      key={t}
                      className="inline-flex items-center gap-0.5 rounded bg-black/5 px-1.5 py-0.5 text-[9.5px] text-zinc-600"
                    >
                      <Tag className="h-2 w-2" />
                      {t}
                    </span>
                  ))}
                </div>
              )}
            </div>
          ) : targetSource ? (
            <div className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto">
              <div className="flex items-center gap-1.5 text-[10px] text-zinc-500">
                <Globe className="h-3 w-3 shrink-0 text-sky-600" />
                <span className="truncate font-mono">{targetSource.domain}</span>
                <span>·</span>
                <span>{targetSource.wordCount} words</span>
              </div>
              <p className="line-clamp-5 text-[11.5px] leading-relaxed text-zinc-700">
                {targetSource.userNote?.trim() ||
                  targetSource.excerpt ||
                  targetSource.markdown.slice(0, 260)}
              </p>
            </div>
          ) : targetGoal ? (
            <div className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto">
              <div className="text-[10px] font-medium text-amber-700">
                {targetGoal.items.filter((i) => i.completed).length}/
                {targetGoal.items.length} completed
              </div>
              {targetGoal.items.slice(0, 5).map((item) => (
                <div
                  key={item.id}
                  className={cn(
                    "flex items-center gap-1.5 text-[11px]",
                    item.completed ? "text-zinc-400 line-through" : "text-zinc-700"
                  )}
                >
                  <Check
                    className={cn(
                      "h-3 w-3 shrink-0",
                      item.completed ? "text-emerald-600" : "text-zinc-300"
                    )}
                  />
                  <span className="truncate">{item.text}</span>
                </div>
              ))}
            </div>
          ) : targetFlashcard ? (
            <div className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto">
              <div className="flex items-center justify-between text-[10px] text-zinc-500">
                <span>{targetFlashcard.category}</span>
                <span className="font-mono">
                  {targetFlashcard.cards.length} cards
                </span>
              </div>
              {targetFlashcard.cards[0] ? (
                <div className="rounded-lg border border-black/5 bg-white/75 p-2">
                  <div className="text-[11px] font-semibold text-zinc-800">
                    {targetFlashcard.cards[0].front}
                  </div>
                  <div className="mt-1 line-clamp-2 text-[10.5px] text-zinc-600">
                    {targetFlashcard.cards[0].back}
                  </div>
                </div>
              ) : (
                <p className="text-[11px] text-zinc-400">Empty flashcard deck</p>
              )}
            </div>
          ) : targetImage ? (
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
              <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-lg bg-zinc-100/80">
                <img
                  src={resolveVaultAssetUrl(targetImage.src)}
                  alt={targetImage.title}
                  draggable={false}
                  className="max-h-full max-w-full object-contain select-none"
                />
              </div>
              {targetImage.caption && (
                <p className="mt-1 truncate text-[10.5px] text-zinc-600">
                  {targetImage.caption}
                </p>
              )}
            </div>
          ) : targetPdf ? (
            <div className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto">
              <div className="flex items-center gap-1.5 text-[10px] font-medium text-rose-700">
                <span className="rounded bg-rose-100 px-1.5 py-0.5 font-mono text-[9px] font-semibold">
                  PDF
                </span>
                <span>{targetPdf.pageCount || 1} pages</span>
                <span>·</span>
                <span>{(targetPdf.highlights || []).length} highlights</span>
              </div>
              <p className="line-clamp-4 text-[11.5px] leading-relaxed text-zinc-700">
                {targetPdf.userNote?.trim() ||
                  targetPdf.extractedText?.slice(0, 260) ||
                  targetPdf.fileName ||
                  "PDF Document"}
              </p>
            </div>
          ) : targetArchive ? (
            <div className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto">
              <div className="text-[10px] font-medium text-amber-700">
                {targetArchive.memberIds.length} items · {targetArchive.outputs.length} outputs
              </div>
              <p className="line-clamp-4 text-[11.5px] leading-relaxed text-zinc-700">
                {targetArchive.plainText || "Summarization archive"}
              </p>
              {targetArchive.outputs.length > 0 && (
                <div className="mt-auto flex flex-wrap gap-1 pt-1">
                  {targetArchive.outputs.slice(0, 3).map((out) => (
                    <span
                      key={out.id}
                      className="rounded bg-amber-100/80 px-1.5 py-0.5 text-[9.5px] font-medium text-amber-900"
                    >
                      {out.label}
                    </span>
                  ))}
                </div>
              )}
            </div>
          ) : null}

          {/* Subtle footer showing target origin */}
          {!isMissing && (
            <div className="mt-2 flex shrink-0 items-center justify-between border-t border-indigo-500/10 pt-1.5 text-[10px] text-indigo-700/80">
              <span className="truncate">{locationLabel}</span>
              <button
                type="button"
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  data.onJumpToOriginal(symlink.id);
                }}
                className="ml-2 shrink-0 font-medium hover:underline"
              >
                Go to original ↗
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
});

