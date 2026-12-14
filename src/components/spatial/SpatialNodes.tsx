import React, { useCallback, useContext, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useInView } from "framer-motion";
import {
  Handle,
  Node,
  NodeProps,
  NodeResizer,
  Position,
} from "@xyflow/react";
import {
  Archive,
  ArrowUpRight,
  BookOpen,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  FolderOpen,
  Globe,
  Highlighter,
  Image as ImageIcon,
  Layers,
  Link2,
  Loader2,
  Maximize2,
  Palette,
  PanelRight,
  Plus,
  Quote,
  RotateCw,
  Tag,
  Target,
  Trash2,
  Ungroup,
  X,
} from "lucide-react";
import {
  ArchiveNodeModel,
  CanvasImageModel,
  CardColor,
  EvidenceSource,
  FieldNote,
  FlashcardDeckNodeModel,
  GoalNodeModel,
  HighlightColor,
  PdfHighlight,
  PdfNodeModel,
  ResolvedArchiveOutput,
  SourceHighlight,
  SymlinkNodeModel,
} from "@/types/investigation";
import { useInvestigationStore } from "@/store/useInvestigationStore";
import { PdfDocumentViewer } from "@/components/pdf/PdfDocumentViewer";
import { RichMarkdown } from "@/components/markdown/RichMarkdown";
import { resolveHtmlVaultAssets, resolveVaultAssetUrl } from "@/services/tauriBridge";
import { cn } from "@/lib/utils";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/primitives";

export const CanvasReaderDetail = React.createContext<"full" | "visible" | "overview">("full");

function NodeAction({ title, className, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  const detail = useContext(CanvasReaderDetail);
  const button = (
    <button
      {...props}
      title={detail === "overview" ? title : undefined}
      className={cn("whitespace-nowrap focus-visible:opacity-100", className)}
      aria-label={props["aria-label"] ?? title}
    />
  );
  if (detail === "overview") return button;
  return (
    <Tooltip>
      <TooltipTrigger asChild>{button}</TooltipTrigger>
      <TooltipContent>{title}</TooltipContent>
    </Tooltip>
  );
}

const CARD_PALETTES: Record<
  CardColor,
  { card: string; group: string; chip: string }
> = {
  white: {
    card: "bg-white border-zinc-200/90",
    group: "bg-zinc-100/55 border-zinc-300/70",
    chip: "bg-zinc-700 text-white",
  },
  sage: {
    card: "bg-[#eef7f0] border-[#b7dfc1]",
    group: "bg-[#eef7f0]/60 border-[#a7d7b4]",
    chip: "bg-emerald-700 text-white",
  },
  lavender: {
    card: "bg-[#f3f0ff] border-[#d3c7fa]",
    group: "bg-[#f3f0ff]/55 border-[#c4b5fd]",
    chip: "bg-violet-600 text-white",
  },
  sky: {
    card: "bg-[#eef6ff] border-[#bfdbfe]",
    group: "bg-[#eef6ff]/60 border-[#93c5fd]",
    chip: "bg-blue-600 text-white",
  },
  yellow: {
    card: "bg-[#fefbe8] border-[#f5e38c]",
    group: "bg-[#fefbe8]/65 border-[#ebd56b]",
    chip: "bg-amber-600 text-white",
  },
  rose: {
    card: "bg-[#fff1f2] border-[#fecdd3]",
    group: "bg-[#fff1f2]/55 border-[#fda4af]",
    chip: "bg-rose-600 text-white",
  },
};

/* =========================================================
   ZERO-LAG INLINE DEBOUNCED INPUT FOR CANVAS CARD TITLES
   ========================================================= */

function DebouncedInlineInput({
  value,
  onCommit,
  delay = 220,
  ...rest
}: Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange"> & {
  value: string;
  onCommit: (next: string) => void;
  delay?: number;
}) {
  const [draft, setDraft] = useState(value);
  const lastCommittedRef = useRef(value);
  const pendingRef = useRef<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onCommitRef = useRef(onCommit);
  onCommitRef.current = onCommit;

  useEffect(() => {
    if (value !== lastCommittedRef.current) {
      setDraft(value);
      lastCommittedRef.current = value;
    }
  }, [value]);

  const flush = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (pendingRef.current !== null) {
      const next = pendingRef.current;
      pendingRef.current = null;
      lastCommittedRef.current = next;
      onCommitRef.current(next);
    }
  }, []);

  useEffect(() => () => flush(), [flush]);

  return (
    <input
      {...rest}
      value={draft}
      onChange={(e) => {
        const next = e.target.value;
        setDraft(next);
        pendingRef.current = next;
        if (timerRef.current) clearTimeout(timerRef.current);
        timerRef.current = setTimeout(flush, delay);
      }}
      onBlur={(e) => {
        flush();
        rest.onBlur?.(e);
      }}
    />
  );
}

/* =========================================================
   1. HEPTABASE-STYLE SECTION GROUP NODE
   ========================================================= */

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

/* =========================================================
   2. LIVE SPATIAL BROWSER / WIKIPEDIA ARTICLE NODE
   ========================================================= */

export interface BrowserNodeData extends Record<string, unknown> {
  source: EvidenceSource;
  color: CardColor;
  collapsed?: boolean;
  viewMode?: "reader" | "live";
  notePanelOpen?: boolean;
  isConnectSource?: boolean;
  spawningLinkUrl?: string | null;
  onSpawnLink: (parentCardId: string, url: string, label: string) => void;
  onExtractQuote: (sourceId: string, quoteText: string) => void;
  onAddHighlight: (
    sourceId: string,
    text: string,
    color?: HighlightColor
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

const HL_SWATCHES: { color: HighlightColor; bg: string; label: string }[] = [
  { color: "yellow", bg: "bg-[#fef08a] border-amber-400", label: "Yellow" },
  { color: "green", bg: "bg-[#bbf7d0] border-emerald-400", label: "Green" },
  { color: "blue", bg: "bg-[#bae6fd] border-sky-400", label: "Blue" },
  { color: "rose", bg: "bg-[#fecdd3] border-rose-400", label: "Rose" },
];

function VisibleReader({ enabled, preview, children }: {
  enabled: boolean;
  preview: React.ReactNode;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const visible = useInView(ref, { once: enabled });
  if (!enabled) return children;
  return (
    <div ref={ref} className="flex min-h-0 flex-1 flex-col">
      {visible ? children : preview}
    </div>
  );
}

export const BrowserArticleNode = React.memo(function BrowserArticleNode({
  data,
  selected,
}: NodeProps<Node<BrowserNodeData>>) {
  const { source } = data;
  const readerDetail = useContext(CanvasReaderDetail);
  const palette = CARD_PALETTES[data.color] || CARD_PALETTES.white;
  const [selectedSnippet, setSelectedSnippet] = useState("");
  const [activeHighlight, setActiveHighlight] =
    useState<SourceHighlight | null>(null);
  const pendingSelectionRef = useRef("");

  // Zero-lag local draft for the collapsible personal summary side-panel
  const [noteDraft, setNoteDraft] = useState(source.userNote || "");
  const lastCommittedNoteRef = useRef(source.userNote || "");
  const pendingNoteRef = useRef<string | null>(null);
  const noteTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const incoming = source.userNote || "";
    if (incoming !== lastCommittedNoteRef.current) {
      setNoteDraft(incoming);
      lastCommittedNoteRef.current = incoming;
    }
  }, [source.userNote]);

  const flushSideNote = useCallback(() => {
    if (noteTimerRef.current) {
      clearTimeout(noteTimerRef.current);
      noteTimerRef.current = null;
    }
    if (pendingNoteRef.current !== null) {
      const val = pendingNoteRef.current;
      pendingNoteRef.current = null;
      lastCommittedNoteRef.current = val;
      data.onUpdateSourceNote(source.id, val);
    }
  }, [data, source.id]);

  useEffect(() => {
    return () => flushSideNote();
  }, [flushSideNote]);

  const handleSideNoteChange = (val: string) => {
    setNoteDraft(val);
    pendingNoteRef.current = val;
    if (noteTimerRef.current) clearTimeout(noteTimerRef.current);
    noteTimerRef.current = setTimeout(flushSideNote, 280);
  };

  const hasPersonalNote = noteDraft.trim().length > 0;
  const stackEntries = source.stackEntries || [];
  const isStackedWeb = stackEntries.length > 0;
  const stackLen = stackEntries.length;
  const safeStackIdx = isStackedWeb
    ? Math.min(Math.max(0, source.activeStackIndex ?? 0), stackLen - 1)
    : 0;
  const activeStackEntry = isStackedWeb ? stackEntries[safeStackIdx] : null;

  const handleMarkdownLinkClick = useCallback(
    (url: string, label: string) => {
      data.onSpawnLink(source.id, url, label);
    },
    [data.onSpawnLink, source.id]
  );

  const captureSelection = () => {
    try {
      if (
        document.querySelector(
          '[data-marquee-dragging="true"], .react-flow__selection'
        )
      ) {
        return;
      }
      const sel = window.getSelection()?.toString().trim() || "";
      if (sel.length >= 3) {
        const clamped = sel.slice(0, 500);
        setSelectedSnippet(clamped);
        pendingSelectionRef.current = clamped;
        setActiveHighlight(null);
      } else {
        setSelectedSnippet("");
        pendingSelectionRef.current = "";
      }
    } catch {
      // ignore
    }
  };

  const handleHighlightSelection = (
    e: React.MouseEvent,
    color: HighlightColor = "yellow"
  ) => {
    e.preventDefault();
    e.stopPropagation();
    const liveSel = (() => {
      try {
        return window.getSelection()?.toString().trim() || "";
      } catch {
        return "";
      }
    })();
    const text =
      liveSel.length >= 3
        ? liveSel.slice(0, 500)
        : pendingSelectionRef.current || selectedSnippet;
    if (text.length < 3) return;
    setSelectedSnippet("");
    pendingSelectionRef.current = "";
    try {
      window.getSelection()?.removeAllRanges();
    } catch {
      // ignore
    }
    data.onAddHighlight(source.id, text, color);
  };

  const handleExtract = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const liveSel = (() => {
      try {
        return window.getSelection()?.toString().trim() || "";
      } catch {
        return "";
      }
    })();
    const text =
      liveSel.length >= 4
        ? liveSel.slice(0, 500)
        : pendingSelectionRef.current || selectedSnippet || source.excerpt || source.title;
    setSelectedSnippet("");
    pendingSelectionRef.current = "";
    try {
      window.getSelection()?.removeAllRanges();
    } catch {
      // ignore
    }
    data.onExtractQuote(source.id, text);
  };

  return (
    <div
      data-source-node-id={source.id}
      data-stacked-web={isStackedWeb ? "true" : undefined}
      className={cn(
        "group relative flex h-full w-full flex-col",
        !data.collapsed && stackLen >= 3
          ? "pb-4"
          : !data.collapsed && stackLen === 2
          ? "pb-2.5"
          : "pb-0"
      )}
    >
      <NodeResizer
        minWidth={280}
        minHeight={data.collapsed ? 76 : 210}
        isVisible={selected}
        lineClassName="!border-zinc-400"
        handleClassName="!h-2.5 !w-2.5 !rounded-xs !border !border-white !bg-zinc-700"
      />

      {/* Bidirectional handles on all 4 sides (ConnectionMode.Loose supports forward & backward links) */}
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
        className="!z-20 !h-2 !w-2 !border !border-white !bg-zinc-400"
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
            onClick={handleExtract}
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
          <a
            href={activeStackEntry ? activeStackEntry.url : source.url}
            target="_blank"
            rel="noreferrer"
            onClick={(e) => e.stopPropagation()}
            className="nodrag inline-flex shrink-0 items-center gap-0.5 hover:text-zinc-700"
          >
            open <ExternalLink className="h-2.5 w-2.5" />
          </a>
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
        ) : data.viewMode === "live" ? (
          !data.collapsed && (
            <div className="nodrag nowheel relative flex-1 bg-white">
              <iframe
                src={activeStackEntry ? activeStackEntry.url : source.url}
                title={activeStackEntry ? activeStackEntry.title : source.title}
                className="h-full w-full border-0"
                sandbox="allow-same-origin allow-scripts allow-popups allow-forms"
              />
            </div>
          )
        ) : activeStackEntry ? (
          <div
            onMouseUp={captureSelection}
            onKeyUp={captureSelection}
            className="nodrag nowheel flex flex-1 cursor-text select-text flex-col justify-between overflow-y-auto px-4 py-3.5"
          >
            <blockquote className="border-l-2 border-sky-400 pl-3 text-[13px] leading-relaxed text-zinc-800">
              &ldquo;
              {renderMatchedTerm(
                activeStackEntry.sentence,
                activeStackEntry.query
              )}
              &rdquo;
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
                content={source.markdown}
                className="prose-xs leading-relaxed"
                highlights={source.highlights}
                onLinkClick={handleMarkdownLinkClick}
                onHighlightClick={(hl) => {
                  setSelectedSnippet("");
                  setActiveHighlight(hl);
                }}
              />
            </VisibleReader>
          </div>
        )}

        {selectedSnippet ? (
          <div
            data-testid={`highlight-bar-${source.id}`}
            className="nodrag flex shrink-0 items-center justify-between gap-2 border-t border-amber-200 bg-[#fefbe8] px-2.5 py-1.5"
          >
            <div className="flex items-center gap-1">
              {HL_SWATCHES.map((s) => (
                <button
                  key={s.color}
                  type="button"
                  aria-label={`Highlight ${s.label}`}
                  title={`Highlight ${s.label}`}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                  }}
                  onClick={(e) => handleHighlightSelection(e, s.color)}
                  className={cn(
                    "h-3.5 w-3.5 rounded-full border transition-transform hover:scale-115",
                    s.bg
                  )}
                />
              ))}
              <button
                type="button"
                aria-label={`Highlight selection on ${source.title}`}
                onMouseDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                }}
                onClick={(e) => handleHighlightSelection(e, "yellow")}
                className="ml-1 inline-flex items-center gap-1 rounded-md border border-amber-300 bg-[#fef08a] px-2 py-0.5 text-[10.5px] font-medium text-zinc-900 hover:bg-[#fde047]"
              >
                <Highlighter className="h-3 w-3" />
                Highlight
              </button>
            </div>
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
              }}
              onClick={handleExtract}
              className="shrink-0 rounded-md bg-zinc-900 px-2 py-0.5 text-[10.5px] font-medium text-white hover:bg-zinc-800"
            >
              Extract
            </button>
          </div>
        ) : activeHighlight ? (
          <div className="nodrag flex shrink-0 items-center justify-between gap-2 border-t border-zinc-200 bg-zinc-50 px-2.5 py-1.5">
            <span className="truncate text-[10.5px] text-zinc-600">
              &ldquo;{activeHighlight.text}&rdquo;
            </span>
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  data.onExtractQuote(source.id, activeHighlight.text);
                  setActiveHighlight(null);
                }}
                className="rounded bg-zinc-900 px-1.5 py-0.5 text-[10px] font-medium text-white hover:bg-zinc-800"
              >
                To note
              </button>
              <button
                type="button"
                aria-label="Remove highlight"
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  data.onRemoveHighlight(source.id, activeHighlight.id);
                  setActiveHighlight(null);
                }}
                className="rounded border border-red-200 bg-white px-1.5 py-0.5 text-[10px] font-medium text-red-600 hover:bg-red-50"
              >
                Remove
              </button>
              <button
                type="button"
                aria-label="Dismiss highlight bar"
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  setActiveHighlight(null);
                }}
                className="rounded p-0.5 text-zinc-400 hover:text-zinc-700"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          </div>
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
      <div className="pointer-events-none absolute left-full top-0 bottom-0 z-0 overflow-hidden pl-1.5 pr-2 pb-2 -mb-2">
        <AnimatePresence initial={false}>
          {data.notePanelOpen && !data.collapsed && (
            <motion.div
              key="side-note-drawer"
              data-testid={`browser-side-note-${source.id}`}
              initial={{ x: "-105%", opacity: 0.35 }}
              animate={{ x: 0, opacity: 1 }}
              exit={{ x: "-105%", opacity: 0 }}
              transition={{
                type: "spring",
                stiffness: 400,
                damping: 34,
                mass: 0.85,
              }}
              onMouseDown={(e) => e.stopPropagation()}
              className="nodrag nowheel pointer-events-auto flex h-full w-[224px] flex-col rounded-xl border border-[#b7dfc1] bg-[#eef7f0] shadow-sm"
            >
              <div className="flex h-8 shrink-0 items-center justify-between px-3 pt-1">
                <span className="text-[11px] font-semibold tracking-tight text-emerald-950/75">
                  Note
                </span>
                <div className="flex items-center gap-0.5">
                  <button
                    type="button"
                    title="Promote to standalone note card"
                    onClick={(e) => {
                      e.stopPropagation();
                      flushSideNote();
                      data.onPromoteSourceNote(source.id);
                    }}
                    className="rounded p-0.5 text-emerald-900/45 transition-colors hover:bg-emerald-900/5 hover:text-emerald-950"
                  >
                    <ArrowUpRight className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    title="Close note drawer"
                    onClick={(e) => {
                      e.stopPropagation();
                      flushSideNote();
                      data.onToggleNotePanel(source.id);
                    }}
                    className="rounded p-0.5 text-emerald-900/45 transition-colors hover:bg-emerald-900/5 hover:text-emerald-950"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              </div>

              <textarea
                aria-label={`Personal summary for ${source.title}`}
                value={noteDraft}
                onChange={(e) => handleSideNoteChange(e.target.value)}
                onBlur={flushSideNote}
                onKeyDown={(e) => e.stopPropagation()}
                placeholder="Write your note..."
                className="flex-1 resize-none bg-transparent px-3 pb-3 pt-0.5 text-[12.5px] leading-relaxed text-zinc-800 placeholder:text-emerald-900/35 focus:outline-none"
              />
            </motion.div>
          )}
        </AnimatePresence>
      </div>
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

/* =========================================================
   3. PERSONAL FIELD NOTE CARD (HEPTABASE PASTEL NOTE)
   ========================================================= */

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

  return (
    <div
      onDoubleClick={() => data.onOpenEditor(note.id)}
      className={cn(
        "group flex h-full w-full flex-col overflow-hidden rounded-xl border shadow-xs transition-shadow",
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

      <div
        className={cn(
          "nowheel flex-1 cursor-grab overflow-y-auto px-3.5 pb-3 pt-1 text-[12px] leading-relaxed text-zinc-700 active:cursor-grabbing [&_blockquote]:border-l-2 [&_blockquote]:border-zinc-300 [&_blockquote]:pl-2.5 [&_code]:rounded [&_code]:bg-black/5 [&_code]:px-1 [&_img]:my-1.5 [&_img]:max-w-full [&_img]:rounded-lg [&_img]:border [&_img]:border-black/10 [&_mark]:rounded-xs [&_mark]:bg-[#fef08a] [&_mark]:px-0.5 [&_mark]:text-zinc-900 [&_p]:my-1 [&_ul]:list-disc [&_ul]:pl-4",
          data.collapsed && "hidden"
        )}
        onMouseDown={(e) => {
          pointerDownRef.current = { x: e.clientX, y: e.clientY };
        }}
        onClick={(e) => {
          const p = pointerDownRef.current;
          if (p && Math.hypot(e.clientX - p.x, e.clientY - p.y) > 5) return;
          data.onOpenEditor(note.id);
        }}
        dangerouslySetInnerHTML={{ __html: resolveHtmlVaultAssets(note.html) }}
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

/* =========================================================
   4. GOAL / RESEARCH TODO CHECKLIST NODE (PER-ITEM HANDLES!)
   ========================================================= */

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

/* =========================================================
   5. 3D LAYERED FLASHCARD STACK NODE (CATEGORIZED STACK)
   ========================================================= */

export interface FlashcardNodeData extends Record<string, unknown> {
  deck: FlashcardDeckNodeModel;
  color: CardColor;
  isConnectSource?: boolean;
  onUpdateDeck: (
    deckId: string,
    patch: Partial<Pick<FlashcardDeckNodeModel, "title" | "category" | "activeIndex">>
  ) => void;
  onAddCard: (deckId: string) => void;
  onUpdateCard: (
    deckId: string,
    cardId: string,
    patch: { front?: string; back?: string; mastered?: boolean }
  ) => void;
  onDeleteCard: (deckId: string, cardId: string) => void;
  onCycleCard: (deckId: string, delta: number) => void;
  onCycleColor: (deckId: string) => void;
  onDeleteDeck: (deckId: string) => void;
}

export const FlashcardStackNode = React.memo(function FlashcardStackNode({
  data,
  selected,
}: NodeProps<Node<FlashcardNodeData>>) {
  const { deck } = data;
  const palette = CARD_PALETTES[data.color] || CARD_PALETTES.lavender;
  const [flipped, setFlipped] = useState(false);

  const safeIdx = Math.min(
    Math.max(0, deck.activeIndex),
    Math.max(0, deck.cards.length - 1)
  );
  const activeCard = deck.cards[safeIdx];

  // Zero-lag local draft for the active face (front or back)
  const faceValue = activeCard
    ? flipped
      ? activeCard.back
      : activeCard.front
    : "";
  const [faceDraft, setFaceDraft] = useState(faceValue);
  const pendingRef = useRef<{
    cardId: string;
    field: "front" | "back";
    value: string;
  } | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onUpdateCardRef = useRef(data.onUpdateCard);
  onUpdateCardRef.current = data.onUpdateCard;

  const flushDraft = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    const p = pendingRef.current;
    if (!p) return;
    pendingRef.current = null;
    onUpdateCardRef.current(deck.id, p.cardId, { [p.field]: p.value });
  }, [deck.id]);

  // Sync draft when switching active card or flipping front/back
  const contextKey = `${activeCard?.id || ""}:${flipped ? "back" : "front"}`;
  const lastContextRef = useRef(contextKey);
  useEffect(() => {
    if (lastContextRef.current !== contextKey) {
      flushDraft();
      lastContextRef.current = contextKey;
      setFaceDraft(faceValue);
    } else if (!pendingRef.current && faceValue !== faceDraft) {
      setFaceDraft(faceValue);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contextKey, faceValue, flushDraft]);

  useEffect(() => () => flushDraft(), [flushDraft]);

  const handleFaceChange = (val: string) => {
    if (!activeCard) return;
    setFaceDraft(val);
    pendingRef.current = {
      cardId: activeCard.id,
      field: flipped ? "back" : "front",
      value: val,
    };
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(flushDraft, 220);
  };

  const masteredCount = deck.cards.filter((c) => c.mastered).length;
  const layerCount = deck.cards.length;

  return (
    <div
      className={cn(
        "group relative flex h-full w-full flex-col",
        layerCount >= 3 ? "pb-4" : layerCount === 2 ? "pb-2.5" : "pb-0"
      )}
      style={{ perspective: "900px" }}
    >
      <NodeResizer
        minWidth={260}
        minHeight={216}
        isVisible={selected}
        lineClassName="!border-zinc-400"
        handleClassName="!h-2.5 !w-2.5 !rounded-xs !border !border-white !bg-zinc-700"
      />

      <Handle
        type="source"
        id="left"
        position={Position.Left}
        className="!z-20 !h-2.5 !w-2.5 !border-2 !border-white !bg-violet-600"
      />
      <Handle
        type="source"
        id="top"
        position={Position.Top}
        className="!z-20 !h-2 !w-2 !border !border-white !bg-violet-500"
      />
      <Handle
        type="source"
        id="right"
        position={Position.Right}
        className="!z-20 !h-2.5 !w-2.5 !border-2 !border-white !bg-violet-700"
      />
      <Handle
        type="source"
        id="bottom"
        position={Position.Bottom}
        className="!z-20 !h-2 !w-2 !border !border-white !bg-violet-600"
      />

      {/* Inner stack wrapper so 3D peeking layers stay cleanly inside node bounds & clear of NodeResizer */}
      <div className="relative min-h-0 flex-1">
        {/* 3D Layered Stack Sheets Peeking Beneath the Top Card */}
        {layerCount >= 3 && (
          <div
            data-stack-layer="2"
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              flushDraft();
              setFlipped(false);
              data.onCycleCard(deck.id, 1);
            }}
            title="Click layered stack to cycle to next card"
            className={cn(
              "nodrag absolute inset-x-4 -bottom-3.5 top-3.5 z-[2] cursor-pointer rounded-xl border opacity-75 shadow-2xs transition-transform duration-150 group-hover:translate-y-0.5",
              palette.card
            )}
          />
        )}
        {layerCount >= 2 && (
          <div
            data-stack-layer="1"
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              flushDraft();
              setFlipped(false);
              data.onCycleCard(deck.id, 1);
            }}
            title="Click layered stack to cycle to next card"
            className={cn(
              "nodrag absolute inset-x-2 -bottom-2 top-2 z-[5] cursor-pointer rounded-xl border opacity-92 shadow-xs transition-transform duration-150 group-hover:translate-y-[1px]",
              palette.card
            )}
          />
        )}

        {/* Top Active Card Surface */}
        <div
          data-card-surface="flashcard"
          className={cn(
            "relative z-10 flex h-full w-full flex-col overflow-hidden rounded-xl border shadow-sm transition-shadow",
            palette.card,
            selected && "ring-2 ring-zinc-900/20 shadow-md",
            data.isConnectSource && "ring-2 ring-blue-500"
          )}
        >
        {/* Header: Drag bar + Deck Title + Inline Category Pill */}
        <div data-node-header className="flex shrink-0 cursor-grab items-center justify-between gap-1.5 border-b border-black/[0.06] px-2.5 py-1.5 active:cursor-grabbing">
          <div className="flex min-w-0 flex-1 items-center gap-1.5">
            <Layers className="h-3.5 w-3.5 shrink-0 text-violet-700" />
            <DebouncedInlineInput
              value={deck.title}
              onCommit={(val) =>
                data.onUpdateDeck(deck.id, { title: val || "Untitled Stack" })
              }
              onMouseDown={(e) => e.stopPropagation()}
              placeholder="Stack title..."
              className="nodrag min-w-0 flex-1 truncate bg-transparent text-xs font-semibold text-zinc-900 focus:outline-none"
            />
          </div>

          <div className="nodrag flex shrink-0 items-center gap-1">
            <div className="inline-flex items-center gap-1 rounded-full border border-black/10 bg-white/75 px-1.5 py-0.5">
              <Tag className="h-2.5 w-2.5 shrink-0 text-violet-600" />
              <DebouncedInlineInput
                aria-label={`Category for ${deck.title}`}
                value={deck.category}
                onCommit={(val) =>
                  data.onUpdateDeck(deck.id, {
                    category: val.trim() || "General",
                  })
                }
                onMouseDown={(e) => e.stopPropagation()}
                style={{
                  width: `${Math.max(5, Math.min(14, (deck.category || "General").length + 1))}ch`,
                }}
                className="bg-transparent text-[10px] font-medium text-zinc-700 focus:outline-none"
              />
            </div>

            <NodeAction
              type="button"
              title="Cycle color (C)"
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                data.onCycleColor(deck.id);
              }}
              className="rounded p-1 text-zinc-500 opacity-0 transition-opacity hover:bg-black/5 hover:text-zinc-900 group-hover:opacity-100"
            >
              <Palette className="h-3 w-3" />
            </NodeAction>
            <NodeAction
              type="button"
              title="Delete flashcard stack"
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                data.onDeleteDeck(deck.id);
              }}
              className="rounded p-1 text-zinc-500 opacity-0 transition-opacity hover:bg-red-50 hover:text-red-600 group-hover:opacity-100"
            >
              <Trash2 className="h-3 w-3" />
            </NodeAction>
          </div>
        </div>

        {/* Front / Back Sub-strip */}
        <div className="nodrag flex h-7 shrink-0 items-center justify-between border-b border-black/[0.04] bg-white/40 px-2.5">
          <div className="flex items-center gap-1.5">
            <span
              className={cn(
                "rounded px-1.5 py-0.5 font-mono text-[9.5px] font-semibold uppercase tracking-wide",
                flipped
                  ? "bg-emerald-600 text-white"
                  : "bg-zinc-900 text-white"
              )}
            >
              {flipped ? "Back · Answer" : "Front · Prompt"}
            </span>
            {activeCard && (
              <button
                type="button"
                aria-label={`Flip card on ${deck.title}`}
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  flushDraft();
                  setFlipped((v) => !v);
                }}
                className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium text-zinc-600 hover:bg-black/5 hover:text-zinc-950"
              >
                <RotateCw className="h-2.5 w-2.5" />
                Flip
              </button>
            )}
          </div>

          {activeCard && (
            <button
              type="button"
              aria-label={`Toggle mastered on ${deck.title}`}
              title={activeCard.mastered ? "Mastered" : "Mark mastered"}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                data.onUpdateCard(deck.id, activeCard.id, {
                  mastered: !activeCard.mastered,
                });
              }}
              className={cn(
                "inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium transition-colors",
                activeCard.mastered
                  ? "bg-emerald-100 text-emerald-800"
                  : "text-zinc-500 hover:bg-black/5 hover:text-zinc-900"
              )}
            >
              <Check className="h-2.5 w-2.5" />
              {activeCard.mastered ? "Mastered" : "Mark"}
            </button>
          )}
        </div>

        {/* Editable Active Card Face */}
        <motion.div
          key={contextKey}
          initial={{ opacity: 0.45, rotateX: flipped ? -8 : 8 }}
          animate={{ opacity: 1, rotateX: 0 }}
          transition={{ duration: 0.14 }}
          className="nodrag nowheel flex min-h-0 flex-1 flex-col"
        >
          <textarea
            aria-label={
              flipped
                ? `Back answer for ${deck.title}`
                : `Front prompt for ${deck.title}`
            }
            value={faceDraft}
            onChange={(e) => handleFaceChange(e.target.value)}
            onBlur={flushDraft}
            onMouseDown={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.stopPropagation()}
            placeholder={
              flipped
                ? "Write the answer, proof, or synthesis..."
                : "Write a question, term, or prompt..."
            }
            className="flex-1 resize-none bg-transparent px-3 py-2.5 text-[12.5px] leading-relaxed text-zinc-800 placeholder:text-zinc-400 focus:outline-none"
          />
        </motion.div>

        {/* Bottom Deck Controls: Cycle Stack + Add Layer + Delete Current Card */}
        <div className="nodrag flex h-8 shrink-0 items-center justify-between border-t border-black/[0.06] bg-white/55 px-2.5">
          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-label={`Previous card in ${deck.title}`}
              disabled={layerCount <= 1}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                flushDraft();
                setFlipped(false);
                data.onCycleCard(deck.id, -1);
              }}
              className="rounded p-0.5 text-zinc-600 hover:bg-black/5 hover:text-zinc-950 disabled:opacity-30"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <span className="min-w-[34px] text-center font-mono text-[10.5px] font-medium text-zinc-700">
              {safeIdx + 1}/{layerCount}
            </span>
            <button
              type="button"
              aria-label={`Next card in ${deck.title}`}
              disabled={layerCount <= 1}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                flushDraft();
                setFlipped(false);
                data.onCycleCard(deck.id, 1);
              }}
              className="rounded p-0.5 text-zinc-600 hover:bg-black/5 hover:text-zinc-950 disabled:opacity-30"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
            {masteredCount > 0 && (
              <span className="ml-1 font-mono text-[9.5px] text-emerald-700">
                {masteredCount}✓
              </span>
            )}
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-label={`Add card to ${deck.title}`}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                flushDraft();
                setFlipped(false);
                data.onAddCard(deck.id);
              }}
              className="inline-flex items-center gap-0.5 rounded-md bg-zinc-900 px-2 py-0.5 text-[10px] font-medium text-white hover:bg-zinc-800"
            >
              <Plus className="h-2.5 w-2.5" />
              Card
            </button>
            {layerCount > 1 && activeCard && (
              <button
                type="button"
                aria-label={`Remove card from ${deck.title}`}
                title="Remove current card from stack"
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  setFlipped(false);
                  data.onDeleteCard(deck.id, activeCard.id);
                }}
                className="rounded p-1 text-zinc-400 hover:bg-red-50 hover:text-red-600"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
        </div>
        </div>
      </div>
    </div>
  );
}, (prev, next) =>
  prev.selected === next.selected &&
  prev.data.deck === next.data.deck &&
  prev.data.color === next.data.color &&
  prev.data.isConnectSource === next.data.isConnectSource
);

/* =========================================================
   6. COLLAPSIBLE ARCHIVAL SUMMARIZATION NODE (NESTED FOLDER + TYPED OUTPUT PORTS)
   ========================================================= */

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
            data.onOpenEditor(archive.id);
          }}
          dangerouslySetInnerHTML={archive.plainText?.trim()
            ? { __html: archive.html }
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

/* =========================================================
   7. SPATIAL IMAGE CARD (PASTED / UPLOADED VAULT IMAGE)
   ========================================================= */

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

/* =========================================================
   8. UNIVERSAL SYMLINK NODE (LIVE POINTER TO ANY NODE)
   ========================================================= */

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
  const targetSession = useInvestigationStore(
    (s) => s.sessions[symlink.targetCaseId]
  );
  const targetCaseTitle = useInvestigationStore(
    (s) => s.cases.find((c) => c.id === symlink.targetCaseId)?.title || "Folder"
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

/* =========================================================
   9. INTERACTIVE PDF DOCUMENT NODE (HIGHLIGHTS + IMAGE EXTRACT)
   ========================================================= */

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
  ) => void;
  onRemoveHighlight: (pdfId: string, highlightId: string) => void;
  onExtractQuote: (pdfId: string, page: number, text: string) => void;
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
        "group relative flex h-full w-full flex-col overflow-hidden rounded-xl border shadow-xs transition-shadow",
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
