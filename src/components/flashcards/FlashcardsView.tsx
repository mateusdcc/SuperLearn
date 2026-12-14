import { navigateWorkspace } from "@/lib/workspaceNavigation";
import { useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Layers,
  MapPin,
  Play,
  Plus,
  RotateCcw,
  RotateCw,
  Search,
  Tag,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { useInvestigationStore } from "@/store/useInvestigationStore";
import { FlashcardDeckNodeModel, FlashcardItem } from "@/types/investigation";
import { Button } from "@/components/ui/button";
import { ProgressBar, ScrollArea } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";

interface StudyEntry {
  deckId: string;
  deckTitle: string;
  category: string;
  card: FlashcardItem;
}

const EMPTY_FLASHCARDS: FlashcardDeckNodeModel[] = [];

export function FlashcardsView({ active = true }: { active?: boolean }) {
  const decks = useInvestigationStore(
    (s) => s.getActiveSession().flashcards ?? EMPTY_FLASHCARDS
  );
  const createFlashcardDeck = useInvestigationStore(
    (s) => s.createFlashcardDeck
  );
  const updateFlashcardDeck = useInvestigationStore(
    (s) => s.updateFlashcardDeck
  );
  const addFlashcardToDeck = useInvestigationStore((s) => s.addFlashcardToDeck);
  const updateFlashcardCard = useInvestigationStore(
    (s) => s.updateFlashcardCard
  );
  const deleteFlashcardCard = useInvestigationStore(
    (s) => s.deleteFlashcardCard
  );
  const deleteFlashcardDeck = useInvestigationStore(
    (s) => s.deleteFlashcardDeck
  );
  const reviewFlashcardCard = useInvestigationStore(
    (s) => s.reviewFlashcardCard
  );
  const setSelectedCanvasIds = useInvestigationStore(
    (s) => s.setSelectedCanvasIds
  );

  const [selectedCategory, setSelectedCategory] = useState<string>("All");
  const [searchQuery, setSearchQuery] = useState("");
  const [viewMode, setViewMode] = useState<"browse" | "study">("browse");
  const [studyDeckFilter, setStudyDeckFilter] = useState<string | null>(null);
  const [studyIndex, setStudyIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);

  // Extract unique categories across all flashcard stacks
  const categories = useMemo(() => {
    const counts = new Map<string, number>();
    let total = 0;
    for (const d of decks) {
      const cat = (d.category || "General").trim() || "General";
      counts.set(cat, (counts.get(cat) || 0) + d.cards.length);
      total += d.cards.length;
    }
    return {
      total,
      list: Array.from(counts.entries()).sort((a, b) =>
        a[0].localeCompare(b[0])
      ),
    };
  }, [decks]);

  // Reset category filter if a category no longer exists
  useEffect(() => {
    if (
      selectedCategory !== "All" &&
      !categories.list.some(([cat]) => cat === selectedCategory)
    ) {
      setSelectedCategory("All");
    }
  }, [categories.list, selectedCategory]);

  const filteredDecks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return decks.filter((d) => {
      const cat = (d.category || "General").trim() || "General";
      if (selectedCategory !== "All" && cat !== selectedCategory) return false;
      if (!q) return true;
      return (
        d.title.toLowerCase().includes(q) ||
        cat.toLowerCase().includes(q) ||
        d.cards.some(
          (c) =>
            c.front.toLowerCase().includes(q) ||
            c.back.toLowerCase().includes(q)
        )
      );
    });
  }, [decks, selectedCategory, searchQuery]);

  const studyQueue = useMemo<StudyEntry[]>(() => {
    const targetDecks = studyDeckFilter
      ? decks.filter((d) => d.id === studyDeckFilter)
      : filteredDecks;
    const out: StudyEntry[] = [];
    for (const d of targetDecks) {
      for (const c of d.cards) {
        out.push({
          deckId: d.id,
          deckTitle: d.title,
          category: d.category || "General",
          card: c,
        });
      }
    }
    return out;
  }, [decks, filteredDecks, studyDeckFilter]);

  const totalCards = useMemo(
    () => decks.reduce((sum, d) => sum + d.cards.length, 0),
    [decks]
  );
  const totalMastered = useMemo(
    () =>
      decks.reduce(
        (sum, d) => sum + d.cards.filter((c) => c.mastered).length,
        0
      ),
    [decks]
  );

  const currentStudy =
    studyQueue.length > 0
      ? studyQueue[Math.min(studyIndex, studyQueue.length - 1)]
      : null;

  const advanceStudy = (delta: number) => {
    if (studyQueue.length === 0) return;
    setFlipped(false);
    setStudyIndex(
      (i) => (i + delta + studyQueue.length) % studyQueue.length
    );
  };

  const handleGradeStudy = (mastered: boolean) => {
    if (!currentStudy) return;
    reviewFlashcardCard(currentStudy.deckId, currentStudy.card.id, mastered);
    setFlipped(false);
    if (studyIndex < studyQueue.length - 1) {
      setStudyIndex((i) => i + 1);
    } else {
      toast.success("Completed review pass");
      setStudyIndex(0);
    }
  };

  // Monkeytype-inspired keyboard shortcuts in Study mode
  useEffect(() => {
    if (!active || viewMode !== "study") return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" || target.tagName === "TEXTAREA")
      ) {
        return;
      }
      if (e.key === " " || e.key === "Enter") {
        e.preventDefault();
        setFlipped((v) => !v);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        advanceStudy(1);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        advanceStudy(-1);
      } else if (e.key === "1") {
        e.preventDefault();
        handleGradeStudy(false);
      } else if (e.key === "2") {
        e.preventDefault();
        handleGradeStudy(true);
      } else if (e.key === "Escape") {
        e.preventDefault();
        setViewMode("browse");
        setStudyDeckFilter(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, viewMode, currentStudy, studyIndex, studyQueue.length]);

  const startStudyForDeck = (deckId: string | null) => {
    setStudyDeckFilter(deckId);
    setStudyIndex(0);
    setFlipped(false);
    setViewMode("study");
  };

  const handleNewStack = () => {
    const cat = selectedCategory === "All" ? "General" : selectedCategory;
    const created = createFlashcardDeck(undefined, cat);
    toast.success(`Created "${created.title}" in ${cat}`);
  };

  const handleLocateOnCanvas = (deckId: string) => {
    navigateWorkspace({ mode: "canvas" }, () => setSelectedCanvasIds([deckId]));
  };

  return (
    <div
      data-testid="flashcards-workspace-view"
      className="relative z-10 flex h-full w-full flex-col bg-white"
    >
      {/* Minimalist Top Bar: Categories + Search + Study/Browse + New Stack */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-zinc-200/80 bg-white px-5 py-2.5">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              setSelectedCategory("All");
              setStudyDeckFilter(null);
            }}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium transition-colors",
              selectedCategory === "All"
                ? "bg-zinc-900 text-white"
                : "bg-zinc-100 text-zinc-600 hover:bg-zinc-200/70 hover:text-zinc-900"
            )}
          >
            <span>All</span>
            <span className="font-mono text-[10px] opacity-75">
              {categories.total}
            </span>
          </button>

          {categories.list.map(([cat, count]) => (
            <button
              key={cat}
              type="button"
              onClick={() => {
                setSelectedCategory(cat);
                setStudyDeckFilter(null);
                setStudyIndex(0);
              }}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium transition-colors",
                selectedCategory === cat
                  ? "bg-violet-600 text-white"
                  : "bg-zinc-100 text-zinc-600 hover:bg-zinc-200/70 hover:text-zinc-900"
              )}
            >
              <Tag className="h-2.5 w-2.5 opacity-70" />
              <span>{cat}</span>
              <span className="font-mono text-[10px] opacity-75">{count}</span>
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          {viewMode === "browse" && (
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search flashcards..."
                aria-label="Search flashcards"
                className="h-7 w-44 rounded-md border border-zinc-200 bg-zinc-50 pl-8 pr-2.5 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-400 focus:bg-white focus:outline-none"
              />
            </div>
          )}

          <div className="inline-flex rounded-lg bg-zinc-100 p-0.5">
            <button
              type="button"
              onClick={() => {
                setViewMode("browse");
                setStudyDeckFilter(null);
              }}
              className={cn(
                "rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                viewMode === "browse"
                  ? "bg-white text-zinc-900 shadow-2xs"
                  : "text-zinc-500 hover:text-zinc-800"
              )}
            >
              Stacks
            </button>
            <button
              type="button"
              onClick={() => startStudyForDeck(null)}
              disabled={studyQueue.length === 0}
              className={cn(
                "inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors disabled:opacity-40",
                viewMode === "study"
                  ? "bg-white text-zinc-900 shadow-2xs"
                  : "text-zinc-500 hover:text-zinc-800"
              )}
            >
              <Play className="h-3 w-3" />
              Study
            </button>
          </div>

          <Button
            size="sm"
            variant="default"
            className="h-7 px-2.5 text-xs"
            onClick={handleNewStack}
          >
            <Plus className="h-3.5 w-3.5" />
            New Stack
          </Button>
        </div>
      </div>

      {/* Main Content */}
      {viewMode === "study" ? (
        <div className="relative flex flex-1 flex-col items-center justify-center p-6">
          {!currentStudy ? (
            <div className="text-center">
              <p className="text-sm font-medium text-zinc-800">
                No cards in this category
              </p>
              <Button
                size="sm"
                variant="outline"
                className="mt-3"
                onClick={() => setViewMode("browse")}
              >
                Back to stacks
              </Button>
            </div>
          ) : (
            <div className="flex w-full max-w-xl flex-col items-center">
              {/* Quiet Deck Header & Progress */}
              <div className="mb-5 flex w-full items-center justify-between text-xs text-zinc-500">
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center gap-1 rounded-full bg-violet-100 px-2 py-0.5 text-[11px] font-medium text-violet-800">
                    <Tag className="h-2.5 w-2.5" />
                    {currentStudy.category}
                  </span>
                  <span className="font-medium text-zinc-700">
                    {currentStudy.deckTitle}
                  </span>
                </div>
                <span className="font-mono text-[11px]">
                  {Math.min(studyIndex + 1, studyQueue.length)} /{" "}
                  {studyQueue.length}
                </span>
              </div>

              {/* Centered 3D Physical Stacked Flashcard */}
              <div
                className="relative w-full"
                style={{ perspective: "1100px" }}
              >
                {studyQueue.length - studyIndex >= 3 && (
                  <div className="pointer-events-none absolute inset-x-5 -bottom-4 top-4 rounded-2xl border border-zinc-200/90 bg-white/70 shadow-2xs" />
                )}
                {studyQueue.length - studyIndex >= 2 && (
                  <div className="pointer-events-none absolute inset-x-2.5 -bottom-2 top-2 rounded-2xl border border-zinc-200 bg-white/85 shadow-xs" />
                )}

                <motion.button
                  key={`${currentStudy.card.id}-${flipped ? "b" : "f"}`}
                  type="button"
                  data-testid="study-flashcard-surface"
                  initial={{ opacity: 0.5, rotateX: flipped ? -10 : 10 }}
                  animate={{ opacity: 1, rotateX: 0 }}
                  transition={{ duration: 0.16 }}
                  onClick={() => setFlipped((v) => !v)}
                  className={cn(
                    "relative z-10 flex min-h-[270px] w-full flex-col justify-between rounded-2xl border p-7 text-left shadow-md transition-colors",
                    flipped
                      ? "border-emerald-200 bg-[#f2fbf5]"
                      : "border-zinc-200 bg-white hover:border-zinc-300"
                  )}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className={cn(
                        "rounded px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider",
                        flipped
                          ? "bg-emerald-600 text-white"
                          : "bg-zinc-900 text-white"
                      )}
                    >
                      {flipped ? "Back · Answer" : "Front · Prompt"}
                    </span>
                    {currentStudy.card.mastered && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10.5px] font-medium text-emerald-800">
                        <Check className="h-3 w-3" />
                        Mastered
                      </span>
                    )}
                  </div>

                  <p className="my-6 whitespace-pre-wrap text-base font-medium leading-relaxed text-zinc-900">
                    {flipped
                      ? currentStudy.card.back || "No answer written yet."
                      : currentStudy.card.front || "Empty prompt."}
                  </p>

                  <div className="flex items-center justify-between text-[11px] text-zinc-400">
                    <span>Click card or press Space to flip</span>
                    <span className="font-mono">
                      {currentStudy.card.reviews} review
                      {currentStudy.card.reviews === 1 ? "" : "s"}
                    </span>
                  </div>
                </motion.button>
              </div>

              {/* Recall Grading Strip */}
              <div className="mt-7 flex items-center gap-2.5">
                <Button
                  size="icon"
                  variant="outline"
                  className="h-9 w-9"
                  aria-label="Previous study card"
                  onClick={() => advanceStudy(-1)}
                >
                  <ChevronLeft className="h-4 w-4" />
                </Button>

                <Button
                  size="sm"
                  variant="outline"
                  className="h-9 px-4 text-xs"
                  onClick={() => setFlipped((v) => !v)}
                >
                  <RotateCw className="h-3.5 w-3.5" />
                  Flip
                </Button>

                <Button
                  size="sm"
                  variant="outline"
                  className="h-9 border-amber-200 bg-amber-50/70 px-4 text-xs text-amber-900 hover:bg-amber-100"
                  onClick={() => handleGradeStudy(false)}
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Again
                </Button>

                <Button
                  size="sm"
                  className="h-9 bg-emerald-600 px-4 text-xs text-white hover:bg-emerald-700"
                  onClick={() => handleGradeStudy(true)}
                >
                  <Check className="h-3.5 w-3.5" />
                  Mastered
                </Button>

                <Button
                  size="icon"
                  variant="outline"
                  className="h-9 w-9"
                  aria-label="Next study card"
                  onClick={() => advanceStudy(1)}
                >
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>

              {/* Whisper-quiet bottom hints */}
              <div className="mt-6 flex items-center gap-4 font-mono text-[11px] text-zinc-400">
                <span>space flip</span>
                <span>1 again</span>
                <span>2 mastered</span>
                <span>← → navigate</span>
                <span>esc stacks</span>
              </div>
            </div>
          )}
        </div>
      ) : (
        <ScrollArea className="flex-1">
          <div className="mx-auto max-w-5xl space-y-6 px-6 py-6 pb-14">
            {/* Compact Mastery Overview */}
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-zinc-200/80 bg-white px-5 py-3.5 shadow-2xs">
              <div>
                <h1 className="text-sm font-semibold text-zinc-950">
                  Flashcard Stacks
                </h1>
                <p className="mt-0.5 text-xs text-zinc-500">
                  Every 3D flashcard node created on your canvas is saved and
                  organized here by category.
                </p>
              </div>
              <div className="flex items-center gap-4">
                <div className="w-36">
                  <div className="mb-1 flex items-center justify-between font-mono text-[10.5px] text-zinc-500">
                    <span>Mastered</span>
                    <span>
                      {totalMastered}/{totalCards}
                    </span>
                  </div>
                  <ProgressBar
                    value={
                      totalCards > 0 ? (totalMastered / totalCards) * 100 : 0
                    }
                    barClassName="bg-emerald-600"
                  />
                </div>
                <span className="font-mono text-xs text-zinc-500">
                  {decks.length} stack{decks.length === 1 ? "" : "s"}
                </span>
              </div>
            </div>

            {filteredDecks.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-zinc-300 bg-white py-16 text-center">
                <Layers className="h-7 w-7 text-zinc-300" />
                <p className="mt-3 text-sm font-medium text-zinc-800">
                  No flashcard stacks yet
                </p>
                <p className="mt-1 max-w-xs text-xs text-zinc-500">
                  Press <kbd className="rounded bg-zinc-100 px-1 font-mono">D</kbd> on
                  the canvas or click New Stack to build a 3D layered recall
                  deck.
                </p>
                <Button
                  size="sm"
                  className="mt-4"
                  onClick={handleNewStack}
                >
                  <Plus className="h-3.5 w-3.5" />
                  Create flashcard stack
                </Button>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
                {filteredDecks.map((deck) => (
                  <DeckLibraryCard
                    key={deck.id}
                    deck={deck}
                    onStudy={() => startStudyForDeck(deck.id)}
                    onLocate={() => handleLocateOnCanvas(deck.id)}
                    onAddCard={() => {
                      addFlashcardToDeck(
                        deck.id,
                        "New recall question...",
                        "Answer or synthesis..."
                      );
                      toast.success(`Added card to "${deck.title}"`);
                    }}
                    onUpdateDeck={(patch) =>
                      updateFlashcardDeck(deck.id, patch)
                    }
                    onUpdateCard={(cardId, patch) =>
                      updateFlashcardCard(deck.id, cardId, patch)
                    }
                    onDeleteCard={(cardId) =>
                      deleteFlashcardCard(deck.id, cardId)
                    }
                    onDeleteDeck={() => {
                      deleteFlashcardDeck(deck.id);
                      toast.info(`Deleted "${deck.title}"`);
                    }}
                  />
                ))}
              </div>
            )}
          </div>
        </ScrollArea>
      )}
    </div>
  );
}

function DeckLibraryCard({
  deck,
  onStudy,
  onLocate,
  onAddCard,
  onUpdateDeck,
  onUpdateCard,
  onDeleteCard,
  onDeleteDeck,
}: {
  deck: FlashcardDeckNodeModel;
  onStudy: () => void;
  onLocate: () => void;
  onAddCard: () => void;
  onUpdateDeck: (
    patch: Partial<Pick<FlashcardDeckNodeModel, "title" | "category">>
  ) => void;
  onUpdateCard: (
    cardId: string,
    patch: Partial<Pick<FlashcardItem, "front" | "back" | "mastered">>
  ) => void;
  onDeleteCard: (cardId: string) => void;
  onDeleteDeck: () => void;
}) {
  const masteredCount = deck.cards.filter((c) => c.mastered).length;
  const pct =
    deck.cards.length > 0 ? (masteredCount / deck.cards.length) * 100 : 0;

  return (
    <div
      data-testid={`flashcard-library-deck-${deck.id}`}
      className="relative pb-3"
    >
      {/* Subtle 3D stacked layers beneath each library deck card */}
      {deck.cards.length >= 3 && (
        <div className="pointer-events-none absolute inset-x-4 bottom-0 top-3 rounded-xl border border-zinc-200/80 bg-white/60" />
      )}
      {deck.cards.length >= 2 && (
        <div className="pointer-events-none absolute inset-x-2 bottom-1.5 top-1.5 rounded-xl border border-zinc-200 bg-white/85" />
      )}

      <div className="relative z-10 flex flex-col overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-xs">
        {/* Header */}
        <div className="flex items-start justify-between gap-2 border-b border-zinc-100 px-4 py-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <Layers className="h-3.5 w-3.5 shrink-0 text-violet-600" />
              <input
                value={deck.title}
                onChange={(e) => onUpdateDeck({ title: e.target.value })}
                className="min-w-0 flex-1 truncate bg-transparent text-sm font-semibold text-zinc-900 focus:outline-none"
              />
            </div>
            <div className="mt-1.5 flex items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full bg-violet-50 px-2 py-0.5 text-[10.5px] font-medium text-violet-700">
                <Tag className="h-2.5 w-2.5" />
                <input
                  value={deck.category}
                  onChange={(e) =>
                    onUpdateDeck({ category: e.target.value || "General" })
                  }
                  style={{
                    width: `${Math.max(6, Math.min(18, (deck.category || "General").length + 1))}ch`,
                  }}
                  className="bg-transparent focus:outline-none"
                />
              </span>
              <span className="font-mono text-[10.5px] text-zinc-400">
                {deck.cards.length} card{deck.cards.length === 1 ? "" : "s"} ·{" "}
                {masteredCount} mastered
              </span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            <Button
              size="sm"
              variant="default"
              className="h-7 px-2.5 text-[11px]"
              onClick={onStudy}
            >
              <Play className="h-3 w-3" />
              Study
            </Button>
            <Button
              size="icon"
              variant="ghost"
              className="h-7 w-7"
              title="Locate stack on Canvas"
              onClick={onLocate}
            >
              <MapPin className="h-3.5 w-3.5 text-zinc-500" />
            </Button>
            <Button
              size="icon"
              variant="ghost"
              className="h-7 w-7 text-zinc-400 hover:bg-red-50 hover:text-red-600"
              title="Delete stack"
              onClick={onDeleteDeck}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>

        <ProgressBar
          value={pct}
          className="h-1 rounded-none bg-zinc-100"
          barClassName="bg-emerald-500"
        />

        {/* Layered Cards List */}
        <div className="max-h-[260px] divide-y divide-zinc-100 overflow-y-auto px-4 py-1">
          {deck.cards.map((card, idx) => (
            <div key={card.id} className="group py-2.5">
              <div className="flex items-start justify-between gap-2">
                <span className="mt-0.5 font-mono text-[10px] text-zinc-400">
                  {idx + 1}.
                </span>
                <div className="min-w-0 flex-1 space-y-1">
                  <input
                    value={card.front}
                    onChange={(e) =>
                      onUpdateCard(card.id, { front: e.target.value })
                    }
                    placeholder="Front prompt..."
                    className="w-full bg-transparent text-xs font-medium text-zinc-900 focus:outline-none"
                  />
                  <input
                    value={card.back}
                    onChange={(e) =>
                      onUpdateCard(card.id, { back: e.target.value })
                    }
                    placeholder="Back answer..."
                    className="w-full bg-transparent text-[11.5px] text-zinc-500 focus:outline-none"
                  />
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    title={card.mastered ? "Mastered" : "Mark mastered"}
                    onClick={() =>
                      onUpdateCard(card.id, { mastered: !card.mastered })
                    }
                    className={cn(
                      "rounded p-1 transition-colors",
                      card.mastered
                        ? "bg-emerald-100 text-emerald-700"
                        : "text-zinc-300 hover:bg-zinc-100 hover:text-zinc-700"
                    )}
                  >
                    <Check className="h-3 w-3" />
                  </button>
                  {deck.cards.length > 1 && (
                    <button
                      type="button"
                      title="Delete card"
                      onClick={() => onDeleteCard(card.id)}
                      className="rounded p-1 text-zinc-300 opacity-0 transition-opacity hover:bg-red-50 hover:text-red-600 group-hover:opacity-100"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-zinc-100 bg-zinc-50/70 px-4 py-2">
          <button
            type="button"
            onClick={onAddCard}
            className="inline-flex items-center gap-1 text-[11px] font-medium text-zinc-600 hover:text-zinc-950"
          >
            <Plus className="h-3 w-3" />
            Add layered card
          </button>
          <span className="font-mono text-[10px] text-zinc-400">
            Synced with Canvas
          </span>
        </div>
      </div>
    </div>
  );
}
