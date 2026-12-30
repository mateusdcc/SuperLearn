import type { PersistStorage, StorageValue } from "zustand/middleware";
import { CANVAS_BUTTONS, CANVAS_HINTS } from "@/lib/canvasToolbar";
import { DEFAULT_CHAT_SETTINGS } from "@/lib/chatSettings";
import { getPlatform, isTauriRuntime } from "@/kernel/platform";
import type { AppSettings, CardColor, HotkeyActionId } from "@/types/investigation";
import { DEFAULT_NOTE_MATH } from "@/types/noteMath";
import type { InvestigationStore } from "./types";

export const MAX_HISTORY = 60;

export const COLOR_CYCLE: CardColor[] = [
  "white",
  "sage",
  "lavender",
  "sky",
  "yellow",
  "rose",
];

export const DEFAULT_HOTKEYS: Record<HotkeyActionId, string> = {
  omnibar: "/",
  newNote: "n",
  newGoal: "t",
  newFlashcard: "d",
  groupCards: "g",
  extractQuote: "e",
  cycleColor: "c",
  toggleCollapse: "m",
  linkMode: "l",
  fitBoard: "f",
  zoomCard: "z",
  forceLayout: "a",
  toggleSubgoals: "s",
  toggleCursor: "v",
};

export const DEFAULT_APP_SETTINGS: AppSettings = {
  chat: DEFAULT_CHAT_SETTINGS,
  uiScale: 100,
  showBottomHints: true,
  canvasHints: CANVAS_HINTS.map(([id]) => id),
  canvasButtons: CANVAS_BUTTONS.map(([id]) => id),
  defaultNoteColor: "sage",
  openBrowserNoteByDefault: false,
  reduceMotion: false,

  noteMath: DEFAULT_NOTE_MATH,
  editorFontFamily: "sans",
  editorFontSize: 15,
  editorLineHeight: 1.72,
  showEditorToolbar: true,
  showNoteInfoByDefault: true,
  autosaveDebounceMs: 320,

  defaultCursorMode: "pan",
  canvasGridVariant: "dots",
  canvasGridGap: 24,
  panScrollSpeed: 1.85,
  shortestSideArrows: true,
  autoStackSpawnedLinks: true,
  forceRepulsion: 260_000,
  forceSpringGap: 95,

  aiOrganizePrepend: "",
  aiOrganizeDefaultMode: "balanced",
  aiOrganizeAllowArchiveByDefault: true,

  wikipediaLanguages: ["en"],
  defaultSearchTab: "wikipedia",
  searchEnabledProviders: {
    wikipedia: true,
    openalex: true,
    semanticScholar: true,
    books: true,
    arxiv: true,
    literature: true,
    web: true,
  },
  searxngUrl: "",
  useJinaReaderFallback: true,
  searchMaxResults: 8,
  searchDebounceMs: 280,
  sentenceSearchSources: {
    wikipedia: true,
    hackerNews: true,
    reddit: true,
  },
  sentenceMaxResults: 24,
  searchAutoLinkToSelected: true,
  searchKeepOpenAfterAdd: false,

  hotkeys: { ...DEFAULT_HOTKEYS },
  commandHotkeys: {},
  contextMenuOverrides: {},
};

export type WorkspaceBackup = Pick<
  InvestigationStore,
  | "cases"
  | "activeCaseId"
  | "sessions"
  | "totalXp"
  | "defendedCaseIds"
  | "cliSettings"
  | "appSettings"
  | "leftSidebarWidth"
  | "rightPanelWidth"
>;

const pendingStorageWrites = new Map<string, StorageValue<WorkspaceBackup>>();
const lastSavedValues = new Map<string, StorageValue<WorkspaceBackup>>();
let storageFlushTimer: ReturnType<typeof setTimeout> | undefined;

export function flushPendingStorageWrites() {
  clearTimeout(storageFlushTimer);
  storageFlushTimer = undefined;
  if (typeof window === "undefined") return;
  for (const [name, value] of pendingStorageWrites) {
    try {
      window.localStorage.setItem(name, JSON.stringify(value));
      lastSavedValues.set(name, value);
    } catch {
      // Storage may be unavailable or exceed its quota.
    }
  }
  pendingStorageWrites.clear();
}

if (typeof window !== "undefined") {
  window.addEventListener("beforeunload", flushPendingStorageWrites);
  window.addEventListener("pagehide", flushPendingStorageWrites);
}

export const debouncedStateStorage: PersistStorage<WorkspaceBackup> = {
  getItem: (name) => {
    const pending = pendingStorageWrites.get(name);
    if (pending) return pending;
    if (typeof window === "undefined") return null;
    try {
      const value = window.localStorage.getItem(name);
      return value ? JSON.parse(value) : null;
    } catch {
      return null;
    }
  },
  setItem: (name, value) => {
    const previous = pendingStorageWrites.get(name) ?? lastSavedValues.get(name);
    if (
      previous?.version === value.version &&
      previous &&
      (Object.keys(value.state) as (keyof WorkspaceBackup)[]).every(
        (key) => value.state[key] === previous.state[key]
      )
    ) {
      return;
    }

    pendingStorageWrites.set(name, value);
    clearTimeout(storageFlushTimer);
    storageFlushTimer = setTimeout(flushPendingStorageWrites, 420);
  },
  removeItem: (name) => {
    pendingStorageWrites.delete(name);
    lastSavedValues.delete(name);
    if (typeof window === "undefined") return;
    try {
      window.localStorage.removeItem(name);
    } catch {
      // Storage may be unavailable.
    }
  },
};

let diskPersistTimer: ReturnType<typeof setTimeout> | null = null;

export function scheduleVaultSync(
  vaultPathFn: () => string | null,
  payloadFn: () => { workspace: string; config: string }
) {
  if (diskPersistTimer) clearTimeout(diskPersistTimer);
  diskPersistTimer = setTimeout(() => {
    const vp = vaultPathFn();
    if (!vp) return;
    if (!isTauriRuntime() && typeof window === "undefined") return;
    const { workspace, config } = payloadFn();
    void getPlatform().vault.syncVaultToDisk(vp, workspace, config);
  }, 600);
}
