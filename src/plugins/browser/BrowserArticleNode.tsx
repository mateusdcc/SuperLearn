import React, { useCallback, useContext } from "react";
import { Node, NodeProps } from "@xyflow/react";
import {
  BookOpen,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Crop,
  ExternalLink,
  Globe,
  Layers,
  Loader2,
  Maximize2,
  PanelRight,
  Plus,
  Quote,
  Trash2,
  X,
} from "lucide-react";
import { useInvestigationStore } from "@/store/useInvestigationStore";
import type {
  CardColor,
  EvidenceSource,
  HighlightColor,
} from "@/types/investigation";
import { LiveWebFrame } from "@/components/spatial/LiveWebFrame";
import { RichMarkdown } from "@/components/markdown/RichMarkdown";
import { dispatchResearchCanvasAction } from "@/lib/commandActions";
import { readSourceView } from "@/lib/sourceViews";
import { cn } from "@/lib/utils";
import {
  CARD_PALETTES,
  CanvasReaderDetail,
  NodeAction,
} from "@/components/spatial/nodes/shared";
import {
  SourceCardFrameHandles,
  SourceHighlightBars,
  SourceSideNoteDrawer,
  VisibleReader,
  useSourceSideNote,
  useSourceTextSelection,
} from "./sourceCardShared";

export interface BrowserNodeData extends Record<string, unknown> {
  source: EvidenceSource;
  color: CardColor;
  collapsed?: boolean;
  viewMode?: "reader" | "live";
  notePanelOpen?: boolean;
  isConnectSource?: boolean;
  spawningLinkUrl?: string | null;
  onSpawnLink: (parentCardId: string, url: string, label: string) => void;
  onExtractQuote: (sourceId: string, quoteText: string, seeLater?: boolean, anchor?: { highlightId?: string; occurrence?: number; stackEntryId?: string }) => void;
  onAddHighlight: (
    sourceId: string,
    text: string,
    color?: HighlightColor,
    occurrence?: number,
    stackEntryId?: string
  ) => void;
  onRemoveHighlight: (sourceId: string, highlightId: string) => void;
  onOpenInspector: (sourceId: string) => void;
  onToggleCollapse: (sourceId: string) => void;
  onToggleViewMode: (sourceId: string) => void;
  onToggleNotePanel: (sourceId: string) => void;
  onUpdateSourceNote: (sourceId: string, userNote: string) => void;
  onPromoteSourceNote: (sourceId: string) => void;
  onCycleColor: (sourceId: string) => void;
  onDelete: (sourceId: string) => void;
  onCycleWebStack: (sourceId: string, delta: number) => void;
  onRemoveWebStackEntry: (sourceId: string, entryId: string) => void;
  onAddMoreSentences: (sourceId: string, query: string) => void;
}

function renderMatchedTerm(sentence: string, query: string) {
  const clean = query.trim();
  if (clean.length < 2) return sentence;
  const escaped = clean.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const parts = sentence.split(new RegExp(`(${escaped})`, "gi"));
  if (parts.length <= 1) return sentence;
  return parts.map((part, idx) =>
    idx % 2 === 1 ? (
      <mark
        key={idx}
        className="rounded-xs bg-[#fef08a] px-0.5 font-semibold text-zinc-950"
      >
        {part}
      </mark>
    ) : (
      <span key={idx}>{part}</span>
    )
  );
}

export const BrowserArticleNode = React.memo(function BrowserArticleNode({
  data,
  selected,
}: NodeProps<Node<BrowserNodeData>>) {
  const original = useInvestigationStore((state) => data.source.sectionView?.showFull
    ? state.getActiveSession().sources.find(({ id }) => id === data.source.sectionView?.originalId)
    : undefined);
  const source = readSourceView(data.source, original);
  const readerDetail = useContext(CanvasReaderDetail);
  const palette = CARD_PALETTES[data.color] || CARD_PALETTES.white;

  const {
    noteDraft,
    hasPersonalNote,
    handleSideNoteChange,
    flushSideNote,
  } = useSourceSideNote(source.id, source.userNote, data.onUpdateSourceNote);

  const {
    selectedSnippet,
    activeHighlight,
    setActiveHighlight,
    setSelectedSnippet,
    captureSelection,
    handleHighlightSelection,
    handleExtract,
    copySelection,
  } = useSourceTextSelection(source, data.onAddHighlight, data.onExtractQuote);

  const stackEntries = source.stackEntries || [];
  const isStackedWeb = stackEntries.length > 0;
  const stackLen = stackEntries.length;
  const safeStackIdx = isStackedWeb
    ? Math.min(Math.max(0, source.activeStackIndex ?? 0), stackLen - 1)
    : 0;
  const activeStackEntry = isStackedWeb ? stackEntries[safeStackIdx] : null;

  const liveFrame = data.viewMode === "live" && (!source.sectionView || source.sectionView.showFull)
    && !source.aiDescription && Boolean(source.url);

  const handleMarkdownLinkClick = useCallback(
    (url: string, label: string) => {
      data.onSpawnLink(source.id, url, label);
    },
    [data.onSpawnLink, source.id]
  );

  return (
    <div
      data-source-node-id={source.id}
      data-stacked-web={isStackedWeb ? "true" : undefined}
      className={cn(
        source.aiDescription && "ai-canvas-card",
        "group relative flex h-full w-full flex-col",
        !data.collapsed && stackLen >= 3
          ? "pb-4"
          : !data.collapsed && stackLen === 2
          ? "pb-2.5"
          : "pb-0"
      )}
    >
      <SourceCardFrameHandles
        selected={selected}
        minWidth={280}
        minHeight={data.collapsed ? 76 : 210}
      />

      {/* Inner stack wrapper so 3D peeking layers sit inside node bounds and clear of NodeResizer */}
      <div className="relative min-h-0 flex-1">
        {!data.collapsed && stackLen >= 3 && (
          <div
            data-web-stack-layer="2"
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              data.onCycleWebStack(source.id, 1);
            }}
            title="Click stacked web layer to cycle to next sentence"
            className={cn(
              "nodrag absolute inset-x-4 -bottom-3.5 top-3.5 z-[2] cursor-pointer rounded-xl border opacity-75 shadow-2xs transition-transform duration-150 group-hover:translate-y-0.5",
              palette.card
            )}
          />
        )}
        {!data.collapsed && stackLen >= 2 && (
          <div
            data-web-stack-layer="1"
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              data.onCycleWebStack(source.id, 1);
            }}
            title="Click stacked web layer to cycle to next sentence"
            className={cn(
              "nodrag absolute inset-x-2 -bottom-2 top-2 z-[5] cursor-pointer rounded-xl border opacity-92 shadow-xs transition-transform duration-150 group-hover:translate-y-[1px]",
              palette.card
            )}
          />
        )}

      {/* Main Browser Card Body (never resizes when the external Note drawer opens!) */}
      <div
        data-card-surface="browser"
        className={cn(
          "relative z-10 flex h-full w-full flex-col overflow-hidden rounded-xl border shadow-sm transition-shadow",
          palette.card,
          selected && "ring-2 ring-zinc-900/20 shadow-md",
          data.isConnectSource && "ring-2 ring-blue-500"
        )}
      >

      {/* Minimal Browser Chrome Bar */}
      <div data-node-header className="flex h-9 shrink-0 cursor-grab items-center justify-between gap-2 border-b border-zinc-200/70 bg-white/85 px-2.5 active:cursor-grabbing">
        <div className="flex min-w-0 items-center gap-1.5">
          {isStackedWeb ? (
            <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded bg-sky-600 text-white">
              <Layers className="h-2.5 w-2.5" />
            </span>
          ) : source.sourceKind === "wikipedia" ? (
            <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded bg-zinc-900 font-serif text-[10px] font-bold text-white">
              W
            </span>
          ) : (
            <Globe className="h-3.5 w-3.5 shrink-0 text-blue-600" />
          )}
          <span className="truncate text-xs font-semibold text-zinc-900">
            {source.title}
          </span>
          {source.aiDescription && <span className="shrink-0 text-[10px] font-medium text-violet-700">AI description</span>}
          {isStackedWeb && (
            <span className="shrink-0 rounded bg-sky-100 px-1 py-0.5 font-mono text-[9.5px] font-medium text-sky-800">
              {safeStackIdx + 1}/{stackLen}
            </span>
          )}
        </div>

        <div className="nodrag flex shrink-0 items-center gap-0.5">
          {data.spawningLinkUrl && (
            <Loader2 className="mr-1 h-3 w-3 animate-spin text-blue-600" />
          )}

          {liveFrame && !data.collapsed && (
            <NodeAction type="button" aria-label="Crop live web image" title="Crop live web image"
              className="rounded p-1 text-zinc-500 hover:bg-zinc-100"
              onClick={(event) => { event.stopPropagation(); dispatchResearchCanvasAction("cropWebFrame", source.id); }}>
              <Crop className="size-3.5" />
            </NodeAction>
          )}
          <NodeAction
            type="button"
            aria-label={`Toggle side note for ${source.title}`}
            title={
              data.notePanelOpen
                ? "Collapse personal summary side-panel"
                : "Open personal summary side-panel"
            }
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              data.onToggleNotePanel(source.id);
            }}
            className={cn(
              "inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium transition-colors",
              data.notePanelOpen
                ? "bg-emerald-100 text-emerald-800"
                : hasPersonalNote
                ? "bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                : "text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900"
            )}
          >
            <PanelRight className="h-3 w-3" />
            <span>Note</span>
            {hasPersonalNote && !data.notePanelOpen && (
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
            )}
          </NodeAction>

          {source.url && (
            <NodeAction
              type="button"
              title={
                data.viewMode === "live"
                  ? "Switch to Reader mode (clickable links)"
                  : "Switch to embedded Live Web frame"
              }
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                data.onToggleViewMode(source.id);
              }}
              className="rounded px-1.5 py-0.5 text-[10px] font-medium text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900"
            >
              {data.viewMode === "live" ? "Reader" : "Web"}
            </NodeAction>
          )}

          <NodeAction
            type="button"
            aria-label={`Extract quote from ${source.title}`}
            title="Extract excerpt to linked note (E)"
            onMouseDown={(e) => {
              // Capture selection BEFORE button focus clears browser selection!
              captureSelection();
              e.preventDefault();
              e.stopPropagation();
            }}
            onClick={(event) => handleExtract(event)}
            className="rounded p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-900"
          >
            <Quote className="h-3 w-3" />
          </NodeAction>

          <NodeAction
            type="button"
            title="Open in full side reader (Enter)"
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              data.onOpenInspector(source.id);
            }}
            className="rounded p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-900"
          >
            <Maximize2 className="h-3 w-3" />
          </NodeAction>

          <NodeAction
            type="button"
            title={data.collapsed ? "Expand card (M)" : "Collapse card (M)"}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              data.onToggleCollapse(source.id);
            }}
            className="rounded p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-900"
          >
            {data.collapsed ? (
              <ChevronDown className="h-3.5 w-3.5" />
            ) : (
              <ChevronUp className="h-3.5 w-3.5" />
            )}
          </NodeAction>

          <NodeAction
            type="button"
            title="Remove card"
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              data.onDelete(source.id);
            }}
            className="rounded p-1 text-zinc-400 opacity-0 transition-opacity hover:bg-red-50 hover:text-red-600 group-hover:opacity-100"
          >
            <Trash2 className="h-3 w-3" />
          </NodeAction>
        </div>
      </div>

      {!data.collapsed && (
        <div className="flex h-6 shrink-0 items-center justify-between gap-2 border-b border-zinc-100 bg-zinc-50/75 px-2.5 font-mono text-[10px] text-zinc-400">
          <span className="truncate">
            {activeStackEntry
              ? `${activeStackEntry.author ? `${activeStackEntry.author} · ` : ""}${activeStackEntry.domain}`
              : source.domain}
          </span>
          {(activeStackEntry?.url || source.url) && (
            <a href={activeStackEntry?.url || source.url} target="_blank" rel="noreferrer"
              onClick={(event) => event.stopPropagation()}
              className="nodrag inline-flex shrink-0 items-center gap-0.5 hover:text-zinc-700">
              open <ExternalLink className="h-2.5 w-2.5" />
            </a>
          )}
        </div>
      )}

      {data.collapsed && (
        <div className="line-clamp-2 px-3 py-2 text-[11px] text-zinc-500">
          {hasPersonalNote ? noteDraft : source.excerpt}
        </div>
      )}

      <div
        className={cn(
          "flex min-h-0 flex-1 flex-col overflow-hidden",
          data.collapsed && "hidden"
        )}
      >
        {readerDetail === "overview" ? (
          <p className="line-clamp-4 px-3.5 py-3 text-[12.5px] text-zinc-500">
            {activeStackEntry?.sentence ?? source.excerpt}
          </p>
        ) : liveFrame ? (
          !data.collapsed && <LiveWebFrame id={source.id} url={activeStackEntry?.url ?? source.url}
            title={activeStackEntry?.title ?? source.title} />
        ) : activeStackEntry ? (
          <div
            onMouseUp={captureSelection}
            onKeyUp={captureSelection}
            className="nodrag nowheel flex flex-1 cursor-text select-text flex-col justify-between overflow-y-auto px-4 py-3.5"
          >
            <blockquote data-passage-stack-entry={activeStackEntry.id} data-passage-source-text className="border-l-2 border-sky-400 pl-3 text-[13px] leading-relaxed text-zinc-800">
              {source.highlights?.some(h => h.stackEntryId === activeStackEntry.id) ? (
                <RichMarkdown content={activeStackEntry.sentence} highlights={source.highlights.filter(h => h.stackEntryId === activeStackEntry.id)}
                  onHighlightClick={hl => { setSelectedSnippet(""); setActiveHighlight(hl); }} />
              ) : <>&ldquo;
              {renderMatchedTerm(
                activeStackEntry.sentence,
                activeStackEntry.query
              )}
              &rdquo;</>}
            </blockquote>

            <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-zinc-100 pt-2 text-[10.5px] text-zinc-500">
              <span className="rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-[9px] uppercase text-zinc-600">
                {activeStackEntry.sourceKind}
              </span>
              {activeStackEntry.author && (
                <span className="font-medium text-zinc-700">
                  {activeStackEntry.author}
                </span>
              )}
              <span className="truncate">{activeStackEntry.title}</span>
              {activeStackEntry.published && (
                <span className="font-mono text-[9.5px] text-zinc-400">
                  · {activeStackEntry.published}
                </span>
              )}
            </div>
          </div>
        ) : (
          <div
            onMouseUp={captureSelection}
            onKeyUp={captureSelection}
            className="nodrag nowheel flex-1 cursor-text select-text overflow-y-auto px-3.5 py-3 text-[12.5px]"
          >
            <VisibleReader
              enabled={readerDetail === "visible"}
              preview={<p className="line-clamp-4 text-zinc-500">{source.excerpt}</p>}
            >
              <RichMarkdown
                aiMath={Boolean(source.aiDescription)}
                content={source.markdown}
                className="prose-xs leading-relaxed"
                highlights={source.highlights?.filter(h => !source.sectionView || (h.fullArticle ?? false) === Boolean(source.sectionView.showFull))}
                onLinkClick={handleMarkdownLinkClick}
                onHighlightClick={(hl) => {
                  setSelectedSnippet("");
                  setActiveHighlight(hl);
                }}
              />
            </VisibleReader>
          </div>
        )}

        {selectedSnippet || activeHighlight ? (
          <SourceHighlightBars
            source={source}
            selectedSnippet={selectedSnippet}
            activeHighlight={activeHighlight}
            onHighlightSelection={handleHighlightSelection}
            onExtract={handleExtract}
            onCopySelection={copySelection}
            onExtractQuote={data.onExtractQuote}
            onRemoveHighlight={data.onRemoveHighlight}
            onDismissActiveHighlight={() => setActiveHighlight(null)}
          />
        ) : isStackedWeb && activeStackEntry ? (
          <div className="nodrag flex h-8 shrink-0 items-center justify-between border-t border-zinc-100 bg-zinc-50/80 px-2.5">
            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label={`Previous sentence in ${source.title}`}
                disabled={stackLen <= 1}
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  data.onCycleWebStack(source.id, -1);
                }}
                className="rounded p-0.5 text-zinc-600 hover:bg-black/5 hover:text-zinc-950 disabled:opacity-30"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <span
                data-testid={`web-stack-counter-${source.id}`}
                className="min-w-[34px] text-center font-mono text-[10.5px] font-medium text-zinc-700"
              >
                {safeStackIdx + 1}/{stackLen}
              </span>
              <button
                type="button"
                aria-label={`Next sentence in ${source.title}`}
                disabled={stackLen <= 1}
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  data.onCycleWebStack(source.id, 1);
                }}
                className="rounded p-0.5 text-zinc-600 hover:bg-black/5 hover:text-zinc-950 disabled:opacity-30"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label={`Add more sentences to ${source.title}`}
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  data.onAddMoreSentences(
                    source.id,
                    source.stackQuery || activeStackEntry.query || ""
                  );
                }}
                className="inline-flex items-center gap-0.5 rounded-md border border-zinc-200 bg-white px-2 py-0.5 text-[10px] font-medium text-zinc-700 hover:bg-zinc-100 hover:text-zinc-950"
              >
                <Plus className="h-2.5 w-2.5" />
                More
              </button>
              {stackLen > 1 && (
                <button
                  type="button"
                  aria-label={`Remove sentence from ${source.title}`}
                  title="Remove current sentence from stack"
                  onMouseDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    data.onRemoveWebStackEntry(source.id, activeStackEntry.id);
                  }}
                  className="rounded p-1 text-zinc-400 hover:bg-red-50 hover:text-red-600"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
          </div>
        ) : (
          data.viewMode !== "live" &&
          source.outboundLinks &&
          source.outboundLinks.length > 0 && (
            <div className="nodrag flex shrink-0 items-center gap-1 overflow-x-auto border-t border-zinc-100 bg-zinc-50/70 px-2.5 py-1.5">
              <BookOpen className="h-3 w-3 shrink-0 text-zinc-400" />
              {source.outboundLinks.slice(0, 5).map((link) => (
                <button
                  key={link.url}
                  type="button"
                  data-preview-url={link.url}
                  data-preview-title={link.title}
                  data-preview-source-id={source.id}
                  onMouseDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    data.onSpawnLink(source.id, link.url, link.title);
                  }}
                  className="shrink-0 rounded border border-zinc-200/80 bg-white px-1.5 py-0.5 text-[10px] font-medium text-zinc-600 transition-colors hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700"
                >
                  + {link.title}
                </button>
              ))}
            </div>
          )
        )}
      </div>
      </div>

      {/* Minimalist External Sliding Note Drawer — lives OUTSIDE the card so the card & header never resize */}
      <SourceSideNoteDrawer
        source={source}
        open={Boolean(data.notePanelOpen)}
        collapsed={Boolean(data.collapsed)}
        noteDraft={noteDraft}
        onChange={handleSideNoteChange}
        onFlush={flushSideNote}
        onPromote={data.onPromoteSourceNote}
        onClose={data.onToggleNotePanel}
      />
      </div>
    </div>
  );
}, (prev, next) =>
  prev.selected === next.selected &&
  prev.data.source === next.data.source &&
  prev.data.color === next.data.color &&
  prev.data.collapsed === next.data.collapsed &&
  prev.data.viewMode === next.data.viewMode &&
  prev.data.notePanelOpen === next.data.notePanelOpen &&
  prev.data.isConnectSource === next.data.isConnectSource &&
  prev.data.spawningLinkUrl === next.data.spawningLinkUrl
);

