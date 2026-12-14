import { create } from "zustand";
import { persist, type PersistStorage, type StorageValue } from "zustand/middleware";
import { BUILTIN_CASES } from "@/data/cases";
import {
  AiCanvasOrganizePlan,
  AiOrganizeApplyResult,
  AppSettings,
  ArchiveNodeModel,
  ArchiveOutputPort,
  CanvasCardLayout,
  CanvasCursorMode,
  CanvasGroup,
  CanvasImageModel,
  CardColor,
  CaseDefinition,
  CaseSessionState,
  CliProviderInfo,
  CliSettings,
  ClippedArticle,
  EvidenceEdge,
  EvidenceEdgeKind,
  EvidenceSource,
  FieldNote,
  FlashcardDeckNodeModel,
  FlashcardItem,
  FolderMetadata,
  FolderProperty,
  GoalChecklistItem,
  GoalNodeModel,
  HighlightColor,
  HotkeyActionId,
  OmnibarSearchTab,
  PdfHighlight,
  PdfNodeModel,
  ResearchSubgoal,
  SentenceMatchItem,
  SourceHighlight,
  StackedWebEntry,
  SymlinkNodeModel,
  SymlinkTargetKind,
  VaultRegistryEntry,
  WorkspaceMode,
} from "@/types/investigation";
import { escapeHtml, stripHtml, uid } from "@/lib/utils";
import { computeForceLayout } from "@/lib/forceLayout";
import { computeShortestHandles } from "@/lib/shortestHandles";
import { getVisibleCardIdSet, resolveArchiveOutputs } from "@/lib/archiveUtils";
import { CANVAS_BUTTONS, CANVAS_HINTS } from "@/lib/canvasToolbar";
import {
  createVault as bridgeCreateVault,
  isTauriRuntime,
  listVaults as bridgeListVaults,
  openVault as bridgeOpenVault,
  removeVaultFromList as bridgeRemoveVault,
  syncVaultToDisk,
  type VaultLoadResult,
} from "@/services/tauriBridge";

export interface SelectedInspectorItem {
  type: "note" | "source" | "archive" | "folder" | "image" | "pdf";
  id: string;
}

interface HistorySnapshot {
  label: string;
  sources: EvidenceSource[];
  notes: FieldNote[];
  goals: GoalNodeModel[];
  flashcards: FlashcardDeckNodeModel[];
  images: CanvasImageModel[];
  pdfs: PdfNodeModel[];
  symlinks: SymlinkNodeModel[];
  archives: ArchiveNodeModel[];
  edges: EvidenceEdge[];
  groups: CanvasGroup[];
  cardLayouts: Record<string, CanvasCardLayout>;
  subgoals: CaseSessionState["subgoals"];
}

const MAX_HISTORY = 60;
const COLOR_CYCLE: CardColor[] = [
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
  uiScale: 100,
  showBottomHints: true,
  canvasHints: CANVAS_HINTS.map(([id]) => id),
  canvasButtons: CANVAS_BUTTONS.map(([id]) => id),
  defaultNoteColor: "sage",
  openBrowserNoteByDefault: false,
  reduceMotion: false,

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
    arxiv: true,
    web: true,
  },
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
};

type WorkspaceBackup = Pick<
  InvestigationStore,
  "cases" | "activeCaseId" | "sessions" | "totalXp" | "defendedCaseIds" |
  "cliSettings" | "appSettings" | "leftSidebarWidth" | "rightPanelWidth"
>;

const pendingStorageWrites = new Map<string, StorageValue<WorkspaceBackup>>();
const lastSavedValues = new Map<string, StorageValue<WorkspaceBackup>>();
let storageFlushTimer: ReturnType<typeof setTimeout> | undefined;

function flushPendingStorageWrites() {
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

const debouncedStateStorage: PersistStorage<WorkspaceBackup> = {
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
    if (previous?.version === value.version && previous &&
        (Object.keys(value.state) as (keyof WorkspaceBackup)[]).every(
          (key) => value.state[key] === previous.state[key]
        )) return;

    // Keep the immutable snapshot until flush so transient UI updates never serialize the vault.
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

// Debounced physical vault disk writer (syncs .superlearn/ + physical .md / _canvas.superlearn.json files)
let diskPersistTimer: ReturnType<typeof setTimeout> | null = null;
function scheduleVaultSync(
  vaultPathFn: () => string | null,
  payloadFn: () => { workspace: string; config: string }
) {
  if (diskPersistTimer) clearTimeout(diskPersistTimer);
  diskPersistTimer = setTimeout(() => {
    const vp = vaultPathFn();
    if (!vp) return;
    if (!isTauriRuntime() && typeof window === "undefined") return;
    const { workspace, config } = payloadFn();
    void syncVaultToDisk(vp, workspace, config);
  }, 600);
}

/**
 * O(1) structural-sharing snapshot! Because every store reducer updates arrays
 * and layout records immutably (never mutating in place), we keep direct
 * references instead of JSON.parse(JSON.stringify(...)) cloning hundreds of KB
 * of Wikipedia markdown on every click or collapse toggle.
 */
function captureSnapshot(
  session: CaseSessionState,
  label: string
): HistorySnapshot {
  return {
    label,
    sources: session.sources,
    notes: session.notes,
    goals: session.goals || [],
    flashcards: session.flashcards || [],
    images: session.images || [],
    pdfs: session.pdfs || [],
    symlinks: session.symlinks || [],
    archives: session.archives || [],
    edges: session.edges,
    groups: session.groups || [],
    cardLayouts: session.cardLayouts || {},
    subgoals: session.subgoals,
  };
}

function buildDefaultLayouts(
  caseDef: CaseDefinition
): Record<string, CanvasCardLayout> {
  if (
    caseDef.starterLayouts &&
    Object.keys(caseDef.starterLayouts).length > 0
  ) {
    return JSON.parse(JSON.stringify(caseDef.starterLayouts));
  }
  const layouts: Record<string, CanvasCardLayout> = {};
  caseDef.starterSources.forEach((s, idx) => {
    layouts[s.id] = {
      x: 60 + idx * 460,
      y: 60,
      width: 420,
      height: 390,
      color: "white",
    };
  });
  caseDef.starterNotes.forEach((n, idx) => {
    layouts[n.id] = {
      x: 60 + idx * 340,
      y: 490,
      width: 310,
      height: 300,
      color: "sage",
    };
  });
  (caseDef.starterGoals || []).forEach((g, idx) => {
    layouts[g.id] = {
      x: 60 + idx * 380,
      y: 830,
      width: 350,
      height: 245,
      color: "yellow",
    };
  });
  (caseDef.starterFlashcards || []).forEach((fc, idx) => {
    layouts[fc.id] = {
      x: 450 + idx * 360,
      y: 830,
      width: 320,
      height: 256,
      color: "lavender",
    };
  });
  return layouts;
}

function createDefaultFolderMetadata(caseDef?: CaseDefinition): FolderMetadata {
  const tags: string[] = [];
  if (caseDef?.discipline) {
    const cleanTag = caseDef.discipline
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    if (cleanTag) tags.push(cleanTag);
  }
  return {
    description: caseDef?.thesisQuestion || "",
    tags,
    properties: caseDef?.discipline
      ? [{ id: "prop-domain", key: "domain", value: caseDef.discipline }]
      : [],
  };
}

function createInitialSession(caseDef: CaseDefinition): CaseSessionState {
  const cardLayouts = buildDefaultLayouts(caseDef);
  return {
    caseId: caseDef.id,
    workspaceMode: "canvas",
    subgoals: caseDef.subgoals.map((sg) => ({ ...sg })),
    folderMetadata: createDefaultFolderMetadata(caseDef),
    sources: caseDef.starterSources.map((s) => ({ ...s })),
    notes: caseDef.starterNotes.map((n) => ({
      ...n,
      color: n.color || cardLayouts[n.id]?.color || "sage",
    })),
    goals: JSON.parse(JSON.stringify(caseDef.starterGoals || [])),
    flashcards: JSON.parse(JSON.stringify(caseDef.starterFlashcards || [])),
    images: JSON.parse(JSON.stringify(caseDef.starterImages || [])),
    pdfs: JSON.parse(JSON.stringify(caseDef.starterPdfs || [])),
    symlinks: JSON.parse(JSON.stringify(caseDef.starterSymlinks || [])),
    archives: [],
    edges: caseDef.starterEdges.map((e) => ({ ...e })),
    groups: JSON.parse(JSON.stringify(caseDef.starterGroups || [])),
    cardLayouts,
    lastUpdated: new Date().toISOString(),
  };
}

/**
 * Guarantees every hydrated or legacy persisted session has stable arrays & metadata
 * (prevents Zustand selector reference churn / Maximum update depth exceeded crashes).
 */
function normalizeSession(
  raw: Partial<CaseSessionState> | undefined,
  caseDef: CaseDefinition
): CaseSessionState {
  const base = createInitialSession(caseDef);
  if (!raw || typeof raw !== "object") return base;
  const rawMeta = raw.folderMetadata;
  const folderMetadata: FolderMetadata = rawMeta
    ? {
        description:
          typeof rawMeta.description === "string"
            ? rawMeta.description
            : base.folderMetadata?.description || "",
        tags: Array.isArray(rawMeta.tags) ? rawMeta.tags : [],
        properties: Array.isArray(rawMeta.properties) ? rawMeta.properties : [],
      }
    : base.folderMetadata || createDefaultFolderMetadata(caseDef);

  const cardLayouts =
    raw.cardLayouts && typeof raw.cardLayouts === "object"
      ? raw.cardLayouts
      : base.cardLayouts;
  const rawNotes = Array.isArray(raw.notes) ? raw.notes : base.notes;
  const notes = rawNotes.map((n) => ({
    ...n,
    color: n.color || cardLayouts[n.id]?.color || "sage",
  }));

  return {
    ...base,
    ...raw,
    caseId: typeof raw.caseId === "string" ? raw.caseId : caseDef.id,
    workspaceMode:
      raw.workspaceMode === "canvas" || raw.workspaceMode === "flashcards"
        ? raw.workspaceMode
        : "canvas",
    subgoals: Array.isArray(raw.subgoals) ? raw.subgoals : base.subgoals,
    folderMetadata,
    sources: Array.isArray(raw.sources) ? raw.sources : base.sources,
    notes,
    goals: Array.isArray(raw.goals) ? raw.goals : base.goals,
    flashcards: Array.isArray(raw.flashcards) ? raw.flashcards : base.flashcards,
    images: Array.isArray(raw.images) ? raw.images : base.images,
    pdfs: Array.isArray(raw.pdfs) ? raw.pdfs : base.pdfs,
    symlinks: Array.isArray(raw.symlinks) ? raw.symlinks : base.symlinks,
    archives: Array.isArray(raw.archives) ? raw.archives : [],
    edges: Array.isArray(raw.edges) ? raw.edges : base.edges,
    groups: Array.isArray(raw.groups) ? raw.groups : base.groups,
    cardLayouts,
  };
}

const fallbackSessionCache = new WeakMap<CaseDefinition, CaseSessionState>();

function getAbsolutePos(
  cardId: string,
  layouts: Record<string, CanvasCardLayout>,
  groups: CanvasGroup[]
): { x: number; y: number; width: number; height: number } {
  const layout = layouts[cardId] || {
    x: 120,
    y: 120,
    width: 380,
    height: 340,
    color: "white" as CardColor,
  };
  if (layout.groupId) {
    const grp = groups.find((g) => g.id === layout.groupId);
    if (grp) {
      return {
        x: grp.x + layout.x,
        y: grp.y + layout.y,
        width: layout.width,
        height: layout.collapsed ? 86 : layout.height,
      };
    }
  }
  return {
    x: layout.x,
    y: layout.y,
    width: layout.width,
    height: layout.collapsed ? 86 : layout.height,
  };
}

/**
 * Vertically stacks all un-moved child cards spawned from `parentCardId`
 * cleanly one above the other to the right of the parent card!
 */
function stackSpawnedSiblings(
  parentCardId: string,
  layouts: Record<string, CanvasCardLayout>,
  groups: CanvasGroup[]
): Record<string, CanvasCardLayout> {
  const parentRect = getAbsolutePos(parentCardId, layouts, groups);
  const autoSiblings = Object.entries(layouts)
    .filter(
      ([, l]) => l.spawnedFromId === parentCardId && !l.manuallyMoved && !l.groupId
    )
    .sort(([, a], [, b]) => a.y - b.y);

  if (autoSiblings.length === 0) return layouts;

  const gapY = 26;
  const totalHeight = autoSiblings.reduce(
    (sum, [, l], idx) =>
      sum + (l.collapsed ? 86 : l.height) + (idx > 0 ? gapY : 0),
    0
  );

  const parentMidY = parentRect.y + parentRect.height / 2;
  let cursorY = Math.round(parentMidY - totalHeight / 2);
  const targetX = Math.round(parentRect.x + parentRect.width + 78);

  const next = { ...layouts };
  for (const [id, l] of autoSiblings) {
    next[id] = {
      ...l,
      x: targetX,
      y: cursorY,
    };
    cursorY += (l.collapsed ? 86 : l.height) + gapY;
  }
  return next;
}

function optimizeEdgesForShortestPaths(
  edges: EvidenceEdge[],
  layouts: Record<string, CanvasCardLayout>,
  groups: CanvasGroup[]
): EvidenceEdge[] {
  return edges.map((edge) => {
    // Manually placed arrows keep their exact user-chosen in/out sides no matter what
    if (edge.manualHandles) return edge;
    const sRect = getAbsolutePos(edge.source, layouts, groups);
    const tRect = getAbsolutePos(edge.target, layouts, groups);
    const { sourceHandle, targetHandle } = computeShortestHandles(
      sRect,
      tRect,
      edge.sourceHandle,
      edge.targetHandle
    );
    return {
      ...edge,
      sourceHandle,
      targetHandle,
    };
  });
}

interface InvestigationStore {
  cases: CaseDefinition[];
  activeCaseId: string;
  sessions: Record<string, CaseSessionState>;
  totalXp: number;
  defendedCaseIds: string[];

  // CLI Engine (zero API keys)
  cliProviders: CliProviderInfo[];
  cliSettings: CliSettings;

  // Obsidian-like customizable application settings
  appSettings: AppSettings;

  // Ephemeral undo/redo history stacks per active session
  historyPast: HistorySnapshot[];
  historyFuture: HistorySnapshot[];

  // Physical Vault Registry & Active Vault
  activeVault: VaultRegistryEntry | null;
  vaults: VaultRegistryEntry[];
  vaultManagerOpen: boolean;
  vaultManagerMode: "home" | "create";

  // Ephemeral UI & keyboard-first state
  selectedItem: SelectedInspectorItem | null;
  selectedCanvasIds: string[];
  canvasCursorMode: CanvasCursorMode;
  activeArchiveId: string | null;
  activeSidebarTab: "subgoals" | "research" | "notes" | "folders";
  leftSidebarOpen: boolean;
  leftSidebarWidth: number;
  rightPanelOpen: boolean;
  rightPanelWidth: number;
  omnibarOpen: boolean;
  omnibarQuerySeed: string;
  omnibarSpawnPos: { x: number; y: number } | null;
  omnibarTab: OmnibarSearchTab;
  omnibarAppendSourceId: string | null;
  subgoalsHudOpen: boolean;
  shortcutsOpen: boolean;
  connectFromCardId: string | null;
  commandOpen: boolean;
  quickSwitcherOpen: boolean;
  settingsOpen: boolean;
  aiOrganizeOpen: boolean;
  cliSettingsOpen: boolean;
  caseHubOpen: boolean;
  mobileInspectorOpen: boolean;
  searchQuerySeed: string;

  // Vault lifecycle (Obsidian-style local vaults with .superlearn per-vault config)
  setVaultManagerOpen: (open: boolean, mode?: "home" | "create") => void;
  initializeVaultSystem: () => Promise<void>;
  switchToVault: (vaultPath: string) => Promise<boolean>;
  createNewVault: (name: string, parentDir: string) => Promise<boolean>;
  removeVaultEntry: (vaultId: string) => Promise<void>;
  applyVaultLoadResult: (result: VaultLoadResult) => void;
  flushVaultToDisk: () => void;

  // Getters
  getActiveCase: () => CaseDefinition;
  getActiveSession: () => CaseSessionState;

  // Undo / Redo
  pushUndoCheckpoint: (label: string) => void;
  undo: () => string | null;
  redo: () => string | null;

  // Vault folder lifecycle (every root folder & nested sub-folder is a canvas)
  selectCase: (caseId: string) => void;
  addCustomCase: (caseDef: CaseDefinition) => void;
  createVaultFolder: (
    title: string,
    parentArchiveId?: string | null
  ) => string;
  renameVaultFolder: (folderId: string, title: string) => void;
  deleteVaultFolder: (folderId: string) => void;
  resetActiveCase: () => void;

  // Navigation & UI
  setWorkspaceMode: (mode: WorkspaceMode) => void;
  setSidebarTab: (tab: "subgoals" | "research" | "notes" | "folders") => void;
  enterArchive: (archiveId: string) => void;
  exitToArchive: (targetArchiveId: string | null) => void;
  setLeftSidebarOpen: (open: boolean) => void;
  setLeftSidebarWidth: (width: number) => void;
  setRightPanelOpen: (open: boolean) => void;
  setRightPanelWidth: (width: number) => void;
  setSelectedItem: (item: SelectedInspectorItem | null) => void;
  setSelectedCanvasIds: (ids: string[]) => void;
  setCanvasCursorMode: (mode: CanvasCursorMode) => void;
  setOmnibarOpen: (
    open: boolean,
    seedQuery?: string,
    spawnPos?: { x: number; y: number } | null,
    tab?: OmnibarSearchTab,
    appendTargetSourceId?: string | null
  ) => void;
  setSubgoalsHudOpen: (open: boolean) => void;
  setShortcutsOpen: (open: boolean) => void;
  setConnectFromCardId: (id: string | null) => void;
  setCommandOpen: (open: boolean) => void;
  setQuickSwitcherOpen: (open: boolean) => void;
  setSettingsOpen: (open: boolean) => void;
  setAiOrganizeOpen: (open: boolean) => void;
  setCliSettingsOpen: (open: boolean) => void;
  setCaseHubOpen: (open: boolean) => void;
  setMobileInspectorOpen: (open: boolean) => void;
  triggerWebSearch: (query: string) => void;

  // Settings & Data Management
  updateAppSettings: (patch: Partial<AppSettings>) => void;
  resetAppSettings: () => void;
  updateHotkey: (action: HotkeyActionId, key: string) => void;
  updateCommandHotkey: (actionId: string, combo: string) => void;
  resetHotkeys: () => void;
  clearHistory: () => void;
  importWorkspaceJson: (raw: string) => boolean;

  // Folder Metadata & Subgoals (with optional answers)
  toggleSubgoal: (subgoalId: string, archiveId?: string | null) => void;
  addFolderSubgoal: (
    title: string,
    opts?: { description?: string; hintQuery?: string; answer?: string },
    archiveId?: string | null
  ) => ResearchSubgoal;
  updateFolderSubgoal: (
    subgoalId: string,
    patch: Partial<ResearchSubgoal>,
    archiveId?: string | null
  ) => void;
  deleteFolderSubgoal: (subgoalId: string, archiveId?: string | null) => void;
  updateFolderMetadata: (
    patch: Partial<FolderMetadata>,
    archiveId?: string | null
  ) => void;
  addFolderProperty: (
    key: string,
    value: string,
    archiveId?: string | null
  ) => void;
  updateFolderProperty: (
    propId: string,
    patch: { key?: string; value?: string },
    archiveId?: string | null
  ) => void;
  deleteFolderProperty: (propId: string, archiveId?: string | null) => void;

  // Sources & Spatial Browser Spawning (+ Browser side-panel personal notes)
  addClippedSource: (
    source: Omit<EvidenceSource, "id" | "clippedAt">,
    pos?: { x: number; y: number; spawnedFromId?: string }
  ) => EvidenceSource;
  spawnBrowserCardFromArticle: (
    article: ClippedArticle,
    parentCardId?: string,
    explicitPos?: { x: number; y: number }
  ) => EvidenceSource;
  spawnStackedWebNoteFromSentences: (
    query: string,
    items: SentenceMatchItem[],
    parentCardId?: string,
    explicitPos?: { x: number; y: number }
  ) => EvidenceSource | null;
  appendSentencesToStackedWebNote: (
    sourceId: string,
    items: SentenceMatchItem[]
  ) => number;
  cycleStackedWebNote: (
    sourceId: string,
    deltaOrIndex: number,
    absolute?: boolean
  ) => void;
  removeStackedWebEntry: (sourceId: string, entryId: string) => void;
  updateSourceNote: (sourceId: string, userNote: string) => void;
  toggleSourceNotePanel: (sourceId: string) => void;
  promoteSourceNoteToCard: (sourceId: string) => FieldNote | null;
  addSourceHighlight: (
    sourceId: string,
    text: string,
    color?: HighlightColor
  ) => SourceHighlight | null;
  removeSourceHighlight: (sourceId: string, highlightId: string) => void;
  removeSource: (sourceId: string) => void;
  linkSourceToSubgoal: (sourceId: string, subgoalId: string) => void;

  // Field Notes & Quote Extraction
  createFieldNote: (
    title?: string,
    linkedSubgoalId?: string,
    pos?: { x: number; y: number; color?: CardColor; spawnedFromId?: string }
  ) => FieldNote;
  spawnLinkedNoteFromCard: (parentCardId: string, backwards?: boolean) => FieldNote;
  extractQuoteToNote: (sourceCardId: string, quoteText: string) => FieldNote;
  updateFieldNote: (
    noteId: string,
    patch: Partial<
      Pick<
        FieldNote,
        "title" | "html" | "tags" | "color" | "linkedSubgoalId" | "citedSourceIds"
      >
    >
  ) => void;
  deleteFieldNote: (noteId: string) => void;
  duplicateFieldNote: (noteId: string) => FieldNote | null;

  // Canvas Images (pasted, dragged, or imported physical assets)
  createImageNode: (
    title: string,
    src: string,
    opts?: {
      x?: number;
      y?: number;
      width?: number;
      height?: number;
      naturalWidth?: number;
      naturalHeight?: number;
      caption?: string;
    }
  ) => CanvasImageModel;
  updateImageNode: (
    imageId: string,
    patch: Partial<Pick<CanvasImageModel, "title" | "caption" | "src">>
  ) => void;
  deleteImageNode: (imageId: string) => void;

  // PDF Document Nodes (interactive reader, highlights, figure/image extraction)
  createPdfNode: (opts?: {
    title?: string;
    src?: string;
    fileName?: string;
    pageCount?: number;
    extractedText?: string;
    x?: number;
    y?: number;
  }) => PdfNodeModel;
  updatePdfNode: (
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
        | "userNote"
        | "extractedText"
        | "viewSettings"
      >
    >
  ) => void;
  deletePdfNode: (pdfId: string) => void;
  addPdfHighlight: (
    pdfId: string,
    highlight: Omit<PdfHighlight, "id" | "createdAt">
  ) => PdfHighlight | null;
  removePdfHighlight: (pdfId: string, highlightId: string) => void;
  extractPdfQuoteToNote: (
    pdfId: string,
    page: number,
    text: string,
    color?: HighlightColor
  ) => FieldNote | null;
  spawnImageFromPdf: (
    pdfId: string,
    page: number,
    title: string,
    src: string,
    dims?: { naturalWidth?: number; naturalHeight?: number }
  ) => CanvasImageModel | null;

  // Physical file & folder reorganization across folders/subfolders
  moveItemToFolder: (
    kind: "note" | "source" | "goal" | "flashcard" | "image" | "pdf" | "archive" | "symlink",
    itemId: string,
    sourceCaseId: string,
    targetCaseId: string,
    targetArchiveId: string | null
  ) => boolean;

  // Source Cloning & Universal Symlinked Nodes
  cloneSource: (
    sourceId: string,
    opts?: {
      x?: number;
      y?: number;
      targetCaseId?: string;
      targetArchiveId?: string | null;
      title?: string;
    }
  ) => EvidenceSource | null;
  createSymlinkNode: (
    targetKind: SymlinkTargetKind,
    targetId: string,
    opts?: {
      targetCaseId?: string;
      destCaseId?: string;
      destArchiveId?: string | null;
      x?: number;
      y?: number;
      alias?: string;
    }
  ) => SymlinkNodeModel | null;
  updateSymlinkNode: (
    symlinkId: string,
    patch: Partial<Pick<SymlinkNodeModel, "alias">>
  ) => void;
  deleteSymlinkNode: (symlinkId: string) => void;

  // Goal Checklist Nodes (TODO nodes on canvas)
  createGoalNode: (
    title?: string,
    items?: string[],
    pos?: { x: number; y: number }
  ) => GoalNodeModel;
  updateGoalNodeTitle: (goalId: string, title: string) => void;
  addGoalItem: (goalId: string, text: string) => GoalChecklistItem | null;
  updateGoalItem: (
    goalId: string,
    itemId: string,
    patch: Partial<Pick<GoalChecklistItem, "text" | "completed">>
  ) => void;
  deleteGoalItem: (goalId: string, itemId: string) => void;
  deleteGoalNode: (goalId: string) => void;
  pushNoteFromGoalItem: (goalId: string, itemId: string) => FieldNote | null;

  // 3D Layered Flashcard Stack Nodes
  createFlashcardDeck: (
    title?: string,
    category?: string,
    pos?: { x: number; y: number }
  ) => FlashcardDeckNodeModel;
  updateFlashcardDeck: (
    deckId: string,
    patch: Partial<Pick<FlashcardDeckNodeModel, "title" | "category" | "activeIndex">>
  ) => void;
  addFlashcardToDeck: (
    deckId: string,
    front?: string,
    back?: string
  ) => FlashcardItem | null;
  updateFlashcardCard: (
    deckId: string,
    cardId: string,
    patch: Partial<Pick<FlashcardItem, "front" | "back" | "mastered" | "reviews" | "lastReviewedAt">>
  ) => void;
  deleteFlashcardCard: (deckId: string, cardId: string) => void;
  deleteFlashcardDeck: (deckId: string) => void;
  cycleFlashcardDeck: (deckId: string, delta: number) => void;
  reviewFlashcardCard: (
    deckId: string,
    cardId: string,
    mastered: boolean
  ) => void;

  // Collapsible Archive Summarization Nodes (Nested Folders + Typed/Inherited Output Ports)
  collapseSelectionIntoArchive: (
    cardIds: string[],
    title?: string
  ) => ArchiveNodeModel | null;
  unarchiveNode: (archiveId: string) => void;
  updateArchiveNode: (
    archiveId: string,
    patch: Partial<
      Pick<ArchiveNodeModel, "title" | "html" | "showInheritedOutputs">
    >
  ) => void;
  addArchiveOutput: (
    archiveId: string,
    label: string
  ) => ArchiveOutputPort | null;
  updateArchiveOutput: (
    archiveId: string,
    outputId: string,
    label: string
  ) => void;
  deleteArchiveOutput: (archiveId: string, outputId: string) => void;
  pushNoteFromArchiveOutput: (
    archiveId: string,
    outputId: string
  ) => FieldNote | null;
  deleteArchiveNode: (archiveId: string) => void;

  // Spatial Canvas Layout, Colors, Groups & Force Layout
  updateCardLayout: (
    cardId: string,
    patch: Partial<CanvasCardLayout>,
    recordHistory?: string
  ) => void;
  cycleCardColor: (cardId: string) => void;
  setCardColor: (cardId: string, color: CardColor) => void;
  createGroupFromSelection: (
    cardIds: string[],
    title?: string,
    emptyPos?: { x: number; y: number }
  ) => CanvasGroup;
  updateGroup: (
    groupId: string,
    patch: Partial<CanvasGroup>,
    recordHistory?: string
  ) => void;
  fitGroupToMembers: (groupId: string) => void;
  deleteGroup: (groupId: string) => void;
  deleteCanvasItems: (ids: string[]) => void;
  moveCanvasItems: (
    moves: { id: string; x: number; y: number }[],
    dropGroup?: { id: string | undefined }
  ) => void;
  assignCardToGroup: (cardId: string, groupId: string | undefined) => void;
  autoArrangeCanvas: () => void;
  forceArrangeCanvas: () => void;
  applyAiOrganizePlan: (
    plan: AiCanvasOrganizePlan,
    options?: {
      applyLayout?: boolean;
      applyGroups?: boolean;
      applyArchives?: boolean;
    }
  ) => AiOrganizeApplyResult;

  // Edges (create, rename, retype, reverse, delete)
  addEvidenceEdge: (
    source: string,
    target: string,
    kind: EvidenceEdgeKind,
    label?: string,
    sourceHandle?: string,
    targetHandle?: string,
    manualHandles?: boolean
  ) => void;
  updateEvidenceEdge: (
    edgeId: string,
    patch: Partial<Pick<EvidenceEdge, "label" | "kind">>
  ) => void;
  reverseEvidenceEdge: (edgeId: string) => void;
  resetEdgeHandlesToAuto: (edgeId: string) => void;
  removeEvidenceEdge: (edgeId: string) => void;

  // CLI Engine
  setCliProviders: (providers: CliProviderInfo[]) => void;
  updateCliSettings: (patch: Partial<CliSettings>) => void;
}

const initialCase = BUILTIN_CASES[0];

export const useInvestigationStore = create<InvestigationStore>()(
  persist(
    (set, get) => {
      const pushCheckpointInternal = (label: string) => {
        const session = get().getActiveSession();
        const snap = captureSnapshot(session, label);
        set((s) => ({
          historyPast: [...s.historyPast.slice(-(MAX_HISTORY - 1)), snap],
          historyFuture: [],
        }));
      };

      const triggerVaultSync = () => {
        scheduleVaultSync(
          () => get().activeVault?.path ?? null,
          () => {
            const cur = get();
            const workspace = JSON.stringify({
              cases: cur.cases,
              activeCaseId: cur.activeCaseId,
              totalXp: cur.totalXp,
              defendedCaseIds: cur.defendedCaseIds,
              cliSettings: cur.cliSettings,
              appSettings: cur.appSettings,
              leftSidebarWidth: cur.leftSidebarWidth,
              rightPanelWidth: cur.rightPanelWidth,
              sessions: cur.sessions,
            });
            const config = JSON.stringify(
              {
                version: 1,
                activeCaseId: cur.activeCaseId,
                leftSidebarWidth: cur.leftSidebarWidth,
                rightPanelWidth: cur.rightPanelWidth,
                cliSettings: cur.cliSettings,
                appSettings: cur.appSettings,
              },
              null,
              2
            );
            return { workspace, config };
          }
        );
      };

      const updateActiveSession = (
        updater: (
          session: CaseSessionState,
          caseDef: CaseDefinition
        ) => CaseSessionState
      ) => {
        const state = get();
        const caseDef =
          state.cases.find((c) => c.id === state.activeCaseId) || state.cases[0];
        const existing =
          state.sessions[caseDef.id] || createInitialSession(caseDef);
        const next = {
          ...updater(existing, caseDef),
          lastUpdated: new Date().toISOString(),
        };
        const nextSessions = {
          ...state.sessions,
          [caseDef.id]: next,
        };
        set({ sessions: nextSessions });
        triggerVaultSync();
      };

      return {
        cases: BUILTIN_CASES,
        activeCaseId: initialCase.id,
        sessions: {
          [initialCase.id]: createInitialSession(initialCase),
        },
        totalXp: 0,
        defendedCaseIds: [],

        cliProviders: [],
        cliSettings: {
          mode: "auto",
          modelOverride: "",
          customCommand: "",
        },

        appSettings: { ...DEFAULT_APP_SETTINGS, hotkeys: { ...DEFAULT_HOTKEYS } },

        activeVault: null,
        vaults: [],
        vaultManagerOpen: false,
        vaultManagerMode: "home",

        historyPast: [],
        historyFuture: [],

        selectedItem: null,
        selectedCanvasIds: [],
        canvasCursorMode: "pan",
        activeArchiveId: null,
        activeSidebarTab: "folders",
        leftSidebarOpen: true,
        leftSidebarWidth: 256,
        rightPanelOpen: false,
        rightPanelWidth: 420,
        omnibarOpen: false,
        omnibarQuerySeed: "",
        omnibarSpawnPos: null,
        omnibarTab: "wikipedia",
        omnibarAppendSourceId: null,
        subgoalsHudOpen: false,
        shortcutsOpen: false,
        connectFromCardId: null,
        commandOpen: false,
        quickSwitcherOpen: false,
        settingsOpen: false,
        aiOrganizeOpen: false,
        cliSettingsOpen: false,
        caseHubOpen: false,
        mobileInspectorOpen: false,
        searchQuerySeed: "",

        setVaultManagerOpen: (vaultManagerOpen, mode) =>
          set((s) => ({
            vaultManagerOpen,
            vaultManagerMode: mode ?? (vaultManagerOpen ? "home" : s.vaultManagerMode),
          })),

        flushVaultToDisk: () => {
          triggerVaultSync();
        },

        applyVaultLoadResult: (result) => {
          let loadedCases: CaseDefinition[] | null = null;
          let loadedSessions: Record<string, CaseSessionState> | null = null;
          let loadedActiveCaseId: string | null = null;
          let loadedSettings: AppSettings = {
            ...DEFAULT_APP_SETTINGS,
            hotkeys: { ...DEFAULT_HOTKEYS },
          };
          let loadedCliSettings: CliSettings = {
            mode: "auto",
            modelOverride: "",
            customCommand: "",
          };
          let loadedLeftWidth = get().leftSidebarWidth;
          let loadedRightWidth = get().rightPanelWidth;

          if (result.configJson) {
            try {
              const cfg = JSON.parse(result.configJson);
              if (cfg?.appSettings) {
                loadedSettings = {
                  ...DEFAULT_APP_SETTINGS,
                  ...cfg.appSettings,
                  hotkeys: { ...DEFAULT_HOTKEYS, ...(cfg.appSettings.hotkeys || {}) },
                };
              }
              if (cfg?.cliSettings) loadedCliSettings = { ...loadedCliSettings, ...cfg.cliSettings };
              if (typeof cfg?.leftSidebarWidth === "number") loadedLeftWidth = cfg.leftSidebarWidth;
              if (typeof cfg?.rightPanelWidth === "number") loadedRightWidth = cfg.rightPanelWidth;
              if (typeof cfg?.activeCaseId === "string") loadedActiveCaseId = cfg.activeCaseId;
            } catch {
              // ignore malformed config
            }
          }

          if (result.workspaceJson) {
            try {
              const ws = JSON.parse(result.workspaceJson);
              const rawCases = Array.isArray(ws?.cases) && ws.cases.length > 0 ? ws.cases : BUILTIN_CASES;
              const rawSessions = ws?.sessions && typeof ws.sessions === "object" ? ws.sessions : {};
              const normalized: Record<string, CaseSessionState> = {};
              for (const c of rawCases) {
                normalized[c.id] = normalizeSession(rawSessions[c.id], c);
              }
              loadedCases = rawCases;
              loadedSessions = normalized;
              if (typeof ws?.activeCaseId === "string" && rawCases.some((c: CaseDefinition) => c.id === ws.activeCaseId)) {
                loadedActiveCaseId = ws.activeCaseId;
              } else {
                loadedActiveCaseId = rawCases[0].id;
              }
              if (ws?.appSettings && !result.configJson) {
                loadedSettings = {
                  ...DEFAULT_APP_SETTINGS,
                  ...ws.appSettings,
                  hotkeys: { ...DEFAULT_HOTKEYS, ...(ws.appSettings.hotkeys || {}) },
                };
              }
              if (ws?.cliSettings && !result.configJson) {
                loadedCliSettings = { ...loadedCliSettings, ...ws.cliSettings };
              }
              if (typeof ws?.leftSidebarWidth === "number" && !result.configJson) {
                loadedLeftWidth = ws.leftSidebarWidth;
              }
              if (typeof ws?.rightPanelWidth === "number" && !result.configJson) {
                loadedRightWidth = ws.rightPanelWidth;
              }
            } catch {
              // fall through
            }
          } else if (result.importedFolders && result.importedFolders.length > 0) {
            const importedCases: CaseDefinition[] = [];
            const importedSessions: Record<string, CaseSessionState> = {};
            for (const folder of result.importedFolders) {
              const cid = uid("folder");
              const notes: FieldNote[] = folder.notes.map((n) => ({
                id: n.id || uid("note"),
                title: n.title || "Untitled Note",
                html: n.body
                  ? n.body
                      .split(/\n{2,}/)
                      .map((p) => `<p>${escapeHtml(p).replace(/\n/g, "<br/>")}</p>`)
                      .join("")
                  : "<p></p>",
                plainText: n.body || "",
                tags: Array.isArray(n.tags) ? n.tags : [],
                color: (COLOR_CYCLE.includes(n.color as CardColor) ? n.color : "sage") as CardColor,
                citedSourceIds: [],
                pinnedToCanvas: true,
                updatedAt: new Date().toISOString(),
              }));
              const def: CaseDefinition = {
                id: cid,
                title: folder.name,
                subtitle: "Local Vault Folder",
                discipline: "Vault",
                thesisQuestion: "",
                suggestedQueries: [folder.name],
                subgoals: [],
                starterSources: [],
                starterNotes: notes,
                starterGoals: [],
                starterFlashcards: [],
                starterImages: [],
                starterEdges: [],
                starterGroups: [],
                starterLayouts: {},
              };
              importedCases.push(def);
              importedSessions[cid] = createInitialSession(def);
            }
            loadedCases = importedCases;
            loadedSessions = importedSessions;
            loadedActiveCaseId = importedCases[0].id;
          } else if (result.isNewEmpty) {
            // Brand new empty vault: give it a clean blank starter canvas folder
            const cid = uid("folder");
            const starterDef: CaseDefinition = {
              id: cid,
              title: "General",
              subtitle: "Vault Folder",
              discipline: "Vault",
              thesisQuestion: "",
              suggestedQueries: [result.vault.name],
              subgoals: [],
              starterSources: [],
              starterNotes: [],
              starterGoals: [],
              starterFlashcards: [],
              starterImages: [],
              starterEdges: [],
              starterGroups: [],
              starterLayouts: {},
            };
            loadedCases = [starterDef];
            loadedSessions = { [cid]: createInitialSession(starterDef) };
            loadedActiveCaseId = cid;
          }

          set((s) => ({
            activeVault: result.vault,
            vaults: [
              result.vault,
              ...s.vaults.filter((v) => v.id !== result.vault.id && v.path !== result.vault.path),
            ],
            ...(loadedCases && loadedSessions && loadedActiveCaseId
              ? {
                  cases: loadedCases,
                  sessions: loadedSessions,
                  activeCaseId: loadedActiveCaseId,
                  activeArchiveId: null,
                  selectedItem: null,
                  selectedCanvasIds: [],
                  historyPast: [],
                  historyFuture: [],
                }
              : {}),
            appSettings: loadedSettings,
            canvasCursorMode: loadedSettings.defaultCursorMode,
            cliSettings: loadedCliSettings,
            leftSidebarWidth: Math.max(180, Math.min(520, Math.round(loadedLeftWidth))),
            rightPanelWidth: Math.max(280, Math.min(780, Math.round(loadedRightWidth))),
          }));

          // Immediately persist physical files & .superlearn config for the newly active vault
          triggerVaultSync();
        },

        initializeVaultSystem: async () => {
          try {
            const reg = await bridgeListVaults();
            set({ vaults: reg.vaults });
            const active =
              reg.vaults.find((v) => v.id === reg.activeVaultId) || reg.vaults[0];
            if (!active) return;

            if (isTauriRuntime()) {
              const res = await bridgeOpenVault(active.path);
              if (res.workspaceJson || res.importedFolders.length > 0) {
                get().applyVaultLoadResult(res);
              } else {
                // First run in Tauri: keep starter cases and materialize them into the default vault on disk
                set({ activeVault: res.vault });
                triggerVaultSync();
              }
            } else {
              set({ activeVault: active });
            }
          } catch {
            // Keep working with local state if vault registry fails
          }
        },

        switchToVault: async (vaultPath) => {
          try {
            const res = await bridgeOpenVault(vaultPath);
            const reg = await bridgeListVaults();
            set({ vaults: reg.vaults });
            get().applyVaultLoadResult(res);
            return true;
          } catch {
            return false;
          }
        },

        createNewVault: async (name, parentDir) => {
          try {
            const res = await bridgeCreateVault(name, parentDir);
            const reg = await bridgeListVaults();
            set({ vaults: reg.vaults });
            get().applyVaultLoadResult(res);
            return true;
          } catch {
            return false;
          }
        },

        removeVaultEntry: async (vaultId) => {
          const reg = await bridgeRemoveVault(vaultId);
          set({ vaults: reg.vaults });
        },

        getActiveCase: () => {
          const s = get();
          return s.cases.find((c) => c.id === s.activeCaseId) || s.cases[0];
        },

        getActiveSession: () => {
          const s = get();
          const c =
            s.cases.find((item) => item.id === s.activeCaseId) || s.cases[0];
          const existing = s.sessions[c.id];
          if (existing) return existing;
          let cached = fallbackSessionCache.get(c);
          if (!cached) {
            cached = createInitialSession(c);
            fallbackSessionCache.set(c, cached);
          }
          return cached;
        },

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
          const curArch = get().activeArchiveId;
          const staleActiveArch =
            curArch && !prevSnap.archives.some((a) => a.id === curArch);
          if (
            staleNote ||
            staleSource ||
            staleArchive ||
            staleActiveArch ||
            get().connectFromCardId
          ) {
            set({
              selectedItem:
                staleNote || staleSource || staleArchive ? null : sel,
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
          const curArch = get().activeArchiveId;
          const staleActiveArch =
            curArch && !nextSnap.archives.some((a) => a.id === curArch);
          if (
            staleNote ||
            staleSource ||
            staleArchive ||
            staleActiveArch ||
            get().connectFromCardId
          ) {
            set({
              selectedItem:
                staleNote || staleSource || staleArchive ? null : sel,
              activeArchiveId: staleActiveArch ? null : curArch,
              connectFromCardId: null,
            });
          }
          return nextSnap.label;
        },

        selectCase: (caseId) => {
          const s = get();
          const target = s.cases.find((c) => c.id === caseId);
          if (!target) return;
          const sessions = s.sessions[caseId]
            ? s.sessions
            : { ...s.sessions, [caseId]: fallbackSessionCache.get(target) ?? createInitialSession(target) };
          set({
            activeCaseId: caseId,
            sessions,
            historyPast: [],
            historyFuture: [],
            selectedItem: null,
            selectedCanvasIds: [],
            activeArchiveId: null,
            caseHubOpen: false,
            rightPanelOpen: false,
          });
          triggerVaultSync();
        },

        addCustomCase: (caseDef) => {
          const s = get();
          const freshSession = createInitialSession(caseDef);
          set({
            cases: [caseDef, ...s.cases],
            activeCaseId: caseDef.id,
            sessions: { ...s.sessions, [caseDef.id]: freshSession },
            historyPast: [],
            historyFuture: [],
            selectedItem: null,
            selectedCanvasIds: [],
            activeArchiveId: null,
            caseHubOpen: false,
            rightPanelOpen: false,
          });
          triggerVaultSync();
        },

        createVaultFolder: (title, parentArchiveId = null) => {
          const clean = title.trim() || "Untitled Folder";

          // Creating a nested sub-folder inside the currently active root folder (or another sub-folder)
          if (parentArchiveId !== null && parentArchiveId !== undefined) {
            pushCheckpointInternal(`new subfolder "${clean}"`);
            const now = new Date().toISOString();
            const newArch: ArchiveNodeModel = {
              id: uid("arch"),
              title: clean,
              html: "<p></p>",
              plainText: "",
              outputs: [{ id: uid("out"), label: "Key takeaway" }],
              showInheritedOutputs: true,
              memberIds: [],
              parentArchiveId: parentArchiveId === "__ROOT__" ? null : parentArchiveId,
              subgoals: [],
              metadata: { description: "", tags: [], properties: [] },
              createdAt: now,
              updatedAt: now,
            };
            const targetParent =
              parentArchiveId === "__ROOT__" ? null : parentArchiveId;
            updateActiveSession((cur) => {
              const count = (cur.archives || []).length;
              return {
                ...cur,
                archives: [
                  ...(cur.archives || []).map((a) =>
                    targetParent && a.id === targetParent
                      ? { ...a, memberIds: [...a.memberIds, newArch.id] }
                      : a
                  ),
                  newArch,
                ],
                cardLayouts: {
                  ...cur.cardLayouts,
                  [newArch.id]: {
                    x: 160 + (count % 4) * 60,
                    y: 140 + (count % 4) * 50,
                    width: 380,
                    height: 300,
                    color: "white",
                    manuallyMoved: false,
                  },
                },
              };
            });
            set({
              activeArchiveId: newArch.id,
              selectedCanvasIds: [],
              selectedItem: { type: "archive", id: newArch.id },
            });
            return newArch.id;
          }

          // Creating a new top-level Vault Folder (clean blank spatial canvas)
          const folderId = uid("folder");
          const newDef: CaseDefinition = {
            id: folderId,
            title: clean,
            subtitle: "Vault folder canvas",
            discipline: "Vault",
            thesisQuestion: "",
            suggestedQueries: [clean],
            subgoals: [],
            starterSources: [],
            starterNotes: [],
            starterGoals: [],
            starterFlashcards: [],
            starterImages: [],
            starterPdfs: [],
            starterSymlinks: [],
            starterEdges: [],
            starterGroups: [],
            starterLayouts: {},
          };
          const freshSession = createInitialSession(newDef);
          freshSession.folderMetadata = {
            description: "",
            tags: [],
            properties: [],
          };
          const s = get();
          set({
            cases: [newDef, ...s.cases],
            activeCaseId: folderId,
            sessions: { ...s.sessions, [folderId]: freshSession },
            historyPast: [],
            historyFuture: [],
            selectedItem: { type: "folder", id: folderId },
            selectedCanvasIds: [],
            activeArchiveId: null,
            caseHubOpen: false,
          });
          triggerVaultSync();
          return folderId;
        },

        renameVaultFolder: (folderId, title) => {
          const clean = title.trim();
          if (!clean) return;
          set((s) => ({
            cases: s.cases.map((c) =>
              c.id === folderId ? { ...c, title: clean } : c
            ),
          }));
          triggerVaultSync();
        },

        deleteVaultFolder: (folderId) => {
          const s = get();
          if (s.cases.length <= 1) return;
          const remaining = s.cases.filter((c) => c.id !== folderId);
          const nextSessions = { ...s.sessions };
          delete nextSessions[folderId];
          const nextActive =
            s.activeCaseId === folderId ? remaining[0].id : s.activeCaseId;
          const nextActiveDef =
            remaining.find((c) => c.id === nextActive) || remaining[0];
          if (!nextSessions[nextActive]) {
            nextSessions[nextActive] = createInitialSession(nextActiveDef);
          }
          set({
            cases: remaining,
            activeCaseId: nextActive,
            sessions: nextSessions,
            activeArchiveId: s.activeCaseId === folderId ? null : s.activeArchiveId,
            selectedItem:
              s.selectedItem?.type === "folder" && s.selectedItem.id === folderId
                ? null
                : s.selectedItem,
            selectedCanvasIds: s.activeCaseId === folderId ? [] : s.selectedCanvasIds,
          });
          triggerVaultSync();
        },

        resetActiveCase: () => {
          pushCheckpointInternal("reset case");
          const caseDef = get().getActiveCase();
          const fresh = createInitialSession(caseDef);
          set((s) => ({
            sessions: { ...s.sessions, [caseDef.id]: fresh },
            selectedItem: null,
            selectedCanvasIds: [],
            activeArchiveId: null,
            rightPanelOpen: false,
          }));
        },

        setWorkspaceMode: (workspaceMode) => {
          if (get().getActiveSession().workspaceMode === workspaceMode) return;
          updateActiveSession((session) => ({ ...session, workspaceMode }));
        },

        setSidebarTab: (activeSidebarTab) => set({ activeSidebarTab }),
        enterArchive: (archiveId) =>
          set((s) => {
            const exists = (s.getActiveSession().archives || []).some(
              (a) => a.id === archiveId
            );
            if (!exists) return s;
            return {
              activeArchiveId: archiveId,
              selectedCanvasIds: [],
              connectFromCardId: null,
            };
          }),
        exitToArchive: (targetArchiveId) =>
          set({
            activeArchiveId: targetArchiveId,
            selectedCanvasIds: [],
            connectFromCardId: null,
          }),
        setLeftSidebarOpen: (leftSidebarOpen) => set({ leftSidebarOpen }),
        setLeftSidebarWidth: (width) => {
          set({ leftSidebarWidth: Math.max(180, Math.min(520, Math.round(width))) });
          triggerVaultSync();
        },
        setRightPanelOpen: (rightPanelOpen) => set({ rightPanelOpen }),
        setRightPanelWidth: (width) => {
          set({ rightPanelWidth: Math.max(280, Math.min(780, Math.round(width))) });
          triggerVaultSync();
        },
        setSelectedItem: (selectedItem) =>
          set({
            selectedItem,
            rightPanelOpen: selectedItem ? true : get().rightPanelOpen,
          }),
        setSelectedCanvasIds: (selectedCanvasIds) => {
          const prev = get().selectedCanvasIds;
          if (
            prev.length === selectedCanvasIds.length &&
            prev.every((v, i) => v === selectedCanvasIds[i])
          ) {
            return;
          }
          set({ selectedCanvasIds });
        },
        setCanvasCursorMode: (canvasCursorMode) => {
          if (get().canvasCursorMode === canvasCursorMode) return;
          set({ canvasCursorMode });
        },
        setOmnibarOpen: (
          omnibarOpen,
          seedQuery,
          spawnPos,
          tab,
          appendTargetSourceId
        ) =>
          set({
            omnibarOpen,
            omnibarQuerySeed:
              seedQuery !== undefined
                ? seedQuery
                : omnibarOpen
                ? get().omnibarQuerySeed
                : "",
            omnibarSpawnPos:
              spawnPos !== undefined
                ? spawnPos
                : omnibarOpen
                ? get().omnibarSpawnPos
                : null,
            omnibarTab:
              tab !== undefined
                ? tab
                : omnibarOpen
                ? get().appSettings.defaultSearchTab || "wikipedia"
                : get().appSettings.defaultSearchTab || "wikipedia",
            omnibarAppendSourceId:
              appendTargetSourceId !== undefined
                ? appendTargetSourceId
                : omnibarOpen
                ? get().omnibarAppendSourceId
                : null,
          }),
        setSubgoalsHudOpen: (subgoalsHudOpen) => set({ subgoalsHudOpen }),
        setShortcutsOpen: (shortcutsOpen) => set({ shortcutsOpen }),
        setConnectFromCardId: (connectFromCardId) => set({ connectFromCardId }),
        setCommandOpen: (commandOpen) => set({ commandOpen }),
        setQuickSwitcherOpen: (quickSwitcherOpen) => set({ quickSwitcherOpen }),
        setSettingsOpen: (settingsOpen) => set({ settingsOpen }),
        setAiOrganizeOpen: (aiOrganizeOpen) => set({ aiOrganizeOpen }),
        setCliSettingsOpen: (cliSettingsOpen) => set({ cliSettingsOpen }),
        setCaseHubOpen: (caseHubOpen) => set({ caseHubOpen }),
        setMobileInspectorOpen: (mobileInspectorOpen) =>
          set({ mobileInspectorOpen }),

        updateAppSettings: (patch) => {
          const prev = get().appSettings;
          const next: AppSettings = {
            ...prev,
            ...patch,
            hotkeys: { ...prev.hotkeys, ...(patch.hotkeys || {}) },
            commandHotkeys: {
              ...(prev.commandHotkeys || {}),
              ...(patch.commandHotkeys || {}),
            },
          };
          set({
            appSettings: next,
            ...(patch.defaultCursorMode
              ? { canvasCursorMode: patch.defaultCursorMode }
              : {}),
          });
          triggerVaultSync();
        },
        resetAppSettings: () => {
          set({
            appSettings: {
              ...DEFAULT_APP_SETTINGS,
              hotkeys: { ...DEFAULT_HOTKEYS },
              commandHotkeys: {},
            },
            canvasCursorMode: DEFAULT_APP_SETTINGS.defaultCursorMode,
          });
          triggerVaultSync();
        },
        updateHotkey: (action, key) => {
          const clean = key.trim().toLowerCase();
          if (!clean) return;
          set((s) => ({
            appSettings: {
              ...s.appSettings,
              hotkeys: {
                ...s.appSettings.hotkeys,
                [action]: clean,
              },
              commandHotkeys: {
                ...(s.appSettings.commandHotkeys || {}),
                [action]: clean,
              },
            },
          }));
          triggerVaultSync();
        },
        updateCommandHotkey: (actionId, combo) => {
          const clean = combo.trim().toLowerCase();
          set((s) => {
            const nextCommandHotkeys = {
              ...(s.appSettings.commandHotkeys || {}),
              [actionId]: clean,
            };
            const isLegacy = Object.prototype.hasOwnProperty.call(
              DEFAULT_HOTKEYS,
              actionId
            );
            return {
              appSettings: {
                ...s.appSettings,
                commandHotkeys: nextCommandHotkeys,
                ...(isLegacy
                  ? {
                      hotkeys: {
                        ...s.appSettings.hotkeys,
                        [actionId as HotkeyActionId]: clean,
                      },
                    }
                  : {}),
              },
            };
          });
          triggerVaultSync();
        },
        resetHotkeys: () => {
          set((s) => ({
            appSettings: {
              ...s.appSettings,
              hotkeys: { ...DEFAULT_HOTKEYS },
              commandHotkeys: {},
            },
          }));
          triggerVaultSync();
        },
        clearHistory: () => set({ historyPast: [], historyFuture: [] }),
        importWorkspaceJson: (raw) => {
          try {
            const parsed = JSON.parse(raw);
            if (!parsed || typeof parsed !== "object" || !parsed.sessions) {
              return false;
            }
            set((s) => {
              const nextCases: CaseDefinition[] = Array.isArray(parsed.cases)
                ? parsed.cases
                : s.cases;
              const normalizedSessions: Record<string, CaseSessionState> = {};
              for (const [cid, sess] of Object.entries(
                parsed.sessions as Record<string, Partial<CaseSessionState>>
              )) {
                const def =
                  nextCases.find((c) => c.id === cid) || nextCases[0];
                if (def) {
                  normalizedSessions[cid] = normalizeSession(sess, def);
                }
              }
              return {
                cases: nextCases,
                activeCaseId:
                  typeof parsed.activeCaseId === "string"
                    ? parsed.activeCaseId
                    : s.activeCaseId,
                sessions: normalizedSessions,
                totalXp:
                  typeof parsed.totalXp === "number" ? parsed.totalXp : s.totalXp,
                defendedCaseIds: Array.isArray(parsed.defendedCaseIds)
                  ? parsed.defendedCaseIds
                  : s.defendedCaseIds,
                appSettings: parsed.appSettings
                  ? {
                      ...DEFAULT_APP_SETTINGS,
                      ...parsed.appSettings,
                      hotkeys: {
                        ...DEFAULT_HOTKEYS,
                        ...(parsed.appSettings.hotkeys || {}),
                        toggleCursor:
                          parsed.appSettings.hotkeys?.toggleCursor ||
                          DEFAULT_HOTKEYS.toggleCursor,
                      },
                    }
                  : s.appSettings,
                historyPast: [],
                historyFuture: [],
              };
            });
            return true;
          } catch {
            return false;
          }
        },

        triggerWebSearch: (query) =>
          set({
            omnibarOpen: true,
            omnibarQuerySeed: query,
            searchQuerySeed: query,
          }),

        toggleSubgoal: (subgoalId, archiveId = null) => {
          pushCheckpointInternal("toggle subgoal");
          updateActiveSession((session) => {
            if (archiveId) {
              return {
                ...session,
                archives: (session.archives || []).map((a) =>
                  a.id === archiveId
                    ? {
                        ...a,
                        subgoals: (a.subgoals || []).map((sg) =>
                          sg.id === subgoalId
                            ? { ...sg, completed: !sg.completed }
                            : sg
                        ),
                        updatedAt: new Date().toISOString(),
                      }
                    : a
                ),
              };
            }
            return {
              ...session,
              subgoals: session.subgoals.map((sg) =>
                sg.id === subgoalId ? { ...sg, completed: !sg.completed } : sg
              ),
            };
          });
        },

        addFolderSubgoal: (title, opts, archiveId = null) => {
          const clean = title.trim() || "New research subgoal";
          pushCheckpointInternal("add subgoal");
          const session = get().getActiveSession();
          const currentList = archiveId
            ? (session.archives || []).find((a) => a.id === archiveId)
                ?.subgoals || []
            : session.subgoals;
          const sg: ResearchSubgoal = {
            id: uid("sg"),
            code: `SG-${currentList.length + 1}`,
            title: clean,
            description: opts?.description?.trim() || "",
            hintQuery: opts?.hintQuery?.trim() || clean,
            completed: false,
            answer: opts?.answer?.trim() || undefined,
          };
          updateActiveSession((cur) => {
            if (archiveId) {
              return {
                ...cur,
                archives: (cur.archives || []).map((a) =>
                  a.id === archiveId
                    ? {
                        ...a,
                        subgoals: [...(a.subgoals || []), sg],
                        updatedAt: new Date().toISOString(),
                      }
                    : a
                ),
              };
            }
            return {
              ...cur,
              subgoals: [...cur.subgoals, sg],
            };
          });
          return sg;
        },

        updateFolderSubgoal: (subgoalId, patch, archiveId = null) => {
          updateActiveSession((cur) => {
            const applyPatch = (sg: ResearchSubgoal): ResearchSubgoal => {
              if (sg.id !== subgoalId) return sg;
              const next: ResearchSubgoal = { ...sg, ...patch };
              if (patch.answer !== undefined) {
                next.answer = patch.answer;
              }
              return next;
            };
            if (archiveId) {
              return {
                ...cur,
                archives: (cur.archives || []).map((a) =>
                  a.id === archiveId
                    ? {
                        ...a,
                        subgoals: (a.subgoals || []).map(applyPatch),
                        updatedAt: new Date().toISOString(),
                      }
                    : a
                ),
              };
            }
            return {
              ...cur,
              subgoals: cur.subgoals.map(applyPatch),
            };
          });
        },

        deleteFolderSubgoal: (subgoalId, archiveId = null) => {
          pushCheckpointInternal("delete subgoal");
          updateActiveSession((cur) => {
            if (archiveId) {
              return {
                ...cur,
                archives: (cur.archives || []).map((a) =>
                  a.id === archiveId
                    ? {
                        ...a,
                        subgoals: (a.subgoals || []).filter(
                          (sg) => sg.id !== subgoalId
                        ),
                        updatedAt: new Date().toISOString(),
                      }
                    : a
                ),
              };
            }
            return {
              ...cur,
              subgoals: cur.subgoals.filter((sg) => sg.id !== subgoalId),
            };
          });
        },

        updateFolderMetadata: (patch, archiveId = null) => {
          updateActiveSession((cur, caseDef) => {
            if (archiveId) {
              return {
                ...cur,
                archives: (cur.archives || []).map((a) =>
                  a.id === archiveId
                    ? {
                        ...a,
                        metadata: {
                          description: a.metadata?.description || "",
                          tags: a.metadata?.tags || [],
                          properties: a.metadata?.properties || [],
                          ...patch,
                        },
                        updatedAt: new Date().toISOString(),
                      }
                    : a
                ),
              };
            }
            const base = cur.folderMetadata || createDefaultFolderMetadata(caseDef);
            return {
              ...cur,
              folderMetadata: { ...base, ...patch },
            };
          });
        },

        addFolderProperty: (key, value, archiveId = null) => {
          const cleanKey = key.trim();
          if (!cleanKey) return;
          const prop: FolderProperty = {
            id: uid("prop"),
            key: cleanKey,
            value: value.trim(),
          };
          updateActiveSession((cur, caseDef) => {
            if (archiveId) {
              return {
                ...cur,
                archives: (cur.archives || []).map((a) => {
                  if (a.id !== archiveId) return a;
                  const meta = a.metadata || {
                    description: "",
                    tags: [],
                    properties: [],
                  };
                  return {
                    ...a,
                    metadata: {
                      ...meta,
                      properties: [...meta.properties, prop],
                    },
                    updatedAt: new Date().toISOString(),
                  };
                }),
              };
            }
            const base = cur.folderMetadata || createDefaultFolderMetadata(caseDef);
            return {
              ...cur,
              folderMetadata: {
                ...base,
                properties: [...base.properties, prop],
              },
            };
          });
        },

        updateFolderProperty: (propId, patch, archiveId = null) => {
          updateActiveSession((cur, caseDef) => {
            const mapProps = (props: FolderProperty[]) =>
              props.map((p) => (p.id === propId ? { ...p, ...patch } : p));
            if (archiveId) {
              return {
                ...cur,
                archives: (cur.archives || []).map((a) => {
                  if (a.id !== archiveId) return a;
                  const meta = a.metadata || {
                    description: "",
                    tags: [],
                    properties: [],
                  };
                  return {
                    ...a,
                    metadata: { ...meta, properties: mapProps(meta.properties) },
                    updatedAt: new Date().toISOString(),
                  };
                }),
              };
            }
            const base = cur.folderMetadata || createDefaultFolderMetadata(caseDef);
            return {
              ...cur,
              folderMetadata: {
                ...base,
                properties: mapProps(base.properties),
              },
            };
          });
        },

        deleteFolderProperty: (propId, archiveId = null) => {
          updateActiveSession((cur, caseDef) => {
            if (archiveId) {
              return {
                ...cur,
                archives: (cur.archives || []).map((a) => {
                  if (a.id !== archiveId) return a;
                  const meta = a.metadata || {
                    description: "",
                    tags: [],
                    properties: [],
                  };
                  return {
                    ...a,
                    metadata: {
                      ...meta,
                      properties: meta.properties.filter((p) => p.id !== propId),
                    },
                    updatedAt: new Date().toISOString(),
                  };
                }),
              };
            }
            const base = cur.folderMetadata || createDefaultFolderMetadata(caseDef);
            return {
              ...cur,
              folderMetadata: {
                ...base,
                properties: base.properties.filter((p) => p.id !== propId),
              },
            };
          });
        },

        addClippedSource: (sourceInput, pos) => {
          pushCheckpointInternal(`append "${sourceInput.title}"`);
          const curSession = get().getActiveSession();
          const newSource: EvidenceSource = {
            ...sourceInput,
            id: uid("src"),
            clippedAt: new Date().toISOString(),
          };

          const maxRight = Object.keys(curSession.cardLayouts).reduce(
            (acc, id) => {
              const abs = getAbsolutePos(
                id,
                curSession.cardLayouts,
                curSession.groups
              );
              return Math.max(acc, abs.x + abs.width);
            },
            120
          );

          const targetPos = pos || {
            x: Math.min(maxRight + 50, 1400),
            y: 80 + (curSession.sources.length % 4) * 90,
          };

          const settings = get().appSettings;
          const notePanelOpen = settings.openBrowserNoteByDefault;

          updateActiveSession((session) => {
            let nextLayouts: Record<string, CanvasCardLayout> = {
              ...session.cardLayouts,
              [newSource.id]: {
                x: targetPos.x,
                y: targetPos.y,
                width: 430,
                height: 410,
                color: "white",
                notePanelOpen,
                spawnedFromId: pos?.spawnedFromId,
                manuallyMoved: false,
              },
            };
            if (pos?.spawnedFromId && settings.autoStackSpawnedLinks) {
              nextLayouts = stackSpawnedSiblings(
                pos.spawnedFromId,
                nextLayouts,
                session.groups
              );
            }
            const activeArchId = get().activeArchiveId;
            return {
              ...session,
              sources: [newSource, ...session.sources],
              archives: activeArchId
                ? (session.archives || []).map((a) =>
                    a.id === activeArchId && !a.memberIds.includes(newSource.id)
                      ? { ...a, memberIds: [...a.memberIds, newSource.id] }
                      : a
                  )
                : session.archives || [],
              cardLayouts: nextLayouts,
            };
          });
          set({ selectedCanvasIds: [newSource.id] });
          return newSource;
        },

        spawnBrowserCardFromArticle: (article, parentCardId, explicitPos) => {
          const session = get().getActiveSession();
          const existing = session.sources.find((s) => s.url === article.url);
          if (existing) {
            if (parentCardId && parentCardId !== existing.id) {
              get().addEvidenceEdge(
                parentCardId,
                existing.id,
                "CITES",
                "linked"
              );
            }
            set({ selectedCanvasIds: [existing.id] });
            return existing;
          }

          let pos: { x: number; y: number; spawnedFromId?: string } | undefined =
            explicitPos ? { x: explicitPos.x, y: explicitPos.y } : undefined;
          if (!pos && parentCardId) {
            const parentRect = getAbsolutePos(
              parentCardId,
              session.cardLayouts,
              session.groups
            );
            pos = {
              x: Math.round(parentRect.x + parentRect.width + 78),
              y: Math.round(parentRect.y + 9999),
              spawnedFromId: parentCardId,
            };
          }

          const kind =
            article.source_kind === "wikipedia" ||
            article.source_kind === "arxiv"
              ? article.source_kind
              : "web";

          const created = get().addClippedSource(
            {
              title: article.title,
              url: article.url,
              domain: article.domain,
              sourceKind: kind,
              excerpt: article.excerpt,
              markdown: article.markdown,
              wordCount: article.word_count,
              linkedSubgoalIds: [],
              pinnedToCanvas: true,
              outboundLinks: article.outbound_links || [],
            },
            pos
          );

          if (parentCardId) {
            updateActiveSession((cur) => {
              const sRect = getAbsolutePos(
                parentCardId,
                cur.cardLayouts,
                cur.groups
              );
              const tRect = getAbsolutePos(
                created.id,
                cur.cardLayouts,
                cur.groups
              );
              const best = computeShortestHandles(sRect, tRect);
              return {
                ...cur,
                edges: [
                  ...cur.edges,
                  {
                    id: uid("edge"),
                    source: parentCardId,
                    target: created.id,
                    sourceHandle: best.sourceHandle,
                    targetHandle: best.targetHandle,
                    kind: "DERIVES",
                    label: "link",
                  },
                ],
              };
            });
          }

          return created;
        },

        spawnStackedWebNoteFromSentences: (
          query,
          items,
          parentCardId,
          explicitPos
        ) => {
          const cleanQuery = query.trim();
          if (!cleanQuery || items.length === 0) return null;

          const toEntry = (item: SentenceMatchItem): StackedWebEntry => {
            const byline = item.author
              ? `${item.author} · ${item.source_title}`
              : item.source_title;
            return {
              id: uid("wstack"),
              query: cleanQuery,
              sentence: item.sentence,
              title: item.source_title,
              author: item.author,
              url: item.url,
              domain: item.domain,
              sourceKind: item.source_kind,
              published: item.published,
              markdown: `> "${item.sentence}"\n\n— **${byline}** ([${item.domain}](${item.url}))`,
            };
          };

          const entries = items.map(toEntry);
          const first = entries[0];
          const session = get().getActiveSession();

          let targetPos = explicitPos;
          if (!targetPos && parentCardId) {
            const parentRect = getAbsolutePos(
              parentCardId,
              session.cardLayouts,
              session.groups
            );
            targetPos = {
              x: Math.round(parentRect.x + parentRect.width + 78),
              y: Math.round(parentRect.y + 40),
            };
          }
          if (!targetPos) {
            const maxRight = Object.keys(session.cardLayouts).reduce(
              (acc, id) => {
                const abs = getAbsolutePos(
                  id,
                  session.cardLayouts,
                  session.groups
                );
                return Math.max(acc, abs.x + abs.width);
              },
              120
            );
            targetPos = {
              x: Math.min(maxRight + 50, 1400),
              y: 110 + (session.sources.length % 4) * 90,
            };
          }

          pushCheckpointInternal(`create stacked web note "${cleanQuery}"`);

          const totalWords = entries.reduce(
            (sum, e) => sum + e.sentence.split(/\s+/).filter(Boolean).length,
            0
          );

          const newSource: EvidenceSource = {
            id: uid("src-stack"),
            title: `“${cleanQuery}” in sentences`,
            url: first.url,
            domain: first.domain,
            sourceKind: "web",
            excerpt: first.sentence,
            markdown: first.markdown,
            wordCount: totalWords,
            clippedAt: new Date().toISOString(),
            linkedSubgoalIds: [],
            pinnedToCanvas: true,
            outboundLinks: [],
            stackEntries: entries,
            activeStackIndex: 0,
            stackQuery: cleanQuery,
          };

          const settings = get().appSettings;
          updateActiveSession((cur) => {
            const nextLayouts: Record<string, CanvasCardLayout> = {
              ...cur.cardLayouts,
              [newSource.id]: {
                x: targetPos!.x,
                y: targetPos!.y,
                width: 390,
                height: 300,
                color: "white",
                notePanelOpen: settings.openBrowserNoteByDefault,
                spawnedFromId: parentCardId,
                manuallyMoved: false,
              },
            };

            let nextEdges = cur.edges;
            if (parentCardId) {
              const sRect = getAbsolutePos(
                parentCardId,
                nextLayouts,
                cur.groups
              );
              const tRect = getAbsolutePos(
                newSource.id,
                nextLayouts,
                cur.groups
              );
              const best = computeShortestHandles(sRect, tRect);
              nextEdges = [
                ...cur.edges,
                {
                  id: uid("edge"),
                  source: parentCardId,
                  target: newSource.id,
                  sourceHandle: best.sourceHandle,
                  targetHandle: best.targetHandle,
                  kind: "CITES",
                  label: "in sentences",
                },
              ];
            }

            const activeArchId = get().activeArchiveId;
            return {
              ...cur,
              sources: [newSource, ...cur.sources],
              archives: activeArchId
                ? (cur.archives || []).map((a) =>
                    a.id === activeArchId && !a.memberIds.includes(newSource.id)
                      ? { ...a, memberIds: [...a.memberIds, newSource.id] }
                      : a
                  )
                : cur.archives || [],
              cardLayouts: nextLayouts,
              edges: nextEdges,
            };
          });

          set({ selectedCanvasIds: [newSource.id] });
          return newSource;
        },

        appendSentencesToStackedWebNote: (sourceId, items) => {
          if (items.length === 0) return 0;
          const session = get().getActiveSession();
          const target = session.sources.find((s) => s.id === sourceId);
          if (!target) return 0;

          const existing = target.stackEntries || [];
          const existingSet = new Set(
            existing.map((e) => e.sentence.toLowerCase().trim())
          );

          const query = target.stackQuery || items[0].query || target.title;
          const fresh: StackedWebEntry[] = [];
          for (const item of items) {
            const key = item.sentence.toLowerCase().trim();
            if (existingSet.has(key)) continue;
            existingSet.add(key);
            const byline = item.author
              ? `${item.author} · ${item.source_title}`
              : item.source_title;
            fresh.push({
              id: uid("wstack"),
              query,
              sentence: item.sentence,
              title: item.source_title,
              author: item.author,
              url: item.url,
              domain: item.domain,
              sourceKind: item.source_kind,
              published: item.published,
              markdown: `> "${item.sentence}"\n\n— **${byline}** ([${item.domain}](${item.url}))`,
            });
          }
          if (fresh.length === 0) return 0;

          pushCheckpointInternal("add sentences to stacked web note");
          const merged = [...existing, ...fresh];
          const newActiveIdx = existing.length;
          const active = merged[newActiveIdx] || merged[0];

          updateActiveSession((cur) => ({
            ...cur,
            sources: cur.sources.map((s) =>
              s.id === sourceId
                ? {
                    ...s,
                    stackEntries: merged,
                    activeStackIndex: newActiveIdx,
                    url: active.url,
                    domain: active.domain,
                    excerpt: active.sentence,
                    markdown: active.markdown,
                    wordCount: merged.reduce(
                      (sum, e) =>
                        sum + e.sentence.split(/\s+/).filter(Boolean).length,
                      0
                    ),
                  }
                : s
            ),
          }));

          set({ selectedCanvasIds: [sourceId] });
          return fresh.length;
        },

        cycleStackedWebNote: (sourceId, deltaOrIndex, absolute = false) => {
          updateActiveSession((cur) => ({
            ...cur,
            sources: cur.sources.map((s) => {
              if (s.id !== sourceId || !s.stackEntries || s.stackEntries.length <= 1) {
                return s;
              }
              const len = s.stackEntries.length;
              const curIdx = s.activeStackIndex ?? 0;
              const nextIdx = absolute
                ? Math.max(0, Math.min(len - 1, deltaOrIndex))
                : (curIdx + deltaOrIndex + len) % len;
              const active = s.stackEntries[nextIdx];
              return {
                ...s,
                activeStackIndex: nextIdx,
                url: active.url,
                domain: active.domain,
                excerpt: active.sentence,
                markdown: active.markdown,
              };
            }),
          }));
        },

        removeStackedWebEntry: (sourceId, entryId) => {
          const session = get().getActiveSession();
          const target = session.sources.find((s) => s.id === sourceId);
          if (!target?.stackEntries || target.stackEntries.length <= 1) return;

          pushCheckpointInternal("remove sentence from web stack");
          updateActiveSession((cur) => ({
            ...cur,
            sources: cur.sources.map((s) => {
              if (s.id !== sourceId || !s.stackEntries) return s;
              const remaining = s.stackEntries.filter((e) => e.id !== entryId);
              if (remaining.length === 0) return s;
              const nextIdx = Math.min(
                s.activeStackIndex ?? 0,
                remaining.length - 1
              );
              const active = remaining[nextIdx];
              return {
                ...s,
                stackEntries: remaining,
                activeStackIndex: nextIdx,
                url: active.url,
                domain: active.domain,
                excerpt: active.sentence,
                markdown: active.markdown,
              };
            }),
          }));
        },

        updateSourceNote: (sourceId, userNote) =>
          updateActiveSession((session) => ({
            ...session,
            sources: session.sources.map((s) =>
              s.id === sourceId ? { ...s, userNote } : s
            ),
          })),

        toggleSourceNotePanel: (sourceId) => {
          pushCheckpointInternal("toggle browser side note");
          updateActiveSession((session) => {
            const cur = session.cardLayouts[sourceId] || {
              x: 100,
              y: 100,
              width: 430,
              height: 410,
              color: "white" as CardColor,
            };
            const opening = !cur.notePanelOpen;
            return {
              ...session,
              cardLayouts: {
                ...session.cardLayouts,
                [sourceId]: {
                  ...cur,
                  notePanelOpen: opening,
                  collapsed: opening ? false : cur.collapsed,
                },
              },
            };
          });
          set({ selectedCanvasIds: [sourceId] });
        },

        promoteSourceNoteToCard: (sourceId) => {
          const session = get().getActiveSession();
          const src = session.sources.find((s) => s.id === sourceId);
          if (!src) return null;
          const text = (src.userNote || "").trim() || src.excerpt;
          return get().extractQuoteToNote(sourceId, text);
        },

        addSourceHighlight: (sourceId, text, color = "yellow") => {
          const clean = text.replace(/\s+/g, " ").trim().slice(0, 600);
          if (clean.length < 3) return null;
          const session = get().getActiveSession();
          const src = session.sources.find((s) => s.id === sourceId);
          if (!src) return null;

          const existing = (src.highlights || []).find(
            (h) => h.text.toLowerCase() === clean.toLowerCase()
          );
          if (existing) {
            if (existing.color !== color) {
              pushCheckpointInternal("recolor highlight");
              updateActiveSession((cur) => ({
                ...cur,
                sources: cur.sources.map((s) =>
                  s.id === sourceId
                    ? {
                        ...s,
                        highlights: (s.highlights || []).map((h) =>
                          h.id === existing.id ? { ...h, color } : h
                        ),
                      }
                    : s
                ),
              }));
            }
            return { ...existing, color };
          }

          pushCheckpointInternal("highlight text");
          const created: SourceHighlight = {
            id: uid("hl"),
            text: clean,
            color,
            createdAt: new Date().toISOString(),
          };
          updateActiveSession((cur) => ({
            ...cur,
            sources: cur.sources.map((s) =>
              s.id === sourceId
                ? {
                    ...s,
                    highlights: [...(s.highlights || []), created],
                  }
                : s
            ),
          }));
          return created;
        },

        removeSourceHighlight: (sourceId, highlightId) => {
          pushCheckpointInternal("remove highlight");
          updateActiveSession((cur) => ({
            ...cur,
            sources: cur.sources.map((s) =>
              s.id === sourceId
                ? {
                    ...s,
                    highlights: (s.highlights || []).filter(
                      (h) => h.id !== highlightId
                    ),
                  }
                : s
            ),
          }));
        },

        removeSource: (sourceId) => {
          pushCheckpointInternal("remove browser card");
          updateActiveSession((session) => {
            const nextLayouts = { ...session.cardLayouts };
            delete nextLayouts[sourceId];
            return {
              ...session,
              sources: session.sources.filter((s) => s.id !== sourceId),
              cardLayouts: nextLayouts,
              edges: session.edges.filter(
                (e) => e.source !== sourceId && e.target !== sourceId
              ),
            };
          });
          const cur = get();
          const sel = cur.selectedItem;
          set({
            selectedItem: sel?.type === "source" && sel.id === sourceId ? null : sel,
            selectedCanvasIds: cur.selectedCanvasIds.filter((id) => id !== sourceId),
            connectFromCardId:
              cur.connectFromCardId === sourceId ? null : cur.connectFromCardId,
          });
        },

        linkSourceToSubgoal: (sourceId, subgoalId) =>
          updateActiveSession((session) => ({
            ...session,
            sources: session.sources.map((s) =>
              s.id === sourceId
                ? {
                    ...s,
                    linkedSubgoalIds: s.linkedSubgoalIds.includes(subgoalId)
                      ? s.linkedSubgoalIds
                      : [...s.linkedSubgoalIds, subgoalId],
                  }
                : s
            ),
          })),

        createFieldNote: (title, linkedSubgoalId, pos) => {
          pushCheckpointInternal("new note");
          const session = get().getActiveSession();
          const num = session.notes.length + 1;
          const defaultColor = get().appSettings.defaultNoteColor || "sage";
          const noteColor = pos?.color || defaultColor;
          const note: FieldNote = {
            id: uid("note"),
            title: title || `Note ${num}`,
            html: `<p>Write your synthesis and key takeaways here...</p>`,
            plainText: "Write your synthesis and key takeaways here...",
            tags: [],
            color: noteColor,
            linkedSubgoalId:
              linkedSubgoalId || session.subgoals.find((s) => !s.completed)?.id,
            citedSourceIds: [],
            pinnedToCanvas: true,
            updatedAt: new Date().toISOString(),
          };

          const baseX = pos?.x ?? 180 + (session.notes.length % 5) * 60;
          const baseY = pos?.y ?? 580 + (session.notes.length % 4) * 45;

          updateActiveSession((cur) => {
            let nextLayouts: Record<string, CanvasCardLayout> = {
              ...cur.cardLayouts,
              [note.id]: {
                x: baseX,
                y: baseY,
                width: 310,
                height: 260,
                color: noteColor,
                spawnedFromId: pos?.spawnedFromId,
                manuallyMoved: false,
              },
            };
            if (pos?.spawnedFromId) {
              nextLayouts = stackSpawnedSiblings(
                pos.spawnedFromId,
                nextLayouts,
                cur.groups
              );
            }
            const activeArchId = get().activeArchiveId;
            return {
              ...cur,
              notes: [note, ...cur.notes],
              archives: activeArchId
                ? (cur.archives || []).map((a) =>
                    a.id === activeArchId && !a.memberIds.includes(note.id)
                      ? { ...a, memberIds: [...a.memberIds, note.id] }
                      : a
                  )
                : cur.archives || [],
              cardLayouts: nextLayouts,
            };
          });
          set({
            selectedCanvasIds: [note.id],
            selectedItem: { type: "note", id: note.id },
          });
          return note;
        },

        spawnLinkedNoteFromCard: (parentCardId, backwards = false) => {
          const session = get().getActiveSession();
          const parentRect = getAbsolutePos(
            parentCardId,
            session.cardLayouts,
            session.groups
          );
          const x = backwards
            ? Math.round(parentRect.x - 380)
            : Math.round(parentRect.x + parentRect.width + 78);
          const note = get().createFieldNote(
            backwards ? "Premise / Prerequisite" : "Follow-up Claim",
            undefined,
            {
              x,
              y: Math.round(parentRect.y + 9999),
              color: backwards ? "lavender" : "sage",
              spawnedFromId: backwards ? undefined : parentCardId,
            }
          );

          updateActiveSession((cur) => ({
            ...cur,
            edges: [
              ...cur.edges,
              {
                id: uid("edge"),
                source: backwards ? note.id : parentCardId,
                target: backwards ? parentCardId : note.id,
                kind: backwards ? "SUPPORTS" : "DERIVES",
                label: backwards ? "supports" : "implies",
              },
            ],
          }));
          set({ rightPanelOpen: true });
          return note;
        },

        extractQuoteToNote: (sourceCardId, quoteText) => {
          pushCheckpointInternal("extract quote");
          const session = get().getActiveSession();
          const src = session.sources.find((s) => s.id === sourceCardId);
          const parentRect = getAbsolutePos(
            sourceCardId,
            session.cardLayouts,
            session.groups
          );

          const rawClean = (quoteText || src?.excerpt || src?.title || "Excerpt")
            .replace(/\s+/g, " ")
            .trim()
            .slice(0, 600);
          const safeQuoteHtml = escapeHtml(rawClean);
          const shortTitle =
            rawClean.length > 42 ? `${rawClean.slice(0, 39)}...` : rawClean;

          const note: FieldNote = {
            id: uid("note"),
            title: shortTitle || `Excerpt from ${src?.title || "Source"}`,
            html: `<blockquote><p><mark>${safeQuoteHtml}</mark></p></blockquote><p><strong>My synthesis:</strong> </p>`,
            plainText: `${rawClean} — My synthesis:`,
            tags: ["excerpt"],
            linkedSubgoalId: src?.linkedSubgoalIds[0],
            citedSourceIds: src ? [src.id] : [],
            pinnedToCanvas: true,
            updatedAt: new Date().toISOString(),
          };

          updateActiveSession((cur) => {
            const rawLayouts: Record<string, CanvasCardLayout> = {
              ...cur.cardLayouts,
              [note.id]: {
                x: Math.round(parentRect.x + parentRect.width + 78),
                y: Math.round(parentRect.y + 9999),
                width: 320,
                height: 250,
                color: "yellow",
                spawnedFromId: sourceCardId,
                manuallyMoved: false,
              },
            };
            const stacked = stackSpawnedSiblings(
              sourceCardId,
              rawLayouts,
              cur.groups
            );
            const activeArchId = get().activeArchiveId;
            return {
              ...cur,
              notes: [note, ...cur.notes],
              archives: activeArchId
                ? (cur.archives || []).map((a) =>
                    a.id === activeArchId && !a.memberIds.includes(note.id)
                      ? { ...a, memberIds: [...a.memberIds, note.id] }
                      : a
                  )
                : cur.archives || [],
              cardLayouts: stacked,
              edges: [
                ...cur.edges,
                {
                  id: uid("edge"),
                  source: sourceCardId,
                  target: note.id,
                  kind: "CITES",
                  label: "excerpt",
                },
              ],
            };
          });

          set({
            selectedCanvasIds: [note.id],
            selectedItem: { type: "note", id: note.id },
            rightPanelOpen: true,
          });
          return note;
        },

        updateFieldNote: (noteId, patch) =>
          updateActiveSession((session) => {
            let edges = session.edges;
            if (patch.citedSourceIds) {
              for (const srcId of patch.citedSourceIds) {
                const hasEdge = edges.some(
                  (e) =>
                    (e.source === noteId && e.target === srcId) ||
                    (e.source === srcId && e.target === noteId)
                );
                if (!hasEdge) {
                  edges = [
                    ...edges,
                    {
                      id: uid("edge"),
                      source: srcId,
                      target: noteId,
                      kind: "CITES",
                      label: "cites",
                    },
                  ];
                }
              }
            }
            const nextLayouts =
              patch.color !== undefined && session.cardLayouts[noteId]
                ? {
                    ...session.cardLayouts,
                    [noteId]: {
                      ...session.cardLayouts[noteId],
                      color: patch.color,
                    },
                  }
                : session.cardLayouts;
            return {
              ...session,
              edges,
              cardLayouts: nextLayouts,
              notes: session.notes.map((n) => {
                if (n.id !== noteId) return n;
                const nextHtml = patch.html ?? n.html;
                return {
                  ...n,
                  ...patch,
                  html: nextHtml,
                  plainText:
                    patch.html !== undefined ? stripHtml(nextHtml) : n.plainText,
                  updatedAt: new Date().toISOString(),
                };
              }),
            };
          }),

        createImageNode: (title, src, opts) => {
          pushCheckpointInternal("add image");
          const session = get().getActiveSession();
          const num = (session.images || []).length + 1;
          const img: CanvasImageModel = {
            id: uid("img"),
            title: title || `Image ${num}`,
            src,
            caption: opts?.caption || "",
            naturalWidth: opts?.naturalWidth,
            naturalHeight: opts?.naturalHeight,
            createdAt: new Date().toISOString(),
          };
          const aspect =
            opts?.naturalWidth && opts?.naturalHeight
              ? opts.naturalWidth / opts.naturalHeight
              : 1.35;
          const width = Math.round(opts?.width ?? Math.min(460, Math.max(260, 340)));
          const height = Math.round(
            opts?.height ?? Math.min(460, Math.max(200, Math.round(width / aspect) + 46))
          );
          const baseX = opts?.x ?? 220 + ((session.images || []).length % 5) * 55;
          const baseY = opts?.y ?? 200 + ((session.images || []).length % 4) * 50;

          updateActiveSession((cur) => {
            const activeArchId = get().activeArchiveId;
            return {
              ...cur,
              images: [img, ...(cur.images || [])],
              archives: activeArchId
                ? (cur.archives || []).map((a) =>
                    a.id === activeArchId && !a.memberIds.includes(img.id)
                      ? { ...a, memberIds: [...a.memberIds, img.id] }
                      : a
                  )
                : cur.archives || [],
              cardLayouts: {
                ...cur.cardLayouts,
                [img.id]: {
                  x: baseX,
                  y: baseY,
                  width,
                  height,
                  color: "white",
                  manuallyMoved: false,
                },
              },
            };
          });
          set({ selectedCanvasIds: [img.id] });
          return img;
        },

        updateImageNode: (imageId, patch) =>
          updateActiveSession((session) => ({
            ...session,
            images: (session.images || []).map((img) =>
              img.id === imageId ? { ...img, ...patch } : img
            ),
          })),

        deleteImageNode: (imageId) => {
          pushCheckpointInternal("delete image");
          updateActiveSession((session) => {
            const nextLayouts = { ...session.cardLayouts };
            delete nextLayouts[imageId];
            return {
              ...session,
              images: (session.images || []).filter((img) => img.id !== imageId),
              archives: (session.archives || []).map((a) => ({
                ...a,
                memberIds: a.memberIds.filter((mid) => mid !== imageId),
              })),
              cardLayouts: nextLayouts,
              edges: session.edges.filter(
                (e) => e.source !== imageId && e.target !== imageId
              ),
            };
          });
          const sel = get().selectedItem;
          if (sel?.type === "image" && sel.id === imageId) {
            set({ selectedItem: null });
          }
        },

        createPdfNode: (opts) => {
          pushCheckpointInternal("add PDF");
          const session = get().getActiveSession();
          const num = (session.pdfs || []).length + 1;
          const pdf: PdfNodeModel = {
            id: uid("pdf"),
            title: opts?.title?.trim() || `PDF Document ${num}`,
            src: opts?.src || "",
            fileName: opts?.fileName || "",
            pageCount: opts?.pageCount || 0,
            currentPage: 1,
            zoom: 1,
            highlights: [],
            userNote: "",
            extractedText: opts?.extractedText || "",
            createdAt: new Date().toISOString(),
          };
          const baseX = opts?.x ?? 200 + ((session.pdfs || []).length % 4) * 56;
          const baseY = opts?.y ?? 140 + ((session.pdfs || []).length % 4) * 48;

          updateActiveSession((cur) => {
            const activeArchId = get().activeArchiveId;
            return {
              ...cur,
              pdfs: [pdf, ...(cur.pdfs || [])],
              archives: activeArchId
                ? (cur.archives || []).map((a) =>
                    a.id === activeArchId && !a.memberIds.includes(pdf.id)
                      ? { ...a, memberIds: [...a.memberIds, pdf.id] }
                      : a
                  )
                : cur.archives || [],
              cardLayouts: {
                ...cur.cardLayouts,
                [pdf.id]: {
                  x: baseX,
                  y: baseY,
                  width: 460,
                  height: 580,
                  color: "white",
                  manuallyMoved: false,
                },
              },
            };
          });
          set({ selectedCanvasIds: [pdf.id] });
          return pdf;
        },

        updatePdfNode: (pdfId, patch) =>
          updateActiveSession((session) => ({
            ...session,
            pdfs: (session.pdfs || []).map((p) =>
              p.id === pdfId ? { ...p, ...patch } : p
            ),
          })),

        deletePdfNode: (pdfId) => {
          pushCheckpointInternal("delete PDF");
          updateActiveSession((session) => {
            const nextLayouts = { ...session.cardLayouts };
            delete nextLayouts[pdfId];
            return {
              ...session,
              pdfs: (session.pdfs || []).filter((p) => p.id !== pdfId),
              archives: (session.archives || []).map((a) => ({
                ...a,
                memberIds: a.memberIds.filter((mid) => mid !== pdfId),
              })),
              cardLayouts: nextLayouts,
              edges: session.edges.filter(
                (e) => e.source !== pdfId && e.target !== pdfId
              ),
            };
          });
          const sel = get().selectedItem;
          if (sel?.type === "pdf" && sel.id === pdfId) {
            set({ selectedItem: null });
          }
        },

        addPdfHighlight: (pdfId, highlight) => {
          const clean = highlight.text.trim();
          if (!clean) return null;
          pushCheckpointInternal("highlight PDF text");
          const created: PdfHighlight = {
            id: uid("pdfhl"),
            page: highlight.page,
            text: clean,
            color: highlight.color,
            rects: highlight.rects || [],
            note: highlight.note,
            createdAt: new Date().toISOString(),
          };
          updateActiveSession((session) => ({
            ...session,
            pdfs: (session.pdfs || []).map((p) =>
              p.id === pdfId
                ? { ...p, highlights: [...(p.highlights || []), created] }
                : p
            ),
          }));
          return created;
        },

        removePdfHighlight: (pdfId, highlightId) => {
          pushCheckpointInternal("remove PDF highlight");
          updateActiveSession((session) => ({
            ...session,
            pdfs: (session.pdfs || []).map((p) =>
              p.id === pdfId
                ? {
                    ...p,
                    highlights: (p.highlights || []).filter(
                      (h) => h.id !== highlightId
                    ),
                  }
                : p
            ),
          }));
        },

        extractPdfQuoteToNote: (pdfId, page, text) => {
          const clean = text.trim();
          if (!clean) return null;
          const session = get().getActiveSession();
          const pdf = (session.pdfs || []).find((p) => p.id === pdfId);
          if (!pdf) return null;

          pushCheckpointInternal(`extract quote from "${pdf.title}"`);
          const pdfAbs = getAbsolutePos(pdfId, session.cardLayouts, session.groups);
          const noteId = uid("note");
          const defaultColor = get().appSettings.defaultNoteColor || "sage";
          const safeQuote = escapeHtml(clean);
          const html = `<blockquote><p>${safeQuote}</p></blockquote><p><em>Source: ${escapeHtml(pdf.title)} (p. ${page})</em></p><p></p>`;
          const note: FieldNote = {
            id: noteId,
            title: `${pdf.title} · p.${page}`,
            html,
            plainText: `${clean}\nSource: ${pdf.title} (p. ${page})`,
            tags: ["pdf-excerpt"],
            color: defaultColor,
            citedSourceIds: [],
            pinnedToCanvas: true,
            updatedAt: new Date().toISOString(),
          };
          const noteX = Math.round(pdfAbs.x + pdfAbs.width + 64);
          const existingCount = session.edges.filter(
            (e) => e.source === pdfId
          ).length;
          const noteY = Math.round(pdfAbs.y + existingCount * 42);

          updateActiveSession((cur) => {
            const activeArchId = get().activeArchiveId;
            return {
              ...cur,
              notes: [note, ...cur.notes],
              archives: activeArchId
                ? (cur.archives || []).map((a) =>
                    a.id === activeArchId && !a.memberIds.includes(note.id)
                      ? { ...a, memberIds: [...a.memberIds, note.id] }
                      : a
                  )
                : cur.archives || [],
              cardLayouts: {
                ...cur.cardLayouts,
                [note.id]: {
                  x: noteX,
                  y: noteY,
                  width: 340,
                  height: 240,
                  color: defaultColor,
                  spawnedFromId: pdfId,
                  manuallyMoved: false,
                },
              },
              edges: [
                ...cur.edges,
                {
                  id: uid("edge"),
                  source: pdfId,
                  target: note.id,
                  sourceHandle: "right",
                  targetHandle: "left",
                  kind: "CITES",
                  label: `quote p.${page}`,
                },
              ],
            };
          });
          set({
            selectedCanvasIds: [note.id],
            selectedItem: { type: "note", id: note.id },
          });
          return note;
        },

        spawnImageFromPdf: (pdfId, page, title, src, dims) => {
          const session = get().getActiveSession();
          const pdf = (session.pdfs || []).find((p) => p.id === pdfId);
          if (!pdf) return null;

          pushCheckpointInternal(`extract image from "${pdf.title}"`);
          const pdfAbs = getAbsolutePos(pdfId, session.cardLayouts, session.groups);
          const img: CanvasImageModel = {
            id: uid("img"),
            title: title || `${pdf.title} · Fig p.${page}`,
            src,
            caption: `Extracted from ${pdf.title} (page ${page})`,
            naturalWidth: dims?.naturalWidth,
            naturalHeight: dims?.naturalHeight,
            createdAt: new Date().toISOString(),
          };
          const aspect =
            dims?.naturalWidth && dims?.naturalHeight
              ? dims.naturalWidth / dims.naturalHeight
              : 1.35;
          const width = Math.round(Math.min(460, Math.max(260, 340)));
          const height = Math.round(
            Math.min(460, Math.max(200, Math.round(width / aspect) + 46))
          );
          const existingCount = session.edges.filter(
            (e) => e.source === pdfId
          ).length;
          const imgX = Math.round(pdfAbs.x + pdfAbs.width + 64);
          const imgY = Math.round(pdfAbs.y + existingCount * 46);

          updateActiveSession((cur) => {
            const activeArchId = get().activeArchiveId;
            return {
              ...cur,
              images: [img, ...(cur.images || [])],
              archives: activeArchId
                ? (cur.archives || []).map((a) =>
                    a.id === activeArchId && !a.memberIds.includes(img.id)
                      ? { ...a, memberIds: [...a.memberIds, img.id] }
                      : a
                  )
                : cur.archives || [],
              cardLayouts: {
                ...cur.cardLayouts,
                [img.id]: {
                  x: imgX,
                  y: imgY,
                  width,
                  height,
                  color: "white",
                  spawnedFromId: pdfId,
                  manuallyMoved: false,
                },
              },
              edges: [
                ...cur.edges,
                {
                  id: uid("edge"),
                  source: pdfId,
                  target: img.id,
                  sourceHandle: "right",
                  targetHandle: "left",
                  kind: "DERIVES",
                  label: `fig p.${page}`,
                },
              ],
            };
          });
          set({ selectedCanvasIds: [img.id] });
          return img;
        },

        moveItemToFolder: (
          kind,
          itemId,
          sourceCaseId,
          targetCaseId,
          targetArchiveId
        ) => {
          const state = get();
          const srcCaseDef = state.cases.find((c) => c.id === sourceCaseId);
          const dstCaseDef = state.cases.find((c) => c.id === targetCaseId);
          if (!srcCaseDef || !dstCaseDef) return false;

          const srcSession =
            state.sessions[sourceCaseId] || createInitialSession(srcCaseDef);
          const sameCase = sourceCaseId === targetCaseId;
          const dstSession = sameCase
            ? srcSession
            : state.sessions[targetCaseId] || createInitialSession(dstCaseDef);

          // Prevent moving an archive into itself or one of its own descendants
          if (kind === "archive" && sameCase && targetArchiveId) {
            if (targetArchiveId === itemId) return false;
            const byId = new Map((srcSession.archives || []).map((a) => [a.id, a]));
            let cur = byId.get(targetArchiveId);
            const seen = new Set<string>();
            while (cur && !seen.has(cur.id)) {
              seen.add(cur.id);
              if (cur.parentArchiveId === itemId) return false;
              cur = cur.parentArchiveId ? byId.get(cur.parentArchiveId) : undefined;
            }
          }

          if (kind === "archive") {
            const arch = (srcSession.archives || []).find((a) => a.id === itemId);
            if (!arch) return false;
            if (sameCase && (arch.parentArchiveId ?? null) === targetArchiveId) {
              return false;
            }

            if (sameCase) {
              const nextArchives = (srcSession.archives || []).map((a) => {
                let members = a.memberIds.filter((m) => m !== itemId);
                if (targetArchiveId && a.id === targetArchiveId && !members.includes(itemId)) {
                  members = [...members, itemId];
                }
                if (a.id === itemId) {
                  return {
                    ...a,
                    parentArchiveId: targetArchiveId,
                    memberIds: members,
                    updatedAt: new Date().toISOString(),
                  };
                }
                return { ...a, memberIds: members };
              });
              const nextLayouts = { ...srcSession.cardLayouts };
              if (nextLayouts[itemId]) {
                nextLayouts[itemId] = { ...nextLayouts[itemId], groupId: undefined };
              }
              set({
                sessions: {
                  ...state.sessions,
                  [sourceCaseId]: {
                    ...srcSession,
                    archives: nextArchives,
                    cardLayouts: nextLayouts,
                    lastUpdated: new Date().toISOString(),
                  },
                },
              });
              triggerVaultSync();
              return true;
            }

            // Cross-folder archive move: collect the archive and all nested descendant archives + member IDs
            const archById = new Map((srcSession.archives || []).map((a) => [a.id, a]));
            const movedArchIds = new Set<string>();
            const movedMemberIds = new Set<string>();
            const collect = (aid: string) => {
              if (movedArchIds.has(aid)) return;
              movedArchIds.add(aid);
              const node = archById.get(aid);
              if (!node) return;
              for (const mid of node.memberIds) {
                movedMemberIds.add(mid);
                if (archById.has(mid)) collect(mid);
              }
            };
            collect(itemId);
            const allMovedIds = new Set<string>([...movedArchIds, ...movedMemberIds]);

            const movedNotes = srcSession.notes.filter((n) => allMovedIds.has(n.id));
            const movedSources = srcSession.sources.filter((s) => allMovedIds.has(s.id));
            const movedGoals = (srcSession.goals || []).filter((g) => allMovedIds.has(g.id));
            const movedFlashcards = (srcSession.flashcards || []).filter((f) => allMovedIds.has(f.id));
            const movedImages = (srcSession.images || []).filter((i) => allMovedIds.has(i.id));
            const movedPdfs = (srcSession.pdfs || []).filter((p) => allMovedIds.has(p.id));
            const movedSymlinks = (srcSession.symlinks || []).filter((sy) => allMovedIds.has(sy.id));
            const movedArchives = (srcSession.archives || [])
              .filter((a) => movedArchIds.has(a.id))
              .map((a) =>
                a.id === itemId ? { ...a, parentArchiveId: targetArchiveId } : a
              );
            const movedEdges = srcSession.edges.filter(
              (e) => allMovedIds.has(e.source) && allMovedIds.has(e.target)
            );
            const movedLayouts: Record<string, CanvasCardLayout> = {};
            const nextSrcLayouts = { ...srcSession.cardLayouts };
            for (const id of allMovedIds) {
              if (nextSrcLayouts[id]) {
                movedLayouts[id] =
                  id === itemId
                    ? { ...nextSrcLayouts[id], groupId: undefined }
                    : nextSrcLayouts[id];
                delete nextSrcLayouts[id];
              }
            }

            const updatedSrc: CaseSessionState = {
              ...srcSession,
              notes: srcSession.notes.filter((n) => !allMovedIds.has(n.id)),
              sources: srcSession.sources.filter((s) => !allMovedIds.has(s.id)),
              goals: (srcSession.goals || []).filter((g) => !allMovedIds.has(g.id)),
              flashcards: (srcSession.flashcards || []).filter((f) => !allMovedIds.has(f.id)),
              images: (srcSession.images || []).filter((i) => !allMovedIds.has(i.id)),
              pdfs: (srcSession.pdfs || []).filter((p) => !allMovedIds.has(p.id)),
              symlinks: (srcSession.symlinks || []).filter((sy) => !allMovedIds.has(sy.id)),
              archives: (srcSession.archives || [])
                .filter((a) => !movedArchIds.has(a.id))
                .map((a) => ({
                  ...a,
                  memberIds: a.memberIds.filter((m) => !allMovedIds.has(m)),
                })),
              edges: srcSession.edges.filter(
                (e) => !allMovedIds.has(e.source) && !allMovedIds.has(e.target)
              ),
              cardLayouts: nextSrcLayouts,
              lastUpdated: new Date().toISOString(),
            };

            const updatedDstArchives = (dstSession.archives || []).map((a) =>
              targetArchiveId && a.id === targetArchiveId && !a.memberIds.includes(itemId)
                ? { ...a, memberIds: [...a.memberIds, itemId] }
                : a
            );
            const updatedDst: CaseSessionState = {
              ...dstSession,
              notes: [...movedNotes, ...dstSession.notes],
              sources: [...movedSources, ...dstSession.sources],
              goals: [...movedGoals, ...(dstSession.goals || [])],
              flashcards: [...movedFlashcards, ...(dstSession.flashcards || [])],
              images: [...movedImages, ...(dstSession.images || [])],
              pdfs: [...movedPdfs, ...(dstSession.pdfs || [])],
              symlinks: [...movedSymlinks, ...(dstSession.symlinks || [])],
              archives: [...updatedDstArchives, ...movedArchives],
              edges: [...dstSession.edges, ...movedEdges],
              cardLayouts: { ...dstSession.cardLayouts, ...movedLayouts },
              lastUpdated: new Date().toISOString(),
            };

            set({
              sessions: {
                ...state.sessions,
                [sourceCaseId]: updatedSrc,
                [targetCaseId]: updatedDst,
              },
              ...(state.activeCaseId === sourceCaseId &&
              state.activeArchiveId &&
              movedArchIds.has(state.activeArchiveId)
                ? { activeArchiveId: null }
                : {}),
            });
            triggerVaultSync();
            return true;
          }

          // Moving a single item (note, source, goal, flashcard, image)
          if (sameCase) {
            const currentOwner =
              (srcSession.archives || []).find((a) => a.memberIds.includes(itemId))?.id ?? null;
            if (currentOwner === targetArchiveId) return false;

            const nextArchives = (srcSession.archives || []).map((a) => {
              const filtered = a.memberIds.filter((m) => m !== itemId);
              if (targetArchiveId && a.id === targetArchiveId) {
                return { ...a, memberIds: [...filtered, itemId] };
              }
              return { ...a, memberIds: filtered };
            });
            const nextLayouts = { ...srcSession.cardLayouts };
            if (nextLayouts[itemId]) {
              nextLayouts[itemId] = { ...nextLayouts[itemId], groupId: undefined };
            }
            set({
              sessions: {
                ...state.sessions,
                [sourceCaseId]: {
                  ...srcSession,
                  archives: nextArchives,
                  cardLayouts: nextLayouts,
                  lastUpdated: new Date().toISOString(),
                },
              },
            });
            triggerVaultSync();
            return true;
          }

          // Cross-folder single item move
          const movedLayout = srcSession.cardLayouts[itemId]
            ? { ...srcSession.cardLayouts[itemId], groupId: undefined }
            : { x: 180, y: 180, width: 320, height: 260, color: "sage" as CardColor };
          const nextSrcLayouts = { ...srcSession.cardLayouts };
          delete nextSrcLayouts[itemId];

          let nextSrc = {
            ...srcSession,
            archives: (srcSession.archives || []).map((a) => ({
              ...a,
              memberIds: a.memberIds.filter((m) => m !== itemId),
            })),
            edges: srcSession.edges.filter(
              (e) => e.source !== itemId && e.target !== itemId
            ),
            cardLayouts: nextSrcLayouts,
            lastUpdated: new Date().toISOString(),
          };

          let nextDst = {
            ...dstSession,
            archives: (dstSession.archives || []).map((a) =>
              targetArchiveId && a.id === targetArchiveId && !a.memberIds.includes(itemId)
                ? { ...a, memberIds: [...a.memberIds, itemId] }
                : a
            ),
            cardLayouts: { ...dstSession.cardLayouts, [itemId]: movedLayout },
            lastUpdated: new Date().toISOString(),
          };

          if (kind === "note") {
            const item = srcSession.notes.find((n) => n.id === itemId);
            if (!item) return false;
            nextSrc = { ...nextSrc, notes: srcSession.notes.filter((n) => n.id !== itemId) };
            nextDst = { ...nextDst, notes: [item, ...dstSession.notes] };
          } else if (kind === "source") {
            const item = srcSession.sources.find((s) => s.id === itemId);
            if (!item) return false;
            nextSrc = { ...nextSrc, sources: srcSession.sources.filter((s) => s.id !== itemId) };
            nextDst = { ...nextDst, sources: [item, ...dstSession.sources] };
          } else if (kind === "goal") {
            const item = (srcSession.goals || []).find((g) => g.id === itemId);
            if (!item) return false;
            nextSrc = { ...nextSrc, goals: (srcSession.goals || []).filter((g) => g.id !== itemId) };
            nextDst = { ...nextDst, goals: [item, ...(dstSession.goals || [])] };
          } else if (kind === "flashcard") {
            const item = (srcSession.flashcards || []).find((f) => f.id === itemId);
            if (!item) return false;
            nextSrc = {
              ...nextSrc,
              flashcards: (srcSession.flashcards || []).filter((f) => f.id !== itemId),
            };
            nextDst = { ...nextDst, flashcards: [item, ...(dstSession.flashcards || [])] };
          } else if (kind === "image") {
            const item = (srcSession.images || []).find((i) => i.id === itemId);
            if (!item) return false;
            nextSrc = { ...nextSrc, images: (srcSession.images || []).filter((i) => i.id !== itemId) };
            nextDst = { ...nextDst, images: [item, ...(dstSession.images || [])] };
          } else if (kind === "pdf") {
            const item = (srcSession.pdfs || []).find((p) => p.id === itemId);
            if (!item) return false;
            nextSrc = { ...nextSrc, pdfs: (srcSession.pdfs || []).filter((p) => p.id !== itemId) };
            nextDst = { ...nextDst, pdfs: [item, ...(dstSession.pdfs || [])] };
          } else if (kind === "symlink") {
            const item = (srcSession.symlinks || []).find((sy) => sy.id === itemId);
            if (!item) return false;
            nextSrc = { ...nextSrc, symlinks: (srcSession.symlinks || []).filter((sy) => sy.id !== itemId) };
            nextDst = { ...nextDst, symlinks: [item, ...(dstSession.symlinks || [])] };
          }

          set({
            sessions: {
              ...state.sessions,
              [sourceCaseId]: nextSrc,
              [targetCaseId]: nextDst,
            },
            ...(state.selectedItem?.id === itemId && state.activeCaseId === sourceCaseId
              ? { selectedItem: null }
              : {}),
          });
          triggerVaultSync();
          return true;
        },

        cloneSource: (sourceId, opts) => {
          const state = get();
          const activeCaseId = state.activeCaseId;
          const activeSession = state.getActiveSession();
          const original = activeSession.sources.find((s) => s.id === sourceId);
          if (!original) return null;

          const destCaseId = opts?.targetCaseId ?? activeCaseId;
          const destCaseDef = state.cases.find((c) => c.id === destCaseId);
          if (!destCaseDef) return null;

          const sameCase = destCaseId === activeCaseId;
          const destArchiveId =
            opts?.targetArchiveId !== undefined
              ? opts.targetArchiveId
              : sameCase
                ? state.activeArchiveId
                : null;

          const origOwnerArchive =
            (activeSession.archives || []).find((a) => a.memberIds.includes(sourceId))?.id ?? null;
          const sameScope = sameCase && destArchiveId === origOwnerArchive;

          const cloned: EvidenceSource = {
            ...JSON.parse(JSON.stringify(original)),
            id: uid("src"),
            title:
              opts?.title ||
              (sameScope ? `${original.title} (Copy)` : original.title),
            clippedAt: new Date().toISOString(),
          };

          const origLayout = activeSession.cardLayouts[sourceId];
          const origAbs = origLayout
            ? getAbsolutePos(sourceId, activeSession.cardLayouts, activeSession.groups)
            : { x: 160, y: 140, width: 420, height: 390 };

          if (sameCase) {
            pushCheckpointInternal(`clone "${original.title}"`);
            updateActiveSession((session) => {
              const count = session.sources.length;
              const x =
                opts?.x ??
                (sameScope ? Math.round(origAbs.x + 54) : 120 + (count % 4) * 56);
              const y =
                opts?.y ??
                (sameScope ? Math.round(origAbs.y + 54) : 120 + (count % 4) * 44);
              const nextArchives = destArchiveId
                ? (session.archives || []).map((a) =>
                    a.id === destArchiveId && !a.memberIds.includes(cloned.id)
                      ? { ...a, memberIds: [...a.memberIds, cloned.id] }
                      : a
                  )
                : session.archives || [];

              return {
                ...session,
                sources: [cloned, ...session.sources],
                archives: nextArchives,
                cardLayouts: {
                  ...session.cardLayouts,
                  [cloned.id]: {
                    x,
                    y,
                    width: origLayout?.width ?? 420,
                    height: origLayout?.height ?? 390,
                    color: origLayout?.color ?? "white",
                    manuallyMoved: true,
                  },
                },
              };
            });
            return cloned;
          }

          // Clone into another vault folder (case)
          const dstSession =
            state.sessions[destCaseId] || createInitialSession(destCaseDef);
          const count = dstSession.sources.length;
          const x = opts?.x ?? 120 + (count % 4) * 56;
          const y = opts?.y ?? 120 + (count % 4) * 44;
          const nextDstArchives = destArchiveId
            ? (dstSession.archives || []).map((a) =>
                a.id === destArchiveId && !a.memberIds.includes(cloned.id)
                  ? { ...a, memberIds: [...a.memberIds, cloned.id] }
                  : a
              )
            : dstSession.archives || [];

          set({
            sessions: {
              ...state.sessions,
              [destCaseId]: {
                ...dstSession,
                sources: [cloned, ...dstSession.sources],
                archives: nextDstArchives,
                cardLayouts: {
                  ...dstSession.cardLayouts,
                  [cloned.id]: {
                    x,
                    y,
                    width: origLayout?.width ?? 420,
                    height: origLayout?.height ?? 390,
                    color: origLayout?.color ?? "white",
                    manuallyMoved: true,
                  },
                },
                lastUpdated: new Date().toISOString(),
              },
            },
          });
          triggerVaultSync();
          return cloned;
        },

        createSymlinkNode: (targetKind, targetId, opts) => {
          const state = get();
          const targetCaseId = opts?.targetCaseId ?? state.activeCaseId;
          const targetCaseDef = state.cases.find((c) => c.id === targetCaseId);
          if (!targetCaseDef) return null;
          const targetSession =
            state.sessions[targetCaseId] || createInitialSession(targetCaseDef);

          // Verify target exists
          const exists =
            (targetKind === "note" && targetSession.notes.some((n) => n.id === targetId)) ||
            (targetKind === "source" && targetSession.sources.some((s) => s.id === targetId)) ||
            (targetKind === "goal" && (targetSession.goals || []).some((g) => g.id === targetId)) ||
            (targetKind === "flashcard" && (targetSession.flashcards || []).some((f) => f.id === targetId)) ||
            (targetKind === "image" && (targetSession.images || []).some((i) => i.id === targetId)) ||
            (targetKind === "pdf" && (targetSession.pdfs || []).some((p) => p.id === targetId)) ||
            (targetKind === "archive" && (targetSession.archives || []).some((a) => a.id === targetId));
          if (!exists) return null;

          const destCaseId = opts?.destCaseId ?? state.activeCaseId;
          const destCaseDef = state.cases.find((c) => c.id === destCaseId);
          if (!destCaseDef) return null;

          const sameAsActive = destCaseId === state.activeCaseId;
          const destArchiveId =
            opts?.destArchiveId !== undefined
              ? opts.destArchiveId
              : sameAsActive
                ? state.activeArchiveId
                : null;

          const sym: SymlinkNodeModel = {
            id: uid("sym"),
            targetCaseId,
            targetId,
            targetKind,
            alias: opts?.alias,
            createdAt: new Date().toISOString(),
          };

          const origLayout = targetSession.cardLayouts[targetId];
          const origAbs = origLayout
            ? getAbsolutePos(targetId, targetSession.cardLayouts, targetSession.groups)
            : { x: 160, y: 140, width: 340, height: 240 };

          const origOwnerArchive =
            (targetSession.archives || []).find((a) => a.memberIds.includes(targetId))?.id ?? null;
          const sameScope = targetCaseId === destCaseId && destArchiveId === origOwnerArchive;

          const defaultWidth =
            targetKind === "source" ? 360 : targetKind === "archive" ? 360 : 320;
          const defaultHeight =
            targetKind === "image" ? 250 : targetKind === "source" ? 260 : 230;
          const defaultColor: CardColor = origLayout?.color ?? "lavender";

          if (sameAsActive) {
            pushCheckpointInternal("create symlink");
            updateActiveSession((session) => {
              const count = (session.symlinks || []).length;
              const x =
                opts?.x ??
                (sameScope ? Math.round(origAbs.x + origAbs.width + 44) : 140 + (count % 4) * 52);
              const y =
                opts?.y ??
                (sameScope ? Math.round(origAbs.y + 16) : 140 + (count % 4) * 44);
              const nextArchives = destArchiveId
                ? (session.archives || []).map((a) =>
                    a.id === destArchiveId && !a.memberIds.includes(sym.id)
                      ? { ...a, memberIds: [...a.memberIds, sym.id] }
                      : a
                  )
                : session.archives || [];
              return {
                ...session,
                symlinks: [sym, ...(session.symlinks || [])],
                archives: nextArchives,
                cardLayouts: {
                  ...session.cardLayouts,
                  [sym.id]: {
                    x,
                    y,
                    width: defaultWidth,
                    height: defaultHeight,
                    color: defaultColor,
                    manuallyMoved: true,
                  },
                },
              };
            });
            return sym;
          }

          // Cross-folder symlink placement
          const dstSession =
            state.sessions[destCaseId] || createInitialSession(destCaseDef);
          const count = (dstSession.symlinks || []).length;
          const x = opts?.x ?? 140 + (count % 4) * 52;
          const y = opts?.y ?? 140 + (count % 4) * 44;
          const nextDstArchives = destArchiveId
            ? (dstSession.archives || []).map((a) =>
                a.id === destArchiveId && !a.memberIds.includes(sym.id)
                  ? { ...a, memberIds: [...a.memberIds, sym.id] }
                  : a
              )
            : dstSession.archives || [];

          set({
            sessions: {
              ...state.sessions,
              [destCaseId]: {
                ...dstSession,
                symlinks: [sym, ...(dstSession.symlinks || [])],
                archives: nextDstArchives,
                cardLayouts: {
                  ...dstSession.cardLayouts,
                  [sym.id]: {
                    x,
                    y,
                    width: defaultWidth,
                    height: defaultHeight,
                    color: defaultColor,
                    manuallyMoved: true,
                  },
                },
                lastUpdated: new Date().toISOString(),
              },
            },
          });
          triggerVaultSync();
          return sym;
        },

        updateSymlinkNode: (symlinkId, patch) => {
          updateActiveSession((session) => ({
            ...session,
            symlinks: (session.symlinks || []).map((sy) =>
              sy.id === symlinkId ? { ...sy, ...patch } : sy
            ),
          }));
        },

        deleteSymlinkNode: (symlinkId) => {
          pushCheckpointInternal("remove symlink");
          updateActiveSession((session) => {
            const nextLayouts = { ...session.cardLayouts };
            delete nextLayouts[symlinkId];
            return {
              ...session,
              symlinks: (session.symlinks || []).filter((sy) => sy.id !== symlinkId),
              archives: (session.archives || []).map((a) => ({
                ...a,
                memberIds: a.memberIds.filter((mid) => mid !== symlinkId),
              })),
              cardLayouts: nextLayouts,
              edges: session.edges.filter(
                (e) => e.source !== symlinkId && e.target !== symlinkId
              ),
            };
          });
        },

        deleteFieldNote: (noteId) => {
          pushCheckpointInternal("delete note");
          updateActiveSession((session) => {
            const nextLayouts = { ...session.cardLayouts };
            delete nextLayouts[noteId];
            return {
              ...session,
              notes: session.notes.filter((n) => n.id !== noteId),
              cardLayouts: nextLayouts,
              edges: session.edges.filter(
                (e) => e.source !== noteId && e.target !== noteId
              ),
            };
          });
          const cur = get();
          const sel = cur.selectedItem;
          set({
            selectedItem: sel?.type === "note" && sel.id === noteId ? null : sel,
            selectedCanvasIds: cur.selectedCanvasIds.filter((id) => id !== noteId),
            connectFromCardId:
              cur.connectFromCardId === noteId ? null : cur.connectFromCardId,
          });
        },

        duplicateFieldNote: (noteId) => {
          const session = get().getActiveSession();
          const orig = session.notes.find((n) => n.id === noteId);
          if (!orig) return null;
          pushCheckpointInternal("duplicate note");
          const origRect = getAbsolutePos(
            noteId,
            session.cardLayouts,
            session.groups
          );
          const origLayout = session.cardLayouts[noteId];
          const clone: FieldNote = {
            ...orig,
            id: uid("note"),
            title: `${orig.title} (copy)`,
            updatedAt: new Date().toISOString(),
          };
          updateActiveSession((cur) => {
            const activeArchId = get().activeArchiveId;
            return {
              ...cur,
              notes: [clone, ...cur.notes],
              archives: activeArchId
                ? (cur.archives || []).map((a) =>
                    a.id === activeArchId && !a.memberIds.includes(clone.id)
                      ? { ...a, memberIds: [...a.memberIds, clone.id] }
                      : a
                  )
                : cur.archives || [],
              cardLayouts: {
                ...cur.cardLayouts,
                [clone.id]: {
                  x: Math.round(origRect.x + 36),
                  y: Math.round(origRect.y + 36),
                  width: origLayout?.width || 310,
                  height: origLayout?.height || 260,
                  color: origLayout?.color || "sage",
                  manuallyMoved: true,
                },
              },
            };
          });
          set({ selectedCanvasIds: [clone.id] });
          return clone;
        },

        // ============================================================
        // GOAL CHECKLIST NODES (TODO RESEARCH NODES)
        // ============================================================

        createGoalNode: (title, items, pos) => {
          pushCheckpointInternal("create goal node");
          const session = get().getActiveSession();
          const goal: GoalNodeModel = {
            id: uid("goal"),
            title: title || `Research Goal ${(session.goals || []).length + 1}`,
            items: (
              items && items.length > 0
                ? items
                : ["Core mechanism or definition", "Key evidence / counterexample"]
            ).map((text) => ({
              id: uid("gi"),
              text,
              completed: false,
            })),
          };
          const x = pos?.x ?? 140 + (session.goals || []).length * 60;
          const y = pos?.y ?? 600 + (session.goals || []).length * 40;

          updateActiveSession((cur) => {
            const activeArchId = get().activeArchiveId;
            return {
              ...cur,
              goals: [...(cur.goals || []), goal],
              archives: activeArchId
                ? (cur.archives || []).map((a) =>
                    a.id === activeArchId && !a.memberIds.includes(goal.id)
                      ? { ...a, memberIds: [...a.memberIds, goal.id] }
                      : a
                  )
                : cur.archives || [],
              cardLayouts: {
                ...cur.cardLayouts,
                [goal.id]: {
                  x,
                  y,
                  width: 350,
                  height: 245,
                  color: "yellow",
                },
              },
            };
          });
          set({ selectedCanvasIds: [goal.id] });
          return goal;
        },

        updateGoalNodeTitle: (goalId, title) =>
          updateActiveSession((cur) => ({
            ...cur,
            goals: (cur.goals || []).map((g) =>
              g.id === goalId ? { ...g, title } : g
            ),
          })),

        addGoalItem: (goalId, text) => {
          const clean = text.trim();
          if (!clean) return null;
          pushCheckpointInternal("add goal item");
          const item: GoalChecklistItem = {
            id: uid("gi"),
            text: clean,
            completed: false,
          };
          updateActiveSession((cur) => ({
            ...cur,
            goals: (cur.goals || []).map((g) =>
              g.id === goalId ? { ...g, items: [...g.items, item] } : g
            ),
          }));
          return item;
        },

        updateGoalItem: (goalId, itemId, patch) => {
          if (patch.completed !== undefined) {
            pushCheckpointInternal("toggle goal item");
          }
          updateActiveSession((cur) => ({
            ...cur,
            goals: (cur.goals || []).map((g) =>
              g.id === goalId
                ? {
                    ...g,
                    items: g.items.map((it) =>
                      it.id === itemId ? { ...it, ...patch } : it
                    ),
                  }
                : g
            ),
          }));
        },

        deleteGoalItem: (goalId, itemId) => {
          pushCheckpointInternal("remove goal item");
          const leftH = `item-left-${itemId}`;
          const rightH = `item-right-${itemId}`;
          updateActiveSession((cur) => ({
            ...cur,
            goals: (cur.goals || []).map((g) =>
              g.id === goalId
                ? { ...g, items: g.items.filter((it) => it.id !== itemId) }
                : g
            ),
            edges: cur.edges.filter(
              (e) =>
                e.sourceHandle !== leftH &&
                e.sourceHandle !== rightH &&
                e.targetHandle !== leftH &&
                e.targetHandle !== rightH
            ),
          }));
        },

        deleteGoalNode: (goalId) => {
          pushCheckpointInternal("delete goal node");
          updateActiveSession((cur) => {
            const nextLayouts = { ...cur.cardLayouts };
            delete nextLayouts[goalId];
            return {
              ...cur,
              goals: (cur.goals || []).filter((g) => g.id !== goalId),
              cardLayouts: nextLayouts,
              edges: cur.edges.filter(
                (e) => e.source !== goalId && e.target !== goalId
              ),
            };
          });
          const cur = get();
          set({
            selectedCanvasIds: cur.selectedCanvasIds.filter((id) => id !== goalId),
            connectFromCardId:
              cur.connectFromCardId === goalId ? null : cur.connectFromCardId,
          });
        },

        pushNoteFromGoalItem: (goalId, itemId) => {
          const session = get().getActiveSession();
          const goal = (session.goals || []).find((g) => g.id === goalId);
          const item = goal?.items.find((it) => it.id === itemId);
          if (!goal || !item) return null;

          const parentRect = getAbsolutePos(
            goalId,
            session.cardLayouts,
            session.groups
          );

          const note = get().createFieldNote(item.text, undefined, {
            x: Math.round(parentRect.x + parentRect.width + 78),
            y: Math.round(parentRect.y + 9999),
            color: "sage",
            spawnedFromId: goalId,
          });

          updateActiveSession((cur) => ({
            ...cur,
            notes: cur.notes.map((n) =>
              n.id === note.id
                ? {
                    ...n,
                    html: `<p><strong>Fulfilling goal:</strong> ${escapeHtml(goal.title)} — <em>${escapeHtml(item.text)}</em></p><p></p>`,
                    plainText: `Fulfilling goal: ${goal.title} — ${item.text}`,
                  }
                : n
            ),
            edges: [
              ...cur.edges,
              {
                id: uid("edge"),
                source: goalId,
                sourceHandle: `item-right-${itemId}`,
                target: note.id,
                kind: "SUPPORTS",
                label: item.text,
              },
            ],
          }));

          set({ rightPanelOpen: true });
          return note;
        },

        // ============================================================
        // 3D LAYERED FLASHCARD STACK NODES
        // ============================================================

        createFlashcardDeck: (title, category, pos) => {
          pushCheckpointInternal("new flashcard stack");
          const session = get().getActiveSession();
          const existing = session.flashcards || [];
          const now = new Date().toISOString();
          const deck: FlashcardDeckNodeModel = {
            id: uid("fc"),
            title: title || `Flashcard Stack ${existing.length + 1}`,
            category: category || "General",
            activeIndex: 0,
            cards: [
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
            ],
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

        // ============================================================
        // COLLAPSIBLE ARCHIVE SUMMARIZATION NODES (NESTED FOLDERS + OUTPUT PORTS)
        // ============================================================

        collapseSelectionIntoArchive: (cardIds, title) => {
          const session = get().getActiveSession();
          const activeArchId = get().activeArchiveId;
          const existingArchives = session.archives || [];

          const visibleIds = getVisibleCardIdSet(session, activeArchId);
          const visibleGroups = new Map(session.groups
            .filter((group) => (group.archiveId ?? null) === activeArchId)
            .map((group) => [group.id, group]));
          const groupedCards = new Map<string, string[]>();
          for (const id of visibleIds) {
            const groupId = session.cardLayouts[id]?.groupId;
            if (!groupId) continue;
            const ids = groupedCards.get(groupId);
            if (ids) ids.push(id);
            else groupedCards.set(groupId, [id]);
          }

          const expandedIds = new Set<string>();
          const consumedGroupIds = new Set<string>();
          let inheritedGroupTitle: string | undefined;

          for (const rawId of cardIds) {
            const grp = visibleGroups.get(rawId);
            if (grp) {
              consumedGroupIds.add(grp.id);
              if (!inheritedGroupTitle) inheritedGroupTitle = grp.title;
              for (const id of groupedCards.get(grp.id) ?? []) expandedIds.add(id);
            } else if (visibleIds.has(rawId)) {
              expandedIds.add(rawId);
            }
          }

          const memberIds = Array.from(expandedIds);
          if (memberIds.length === 0 && !consumedGroupIds.size) return null;

          const memberSet = new Set(memberIds);
          for (const [groupId, ids] of groupedCards) {
            if (ids.every((id) => memberSet.has(id))) consumedGroupIds.add(groupId);
          }

          // Compute bounding box of the collapsed cluster to position the new Archive card right there
          let minX = Infinity;
          let minY = Infinity;
          let maxX = -Infinity;
          let maxY = -Infinity;
          const absPositions: Record<
            string,
            { x: number; y: number; width: number; height: number }
          > = {};
          for (const mid of memberIds) {
            const abs = getAbsolutePos(mid, session.cardLayouts, session.groups);
            absPositions[mid] = abs;
            minX = Math.min(minX, abs.x);
            minY = Math.min(minY, abs.y);
            maxX = Math.max(maxX, abs.x + abs.width);
            maxY = Math.max(maxY, abs.y + abs.height);
          }

          for (const groupId of consumedGroupIds) {
            const group = visibleGroups.get(groupId);
            if (!group) continue;
            minX = Math.min(minX, group.x);
            minY = Math.min(minY, group.y);
            maxX = Math.max(maxX, group.x + group.width);
            maxY = Math.max(maxY, group.y + group.height);
          }

          const archX = Number.isFinite(minX)
            ? Math.round((minX + maxX) / 2 - 190)
            : 180;
          const archY = Number.isFinite(minY)
            ? Math.round((minY + maxY) / 2 - 165)
            : 140;

          // Resolve friendly titles for starter summary HTML
          const titleMap = new Map<string, string>();
          for (const s of session.sources) titleMap.set(s.id, s.title);
          for (const n of session.notes) titleMap.set(n.id, n.title);
          for (const g of session.goals || []) titleMap.set(g.id, g.title);
          for (const f of session.flashcards || []) titleMap.set(f.id, f.title);
          for (const a of existingArchives) titleMap.set(a.id, a.title);

          const archiveNum = existingArchives.length + 1;
          const archiveTitle =
            title?.trim() ||
            inheritedGroupTitle?.trim() ||
            `Research Archive ${archiveNum}`;

          const firstMemberTitle = titleMap.get(memberIds[0]) || "Synthesis";
          const now = new Date().toISOString();
          const newArchive: ArchiveNodeModel = {
            id: uid("arch"),
            title: archiveTitle,
            html: "<p></p>",
            plainText: "",
            outputs: [
              {
                id: uid("out"),
                label:
                  firstMemberTitle.length <= 36
                    ? firstMemberTitle
                    : "Core finding",
              },
            ],
            showInheritedOutputs: true,
            memberIds,
            parentArchiveId: activeArchId || null,
            originalLayout: {
              cards: Object.fromEntries(memberIds.flatMap((id) => {
                const layout = session.cardLayouts[id];
                return layout ? [[id, layout]] : [];
              })),
              positions: Object.fromEntries(memberIds.flatMap((id) => {
                if (!session.cardLayouts[id]?.groupId) return [];
                const { x, y } = absPositions[id];
                return [[id, { x, y }]];
              })),
              groups: session.groups.filter((group) => consumedGroupIds.has(group.id)),
              connections: session.edges.filter(
                (edge) => memberSet.has(edge.source) !== memberSet.has(edge.target)
              ),
            },
            createdAt: now,
            updatedAt: now,
          };

          pushCheckpointInternal(`collapse into archive "${archiveTitle}"`);

          updateActiveSession((cur) => {
            // Keep grouped coordinates with their frame and lift partial group members into canvas coordinates.
            const nextLayouts: Record<string, CanvasCardLayout> = {
              ...cur.cardLayouts,
              [newArchive.id]: {
                x: archX,
                y: archY,
                width: 380,
                height: 320,
                color: "white",
                manuallyMoved: false,
              },
            };

            for (const mid of memberIds) {
              const prev = cur.cardLayouts[mid];
              const abs = absPositions[mid];
              if (prev?.groupId && abs && !consumedGroupIds.has(prev.groupId)) {
                nextLayouts[mid] = {
                  ...prev,
                  groupId: undefined,
                  x: abs.x,
                  y: abs.y,
                };
              }
            }

            // Update child archives' parentArchiveId and parent archive's memberIds (when nesting!)
            const nextArchives = [
              ...(cur.archives || []).map((a) => {
                if (memberSet.has(a.id)) {
                  return { ...a, parentArchiveId: newArchive.id };
                }
                if (activeArchId && a.id === activeArchId) {
                  return {
                    ...a,
                    memberIds: [
                      ...a.memberIds.filter((id) => !memberSet.has(id)),
                      newArchive.id,
                    ],
                  };
                }
                return a;
              }),
              newArchive,
            ];

            // Rewire cross-boundary arrows cleanly onto the new Archive node so zero connections are lost!
            const seenCross = new Set<string>();
            const nextEdges: EvidenceEdge[] = [];
            for (const edge of cur.edges) {
              const srcIn = memberSet.has(edge.source);
              const tgtIn = memberSet.has(edge.target);
              if (srcIn === tgtIn) {
                // Both inside or both outside -> keep untouched
                nextEdges.push(edge);
              } else if (srcIn && !tgtIn) {
                const key = `${newArchive.id}->${edge.target}:${edge.label || ""}`;
                if (!seenCross.has(key)) {
                  seenCross.add(key);
                  nextEdges.push({
                    ...edge,
                    source: newArchive.id,
                    sourceHandle: "right",
                    manualHandles: undefined,
                  });
                }
              } else {
                const key = `${edge.source}->${newArchive.id}:${edge.label || ""}`;
                if (!seenCross.has(key)) {
                  seenCross.add(key);
                  nextEdges.push({
                    ...edge,
                    target: newArchive.id,
                    targetHandle: "left",
                    manualHandles: undefined,
                  });
                }
              }
            }

            const nextGroups = cur.groups.map((group) =>
              consumedGroupIds.has(group.id) ? { ...group, archiveId: newArchive.id } : group
            );

            return {
              ...cur,
              archives: nextArchives,
              cardLayouts: nextLayouts,
              edges: nextEdges,
              groups: nextGroups,
            };
          });

          set({
            selectedCanvasIds: [newArchive.id],
            selectedItem: { type: "archive", id: newArchive.id },
          });
          return newArchive;
        },

        unarchiveNode: (archiveId) => {
          const session = get().getActiveSession();
          const arch = (session.archives || []).find((a) => a.id === archiveId);
          if (!arch) return;

          pushCheckpointInternal(`unarchive "${arch.title}"`);
          const parentId = arch.parentArchiveId || null;
          updateActiveSession((cur) => {
            const nextLayouts = { ...cur.cardLayouts };
            delete nextLayouts[archiveId];

            const original = arch.originalLayout;
            const originalGroups = new Map((original?.groups ?? []).map((group) => [group.id, group]));
            const nextGroups = cur.groups
              .filter((group) => !originalGroups.has(group.id))
              .map((group) => group.archiveId === archiveId ? { ...group, archiveId: parentId } : group);
            nextGroups.push(...[...originalGroups.values()].map((group) => ({ ...group, archiveId: parentId })));
            const restoredGroups = new Map(nextGroups
              .filter((group) => (group.archiveId ?? null) === parentId)
              .map((group) => [group.id, group]));

            for (const id of arch.memberIds) {
              const saved = original?.cards[id];
              if (!saved || !nextLayouts[id]) continue;
              if (!saved.groupId) {
                nextLayouts[id] = saved;
                continue;
              }
              const group = restoredGroups.get(saved.groupId);
              const position = original?.positions?.[id];
              if (position) {
                nextLayouts[id] = {
                  ...saved,
                  groupId: group?.id,
                  x: position.x - (group?.x ?? 0),
                  y: position.y - (group?.y ?? 0),
                };
              } else if (group) {
                nextLayouts[id] = saved;
              }
            }

            const memberSet = new Set(arch.memberIds);
            const nextArchives = (cur.archives || [])
              .filter((a) => a.id !== archiveId)
              .map((a) => {
                if (memberSet.has(a.id)) {
                  return { ...a, parentArchiveId: parentId };
                }
                if (parentId && a.id === parentId) {
                  return {
                    ...a,
                    memberIds: [
                      ...a.memberIds.filter((id) => id !== archiveId),
                      ...arch.memberIds,
                    ],
                  };
                }
                return a;
              });

            const nextEdges = cur.edges.filter(
              (edge) => edge.source !== archiveId && edge.target !== archiveId
            );
            const edgeIds = new Set(nextEdges.map((edge) => edge.id));
            for (const edge of original?.connections ?? []) {
              if (!edgeIds.has(edge.id) && nextLayouts[edge.source] && nextLayouts[edge.target]) {
                nextEdges.push(edge);
                edgeIds.add(edge.id);
              }
            }

            return {
              ...cur,
              archives: nextArchives,
              groups: nextGroups,
              cardLayouts: nextLayouts,
              edges: nextEdges,
            };
          });

          const curState = get();
          set({
            activeArchiveId:
              curState.activeArchiveId === archiveId
                ? parentId
                : curState.activeArchiveId,
            selectedItem:
              curState.selectedItem?.type === "archive" &&
              curState.selectedItem.id === archiveId
                ? null
                : curState.selectedItem,
            selectedCanvasIds: arch.memberIds,
          });
        },

        updateArchiveNode: (archiveId, patch) =>
          updateActiveSession((cur) => ({
            ...cur,
            archives: (cur.archives || []).map((a) =>
              a.id === archiveId
                ? {
                    ...a,
                    ...patch,
                    plainText:
                      patch.html !== undefined
                        ? stripHtml(patch.html)
                        : a.plainText,
                    updatedAt: new Date().toISOString(),
                  }
                : a
            ),
          })),

        addArchiveOutput: (archiveId, label) => {
          const clean = label.trim();
          if (!clean) return null;
          pushCheckpointInternal("add archive output");
          const port: ArchiveOutputPort = { id: uid("out"), label: clean };
          updateActiveSession((cur) => ({
            ...cur,
            archives: (cur.archives || []).map((a) =>
              a.id === archiveId
                ? {
                    ...a,
                    outputs: [...a.outputs, port],
                    updatedAt: new Date().toISOString(),
                  }
                : a
            ),
          }));
          return port;
        },

        updateArchiveOutput: (archiveId, outputId, label) =>
          updateActiveSession((cur) => ({
            ...cur,
            archives: (cur.archives || []).map((a) =>
              a.id === archiveId
                ? {
                    ...a,
                    outputs: a.outputs.map((o) =>
                      o.id === outputId ? { ...o, label } : o
                    ),
                    updatedAt: new Date().toISOString(),
                  }
                : a
            ),
          })),

        deleteArchiveOutput: (archiveId, outputId) => {
          pushCheckpointInternal("remove archive output");
          const leftHandle = `out-left-${outputId}`;
          const rightHandle = `out-right-${outputId}`;
          updateActiveSession((cur) => ({
            ...cur,
            archives: (cur.archives || []).map((a) =>
              a.id === archiveId
                ? {
                    ...a,
                    outputs: a.outputs.filter((o) => o.id !== outputId),
                    updatedAt: new Date().toISOString(),
                  }
                : a
            ),
            edges: cur.edges.filter(
              (e) =>
                e.sourceHandle !== leftHandle &&
                e.sourceHandle !== rightHandle &&
                e.targetHandle !== leftHandle &&
                e.targetHandle !== rightHandle
            ),
          }));
        },

        pushNoteFromArchiveOutput: (archiveId, outputId) => {
          const session = get().getActiveSession();
          const archives = session.archives || [];
          const arch = archives.find((a) => a.id === archiveId);
          if (!arch) return null;
          const resolved = resolveArchiveOutputs(archiveId, archives, true);
          const port =
            resolved.own.find((o) => o.id === outputId) ||
            resolved.inherited.find((o) => o.id === outputId);
          if (!port) return null;

          const archRect = getAbsolutePos(
            archiveId,
            session.cardLayouts,
            session.groups
          );
          const note = get().createFieldNote(port.label.slice(0, 44), undefined, {
            x: Math.round(archRect.x + archRect.width + 90),
            y: Math.round(archRect.y + 9999),
            color: "sage",
            spawnedFromId: archiveId,
          });

          get().updateFieldNote(note.id, {
            html: `<p><strong>Output from Archive:</strong> ${escapeHtml(
              arch.title
            )} → <em>${escapeHtml(port.label)}</em></p><p>Build your next argument or synthesis here...</p>`,
          });

          updateActiveSession((cur) => ({
            ...cur,
            edges: [
              ...cur.edges,
              {
                id: uid("edge"),
                source: archiveId,
                target: note.id,
                sourceHandle: `out-right-${port.id}`,
                targetHandle: "left",
                kind: "DERIVES",
                label: port.label,
              },
            ],
          }));
          set({ rightPanelOpen: true });
          return note;
        },

        deleteArchiveNode: (archiveId) => {
          get().unarchiveNode(archiveId);
        },

        // ============================================================
        // LAYOUT, COLORS, GROUPS & FORCE-DIRECTED ARRANGE
        // ============================================================

        updateCardLayout: (cardId, patch, recordHistory) => {
          const cur = get().getActiveSession().cardLayouts[cardId];
          if (cur) {
            const unchanged = (
              Object.keys(patch) as (keyof CanvasCardLayout)[]
            ).every((k) => cur[k] === patch[k]);
            if (unchanged) return;
          }
          if (recordHistory) {
            pushCheckpointInternal(recordHistory);
          }
          updateActiveSession((session) => ({
            ...session,
            cardLayouts: {
              ...session.cardLayouts,
              [cardId]: {
                ...(session.cardLayouts[cardId] || {
                  x: 120,
                  y: 120,
                  width: 340,
                  height: 300,
                  color: "white",
                }),
                ...patch,
              },
            },
          }));
        },

        cycleCardColor: (cardId) => {
          pushCheckpointInternal("change color");
          updateActiveSession((session) => {
            const cur = session.cardLayouts[cardId];
            const isGroup = session.groups.some((g) => g.id === cardId);
            if (isGroup) {
              return {
                ...session,
                groups: session.groups.map((g) => {
                  if (g.id !== cardId) return g;
                  const idx = COLOR_CYCLE.indexOf(g.color);
                  const next = COLOR_CYCLE[(idx + 1) % COLOR_CYCLE.length];
                  return { ...g, color: next };
                }),
              };
            }
            if (!cur) return session;
            const idx = COLOR_CYCLE.indexOf(cur.color);
            const next = COLOR_CYCLE[(idx + 1) % COLOR_CYCLE.length];
            const isNote = session.notes.some((n) => n.id === cardId);
            return {
              ...session,
              notes: isNote
                ? session.notes.map((n) =>
                    n.id === cardId ? { ...n, color: next } : n
                  )
                : session.notes,
              cardLayouts: {
                ...session.cardLayouts,
                [cardId]: { ...cur, color: next },
              },
            };
          });
        },

        setCardColor: (cardId, color) => {
          pushCheckpointInternal("set color");
          updateActiveSession((session) => {
            if (session.groups.some((g) => g.id === cardId)) {
              return {
                ...session,
                groups: session.groups.map((g) =>
                  g.id === cardId ? { ...g, color } : g
                ),
              };
            }
            const cur = session.cardLayouts[cardId];
            if (!cur) return session;
            const isNote = session.notes.some((n) => n.id === cardId);
            return {
              ...session,
              notes: isNote
                ? session.notes.map((n) =>
                    n.id === cardId ? { ...n, color } : n
                  )
                : session.notes,
              cardLayouts: {
                ...session.cardLayouts,
                [cardId]: { ...cur, color },
              },
            };
          });
        },

        createGroupFromSelection: (cardIds, title, emptyPos) => {
          pushCheckpointInternal("group cards");
          const session = get().getActiveSession();
          const archiveId = get().activeArchiveId;
          const visibleIds = getVisibleCardIdSet(session, archiveId);
          const validCards = cardIds.filter((id) => visibleIds.has(id));

          let minX = emptyPos?.x ?? 120;
          let minY = emptyPos?.y ?? 120;
          let maxX = minX + 520;
          let maxY = minY + 380;

          if (validCards.length > 0) {
            minX = Infinity;
            minY = Infinity;
            maxX = -Infinity;
            maxY = -Infinity;
            for (const id of validCards) {
              const abs = getAbsolutePos(
                id,
                session.cardLayouts,
                session.groups
              );
              minX = Math.min(minX, abs.x);
              minY = Math.min(minY, abs.y);
              maxX = Math.max(maxX, abs.x + abs.width);
              maxY = Math.max(maxY, abs.y + abs.height);
            }
            minX -= 28;
            minY -= 54;
            maxX += 28;
            maxY += 28;
          } else if (!emptyPos) {
            minX = 120 + session.groups.length * 80;
            minY = 560;
            maxX = minX + 520;
            maxY = minY + 380;
          }

          const newGroup: CanvasGroup = {
            id: uid("grp"),
            archiveId,
            title: title || `Section ${session.groups.length + 1}`,
            color:
              COLOR_CYCLE[(session.groups.length + 2) % COLOR_CYCLE.length],
            x: Math.round(minX),
            y: Math.round(minY),
            width: Math.max(360, Math.round(maxX - minX)),
            height: Math.max(280, Math.round(maxY - minY)),
          };

          updateActiveSession((cur) => {
            const nextLayouts = { ...cur.cardLayouts };
            for (const id of validCards) {
              const abs = getAbsolutePos(id, cur.cardLayouts, cur.groups);
              nextLayouts[id] = {
                ...(nextLayouts[id] || {
                  x: abs.x,
                  y: abs.y,
                  width: abs.width,
                  height: abs.height,
                  color: "white",
                }),
                groupId: newGroup.id,
                x: Math.round(abs.x - newGroup.x),
                y: Math.round(abs.y - newGroup.y),
              };
            }
            return {
              ...cur,
              groups: [...cur.groups, newGroup],
              cardLayouts: nextLayouts,
            };
          });

          set({ selectedCanvasIds: [newGroup.id] });
          return newGroup;
        },

        updateGroup: (groupId, patch, recordHistory) => {
          const cur = get()
            .getActiveSession()
            .groups.find((g) => g.id === groupId);
          if (cur) {
            const unchanged = (
              Object.keys(patch) as (keyof CanvasGroup)[]
            ).every((k) => cur[k] === patch[k]);
            if (unchanged) return;
          }
          if (recordHistory) {
            pushCheckpointInternal(recordHistory);
          }
          updateActiveSession((session) => ({
            ...session,
            groups: session.groups.map((g) =>
              g.id === groupId ? { ...g, ...patch } : g
            ),
          }));
        },

        fitGroupToMembers: (groupId) => {
          pushCheckpointInternal("fit section");
          updateActiveSession((session) => {
            const grp = session.groups.find((g) => g.id === groupId);
            if (!grp) return session;
            const memberEntries = Object.entries(session.cardLayouts).filter(
              ([, l]) => l.groupId === groupId
            );
            if (memberEntries.length === 0) return session;
            let minX = Infinity;
            let minY = Infinity;
            let maxX = -Infinity;
            let maxY = -Infinity;
            for (const [, l] of memberEntries) {
              const ax = grp.x + l.x;
              const ay = grp.y + l.y;
              minX = Math.min(minX, ax);
              minY = Math.min(minY, ay);
              maxX = Math.max(maxX, ax + l.width);
              maxY = Math.max(maxY, ay + (l.collapsed ? 86 : l.height));
            }
            const nextGx = Math.round(minX - 24);
            const nextGy = Math.round(minY - 52);
            const nextLayouts = { ...session.cardLayouts };
            for (const [id, l] of memberEntries) {
              nextLayouts[id] = {
                ...l,
                x: Math.round(grp.x + l.x - nextGx),
                y: Math.round(grp.y + l.y - nextGy),
              };
            }
            return {
              ...session,
              groups: session.groups.map((g) =>
                g.id === groupId
                  ? {
                      ...g,
                      x: nextGx,
                      y: nextGy,
                      width: Math.max(320, Math.round(maxX - minX + 48)),
                      height: Math.max(220, Math.round(maxY - minY + 76)),
                    }
                  : g
              ),
              cardLayouts: nextLayouts,
            };
          });
        },

        deleteGroup: (groupId) => {
          pushCheckpointInternal("ungroup section");
          updateActiveSession((session) => {
            const grp = session.groups.find((g) => g.id === groupId);
            const nextLayouts = { ...session.cardLayouts };
            if (grp) {
              for (const [id, layout] of Object.entries(nextLayouts)) {
                if (layout.groupId === groupId) {
                  nextLayouts[id] = {
                    ...layout,
                    groupId: undefined,
                    x: Math.round(grp.x + layout.x),
                    y: Math.round(grp.y + layout.y),
                  };
                }
              }
            }
            return {
              ...session,
              groups: session.groups.filter((g) => g.id !== groupId),
              cardLayouts: nextLayouts,
            };
          });
        },

        deleteCanvasItems: (ids) => {
          if (ids.length === 0) return;
          pushCheckpointInternal(`delete ${ids.length} item(s)`);
          const idSet = new Set(ids);
          updateActiveSession((session) => {
            const nextLayouts = { ...session.cardLayouts };
            // Detach members of deleted groups first
            for (const grp of session.groups) {
              if (!idSet.has(grp.id)) continue;
              for (const [cid, l] of Object.entries(nextLayouts)) {
                if (l.groupId === grp.id && !idSet.has(cid)) {
                  nextLayouts[cid] = {
                    ...l,
                    groupId: undefined,
                    x: Math.round(grp.x + l.x),
                    y: Math.round(grp.y + l.y),
                  };
                }
              }
            }
            for (const id of ids) {
              delete nextLayouts[id];
            }
            return {
              ...session,
              groups: session.groups.filter((g) => !idSet.has(g.id)),
              sources: session.sources.filter((s) => !idSet.has(s.id)),
              notes: session.notes.filter((n) => !idSet.has(n.id)),
              goals: (session.goals || []).filter((g) => !idSet.has(g.id)),
              flashcards: (session.flashcards || []).filter(
                (f) => !idSet.has(f.id)
              ),
              images: (session.images || []).filter(
                (img) => !idSet.has(img.id)
              ),
              pdfs: (session.pdfs || []).filter(
                (p) => !idSet.has(p.id)
              ),
              symlinks: (session.symlinks || []).filter(
                (sy) => !idSet.has(sy.id)
              ),
              archives: (session.archives || [])
                .filter((a) => !idSet.has(a.id))
                .map((a) => ({
                  ...a,
                  memberIds: a.memberIds.filter((mid) => !idSet.has(mid)),
                })),
              cardLayouts: nextLayouts,
              edges: session.edges.filter(
                (e) => !idSet.has(e.source) && !idSet.has(e.target)
              ),
            };
          });
          set({ selectedCanvasIds: [] });
        },

        moveCanvasItems: (moves, dropGroup) => {
          if (!moves.length) return;
          pushCheckpointInternal(moves.length === 1 ? "move card" : "move selection");
          updateActiveSession((session) => {
            const positions = new Map(moves.map((move) => [move.id, move]));
            const groups = session.groups.map((group) => {
              const move = positions.get(group.id);
              return move ? { ...group, x: move.x, y: move.y } : group;
            });
            const groupById = new Map(groups.map((group) => [group.id, group]));
            const cardLayouts = { ...session.cardLayouts };
            for (const { id, x, y } of moves) {
              const layout = cardLayouts[id];
              if (groupById.has(id) || !layout) continue;
              const originalGroup = layout.groupId && groupById.get(layout.groupId);
              const targetGroup = dropGroup?.id && groupById.get(dropGroup.id);
              const absoluteX = x + (originalGroup ? originalGroup.x : 0);
              const absoluteY = y + (originalGroup ? originalGroup.y : 0);
              cardLayouts[id] = dropGroup && dropGroup.id !== layout.groupId
                ? {
                    ...layout,
                    x: targetGroup ? Math.max(16, absoluteX - targetGroup.x) : absoluteX,
                    y: targetGroup ? Math.max(48, absoluteY - targetGroup.y) : absoluteY,
                    groupId: dropGroup.id,
                    manuallyMoved: true,
                  }
                : { ...layout, x, y, manuallyMoved: true };
            }
            return { ...session, groups, cardLayouts };
          });
        },

        assignCardToGroup: (cardId, groupId) =>
          updateActiveSession((session) => {
            const abs = getAbsolutePos(
              cardId,
              session.cardLayouts,
              session.groups
            );
            const targetGrp = groupId
              ? session.groups.find((g) => g.id === groupId)
              : undefined;
            const cur = session.cardLayouts[cardId];
            if (!cur) return session;
            return {
              ...session,
              cardLayouts: {
                ...session.cardLayouts,
                [cardId]: {
                  ...cur,
                  groupId: targetGrp?.id,
                  x: targetGrp
                    ? Math.max(16, Math.round(abs.x - targetGrp.x))
                    : Math.round(abs.x),
                  y: targetGrp
                    ? Math.max(48, Math.round(abs.y - targetGrp.y))
                    : Math.round(abs.y),
                },
              },
            };
          }),

        autoArrangeCanvas: () => {
          pushCheckpointInternal("tidy layout");
          updateActiveSession((session) => {
            const nextLayouts = { ...session.cardLayouts };
            let cursorX = 40;
            const nextGroups = session.groups.map((grp) => {
              if ((grp.archiveId ?? null) !== get().activeArchiveId) return grp;
              const members = Object.entries(nextLayouts).filter(
                ([, l]) => l.groupId === grp.id
              );
              let innerX = 24;
              let maxH = 380;
              for (const [id, l] of members) {
                nextLayouts[id] = {
                  ...l,
                  x: innerX,
                  y: 52,
                  manuallyMoved: false,
                };
                innerX += l.width + 44;
                maxH = Math.max(maxH, l.height + 76);
              }
              const width = Math.max(440, innerX - 20);
              const updated = { ...grp, x: cursorX, y: 64, width, height: maxH };
              cursorX += width + 60;
              return updated;
            });

            let looseX = 40;
            const looseY = 610;
            const allIds = getVisibleCardIdSet(session, get().activeArchiveId);
            for (const id of allIds) {
              const l = nextLayouts[id];
              if (!l || !l.groupId) {
                const w = l?.width || 360;
                const h = l?.height || 300;
                nextLayouts[id] = {
                  ...(l || { color: "white" }),
                  x: looseX,
                  y: looseY,
                  width: w,
                  height: h,
                  manuallyMoved: false,
                };
                looseX += w + 48;
              }
            }
            const optimizedEdges = get().appSettings.shortestSideArrows
              ? optimizeEdgesForShortestPaths(
                  session.edges,
                  nextLayouts,
                  nextGroups
                )
              : session.edges;
            return {
              ...session,
              groups: nextGroups,
              cardLayouts: nextLayouts,
              edges: optimizedEdges,
            };
          });
        },

        forceArrangeCanvas: () => {
          pushCheckpointInternal("force-directed graph arrange");
          updateActiveSession((session) => {
            const allIds = [...getVisibleCardIdSet(session, get().activeArchiveId)];

            // Compute absolute coordinates first for every card
            const absLayouts: Record<string, CanvasCardLayout> = {};
            for (const id of allIds) {
              const base = session.cardLayouts[id] || {
                x: 120,
                y: 120,
                width: 340,
                height: 280,
                color: "white" as CardColor,
              };
              const abs = getAbsolutePos(id, session.cardLayouts, session.groups);
              absLayouts[id] = { ...base, x: abs.x, y: abs.y };
            }

            const { forceRepulsion, forceSpringGap } = get().appSettings;
            const solved = computeForceLayout(
              allIds,
              absLayouts,
              session.edges,
              { repulsion: forceRepulsion, springGap: forceSpringGap }
            );
            const nextLayouts: Record<string, CanvasCardLayout> = {
              ...session.cardLayouts,
            };

            // Refit groups neatly around their members' new force-directed positions
            const nextGroups = session.groups.map((grp) => {
              if ((grp.archiveId ?? null) !== get().activeArchiveId) return grp;
              const members = allIds.filter(
                (id) => session.cardLayouts[id]?.groupId === grp.id
              );
              if (members.length === 0) return grp;
              let minX = Infinity;
              let minY = Infinity;
              let maxX = -Infinity;
              let maxY = -Infinity;
              for (const id of members) {
                const p = solved[id];
                const l = absLayouts[id];
                minX = Math.min(minX, p.x);
                minY = Math.min(minY, p.y);
                maxX = Math.max(maxX, p.x + l.width);
                maxY = Math.max(maxY, p.y + (l.collapsed ? 86 : l.height));
              }
              const gx = Math.round(minX - 24);
              const gy = Math.round(minY - 52);
              for (const id of members) {
                const p = solved[id];
                nextLayouts[id] = {
                  ...session.cardLayouts[id],
                  x: Math.round(p.x - gx),
                  y: Math.round(p.y - gy),
                  manuallyMoved: false,
                };
              }
              return {
                ...grp,
                x: gx,
                y: gy,
                width: Math.max(360, Math.round(maxX - minX + 48)),
                height: Math.max(260, Math.round(maxY - minY + 76)),
              };
            });

            // Position ungrouped cards directly at solved force coordinates
            for (const id of allIds) {
              if (!session.cardLayouts[id]?.groupId) {
                const p = solved[id];
                nextLayouts[id] = {
                  ...(session.cardLayouts[id] || {
                    width: 340,
                    height: 280,
                    color: "white",
                  }),
                  x: p.x,
                  y: p.y,
                  manuallyMoved: false,
                };
              }
            }

            // Re-choose the shortest exit & entry side for EVERY arrow freely!
            const optimizedEdges = get().appSettings.shortestSideArrows
              ? optimizeEdgesForShortestPaths(
                  session.edges,
                  nextLayouts,
                  nextGroups
                )
              : session.edges;

            return {
              ...session,
              groups: nextGroups,
              cardLayouts: nextLayouts,
              edges: optimizedEdges,
            };
          });
        },

        applyAiOrganizePlan: (plan, options) => {
          const applyLayout = options?.applyLayout !== false;
          const applyGroups = options?.applyGroups !== false;
          const applyArchives = options?.applyArchives !== false;

          pushCheckpointInternal("AI organize canvas");

          const result: AiOrganizeApplyResult = {
            deletedEdges: 0,
            movedEdges: 0,
            createdEdges: 0,
            groupsApplied: 0,
            archivesCreated: 0,
            repositionedCards: 0,
          };

          const archiveId = get().activeArchiveId;
          updateActiveSession((session) => {
            const visibleIds = getVisibleCardIdSet(session, archiveId);
            const allIds = [
              ...session.sources.map((s) => s.id),
              ...session.notes.map((n) => n.id),
              ...session.goals.map((g) => g.id),
              ...session.flashcards.map((f) => f.id),
              ...(session.images || []).map((i) => i.id),
              ...(session.pdfs || []).map((p) => p.id),
              ...(session.symlinks || []).map((sy) => sy.id),
            ].filter((id) => visibleIds.has(id));
            const validCardIds = new Set(allIds);
            const isCanvasGroup = (group: CanvasGroup) => (group.archiveId ?? null) === archiveId;
            const validHandles = new Set(["left", "right", "top", "bottom"]);
            const isValidHandle = (h?: string) =>
              Boolean(
                h &&
                  (validHandles.has(h) ||
                    h.startsWith("item-left-") ||
                    h.startsWith("item-right-") ||
                    h.startsWith("out-right-") ||
                    h.startsWith("out-left-"))
              );

            // Capture original absolute positions of all visible cards before Phase 1
            const origAbsLayouts: Record<string, CanvasCardLayout> = {};
            for (const id of allIds) {
              const base = session.cardLayouts[id] || {
                x: 100,
                y: 100,
                width: 340,
                height: 280,
                color: "white" as CardColor,
              };
              const abs = getAbsolutePos(id, session.cardLayouts, session.groups);
              origAbsLayouts[id] = { ...base, x: abs.x, y: abs.y };
            }

            let nextEdges: EvidenceEdge[] = [...session.edges];
            let nextArchives: ArchiveNodeModel[] = [...(session.archives || [])];
            const nextSources: EvidenceSource[] = [...session.sources];
            const nextLayouts: Record<string, CanvasCardLayout> = {
              ...session.cardLayouts,
            };

            // =================================================================
            // PHASE 1: SEQUENTIAL ARCHIVE FIRST (Archive 1 -> Archive 2 -> ...)
            // Never symlinks anything. Clones sources only when requested.
            // =================================================================
            const archivedMemberIds = new Set<string>();
            const createdArchiveIds: string[] = [];
            const planArchMap = new Map<
              string,
              { id: string; outputs: ArchiveOutputPort[] }
            >();
            const sourceMap = new Map(session.sources.map((s) => [s.id, s]));

            if (
              applyArchives &&
              Array.isArray(plan.archives) &&
              plan.archives.length > 0
            ) {
              const now = new Date().toISOString();
              for (let idx = 0; idx < plan.archives.length; idx++) {
                const archPlan = plan.archives[idx];
                const members = (archPlan.memberIds || []).filter(
                  (id) => validCardIds.has(id) && !archivedMemberIds.has(id)
                );
                const memberSet = new Set(members);
                const cloneSrcIds = (archPlan.cloneSourceIds || []).filter(
                  (id) =>
                    validCardIds.has(id) &&
                    !memberSet.has(id) &&
                    sourceMap.has(id)
                );

                const totalContained = members.length + cloneSrcIds.length;
                if (totalContained < 2 || members.length === 0) continue;

                const savedCards: Record<string, CanvasCardLayout> = {};
                for (const mid of members) {
                  archivedMemberIds.add(mid);
                  const orig = origAbsLayouts[mid];
                  if (orig) savedCards[mid] = { ...orig, groupId: undefined };
                }

                // Clone any sources needed from an earlier archive (zero symlinks!)
                const clonedMemberIds: string[] = [];
                for (const srcId of cloneSrcIds) {
                  const orig = sourceMap.get(srcId);
                  if (!orig) continue;
                  const cloned: EvidenceSource = {
                    ...JSON.parse(JSON.stringify(orig)),
                    id: uid("src"),
                    clippedAt: now,
                  };
                  nextSources.push(cloned);
                  clonedMemberIds.push(cloned.id);
                }

                const archiveMemberIds = [...members, ...clonedMemberIds];

                // Arrange the inside of this archive neatly: sources on the left, notes/other on the right
                const innerSources: string[] = [];
                const innerOthers: string[] = [];
                for (const mid of archiveMemberIds) {
                  if (sourceMap.has(mid) || clonedMemberIds.includes(mid)) {
                    innerSources.push(mid);
                  } else {
                    innerOthers.push(mid);
                  }
                }
                let srcY = 64;
                for (const sid of innerSources) {
                  const base = origAbsLayouts[sid] || {
                    x: 64,
                    y: srcY,
                    width: 400,
                    height: 360,
                    color: "white" as CardColor,
                  };
                  nextLayouts[sid] = {
                    ...base,
                    groupId: undefined,
                    x: 64,
                    y: srcY,
                    manuallyMoved: false,
                  };
                  srcY += (base.collapsed ? 86 : base.height) + 42;
                }
                let othY = 64;
                const rightColX = innerSources.length > 0 ? 540 : 64;
                for (const oid of innerOthers) {
                  const base = origAbsLayouts[oid] || {
                    x: rightColX,
                    y: othY,
                    width: 340,
                    height: 280,
                    color: "sage" as CardColor,
                  };
                  nextLayouts[oid] = {
                    ...base,
                    groupId: undefined,
                    x: rightColX,
                    y: othY,
                    manuallyMoved: false,
                  };
                  othY += (base.collapsed ? 86 : base.height) + 42;
                }

                const newArchId = uid("arch");
                const outputs: ArchiveOutputPort[] = (
                  archPlan.outputs && archPlan.outputs.length > 0
                    ? archPlan.outputs
                    : ["Key synthesis"]
                )
                  .slice(0, 5)
                  .map((label) => ({
                    id: uid("out"),
                    label: label.trim().slice(0, 48) || "Key takeaway",
                  }));

                const cleanSummary = (archPlan.summary || archPlan.reason || "")
                  .trim()
                  .slice(0, 1200);
                const summaryHtml = cleanSummary
                  ? `<p>${escapeHtml(cleanSummary)}</p>`
                  : `<p>Summary of ${escapeHtml(archPlan.title || "topic")} (${archiveMemberIds.length} items).</p>`;

                const boundaryEdges = nextEdges.filter(
                  (e) =>
                    (memberSet.has(e.source) && !memberSet.has(e.target)) ||
                    (!memberSet.has(e.source) && memberSet.has(e.target))
                );

                const newArch: ArchiveNodeModel = {
                  id: newArchId,
                  title: (archPlan.title || "Archived Topic").trim().slice(0, 56),
                  html: summaryHtml,
                  plainText:
                    cleanSummary ||
                    `Summary of ${archPlan.title || "topic"} (${archiveMemberIds.length} items).`,
                  outputs,
                  showInheritedOutputs: true,
                  memberIds: archiveMemberIds,
                  parentArchiveId: archiveId,
                  subgoals: [],
                  metadata: {
                    description: cleanSummary,
                    tags: ["ai-archived"],
                    properties: [],
                  },
                  originalLayout: {
                    cards: savedCards,
                    groups: [],
                    connections: boundaryEdges,
                  },
                  createdAt: now,
                  updatedAt: now,
                };

                const archHeight = Math.max(260, 220 + outputs.length * 34);
                const archLayout: CanvasCardLayout = {
                  x: 64 + createdArchiveIds.length * 520,
                  y: 88,
                  width: 380,
                  height: archHeight,
                  color: "white",
                  manuallyMoved: false,
                };
                nextLayouts[newArchId] = archLayout;
                origAbsLayouts[newArchId] = archLayout;

                // Rewire boundary edges to the newly created archive node
                const rewiredEdges: EvidenceEdge[] = [];
                const seenBoundaryPairs = new Set<string>();
                for (const e of nextEdges) {
                  const srcIn = memberSet.has(e.source);
                  const tgtIn = memberSet.has(e.target);
                  if (srcIn && !tgtIn) {
                    const key = `${newArchId}->${e.target}`;
                    if (newArchId !== e.target && !seenBoundaryPairs.has(key)) {
                      seenBoundaryPairs.add(key);
                      rewiredEdges.push({
                        ...e,
                        source: newArchId,
                        sourceHandle: outputs[0]
                          ? `out-right-${outputs[0].id}`
                          : "right",
                        manualHandles: false,
                      });
                    }
                  } else if (!srcIn && tgtIn) {
                    const key = `${e.source}->${newArchId}`;
                    if (e.source !== newArchId && !seenBoundaryPairs.has(key)) {
                      seenBoundaryPairs.add(key);
                      rewiredEdges.push({
                        ...e,
                        target: newArchId,
                        targetHandle: "left",
                        manualHandles: false,
                      });
                    }
                  } else {
                    rewiredEdges.push(e);
                  }
                }
                nextEdges = rewiredEdges;

                if (archiveId) {
                  nextArchives = nextArchives.map((a) =>
                    a.id === archiveId
                      ? {
                          ...a,
                          memberIds: [
                            ...a.memberIds.filter((mid) => !memberSet.has(mid)),
                            newArchId,
                          ],
                        }
                      : a
                  );
                }

                nextArchives.push(newArch);
                createdArchiveIds.push(newArchId);
                if (archPlan.id) {
                  planArchMap.set(archPlan.id, { id: newArchId, outputs });
                }
                planArchMap.set(`plan-arch-${idx + 1}`, { id: newArchId, outputs });
                result.archivesCreated++;
              }
            }

            // =================================================================
            // PHASE 2: ORGANIZE THE POST-ARCHIVE ROOT CANVAS (SECOND!)
            // Root items = [...createdArchives, ...remainingUnarchivedCards]
            // =================================================================
            const existingVisibleArchiveIds = (session.archives || [])
              .filter((a) => visibleIds.has(a.id) && !archivedMemberIds.has(a.id))
              .map((a) => a.id);
            for (const aid of existingVisibleArchiveIds) {
              if (!origAbsLayouts[aid]) {
                const base = session.cardLayouts[aid] || {
                  x: 160,
                  y: 120,
                  width: 380,
                  height: 280,
                  color: "white" as CardColor,
                };
                const abs = getAbsolutePos(aid, session.cardLayouts, session.groups);
                origAbsLayouts[aid] = { ...base, x: abs.x, y: abs.y };
              }
            }

            const postArchiveRootIds = [
              ...createdArchiveIds,
              ...existingVisibleArchiveIds,
              ...allIds.filter((id) => !archivedMemberIds.has(id)),
            ];
            const postArchiveRootSet = new Set(postArchiveRootIds);
            const createdArchiveSet = new Set(createdArchiveIds);

            const resolveId = (id: string) => planArchMap.get(id)?.id ?? id;
            const isPostArchiveRootEdge = ({ source, target }: EvidenceEdge) =>
              postArchiveRootSet.has(source) && postArchiveRootSet.has(target);

            // 2A. Delete AI-selected arrows on the root canvas
            const deleteSet = new Set(plan.deleteEdges.map((d) => d.edgeId));
            const afterDeleteEdges: EvidenceEdge[] = [];
            for (const edge of nextEdges) {
              if (isPostArchiveRootEdge(edge) && deleteSet.has(edge.id)) {
                result.deletedEdges++;
              } else {
                afterDeleteEdges.push(edge);
              }
            }
            nextEdges = afterDeleteEdges;

            // 2B. Move / retarget / re-side / relabel AI-selected arrows
            const moveById = new Map(plan.moveEdges.map((m) => [m.edgeId, m]));
            const aiExplicitHandleEdgeIds = new Set<string>();
            nextEdges = nextEdges.map((edge) => {
              const mv = moveById.get(edge.id);
              if (!mv || !isPostArchiveRootEdge(edge)) return edge;
              const resolvedSrc = mv.source ? resolveId(mv.source) : edge.source;
              const resolvedTgt = mv.target ? resolveId(mv.target) : edge.target;
              const nextSource = postArchiveRootSet.has(resolvedSrc)
                ? resolvedSrc
                : edge.source;
              const nextTarget = postArchiveRootSet.has(resolvedTgt)
                ? resolvedTgt
                : edge.target;
              if (nextSource === nextTarget) return edge;

              const explicitSH = isValidHandle(mv.sourceHandle)
                ? mv.sourceHandle
                : undefined;
              const explicitTH = isValidHandle(mv.targetHandle)
                ? mv.targetHandle
                : undefined;
              if (explicitSH || explicitTH) {
                aiExplicitHandleEdgeIds.add(edge.id);
              }

              result.movedEdges++;
              return {
                ...edge,
                source: nextSource,
                target: nextTarget,
                sourceHandle: explicitSH ?? edge.sourceHandle,
                targetHandle: explicitTH ?? edge.targetHandle,
                manualHandles:
                  explicitSH || explicitTH ? true : edge.manualHandles,
                kind: mv.kind ?? edge.kind,
                label: mv.label !== undefined ? mv.label : edge.label,
              };
            });

            // 2C. Create AI-proposed Archive Output -> Archive & Semantic arrows
            for (const cr of plan.createEdges) {
              const planArchInfo = planArchMap.get(cr.source);
              const resolvedSrc = resolveId(cr.source);
              const resolvedTgt = resolveId(cr.target);
              if (
                !postArchiveRootSet.has(resolvedSrc) ||
                !postArchiveRootSet.has(resolvedTgt) ||
                resolvedSrc === resolvedTgt
              ) {
                continue;
              }

              // Resolve exact archive output handle if source is a newly created archive
              let resolvedSourceHandle: string | undefined = isValidHandle(cr.sourceHandle)
                ? cr.sourceHandle
                : undefined;
              if (planArchInfo && planArchInfo.outputs.length > 0) {
                let matchedOut: ArchiveOutputPort | undefined;
                if (cr.sourceOutputLabel) {
                  const want = cr.sourceOutputLabel.trim().toLowerCase();
                  matchedOut = planArchInfo.outputs.find(
                    (o) => o.label.trim().toLowerCase() === want
                  );
                }
                if (!matchedOut && typeof cr.sourceOutputIndex === "number") {
                  matchedOut =
                    planArchInfo.outputs[
                      Math.max(
                        0,
                        Math.min(planArchInfo.outputs.length - 1, cr.sourceOutputIndex)
                      )
                    ];
                }
                matchedOut = matchedOut || planArchInfo.outputs[0];
                resolvedSourceHandle = `out-right-${matchedOut.id}`;
              }

              const explicitTH = isValidHandle(cr.targetHandle)
                ? cr.targetHandle
                : undefined;

              const existingIdx = nextEdges.findIndex(
                (e) => e.source === resolvedSrc && e.target === resolvedTgt
              );
              if (existingIdx !== -1) {
                // Upgrade existing rewired boundary edge with the AI's matched output handle & label
                if (planArchInfo && resolvedSourceHandle) {
                  nextEdges[existingIdx] = {
                    ...nextEdges[existingIdx],
                    sourceHandle: resolvedSourceHandle,
                    targetHandle: explicitTH ?? "left",
                    kind: cr.kind,
                    label: cr.label || nextEdges[existingIdx].label,
                  };
                }
                continue;
              }

              const newId = uid("edge");
              if (
                (resolvedSourceHandle && !resolvedSourceHandle.startsWith("out-")) ||
                explicitTH
              ) {
                aiExplicitHandleEdgeIds.add(newId);
              }

              nextEdges.push({
                id: newId,
                source: resolvedSrc,
                target: resolvedTgt,
                sourceHandle: resolvedSourceHandle ?? "right",
                targetHandle: explicitTH ?? "left",
                manualHandles: Boolean(
                  !resolvedSourceHandle?.startsWith("out-") &&
                    (resolvedSourceHandle || explicitTH)
                ),
                kind: cr.kind,
                label: cr.label,
              });
              result.createdEdges++;
            }

            // 2D. Arrange ALL post-archive root items (Archives + Remaining Root Cards) cleanly L -> R!
            const absLayouts: Record<string, CanvasCardLayout> = {};
            for (const id of postArchiveRootIds) {
              absLayouts[id] = origAbsLayouts[id] || {
                x: 100,
                y: 100,
                width: createdArchiveSet.has(id) ? 380 : 340,
                height: createdArchiveSet.has(id) ? 280 : 280,
                color: "white" as CardColor,
              };
            }

            if (applyLayout) {
              const placed = new Set<string>();
              const cleanCols: string[][] = [];
              for (const col of plan.columns) {
                const filtered = col
                  .map((id) => resolveId(id))
                  .filter(
                    (id) => postArchiveRootSet.has(id) && !placed.has(id)
                  );
                if (filtered.length > 0) {
                  filtered.forEach((id) => placed.add(id));
                  cleanCols.push(filtered);
                }
              }
              // Ensure any created archives not listed in plan.columns still get clean L->R columns
              for (const aid of createdArchiveIds) {
                if (!placed.has(aid)) {
                  placed.add(aid);
                  cleanCols.push([aid]);
                }
              }
              const leftovers = postArchiveRootIds.filter((id) => !placed.has(id));
              if (leftovers.length > 0) {
                cleanCols.push(leftovers);
              }

              const COL_GAP = createdArchiveIds.length > 0 ? 156 : 128;
              const ROW_GAP = 54;
              const BASE_X = 64;
              const BASE_Y = 88;

              const colHeights = cleanCols.map((col) =>
                col.reduce((acc, id, idx) => {
                  const l = absLayouts[id];
                  const h = l.collapsed ? 86 : l.height;
                  return acc + h + (idx > 0 ? ROW_GAP : 0);
                }, 0)
              );
              const maxColH = Math.max(360, ...colHeights);

              let cursorX = BASE_X;
              for (let c = 0; c < cleanCols.length; c++) {
                const col = cleanCols[c];
                const colWidth = Math.max(
                  300,
                  ...col.map((id) => absLayouts[id].width)
                );
                let cursorY = BASE_Y + Math.round((maxColH - colHeights[c]) / 2);

                for (const id of col) {
                  const l = absLayouts[id];
                  const h = l.collapsed ? 86 : l.height;
                  absLayouts[id] = {
                    ...l,
                    x: Math.round(cursorX),
                    y: Math.round(cursorY),
                    manuallyMoved: false,
                  };
                  cursorY += h + ROW_GAP;
                  result.repositionedCards++;
                }
                cursorX += colWidth + COL_GAP;
              }
            }

            // 2E. Apply thematic groups to post-archive root items (never wrapping newly created archives!)
            let nextGroups: CanvasGroup[] = session.groups;

            if (applyGroups && plan.groups.length > 0) {
              const assignedCards = new Set<string>();
              const builtGroups: CanvasGroup[] = [];

              for (const gPlan of plan.groups) {
                const members = gPlan.memberIds
                  .map((id) => resolveId(id))
                  .filter(
                    (id) =>
                      postArchiveRootSet.has(id) &&
                      !createdArchiveSet.has(id) &&
                      !assignedCards.has(id)
                  );
                if (members.length === 0) continue;
                members.forEach((id) => assignedCards.add(id));

                let minX = Infinity;
                let minY = Infinity;
                let maxX = -Infinity;
                let maxY = -Infinity;
                for (const id of members) {
                  const l = absLayouts[id];
                  const h = l.collapsed ? 86 : l.height;
                  minX = Math.min(minX, l.x);
                  minY = Math.min(minY, l.y);
                  maxX = Math.max(maxX, l.x + l.width);
                  maxY = Math.max(maxY, l.y + h);
                }

                const existingGrp = gPlan.id
                  ? session.groups.find((g) => g.id === gPlan.id && isCanvasGroup(g))
                  : undefined;
                const grpId = existingGrp?.id || uid("grp");
                const gx = Math.round(minX - 24);
                const gy = Math.round(minY - 52);

                builtGroups.push({
                  id: grpId,
                  archiveId,
                  title: gPlan.title.trim() || existingGrp?.title || "Section",
                  color: gPlan.color || existingGrp?.color || "lavender",
                  x: gx,
                  y: gy,
                  width: Math.max(360, Math.round(maxX - minX + 48)),
                  height: Math.max(240, Math.round(maxY - minY + 78)),
                });

                for (const id of members) {
                  const l = absLayouts[id];
                  nextLayouts[id] = {
                    ...l,
                    groupId: grpId,
                    x: Math.round(l.x - gx),
                    y: Math.round(l.y - gy),
                  };
                }
                result.groupsApplied++;
              }

              // Unassigned post-archive root items (including ALL created Archives) sit cleanly in top-level absolute coordinates!
              for (const id of postArchiveRootIds) {
                if (!assignedCards.has(id)) {
                  const l = absLayouts[id];
                  nextLayouts[id] = {
                    ...l,
                    groupId: undefined,
                    x: Math.round(l.x),
                    y: Math.round(l.y),
                  };
                }
              }

              nextGroups = [
                ...session.groups.filter((group) => !isCanvasGroup(group)),
                ...builtGroups,
              ];
            } else {
              // Refit existing groups around surviving non-archived members, and drop emptied sections
              const survivingGroups: CanvasGroup[] = [];
              for (const grp of session.groups) {
                if (!isCanvasGroup(grp)) {
                  survivingGroups.push(grp);
                  continue;
                }
                const members = postArchiveRootIds.filter(
                  (id) =>
                    !createdArchiveSet.has(id) &&
                    session.cardLayouts[id]?.groupId === grp.id
                );
                if (members.length === 0) continue;
                let minX = Infinity;
                let minY = Infinity;
                let maxX = -Infinity;
                let maxY = -Infinity;
                for (const id of members) {
                  const l = absLayouts[id];
                  const h = l.collapsed ? 86 : l.height;
                  minX = Math.min(minX, l.x);
                  minY = Math.min(minY, l.y);
                  maxX = Math.max(maxX, l.x + l.width);
                  maxY = Math.max(maxY, l.y + h);
                }
                const gx = Math.round(minX - 24);
                const gy = Math.round(minY - 52);
                for (const id of members) {
                  const l = absLayouts[id];
                  nextLayouts[id] = {
                    ...l,
                    groupId: grp.id,
                    x: Math.round(l.x - gx),
                    y: Math.round(l.y - gy),
                  };
                }
                survivingGroups.push({
                  ...grp,
                  x: gx,
                  y: gy,
                  width: Math.max(360, Math.round(maxX - minX + 48)),
                  height: Math.max(240, Math.round(maxY - minY + 78)),
                });
              }

              for (const id of postArchiveRootIds) {
                if (createdArchiveSet.has(id) || !session.cardLayouts[id]?.groupId) {
                  const l = absLayouts[id];
                  nextLayouts[id] = {
                    ...l,
                    groupId: undefined,
                    x: Math.round(l.x),
                    y: Math.round(l.y),
                  };
                }
              }

              nextGroups = survivingGroups;
            }

            // 2F. Optimize non-manual, non-AI-explicit, non-output-port edges to cleanest shortest sides
            const finalEdges = nextEdges.map((edge) => {
              if (
                !isPostArchiveRootEdge(edge) ||
                edge.manualHandles ||
                aiExplicitHandleEdgeIds.has(edge.id)
              ) {
                return edge;
              }
              if (
                edge.sourceHandle?.startsWith("item-") ||
                edge.targetHandle?.startsWith("item-") ||
                edge.sourceHandle?.startsWith("out-")
              ) {
                return edge;
              }
              const sRect = getAbsolutePos(edge.source, nextLayouts, nextGroups);
              const tRect = getAbsolutePos(edge.target, nextLayouts, nextGroups);
              const best = computeShortestHandles(sRect, tRect);
              return {
                ...edge,
                sourceHandle: best.sourceHandle,
                targetHandle: best.targetHandle,
              };
            });

            return {
              ...session,
              sources: nextSources,
              groups: nextGroups,
              archives: nextArchives,
              cardLayouts: nextLayouts,
              edges: finalEdges,
            };
          });

          return result;
        },

        // ============================================================
        // EDGES (CREATE, RENAME, RETYPE, REVERSE, DELETE)
        // ============================================================

        addEvidenceEdge: (
          source,
          target,
          kind,
          label,
          sourceHandle,
          targetHandle,
          manualHandles = false
        ) => {
          if (source === target) return;
          const session = get().getActiveSession();
          const duplicate = session.edges.some(
            (e) =>
              e.source === source &&
              e.target === target &&
              e.sourceHandle === sourceHandle &&
              e.targetHandle === targetHandle
          );
          if (duplicate) return;

          // Auto-label with exact Goal checklist item or Archive output port text!
          let resolvedLabel = label;
          if (!resolvedLabel) {
            const handleStr = sourceHandle || targetHandle || "";
            const goalMatch = handleStr.match(/^item-(?:left|right)-(.+)$/);
            if (goalMatch) {
              const itemId = goalMatch[1];
              for (const g of session.goals || []) {
                const found = g.items.find((it) => it.id === itemId);
                if (found) {
                  resolvedLabel = found.text;
                  break;
                }
              }
            }
            const outMatch = handleStr.match(/^out-(?:left|right)-(.+)$/);
            if (!resolvedLabel && outMatch) {
              const portId = outMatch[1];
              for (const arch of session.archives || []) {
                const found = arch.outputs.find((o) => o.id === portId);
                if (found) {
                  resolvedLabel = found.label;
                  break;
                }
              }
            }
          }

          pushCheckpointInternal("connect cards");
          updateActiveSession((cur) => {
            let finalSourceHandle = sourceHandle || "right";
            let finalTargetHandle = targetHandle || "left";
            if (!manualHandles) {
              const sRect = getAbsolutePos(source, cur.cardLayouts, cur.groups);
              const tRect = getAbsolutePos(target, cur.cardLayouts, cur.groups);
              const best = computeShortestHandles(
                sRect,
                tRect,
                sourceHandle,
                targetHandle
              );
              finalSourceHandle = best.sourceHandle;
              finalTargetHandle = best.targetHandle;
            }
            return {
              ...cur,
              edges: [
                ...cur.edges,
                {
                  id: uid("edge"),
                  source,
                  target,
                  sourceHandle: finalSourceHandle,
                  targetHandle: finalTargetHandle,
                  manualHandles: manualHandles || undefined,
                  kind,
                  label: resolvedLabel || kind.toLowerCase(),
                },
              ],
            };
          });
        },

        updateEvidenceEdge: (edgeId, patch) => {
          pushCheckpointInternal("update link");
          updateActiveSession((session) => ({
            ...session,
            edges: session.edges.map((e) =>
              e.id === edgeId ? { ...e, ...patch } : e
            ),
          }));
        },

        reverseEvidenceEdge: (edgeId) => {
          pushCheckpointInternal("reverse link");
          updateActiveSession((session) => ({
            ...session,
            edges: session.edges.map((e) => {
              if (e.id !== edgeId) return e;
              // Manually placed arrows swap their exact pinned handles without auto-rerouting
              if (e.manualHandles) {
                return {
                  ...e,
                  source: e.target,
                  target: e.source,
                  sourceHandle: e.targetHandle || "right",
                  targetHandle: e.sourceHandle || "left",
                  manualHandles: true,
                };
              }
              const sRect = getAbsolutePos(
                e.target,
                session.cardLayouts,
                session.groups
              );
              const tRect = getAbsolutePos(
                e.source,
                session.cardLayouts,
                session.groups
              );
              const best = computeShortestHandles(
                sRect,
                tRect,
                e.targetHandle,
                e.sourceHandle
              );
              return {
                ...e,
                source: e.target,
                target: e.source,
                sourceHandle: best.sourceHandle,
                targetHandle: best.targetHandle,
              };
            }),
          }));
        },

        resetEdgeHandlesToAuto: (edgeId) => {
          pushCheckpointInternal("optimize link path");
          updateActiveSession((session) => ({
            ...session,
            edges: session.edges.map((e) => {
              if (e.id !== edgeId) return e;
              const sRect = getAbsolutePos(
                e.source,
                session.cardLayouts,
                session.groups
              );
              const tRect = getAbsolutePos(
                e.target,
                session.cardLayouts,
                session.groups
              );
              const best = computeShortestHandles(
                sRect,
                tRect,
                e.sourceHandle,
                e.targetHandle
              );
              return {
                ...e,
                sourceHandle: best.sourceHandle,
                targetHandle: best.targetHandle,
                manualHandles: false,
              };
            }),
          }));
        },

        removeEvidenceEdge: (edgeId) => {
          pushCheckpointInternal("delete link");
          updateActiveSession((session) => ({
            ...session,
            edges: session.edges.filter((e) => e.id !== edgeId),
          }));
        },

        setCliProviders: (cliProviders) => set({ cliProviders }),
        updateCliSettings: (patch) => {
          set((s) => ({ cliSettings: { ...s.cliSettings, ...patch } }));
          triggerVaultSync();
        },
      };
    },
    {
      name: "superlearn-spatial-v5",
      storage: debouncedStateStorage,
      partialize: (state) => ({
        cases: state.cases,
        activeCaseId: state.activeCaseId,
        sessions: state.sessions,
        totalXp: state.totalXp,
        defendedCaseIds: state.defendedCaseIds,
        cliSettings: state.cliSettings,
        appSettings: state.appSettings,
        leftSidebarWidth: state.leftSidebarWidth,
        rightPanelWidth: state.rightPanelWidth,
      }),
      merge: (persistedState, currentState) => {
        const persisted = persistedState as Partial<InvestigationStore> | undefined;
        const mergedCases: CaseDefinition[] =
          Array.isArray(persisted?.cases) && persisted.cases.length > 0
            ? persisted.cases
            : currentState.cases;

        const rawSessions = persisted?.sessions || {};
        const normalizedSessions: Record<string, CaseSessionState> = {};
        for (const [cid, sess] of Object.entries(rawSessions)) {
          const def =
            mergedCases.find((c) => c.id === cid) || mergedCases[0];
          if (def) {
            normalizedSessions[cid] = normalizeSession(sess, def);
          }
        }

        const mergedActiveId =
          typeof persisted?.activeCaseId === "string" &&
          mergedCases.some((c) => c.id === persisted.activeCaseId)
            ? persisted.activeCaseId
            : mergedCases[0].id;
        if (!normalizedSessions[mergedActiveId]) {
          const activeDef =
            mergedCases.find((c) => c.id === mergedActiveId) || mergedCases[0];
          normalizedSessions[mergedActiveId] = createInitialSession(activeDef);
        }

        const mergedSettings: AppSettings = {
          ...DEFAULT_APP_SETTINGS,
          ...(persisted?.appSettings || {}),
          wikipediaLanguages:
            Array.isArray(persisted?.appSettings?.wikipediaLanguages) &&
            persisted.appSettings.wikipediaLanguages.length > 0
              ? persisted.appSettings.wikipediaLanguages
              : [...DEFAULT_APP_SETTINGS.wikipediaLanguages],
          searchEnabledProviders: {
            ...DEFAULT_APP_SETTINGS.searchEnabledProviders,
            ...(persisted?.appSettings?.searchEnabledProviders || {}),
          },
          sentenceSearchSources: {
            ...DEFAULT_APP_SETTINGS.sentenceSearchSources,
            ...(persisted?.appSettings?.sentenceSearchSources || {}),
          },
          hotkeys: {
            ...DEFAULT_HOTKEYS,
            ...(persisted?.appSettings?.hotkeys || {}),
            toggleCursor:
              persisted?.appSettings?.hotkeys?.toggleCursor ||
              DEFAULT_HOTKEYS.toggleCursor,
          },
        };
        return {
          ...currentState,
          ...(persisted || {}),
          cases: mergedCases,
          activeCaseId: mergedActiveId,
          sessions: normalizedSessions,
          appSettings: mergedSettings,
          canvasCursorMode: mergedSettings.defaultCursorMode,
        };
      },
    }
  )
);
