import { useSyncExternalStore } from "react";

type LibraryMode = "highlights" | "backlinks";
interface LibraryState { mode: LibraryMode; cardId?: string; anchorId?: string }
let state: LibraryState | null = null;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

export function openPassageLibrary(mode: LibraryMode, cardId?: string, anchorId?: string) {
  state = { mode, cardId, anchorId };
  listeners.forEach(listener => listener());
}
export function closePassageLibrary() {
  state = null;
  listeners.forEach(listener => listener());
}
export function usePassageLibrary() {
  return useSyncExternalStore(subscribe, () => state);
}

let viewActions: { save: () => boolean; remove: () => boolean } | undefined;
export function registerHighlightViewActions(save: () => boolean, remove: () => boolean) {
  const actions = { save, remove };
  viewActions = actions;
  return () => { if (viewActions === actions) viewActions = undefined; };
}
export function runHighlightViewAction(action: "save" | "remove") {
  return viewActions?.[action]() ?? false;
}
