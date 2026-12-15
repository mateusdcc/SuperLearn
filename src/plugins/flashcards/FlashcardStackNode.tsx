import React, { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Handle, Node, NodeProps, NodeResizer, Position } from "@xyflow/react";
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Layers,
  Link2,
  Palette,
  Plus,
  RotateCw,
  Tag,
  Trash2,
  X,
} from "lucide-react";
import type { CardColor, FlashcardDeckNodeModel } from "@/types/investigation";
import { cn } from "@/lib/utils";
import {
  CARD_PALETTES,
  CanvasReaderDetail,
  DebouncedInlineInput,
  NodeAction,
} from "@/components/spatial/nodes/shared";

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

