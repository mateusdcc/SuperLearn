import { locatePdfText } from "./pdfTextLocation";
import { getCardOwnerArchiveId } from "@/lib/archiveUtils";
import { kernel, emitBridgedCanvasEvent } from "@/kernel";
import { setActivePassage } from "./clipboard";
import { useEffect, useSyncExternalStore, type RefObject } from "react";
import { toast } from "sonner";
import { useInvestigationStore } from "@/store/useInvestigationStore";
import { navigateWorkspace } from "@/lib/workspaceNavigation";
import { findPassageOwner, resolvePassageText } from "./passageModel";
import type { PassageReference } from "@/types/passages";

let arrival: { ref: PassageReference; serial: number } | null = null;
let serial = 0;
const listeners = new Set<() => void>();

export function openPassage(ref: PassageReference) {
  const state = useInvestigationStore.getState();
  const owner = findPassageOwner(ref, state.cases, state.sessions);
  if (!owner) {
    toast.warning("The referenced card is no longer in this vault.");
    return;
  }
  if (ref.type !== "page" && resolvePassageText(ref, state.cases, state.sessions) === undefined) {
    toast.warning("The passage has been removed. Opening its source.");
  }
  const archives = state.sessions[owner.caseId]?.archives || [];
  const stackChain: { stackId: string; memberId: string }[] = [];
  let archiveId = owner.archiveId;
  let focusId = ref.cardId;
  while (ref.kind !== "archive" && archiveId && !stackChain.some(entry => entry.stackId === archiveId)) {
    const stack = archives.find(a => a.id === archiveId && a.stack);
    if (!stack) break;
    stackChain.push({ stackId: stack.id, memberId: focusId });
    focusId = stack.id;
    archiveId = getCardOwnerArchiveId(stack.id, archives);
  }
  navigateWorkspace({ caseId: owner.caseId, archiveId, mode: "canvas" }, () => {
    const store = useInvestigationStore.getState();
    if (ref.kind === "pdf") {
      const pdf = store.getActiveSession().pdfs.find(p => p.id === ref.cardId);
      if (pdf && ref.page) store.updatePdfNode(pdf.id, {
        currentPage: ref.page, showFullDocument: pdf.pageRange && (ref.page < pdf.pageRange.start || ref.page > pdf.pageRange.end) ? true : pdf.showFullDocument,
        ...(pdf.viewSettings ? { viewSettings: { ...pdf.viewSettings, showHighlights: true } } : {}),
      });
    }
    if (ref.kind === "source" && ref.resultId) {
      const source = store.getActiveSession().sources.find(s => s.id === ref.cardId);
      const index = source?.chat?.results?.findIndex(r => r.id === ref.resultId) ?? -1;
      if (index >= 0) store.cycleChatResult(ref.cardId, index, true);
    }
    if (ref.kind === "source") {
      const source = store.getActiveSession().sources.find(s => s.id === ref.cardId);
      const highlight = source?.highlights?.find(h => h.id === ref.anchorId);
      if (source && highlight) {
        if (source.sectionView && Boolean(source.sectionView.showFull) !== Boolean(highlight.fullArticle)) store.toggleSourceSection(source.id, false);
        const index = source.stackEntries?.findIndex(entry => entry.id === highlight.stackEntryId) ?? -1;
        if (index >= 0) store.cycleStackedWebNote(source.id, index, true);
      }
    }
    stackChain.forEach(entry => store.setStackMember(entry.stackId, entry.memberId));
    setActivePassage(ref);
    if (ref.kind !== "archive") {
      store.setSelectedCanvasIds([focusId]);
      emitBridgedCanvasEvent(kernel.events, "canvas:focus-card", { cardId: focusId });
    }
    store.setSelectedItem({ type: ref.kind, id: ref.cardId });
    store.setRightPanelOpen(true);
    arrival = { ref, serial: ++serial };
    listeners.forEach(listener => listener());
  });
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function usePassageArrival() {
  return useSyncExternalStore(subscribe, () => arrival);
}

export function usePassageLocator(ownerId: string | undefined, root: RefObject<HTMLElement>) {
  const request = usePassageArrival();
  useEffect(() => {
    const element = root.current;
    if (!element || !request || ownerId !== request.ref.cardId) return;
    const ref = request.ref;
    if (ref.kind === "note" || ref.kind === "archive") return;
    const id = CSS.escape(ref.anchorId);
    let marked: HTMLElement | null = null;
    let textMarkers: HTMLElement[] = [];
    const locate = () => {
      const selector = ref.kind === "pdf" ? `[data-pdf-highlight="${id}"]` : `[data-sl-hl="${id}"]`;
      const fallback = ref.kind === "pdf" && ref.type === "page" ? element.querySelector<HTMLElement>(`[data-pdf-page="${ref.page}"]`) : null;
      if (fallback && ref.offset !== undefined && ref.length) {
        if (textMarkers.some(marker => marker.isConnected)) return;
        textMarkers = locatePdfText(fallback, ref);
        if (textMarkers.length) {
          marked?.removeAttribute("data-passage-located");
          marked = null;
          textMarkers[0].scrollIntoView({ block: "center", inline: "nearest" });
          return;
        }
      }
      const match = element.querySelector<HTMLElement>(selector) || fallback;
      if (!match || match === marked) return;
      marked?.removeAttribute("data-passage-located");
      marked = match;
      match.setAttribute("data-passage-located", "true");
      match.scrollIntoView({ block: "center", inline: "nearest" });
    };
    const observer = new MutationObserver(locate);
    observer.observe(element, { childList: true, subtree: true });
    const timeout = window.setTimeout(() => observer.disconnect(), 10000);
    const frame = requestAnimationFrame(locate);
    return () => {
      observer.disconnect();
      clearTimeout(timeout);
      cancelAnimationFrame(frame);
      marked?.removeAttribute("data-passage-located");
      textMarkers.forEach(marker => marker.remove());
    };
  }, [request, ownerId, root]);
}
