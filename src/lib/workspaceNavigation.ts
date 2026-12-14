import { useInvestigationStore } from "@/store/useInvestigationStore";
import type { WorkspaceMode } from "@/types/investigation";

type Destination = {
  caseId?: string;
  archiveId?: string | null;
  mode?: WorkspaceMode;
};

const modeNames: Record<WorkspaceMode, string> = {
  canvas: "Canvas",
  flashcards: "Flashcards",
};

let pending: { label: string } | null = null;
let frame = 0;
const listeners = new Set<() => void>();

export function readWorkspaceNavigation() {
  return pending;
}

export function subscribeWorkspaceNavigation(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function announce(request: typeof pending) {
  pending = request;
  listeners.forEach((listener) => listener());
}

export function queueWorkspaceNavigation(label: string, open: () => void) {
  cancelAnimationFrame(frame);
  const request = { label };
  announce(request);

  // Paint the lightweight loading layer before changing the external store.
  frame = requestAnimationFrame(() => {
    frame = requestAnimationFrame(() => {
      if (pending !== request) return;
      try {
        open();
      } finally {
        if (pending === request) announce(null);
      }
    });
  });
}

export function navigateWorkspace(destination: Destination, onArrival?: () => void) {
  const current = useInvestigationStore.getState();
  const caseId = destination.caseId ?? current.activeCaseId;
  const changingCase = caseId !== current.activeCaseId;
  const archiveId = destination.archiveId === undefined
    ? (changingCase ? null : current.activeArchiveId)
    : destination.archiveId;
  const mode = destination.mode;
  const changingScope = changingCase || archiveId !== current.activeArchiveId;
  const changingMode = mode !== undefined && mode !== current.getActiveSession().workspaceMode;
  const changingLocation = changingScope || changingMode;

  if (!changingLocation) {
    if (pending) {
      cancelAnimationFrame(frame);
      announce(null);
    }
    onArrival?.();
    return;
  }

  // Instant mode switch within the same canvas — tabs stay cached and never unload!
  if (!changingScope && changingMode && mode) {
    if (pending) {
      cancelAnimationFrame(frame);
      announce(null);
    }
    current.setWorkspaceMode(mode);
    onArrival?.();
    return;
  }

  const folder = current.cases.find((item) => item.id === caseId);
  const archive = archiveId
    ? current.sessions[caseId]?.archives.find((item) => item.id === archiveId)
    : undefined;
  const title = changingCase || archiveId !== current.activeArchiveId
    ? archive?.title ?? folder?.title ?? "Canvas"
    : modeNames[mode ?? "canvas"];

  queueWorkspaceNavigation(`Opening ${title}…`, () => {
    const store = useInvestigationStore.getState();
    if (caseId !== store.activeCaseId) {
      if (!store.cases.some((item) => item.id === caseId)) return;
      store.selectCase(caseId);
    }
    const location = useInvestigationStore.getState();
    if (archiveId !== location.activeArchiveId) {
      if (archiveId) location.enterArchive(archiveId);
      else location.exitToArchive(null);
    }
    if (mode) location.setWorkspaceMode(mode);
    onArrival?.();
  });
}
