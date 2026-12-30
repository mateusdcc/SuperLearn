import { MAX_HISTORY } from "../persistence";
import { captureSnapshot } from "../sessionHelpers";
import type { HistorySlice, StoreSliceCreator } from "../types";

export const createHistorySlice: StoreSliceCreator<HistorySlice> = (
  set,
  get,
  { pushCheckpointInternal, triggerVaultSync, updateActiveSession }
) => {
  return {
  historyPast: [],
  historyFuture: [],

  pushUndoCheckpoint: (label) => pushCheckpointInternal(label),

  undo: () => {
    const state = get();
    if (state.historyPast.length === 0) return null;
    const prevSnap = state.historyPast[state.historyPast.length - 1];
    const currentSession = state.getActiveSession();
    const redoSnap = captureSnapshot(currentSession, prevSnap.label);

    set({
      historyPast: state.historyPast.slice(0, -1),
      historyFuture: [redoSnap, ...state.historyFuture.slice(0, MAX_HISTORY - 1)],
    });

    updateActiveSession((session) => ({
      ...session,
      sources: prevSnap.sources,
      notes: prevSnap.notes,
      goals: prevSnap.goals,
      graphs: prevSnap.graphs || [],
      functions: prevSnap.functions || [],
      flashcards: prevSnap.flashcards,
      images: prevSnap.images,
      pdfs: prevSnap.pdfs || [],
      symlinks: prevSnap.symlinks || [],
      archives: prevSnap.archives,
      edges: prevSnap.edges,
      groups: prevSnap.groups,
      cardLayouts: prevSnap.cardLayouts,
      subgoals: prevSnap.subgoals,
    }));
    // Prune stale selections that no longer exist after undo
    const sel = get().selectedItem;
    const staleNote =
      sel?.type === "note" && !prevSnap.notes.some((n) => n.id === sel.id);
    const staleSource =
      sel?.type === "source" &&
      !prevSnap.sources.some((s) => s.id === sel.id);
    const staleArchive =
      sel?.type === "archive" &&
      !prevSnap.archives.some((a) => a.id === sel.id);
    const staleGraph = sel?.type === "graph" && !(prevSnap.graphs || []).some(g => g.id === sel.id);
    const curArch = get().activeArchiveId;
    const staleActiveArch =
      curArch && !prevSnap.archives.some((a) => a.id === curArch);
    if (
      staleNote ||
      staleSource ||
      staleArchive ||
      staleGraph ||
      staleActiveArch ||
      get().connectFromCardId
    ) {
      set({
        selectedItem:
          staleNote || staleSource || staleArchive || staleGraph ? null : sel,
        activeArchiveId: staleActiveArch ? null : curArch,
        connectFromCardId: null,
      });
    }
    return prevSnap.label;
  },

  redo: () => {
    const state = get();
    if (state.historyFuture.length === 0) return null;
    const nextSnap = state.historyFuture[0];
    const currentSession = state.getActiveSession();
    const undoSnap = captureSnapshot(currentSession, nextSnap.label);

    set({
      historyPast: [...state.historyPast.slice(-(MAX_HISTORY - 1)), undoSnap],
      historyFuture: state.historyFuture.slice(1),
    });

    updateActiveSession((session) => ({
      ...session,
      sources: nextSnap.sources,
      notes: nextSnap.notes,
      goals: nextSnap.goals,
      graphs: nextSnap.graphs || [],
      functions: nextSnap.functions || [],
      flashcards: nextSnap.flashcards,
      images: nextSnap.images,
      pdfs: nextSnap.pdfs || [],
      symlinks: nextSnap.symlinks || [],
      archives: nextSnap.archives,
      edges: nextSnap.edges,
      groups: nextSnap.groups,
      cardLayouts: nextSnap.cardLayouts,
      subgoals: nextSnap.subgoals,
    }));
    const sel = get().selectedItem;
    const staleNote =
      sel?.type === "note" && !nextSnap.notes.some((n) => n.id === sel.id);
    const staleSource =
      sel?.type === "source" &&
      !nextSnap.sources.some((s) => s.id === sel.id);
    const staleArchive =
      sel?.type === "archive" &&
      !nextSnap.archives.some((a) => a.id === sel.id);
    const staleGraph = sel?.type === "graph" && !(nextSnap.graphs || []).some(g => g.id === sel.id);
    const curArch = get().activeArchiveId;
    const staleActiveArch =
      curArch && !nextSnap.archives.some((a) => a.id === curArch);
    if (
      staleNote ||
      staleSource ||
      staleArchive ||
      staleGraph ||
      staleActiveArch ||
      get().connectFromCardId
    ) {
      set({
        selectedItem:
          staleNote || staleSource || staleArchive || staleGraph ? null : sel,
        activeArchiveId: staleActiveArch ? null : curArch,
        connectFromCardId: null,
      });
    }
    return nextSnap.label;
  },

  clearHistory: () => set({ historyPast: [], historyFuture: [] }),
  };
};
