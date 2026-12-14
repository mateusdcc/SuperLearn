export type WorkspaceMode = "canvas" | "flashcards";
export type OmnibarSearchTab =
  | "wikipedia"
  | "sentences"
  | "pdfs"
  | "arxiv"
  | "web"
  | "all";
export type SentenceSourceKind =
  | "discussion"
  | "community"
  | "wikipedia"
  | "corpus";

export type CanvasCursorMode = "pan" | "select";
export type CanvasGridVariant = "dots" | "lines" | "cross" | "none";
export type EditorFontFamily = "sans" | "serif" | "mono";

export type HotkeyActionId =
  | "omnibar"
  | "newNote"
  | "newGoal"
  | "newFlashcard"
  | "groupCards"
  | "extractQuote"
  | "cycleColor"
  | "toggleCollapse"
  | "linkMode"
  | "fitBoard"
  | "zoomCard"
  | "forceLayout"
  | "toggleSubgoals"
  | "toggleCursor";

export interface AppSettings {
  // General & Interface
  uiScale: number; // 90 - 115 (%)
  showBottomHints: boolean;
  canvasHints: string[];
  canvasButtons: string[];
  defaultNoteColor: CardColor;
  openBrowserNoteByDefault: boolean;
  reduceMotion: boolean;

  // Editor & Notes
  editorFontFamily: EditorFontFamily;
  editorFontSize: number; // 12 - 20 (px)
  editorLineHeight: number; // 1.4 - 2.0
  showEditorToolbar: boolean;
  showNoteInfoByDefault: boolean;
  autosaveDebounceMs: number; // 150 - 900 (ms)

  // Canvas & Graph
  defaultCursorMode: CanvasCursorMode;
  canvasGridVariant: CanvasGridVariant;
  canvasGridGap: number; // 16 - 40 (px)
  panScrollSpeed: number; // 0.6 - 3.0
  shortestSideArrows: boolean;
  autoStackSpawnedLinks: boolean;
  forceRepulsion: number; // 120000 - 450000
  forceSpringGap: number; // 40 - 180

  // AI Organize defaults & custom prepend prompt
  aiOrganizePrepend: string;
  aiOrganizeDefaultMode: AiOrganizeMode;
  aiOrganizeAllowArchiveByDefault: boolean;

  // Search & Wikipedia configuration
  wikipediaLanguages: string[]; // e.g. ["en", "pt", "es"]
  defaultSearchTab: OmnibarSearchTab;
  searchEnabledProviders: {
    wikipedia: boolean;
    arxiv: boolean;
    web: boolean;
  };
  searchMaxResults: number; // 4 - 20
  searchDebounceMs: number; // 100 - 700
  sentenceSearchSources: {
    wikipedia: boolean;
    hackerNews: boolean;
    reddit: boolean;
  };
  sentenceMaxResults: number; // 6 - 40
  searchAutoLinkToSelected: boolean;
  searchKeepOpenAfterAdd: boolean;

  // Customizable single-key canvas hotkeys
  hotkeys: Record<HotkeyActionId, string>;
  // Customizable keybinds (single-key or modifier combos like "mod+o", "alt+p") for any Command Palette action
  commandHotkeys?: Record<string, string>;
}

export type CardColor =
  | "white"
  | "sage"
  | "lavender"
  | "sky"
  | "yellow"
  | "rose";

export type EvidenceEdgeKind =
  | "PROVES"
  | "SUPPORTS"
  | "CONTRADICTS"
  | "DERIVES"
  | "CITES";

export interface ArticleLink {
  title: string;
  url: string;
}

export interface ResearchSubgoal {
  id: string;
  code: string;
  title: string;
  description: string;
  hintQuery: string;
  completed: boolean;
  /** Optional written answer / synthesis — subgoals can stay open questions or carry an answer */
  answer?: string;
}

export interface FolderProperty {
  id: string;
  key: string;
  value: string;
}

export interface FolderMetadata {
  description: string;
  tags: string[];
  properties: FolderProperty[];
}

export type HighlightColor = "yellow" | "green" | "blue" | "rose";

export interface SourceHighlight {
  id: string;
  text: string;
  color: HighlightColor;
  createdAt: string;
}

export interface StackedWebEntry {
  id: string;
  query: string;
  sentence: string;
  title: string;
  author?: string | null;
  url: string;
  domain: string;
  sourceKind: SentenceSourceKind | string;
  published?: string | null;
  markdown: string;
}

export interface EvidenceSource {
  id: string;
  title: string;
  url: string;
  domain: string;
  sourceKind: "wikipedia" | "arxiv" | "web" | "primary";
  excerpt: string;
  markdown: string;
  wordCount: number;
  clippedAt: string;
  linkedSubgoalIds: string[];
  pinnedToCanvas: boolean;
  outboundLinks?: ArticleLink[];
  /** Personal researcher summary / opinion attached directly to this browser node */
  userNote?: string;
  /** Persistent text highlights directly on the web / Wikipedia article */
  highlights?: SourceHighlight[];
  /** Optional layered web entries making this web note a 3D stacked web note */
  stackEntries?: StackedWebEntry[];
  /** Currently visible layer index (0-based) for stacked web notes */
  activeStackIndex?: number;
  /** Original search query that spawned this stacked sentence web note */
  stackQuery?: string;
}

export interface FieldNote {
  id: string;
  title: string;
  html: string;
  plainText: string;
  tags: string[];
  color?: CardColor;
  linkedSubgoalId?: string;
  citedSourceIds: string[];
  pinnedToCanvas: boolean;
  updatedAt: string;
}

export interface CanvasImageModel {
  id: string;
  title: string;
  /** Relative vault asset path (e.g. "assets/img-xxx.png") or data URL in browser mode */
  src: string;
  caption?: string;
  naturalWidth?: number;
  naturalHeight?: number;
  createdAt: string;
}

export interface PdfHighlightRect {
  /** Normalized 0..1 coordinates relative to the page viewport */
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PdfHighlight {
  id: string;
  page: number; // 1-based page number
  text: string;
  color: HighlightColor;
  rects: PdfHighlightRect[];
  note?: string;
  createdAt: string;
}

export type PdfScrollMode = "paginated" | "continuous" | "two-page";
export type PdfFitMode = "fit-width" | "fit-page" | "manual";
export type PdfReadingTint = "paper" | "sepia" | "night";
export type PdfPageGap = "compact" | "normal" | "spacious";

export interface PdfViewSettings {
  scrollMode: PdfScrollMode;
  fitMode: PdfFitMode;
  pageGap: PdfPageGap;
  readingTint: PdfReadingTint;
  showHighlights: boolean;
  showPageNumbers: boolean;
  rememberScrollPosition: boolean;
  lastScrollRatio?: number;
}

export interface PdfNodeModel {
  id: string;
  title: string;
  /** Relative vault path ("assets/doc-xxx.pdf"), "idb-pdf://..." in browser mode, or "" when awaiting upload */
  src: string;
  fileName: string;
  pageCount: number;
  currentPage: number;
  zoom: number; // 0.6 - 2.2
  highlights: PdfHighlight[];
  userNote?: string;
  /** Sampled text from initial pages for search & AI context */
  extractedText?: string;
  /** Per-PDF reading & pagination metadata settings */
  viewSettings?: PdfViewSettings;
  createdAt: string;
}

export type SymlinkTargetKind =
  | "note"
  | "source"
  | "goal"
  | "flashcard"
  | "image"
  | "pdf"
  | "archive";

export interface SymlinkNodeModel {
  id: string;
  targetCaseId: string;
  targetId: string;
  targetKind: SymlinkTargetKind;
  /** Optional custom alias; defaults to live target title */
  alias?: string;
  createdAt: string;
}

export interface VaultRegistryEntry {
  id: string;
  name: string;
  path: string;
  lastOpenedAt: string;
}

export interface CanvasGroup {
  id: string;
  title: string;
  color: CardColor;
  x: number;
  y: number;
  width: number;
  height: number;
  subgoalId?: string;
  archiveId?: string | null;
}

export interface GoalChecklistItem {
  id: string;
  text: string;
  completed: boolean;
}

export interface GoalNodeModel {
  id: string;
  title: string;
  items: GoalChecklistItem[];
}

export interface FlashcardItem {
  id: string;
  front: string;
  back: string;
  mastered: boolean;
  reviews: number;
  lastReviewedAt?: string;
  createdAt: string;
}

export interface FlashcardDeckNodeModel {
  id: string;
  title: string;
  category: string;
  activeIndex: number;
  cards: FlashcardItem[];
}

export interface ArchiveOutputPort {
  id: string;
  label: string;
}

export interface ArchiveNodeModel {
  id: string;
  title: string;
  /** Rich HTML summarization note (supports @mentions to contained items) */
  html: string;
  plainText: string;
  /** Own labeled output ports on this archive */
  outputs: ArchiveOutputPort[];
  /** Whether outputs inherited from child archives inside this folder are displayed */
  showInheritedOutputs: boolean;
  /** IDs of all member cards (sources, notes, goals, flashcards, child archives) inside this archive */
  memberIds: string[];
  /** Parent archive ID when nested inside another archive (null/undefined = root canvas) */
  parentArchiveId?: string | null;
  /** Optional folder-level subgoals (each with an optional answer) */
  subgoals?: ResearchSubgoal[];
  /** Optional Obsidian-style folder metadata (description, tags, custom properties) */
  metadata?: FolderMetadata;
  originalLayout?: {
    cards: Record<string, CanvasCardLayout>;
    positions?: Record<string, { x: number; y: number }>;
    groups: CanvasGroup[];
    connections: EvidenceEdge[];
  };
  createdAt: string;
  updatedAt: string;
}

export interface ResolvedArchiveOutput {
  id: string;
  label: string;
  inherited: boolean;
  fromArchiveId: string;
  fromArchiveTitle: string;
}

export interface CanvasCardLayout {
  x: number;
  y: number;
  width: number;
  height: number;
  color: CardColor;
  groupId?: string;
  collapsed?: boolean;
  viewMode?: "reader" | "live";
  /** Whether the collapsible side-note panel is open on a browser card */
  notePanelOpen?: boolean;
  spawnedFromId?: string;
  manuallyMoved?: boolean;
}

export interface EvidenceEdge {
  id: string;
  source: string;
  target: string;
  sourceHandle?: string;
  targetHandle?: string;
  /** When true, the user manually placed this arrow on specific sides — never auto-reroute its in/out handles */
  manualHandles?: boolean;
  kind: EvidenceEdgeKind;
  label?: string;
}

export interface CaseDefinition {
  id: string;
  title: string;
  subtitle: string;
  discipline: string;
  thesisQuestion: string;
  suggestedQueries: string[];
  subgoals: ResearchSubgoal[];
  starterSources: EvidenceSource[];
  starterNotes: FieldNote[];
  starterGoals?: GoalNodeModel[];
  starterFlashcards?: FlashcardDeckNodeModel[];
  starterImages?: CanvasImageModel[];
  starterPdfs?: PdfNodeModel[];
  starterSymlinks?: SymlinkNodeModel[];
  starterEdges: EvidenceEdge[];
  starterGroups?: CanvasGroup[];
  starterLayouts?: Record<string, CanvasCardLayout>;
}

export interface CaseSessionState {
  caseId: string;
  workspaceMode: WorkspaceMode;
  subgoals: ResearchSubgoal[];
  folderMetadata?: FolderMetadata;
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
  lastUpdated: string;
}

export interface CliProviderInfo {
  id: string;
  name: string;
  binary: string;
  resolved_path: string | null;
  available: boolean;
  version: string | null;
  models: string[];
  description: string;
  invocation_hint: string;
}

export interface CliSettings {
  mode: "auto" | "offline" | "custom" | string;
  modelOverride: string;
  customCommand: string;
}

export interface SearchResultItem {
  id: string;
  title: string;
  url: string;
  snippet: string;
  source_kind: "wikipedia" | "arxiv" | "web" | string;
  domain: string;
  authors: string | null;
  published: string | null;
}

export interface SentenceMatchItem {
  id: string;
  query: string;
  sentence: string;
  source_title: string;
  author: string | null;
  source_kind: SentenceSourceKind | string;
  domain: string;
  url: string;
  published: string | null;
}

export interface ClippedArticle {
  title: string;
  url: string;
  domain: string;
  source_kind: string;
  excerpt: string;
  markdown: string;
  word_count: number;
  fetched_at: string;
  outbound_links?: ArticleLink[];
}

export interface LinkPreviewData {
  url: string;
  domain: string;
  title: string;
  description: string | null;
  extract: string;
  thumbnail: string | null;
  source_kind: "wikipedia" | "discussion" | "web" | string;
}

export interface AiOrganizeEdgeDelete {
  edgeId: string;
  reason: string;
}

export interface AiOrganizeEdgeMove {
  edgeId: string;
  source?: string;
  target?: string;
  sourceHandle?: string;
  targetHandle?: string;
  kind?: EvidenceEdgeKind;
  label?: string;
  reason: string;
}

export interface AiOrganizeEdgeCreate {
  source: string;
  target: string;
  sourceHandle?: string;
  targetHandle?: string;
  /** When source is a planned archive, attach directly to this output port index (0-based) */
  sourceOutputIndex?: number;
  /** Optional output port label to match on a planned archive */
  sourceOutputLabel?: string;
  kind: EvidenceEdgeKind;
  label: string;
  reason: string;
}

export type AiOrganizeMode =
  | "balanced"
  | "archive-distill"
  | "structure-sections"
  | "links-only"
  | "study-map";

export interface AiOrganizeGroupPlan {
  id?: string;
  title: string;
  color: CardColor;
  memberIds: string[];
}

export interface AiOrganizeArchivePlan {
  /** Plan-local archive ID (e.g. "plan-arch-1") so post-archive edges & columns can reference it */
  id?: string;
  title: string;
  summary: string;
  outputs: string[];
  memberIds: string[];
  /** Optional source IDs to clone independently inside this archive when needed from an earlier archive */
  cloneSourceIds?: string[];
  /** Earlier plan archive IDs whose outputs or sources this archive depends on */
  dependsOnArchiveIds?: string[];
  reason: string;
}

export interface AiCanvasOrganizePlan {
  summary: string;
  readingFlow: string;
  engineLabel: string;
  mode?: AiOrganizeMode;
  chainArchives?: boolean;
  cardsReadCount: number;
  linksReadCount: number;
  deleteEdges: AiOrganizeEdgeDelete[];
  moveEdges: AiOrganizeEdgeMove[];
  createEdges: AiOrganizeEdgeCreate[];
  groups: AiOrganizeGroupPlan[];
  archives: AiOrganizeArchivePlan[];
  columns: string[][];
}

export interface AiOrganizeApplyResult {
  deletedEdges: number;
  movedEdges: number;
  createdEdges: number;
  groupsApplied: number;
  archivesCreated: number;
  repositionedCards: number;
}
