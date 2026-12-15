import { uid } from "@/lib/utils";
import type {
  FlashcardDeckNodeModel,
  FlashcardItem,
} from "@/types/investigation";
import type { FlashcardsSlice, StoreSliceCreator } from "@/kernel/store/types";

export const createFlashcardsSlice: StoreSliceCreator<FlashcardsSlice> = (
  set,
  get,
  { pushCheckpointInternal, triggerVaultSync, updateActiveSession }
) => {
  return {
  createFlashcardDeck: (title, category, pos, initialCards) => {
    pushCheckpointInternal("new flashcard stack");
    const session = get().getActiveSession();
    const existing = session.flashcards || [];
    const now = new Date().toISOString();
    const cards: FlashcardItem[] =
      initialCards && initialCards.length > 0
        ? initialCards.map((c) => ({
            id: uid("card"),
            front: c.front,
            back: c.back,
            mastered: false,
            reviews: 0,
            createdAt: now,
          }))
        : [
            {
              id: uid("card"),
              front: "Key concept or question...",
              back: "Answer, derivation, or synthesis...",
              mastered: false,
              reviews: 0,
              createdAt: now,
            },
            {
              id: uid("card"),
              front: "Second layered prompt in this stack...",
              back: "Second card answer...",
              mastered: false,
              reviews: 0,
              createdAt: now,
            },
          ];
    const deck: FlashcardDeckNodeModel = {
      id: uid("fc"),
      title: title || `Flashcard Stack ${existing.length + 1}`,
      category: category || "General",
      activeIndex: 0,
      cards,
    };
    const x = pos?.x ?? 440 + existing.length * 56;
    const y = pos?.y ?? 604 + existing.length * 40;

    updateActiveSession((cur) => {
      const activeArchId = get().activeArchiveId;
      return {
        ...cur,
        flashcards: [...(cur.flashcards || []), deck],
        archives: activeArchId
          ? (cur.archives || []).map((a) =>
              a.id === activeArchId && !a.memberIds.includes(deck.id)
                ? { ...a, memberIds: [...a.memberIds, deck.id] }
                : a
            )
          : cur.archives || [],
        cardLayouts: {
          ...cur.cardLayouts,
          [deck.id]: {
            x,
            y,
            width: 320,
            height: 256,
            color: "lavender",
          },
        },
      };
    });
    set({ selectedCanvasIds: [deck.id] });
    return deck;
  },

  updateFlashcardDeck: (deckId, patch) =>
    updateActiveSession((cur) => ({
      ...cur,
      flashcards: (cur.flashcards || []).map((d) =>
        d.id === deckId ? { ...d, ...patch } : d
      ),
    })),

  addFlashcardToDeck: (deckId, front, back) => {
    const session = get().getActiveSession();
    const deck = (session.flashcards || []).find((d) => d.id === deckId);
    if (!deck) return null;
    pushCheckpointInternal("add flashcard to stack");
    const card: FlashcardItem = {
      id: uid("card"),
      front: front ?? "",
      back: back ?? "",
      mastered: false,
      reviews: 0,
      createdAt: new Date().toISOString(),
    };
    updateActiveSession((cur) => ({
      ...cur,
      flashcards: (cur.flashcards || []).map((d) =>
        d.id === deckId
          ? {
              ...d,
              cards: [...d.cards, card],
              activeIndex: d.cards.length,
            }
          : d
      ),
    }));
    return card;
  },

  updateFlashcardCard: (deckId, cardId, patch) =>
    updateActiveSession((cur) => ({
      ...cur,
      flashcards: (cur.flashcards || []).map((d) =>
        d.id === deckId
          ? {
              ...d,
              cards: d.cards.map((c) =>
                c.id === cardId ? { ...c, ...patch } : c
              ),
            }
          : d
      ),
    })),

  deleteFlashcardCard: (deckId, cardId) => {
    pushCheckpointInternal("remove flashcard from stack");
    updateActiveSession((cur) => ({
      ...cur,
      flashcards: (cur.flashcards || []).map((d) => {
        if (d.id !== deckId) return d;
        if (d.cards.length <= 1) return d;
        const nextCards = d.cards.filter((c) => c.id !== cardId);
        return {
          ...d,
          cards: nextCards,
          activeIndex: Math.min(d.activeIndex, nextCards.length - 1),
        };
      }),
    }));
  },

  deleteFlashcardDeck: (deckId) => {
    pushCheckpointInternal("delete flashcard stack");
    updateActiveSession((cur) => {
      const nextLayouts = { ...cur.cardLayouts };
      delete nextLayouts[deckId];
      return {
        ...cur,
        flashcards: (cur.flashcards || []).filter((d) => d.id !== deckId),
        cardLayouts: nextLayouts,
        edges: cur.edges.filter(
          (e) => e.source !== deckId && e.target !== deckId
        ),
      };
    });
    const cur = get();
    set({
      selectedCanvasIds: cur.selectedCanvasIds.filter((id) => id !== deckId),
      connectFromCardId:
        cur.connectFromCardId === deckId ? null : cur.connectFromCardId,
    });
  },

  cycleFlashcardDeck: (deckId, delta) =>
    updateActiveSession((cur) => ({
      ...cur,
      flashcards: (cur.flashcards || []).map((d) => {
        if (d.id !== deckId || d.cards.length === 0) return d;
        const len = d.cards.length;
        const nextIdx = ((d.activeIndex + delta) % len + len) % len;
        return { ...d, activeIndex: nextIdx };
      }),
    })),

  reviewFlashcardCard: (deckId, cardId, mastered) =>
    updateActiveSession((cur) => ({
      ...cur,
      flashcards: (cur.flashcards || []).map((d) =>
        d.id === deckId
          ? {
              ...d,
              cards: d.cards.map((c) =>
                c.id === cardId
                  ? {
                      ...c,
                      mastered,
                      reviews: c.reviews + 1,
                      lastReviewedAt: new Date().toISOString(),
                    }
                  : c
              ),
            }
          : d
      ),
    })),
  };
};
