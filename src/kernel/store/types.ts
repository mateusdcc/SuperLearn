import type { StoreApi } from "zustand";
import type {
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
  GoalChecklistItem,
  GoalNodeModel,
  GraphNodeModel,
  FunctionNodeModel,
  GraphDataRow,
  HighlightColor,
  HotkeyActionId,
  NoteAggregatorAttachment,
  OmnibarSearchTab,
  PdfHighlight,
  PdfNodeModel,
  PdfPageRange,
  ResearchSubgoal,
  SentenceMatchItem,
  SourceHighlight,
  SymlinkNodeModel,
  SymlinkTargetKind,
  VaultRegistryEntry,
  WorkspaceMode,
} from "@/types/investigation";
import type { VaultLoadResult } from "@/kernel/platform";

export interface SelectedInspectorItem {
  type: "note" | "source" | "archive" | "folder" | "image" | "pdf" | "graph";
  id: string;
}

export interface HistorySnapshot {
  label: string;
  sources: EvidenceSource[];
  notes: FieldNote[];
  goals: GoalNodeModel[];
  graphs: GraphNodeModel[];
  functions?: FunctionNodeModel[];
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

export interface VaultSlice {
  cases: CaseDefinition[];
  activeCaseId: string;
  sessions: Record<string, CaseSessionState>;
  totalXp: number;
  defendedCaseIds: string[];
  activeVault: VaultRegistryEntry | null;
  vaults: VaultRegistryEntry[];
  vaultManagerOpen: boolean;
  vaultManagerMode: "home" | "create";

  setVaultManagerOpen: (open: boolean, mode?: "home" | "create") => void;
  initializeVaultSystem: () => Promise<void>;
  switchToVault: (vaultPath: string) => Promise<boolean>;
  createNewVault: (name: string, parentDir: string) => Promise<boolean>;
  removeVaultEntry: (vaultId: string) => Promise<void>;
  applyVaultLoadResult: (result: VaultLoadResult) => void;
  flushVaultToDisk: () => void;

  getActiveCase: () => CaseDefinition;
  getActiveSession: () => CaseSessionState;

  selectCase: (caseId: string) => void;
  addCustomCase: (caseDef: CaseDefinition) => void;
  createVaultFolder: (title: string, parentArchiveId?: string | null) => string;
  renameVaultFolder: (folderId: string, title: string) => void;
  deleteVaultFolder: (folderId: string) => void;
  resetActiveCase: () => void;

  moveItemToFolder: (
    kind:
      | "note"
      | "source"
      | "goal"
      | "graph"
      | "flashcard"
      | "image"
      | "pdf"
      | "archive"
      | "symlink",
    itemId: string,
    sourceCaseId: string,
    targetCaseId: string,
    targetArchiveId: string | null
  ) => boolean;
}

export interface HistorySlice {
  historyPast: HistorySnapshot[];
  historyFuture: HistorySnapshot[];
  pushUndoCheckpoint: (label: string) => void;
  undo: () => string | null;
  redo: () => string | null;
  clearHistory: () => void;
}

export interface UiSlice {
  cliProviders: CliProviderInfo[];
  cliSettings: CliSettings;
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
  settingsDestination?: "ai" | "search" | "editor" | "discord";
  aiOrganizeOpen: boolean;
  aiCanvasCommandOpen: boolean;
  cliSettingsOpen: boolean;
  caseHubOpen: boolean;
  mobileInspectorOpen: boolean;
  searchQuerySeed: string;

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
  setSettingsOpen: (open: boolean, destination?: "ai" | "search" | "editor" | "discord") => void;
  setAiOrganizeOpen: (open: boolean) => void;
  setAiCanvasCommandOpen: (open: boolean) => void;
  setCliSettingsOpen: (open: boolean) => void;
  setCaseHubOpen: (open: boolean) => void;
  setMobileInspectorOpen: (open: boolean) => void;
  triggerWebSearch: (query: string) => void;
  setCliProviders: (providers: CliProviderInfo[]) => void;
  updateCliSettings: (patch: Partial<CliSettings>) => void;
}

export interface SettingsSlice {
  appSettings: AppSettings;
  updateAppSettings: (patch: Partial<AppSettings>) => void;
  resetAppSettings: () => void;
  updateHotkey: (action: HotkeyActionId, key: string) => void;
  updateCommandHotkey: (actionId: string, combo: string) => void;
  resetHotkeys: () => void;
  importWorkspaceJson: (raw: string) => boolean;
}

export interface FolderMetadataSlice {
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
}

export interface SourcesSlice {
  createChatNode: (pos: { x: number; y: number }) => EvidenceSource;
  commitChatResponse: (
    scope: { caseId: string; vaultId?: string },
    id: string,
    result: {
      prompt: string;
      contextIds: string[];
      main: string;
      children: { title: string; markdown: string }[];
      researchArticles?: ClippedArticle[];
    }
  ) => void;
  appendResearchArticles: (articles: ClippedArticle[], pos: { x: number; y: number }) => EvidenceSource[];
  cycleChatResult: (
    sourceId: string,
    deltaOrIndex: number,
    absolute?: boolean
  ) => void;
  deleteChatResult: (sourceId: string, resultId?: string) => void;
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
    color?: HighlightColor,
    occurrence?: number,
    stackEntryId?: string,
    recordHistory?: boolean
  ) => SourceHighlight | null;
  removeSourceHighlight: (sourceId: string, highlightId: string) => void;
  removeSource: (sourceId: string) => void;
  linkSourceToSubgoal: (sourceId: string, subgoalId: string) => void;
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
}

export interface NotesSlice {
  createFieldNote: (
    title?: string,
    linkedSubgoalId?: string,
    pos?: {
      x: number;
      y: number;
      color?: CardColor;
      spawnedFromId?: string;
      spawnedSide?: "left";
    }
  ) => FieldNote;
  spawnLinkedNoteFromCard: (parentCardId: string, backwards?: boolean) => FieldNote;
  extractQuoteToNote: (
    sourceCardId: string,
    quoteText: string,
    seeLater?: boolean,
    anchor?: { highlightId?: string; occurrence?: number; stackEntryId?: string }
  ) => FieldNote;
  configureSubgoalAggregator: (
    noteId: string,
    config: FieldNote["subgoalAggregator"]
  ) => void;
  configureNoteAggregator: (
    noteId: string,
    kind: string,
    config: Omit<NoteAggregatorAttachment, "kind"> | undefined
  ) => void;
  toggleNoteSubgoal: (noteId: string, taskId: number, sourceCaseId?: string) => void;
  updateFieldNote: (
    noteId: string,
    patch: Partial<
      Pick<
        FieldNote,
        "title" | "html" | "tags" | "color" | "linkedSubgoalId" | "citedSourceIds" | "mathRenderer"
      >
    >
  ) => void;
  deleteFieldNote: (noteId: string) => void;
  duplicateFieldNote: (noteId: string) => FieldNote | null;
}

export interface FunctionsSlice {
  createSplitFunction: (pos: { x: number; y: number }, kind?: FunctionNodeModel["kind"]) => FunctionNodeModel;
  updateSplitFunction: (id: string, patch: Partial<Pick<FunctionNodeModel, "rule" | "chunkSize" | "customRanges" | "selectedPartKey">>) => void;
  runSplitFunction: (id: string, input: import("@/plugins/functions/splitRules").SplitInput, parts: import("@/plugins/functions/splitRules").SplitPart[]) => ArchiveNodeModel | PdfNodeModel | EvidenceSource | FieldNote | null;
}

export interface MediaSlice {
  setNodeBookmarked: (caseId: string, nodeId: string, bookmarked: boolean) => boolean;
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
  spawnImageFromPdf: (
    pdfId: string,
    page: number,
    title: string,
    src: string,
    dims?: { naturalWidth?: number; naturalHeight?: number }
  ) => CanvasImageModel | null;
  spawnImageFromWeb: (
    sourceId: string,
    title: string,
    src: string,
    dims?: { naturalWidth?: number; naturalHeight?: number }
  ) => CanvasImageModel | null;
  spawnImageFromCanvasSource: (
    cardId: string,
    page: number | null,
    title: string,
    src: string,
    dims?: { naturalWidth?: number; naturalHeight?: number }
  ) => CanvasImageModel | null;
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
      bookmark?: boolean;
    }
  ) => SymlinkNodeModel | null;
  updateSymlinkNode: (
    symlinkId: string,
    patch: Partial<Pick<SymlinkNodeModel, "alias">>
  ) => void;
  deleteSymlinkNode: (symlinkId: string) => void;
}

export interface PdfSlice {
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
        | "pageRange"
        | "showFullDocument"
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
    anchor?: { highlightId?: string; rects?: PdfHighlight["rects"]; offset?: number; length?: number }
  ) => FieldNote | null;
}

export interface GraphNodesSlice {
  createGraphNode: (position?: { x: number; y: number }) => GraphNodeModel;
  updateGraphNode: (id: string, patch: Partial<Omit<GraphNodeModel, "id" | "rows">>, undo?: boolean) => void;
  addGraphRow: (id: string) => void;
  updateGraphRow: (id: string, rowId: string, patch: Partial<Omit<GraphDataRow, "id">>) => void;
  removeGraphRow: (id: string, rowId: string) => void;
}

export interface GoalsSlice {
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
}

export interface FlashcardsSlice {
  createFlashcardDeck: (
    title?: string,
    category?: string,
    pos?: { x: number; y: number },
    initialCards?: Array<{ front: string; back: string }>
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
    patch: Partial<
      Pick<FlashcardItem, "front" | "back" | "mastered" | "reviews" | "lastReviewedAt">
    >
  ) => void;
  deleteFlashcardCard: (deckId: string, cardId: string) => void;
  deleteFlashcardDeck: (deckId: string) => void;
  cycleFlashcardDeck: (deckId: string, delta: number) => void;
  reviewFlashcardCard: (deckId: string, cardId: string, mastered: boolean) => void;
}

export interface ArchivesSlice {
  createStack: (
    pos: { x: number; y: number },
    split?:
      | { kind: "wikipedia"; id: string; refreshed?: ClippedArticle }
      | { kind: "pdf"; id: string; ranges: PdfPageRange[] }
  ) => ArchiveNodeModel | null;
  setStackMember: (stackId: string, memberId: string) => void;
  addCardToStack: (stackId: string, cardId: string) => boolean;
  removeCardFromStack: (stackId: string, cardId: string) => void;
  setStackOutputHidden: (cardId: string, hidden: boolean) => void;
  toggleSourceSection: (sourceId: string, recordHistory?: boolean) => void;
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
  addArchiveOutput: (archiveId: string, label: string) => ArchiveOutputPort | null;
  updateArchiveOutput: (archiveId: string, outputId: string, label: string) => void;
  deleteArchiveOutput: (archiveId: string, outputId: string) => void;
  pushNoteFromArchiveOutput: (
    archiveId: string,
    outputId: string
  ) => FieldNote | null;
  deleteArchiveNode: (archiveId: string) => void;
}

export interface GraphSlice {
  updateCardLayout: (
    cardId: string,
    patch: Partial<CanvasCardLayout>,
    recordHistory?: string
  ) => void;
  setNodesHidden: (ids: string[], hidden: boolean) => void;
  toggleNodesHidden: (ids: string[]) => void;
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
}

export interface AiOrganizeSlice {
  applyAiOrganizePlan: (
    plan: AiCanvasOrganizePlan,
    options?: {
      applyLayout?: boolean;
      applyGroups?: boolean;
      applyArchives?: boolean;
    }
  ) => AiOrganizeApplyResult;
}

export type InvestigationStore = VaultSlice &
  HistorySlice &
  UiSlice &
  SettingsSlice &
  FolderMetadataSlice &
  SourcesSlice &
  NotesSlice &
  MediaSlice &
  FunctionsSlice &
  PdfSlice &
  GoalsSlice &
  GraphNodesSlice &
  FlashcardsSlice &
  ArchivesSlice &
  GraphSlice &
  AiOrganizeSlice;

export interface StoreSliceHelpers {
  pushCheckpointInternal: (label: string) => void;
  triggerVaultSync: () => void;
  updateActiveSession: (
    updater: (session: CaseSessionState, activeCase: CaseDefinition) => CaseSessionState,
    opts?: { recordHistory?: string; syncDisk?: boolean }
  ) => void;
}

export type StoreSet = StoreApi<InvestigationStore>["setState"];
export type StoreGet = StoreApi<InvestigationStore>["getState"];

export type StoreSliceCreator<TSlice> = (
  set: StoreSet,
  get: StoreGet,
  helpers: StoreSliceHelpers
) => TSlice;
