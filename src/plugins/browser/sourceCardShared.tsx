import { readSourceSelection } from "@/plugins/passages/sourceSelection";
import { copyPassageWithToast, setActivePassage } from "@/plugins/passages/clipboard";
import { openPassageLibrary } from "@/plugins/passages/libraryState";
import { useInvestigationStore } from "@/store/useInvestigationStore";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useInView } from "framer-motion";
import { Handle, NodeResizer, Position } from "@xyflow/react";
import { ArrowUpRight, Highlighter, X } from "lucide-react";
import type {
  CardColor,
  EvidenceSource,
  HighlightColor,
  SourceHighlight,
} from "@/types/investigation";
import { cn } from "@/lib/utils";

export const HL_SWATCHES: { color: HighlightColor; bg: string; label: string }[] = [
  { color: "yellow", bg: "bg-[#fef08a] border-amber-400", label: "Yellow" },
  { color: "green", bg: "bg-[#bbf7d0] border-emerald-400", label: "Green" },
  { color: "blue", bg: "bg-[#bae6fd] border-sky-400", label: "Blue" },
  { color: "rose", bg: "bg-[#fecdd3] border-rose-400", label: "Rose" },
];

export const AI_CARD_BG_BY_COLOR: Record<CardColor, string> = {
  white: "#ffffff",
  sage: "#eef7f0",
  lavender: "#f3f0ff",
  sky: "#eef6ff",
  yellow: "#fefbe8",
  rose: "#fff1f2",
};

export function VisibleReader({
  enabled,
  preview,
  children,
}: {
  enabled: boolean;
  preview: React.ReactNode;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const visible = useInView(ref, { once: enabled });
  if (!enabled) return <>{children}</>;
  return (
    <div ref={ref} className="flex min-h-0 flex-1 flex-col">
      {visible ? children : preview}
    </div>
  );
}

export function SourceCardFrameHandles({
  selected,
  minWidth = 280,
  minHeight = 210,
}: {
  selected: boolean;
  minWidth?: number;
  minHeight?: number;
}) {
  return (
    <>
      <NodeResizer
        minWidth={minWidth}
        minHeight={minHeight}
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
    </>
  );
}

export function useSourceSideNote(
  sourceId: string,
  userNote: string | undefined,
  onUpdateSourceNote: (sourceId: string, userNote: string) => void
) {
  const [noteDraft, setNoteDraft] = useState(userNote || "");
  const lastCommittedNoteRef = useRef(userNote || "");
  const pendingNoteRef = useRef<string | null>(null);
  const noteTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onUpdateRef = useRef(onUpdateSourceNote);
  onUpdateRef.current = onUpdateSourceNote;

  useEffect(() => {
    const incoming = userNote || "";
    if (incoming !== lastCommittedNoteRef.current) {
      setNoteDraft(incoming);
      lastCommittedNoteRef.current = incoming;
    }
  }, [userNote]);

  const flushSideNote = useCallback(() => {
    if (noteTimerRef.current) {
      clearTimeout(noteTimerRef.current);
      noteTimerRef.current = null;
    }
    if (pendingNoteRef.current !== null) {
      const val = pendingNoteRef.current;
      pendingNoteRef.current = null;
      lastCommittedNoteRef.current = val;
      onUpdateRef.current(sourceId, val);
    }
  }, [sourceId]);

  useEffect(() => {
    return () => flushSideNote();
  }, [flushSideNote]);

  const handleSideNoteChange = useCallback(
    (val: string) => {
      setNoteDraft(val);
      pendingNoteRef.current = val;
      if (noteTimerRef.current) clearTimeout(noteTimerRef.current);
      noteTimerRef.current = setTimeout(flushSideNote, 280);
    },
    [flushSideNote]
  );

  return {
    noteDraft,
    hasPersonalNote: noteDraft.trim().length > 0,
    handleSideNoteChange,
    flushSideNote,
  };
}

export function useSourceTextSelection(
  source: EvidenceSource,
  onAddHighlight: (sourceId: string, text: string, color?: HighlightColor, occurrence?: number, stackEntryId?: string) => void,
  onExtractQuote: (sourceId: string, quoteText: string, seeLater?: boolean, anchor?: { highlightId?: string; occurrence?: number; stackEntryId?: string }) => void
) {
  const [selectedSnippet, setSelectedSnippet] = useState("");
  const [activeHighlight, setActiveHighlight] = useState<SourceHighlight | null>(null);
  const pendingSelectionRef = useRef("");
  const occurrenceRef = useRef<number | undefined>();
  const stackEntryRef = useRef<string | undefined>();
  const sourceRef = (highlight: SourceHighlight) => ({
    kind: "source" as const, type: "highlight" as const, cardId: source.id, anchorId: highlight.id, quote: highlight.text,
    resultId: source.chat?.results?.[source.chat.activeResultIndex ?? source.chat.results.length - 1]?.id,
  });

  const clearSelection = useCallback(() => {
    setSelectedSnippet("");
    pendingSelectionRef.current = "";
    setActiveHighlight(null);
  }, []);

  const captureSelection = useCallback(() => {
    try {
      if (
        document.querySelector(
          '[data-marquee-dragging="true"], .react-flow__selection'
        )
      ) {
        return;
      }
      const selection = readSourceSelection();
      if (selection.text.length >= 3) {
        const clamped = selection.text;
        setSelectedSnippet(clamped);
        pendingSelectionRef.current = clamped;
        occurrenceRef.current = selection.occurrence;
        stackEntryRef.current = selection.stackEntryId;
        setActiveHighlight(null);
      } else {
        setSelectedSnippet("");
        pendingSelectionRef.current = "";
      }
    } catch {
      // ignore
    }
  }, []);

  const handleHighlightSelection = useCallback(
    (e: React.MouseEvent, color: HighlightColor = "yellow") => {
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
          ? liveSel.slice(0, 600)
          : pendingSelectionRef.current || selectedSnippet;
      if (text.length < 3) return;
      setSelectedSnippet("");
      pendingSelectionRef.current = "";
      try {
        window.getSelection()?.removeAllRanges();
      } catch {
        // ignore
      }
      onAddHighlight(source.id, text, color, occurrenceRef.current, stackEntryRef.current);
    },
    [onAddHighlight, selectedSnippet, source.id]
  );

  const handleExtract = useCallback(
    (e: React.MouseEvent, seeLater?: boolean) => {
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
          ? liveSel.slice(0, 600)
          : pendingSelectionRef.current || selectedSnippet || source.excerpt || source.title;
      setSelectedSnippet("");
      pendingSelectionRef.current = "";
      try {
        window.getSelection()?.removeAllRanges();
      } catch {
        // ignore
      }
      onExtractQuote(source.id, text, seeLater, { occurrence: occurrenceRef.current, stackEntryId: stackEntryRef.current });
    },
    [onExtractQuote, selectedSnippet, source.excerpt, source.id, source.title]
  );

  const readSelection = () => {
    const live = readSourceSelection();
    return live.text ? live : { text: pendingSelectionRef.current, occurrence: occurrenceRef.current, stackEntryId: stackEntryRef.current };
  };

  const activateHighlight = (highlight: SourceHighlight | null) => {
    setActiveHighlight(highlight);
    if (highlight) setActivePassage(sourceRef(highlight));
  };

  const copySelection = (embed = false) => {
    const text = pendingSelectionRef.current || selectedSnippet;
    if (!text) return;
    const highlight = useInvestigationStore.getState().addSourceHighlight(source.id, text, "yellow", occurrenceRef.current, stackEntryRef.current);
    if (highlight) copyPassageWithToast(sourceRef(highlight), embed);
    clearSelection();
    window.getSelection()?.removeAllRanges();
  };

  return {
    selectedSnippet,
    activeHighlight,
    setActiveHighlight: activateHighlight,
    copySelection,
    readSelection,
    setSelectedSnippet,
    clearSelection,
    captureSelection,
    handleHighlightSelection,
    handleExtract,
  };
}

export function SourceHighlightBars({
  source,
  selectedSnippet,
  activeHighlight,
  onHighlightSelection,
  onExtract,
  onExtractQuote,
  onRemoveHighlight,
  onDismissActiveHighlight,
  onCopySelection,
  testIdPrefix = "highlight-bar",
}: {
  source: EvidenceSource;
  selectedSnippet: string;
  activeHighlight: SourceHighlight | null;
  onHighlightSelection: (e: React.MouseEvent, color?: HighlightColor) => void;
  onExtract: (e: React.MouseEvent, seeLater?: boolean) => void;
  onExtractQuote: (sourceId: string, quoteText: string, seeLater?: boolean, anchor?: { highlightId?: string; occurrence?: number; stackEntryId?: string }) => void;
  onRemoveHighlight: (sourceId: string, highlightId: string) => void;
  onDismissActiveHighlight: () => void;
  onCopySelection?: (embed?: boolean) => void;
  testIdPrefix?: string;
}) {
  if (selectedSnippet) {
    return (
      <div
        data-testid={`${testIdPrefix}-${source.id}`}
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
              onClick={(e) => onHighlightSelection(e, s.color)}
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
            onClick={(e) => onHighlightSelection(e, "yellow")}
            className="ml-1 inline-flex items-center gap-1 rounded-md border border-amber-300 bg-[#fef08a] px-2 py-0.5 text-[10.5px] font-medium text-zinc-900 hover:bg-[#fde047]"
          >
            <Highlighter className="h-3 w-3" />
            Highlight
          </button>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {onCopySelection && <button type="button" title="Copy passage link" onMouseDown={e => e.preventDefault()} onClick={() => onCopySelection()} className="rounded border border-zinc-300 px-1.5 py-0.5 text-[10px]">Link</button>}
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            onClick={(event) => onExtract(event)}
            className="shrink-0 rounded-md bg-zinc-900 px-2 py-0.5 text-[10.5px] font-medium text-white hover:bg-zinc-800"
          >
            Extract
          </button>
          <button
            type="button"
            onMouseDown={(event) => event.preventDefault()}
            onClick={(event) => onExtract(event, true)}
            className="shrink-0 rounded-md border border-zinc-300 bg-white px-2 py-0.5 text-[10.5px] hover:bg-zinc-50"
          >
            See later
          </button>
        </div>
      </div>
    );
  }

  if (activeHighlight) {
    const ref = { kind: "source" as const, type: "highlight" as const, cardId: source.id, anchorId: activeHighlight.id, quote: activeHighlight.text,
      resultId: source.chat?.results?.[source.chat.activeResultIndex ?? source.chat.results.length - 1]?.id };
    return (
      <div className="nodrag flex shrink-0 items-center justify-between gap-2 border-t border-zinc-200 bg-zinc-50 px-2.5 py-1.5">
        <span className="truncate text-[10.5px] text-zinc-600">
          &ldquo;{activeHighlight.text}&rdquo;
        </span>
        <div className="flex shrink-0 items-center gap-1">
          <button type="button" title="Copy passage link" onClick={e => { e.stopPropagation(); copyPassageWithToast(ref); }} className="rounded border px-1.5 py-0.5 text-[10px]">Link</button>
          <button type="button" title="Copy passage embed" onClick={e => { e.stopPropagation(); copyPassageWithToast(ref, true); }} className="rounded border px-1.5 py-0.5 text-[10px]">Embed</button>
          <button type="button" title="Passage backlinks" onClick={e => { e.stopPropagation(); openPassageLibrary("backlinks", ref.cardId, ref.anchorId); }} className="rounded border px-1.5 py-0.5 text-[10px]">Refs</button>
          <button
            type="button"
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onExtractQuote(source.id, activeHighlight.text, false, { highlightId: activeHighlight.id, stackEntryId: activeHighlight.stackEntryId });
              onDismissActiveHighlight();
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
              onRemoveHighlight(source.id, activeHighlight.id);
              onDismissActiveHighlight();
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
              onDismissActiveHighlight();
            }}
            className="rounded p-0.5 text-zinc-400 hover:text-zinc-700"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      </div>
    );
  }

  return null;
}

export function SourceSideNoteDrawer({
  source,
  open,
  collapsed,
  noteDraft,
  onChange,
  onFlush,
  onPromote,
  onClose,
}: {
  source: EvidenceSource;
  open: boolean;
  collapsed: boolean;
  noteDraft: string;
  onChange: (val: string) => void;
  onFlush: () => void;
  onPromote: (sourceId: string) => void;
  onClose: (sourceId: string) => void;
}) {
  return (
    <div className="pointer-events-none absolute left-full top-0 bottom-0 z-0 overflow-hidden pl-1.5 pr-2 pb-2 -mb-2">
      <AnimatePresence initial={false}>
        {open && !collapsed && (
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
                    onFlush();
                    onPromote(source.id);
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
                    onFlush();
                    onClose(source.id);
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
              onChange={(e) => onChange(e.target.value)}
              onBlur={onFlush}
              onKeyDown={(e) => e.stopPropagation()}
              placeholder="Write your note..."
              className="flex-1 resize-none bg-transparent px-3 pb-3 pt-0.5 text-[12.5px] leading-relaxed text-zinc-800 placeholder:text-emerald-900/35 focus:outline-none"
            />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
