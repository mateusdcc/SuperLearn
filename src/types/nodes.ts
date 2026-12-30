import type { MathRenderer } from "./noteMath";
import type { CanvasCardLayout, CanvasGroup, CardColor, EvidenceEdge } from "./graph";
import type { SentenceSourceKind } from "./settings";

export interface ChatResultEntry {
  id: string;
  prompt: string;
  title: string;
  markdown: string;
  excerpt: string;
  wordCount: number;
  contextIds: string[];
  highlights?: SourceHighlight[];
  createdAt: string;
}

export interface ChatNodeMetadata {
  prompt: string;
  contextIds: string[];
  results?: ChatResultEntry[];
  activeResultIndex?: number;
}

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
  /** Zero-based occurrence of the normalized quote in its rendered source. */
  occurrence?: number;
  stackEntryId?: string;
  fullArticle?: boolean;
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
  userNote?: string;
  highlights?: SourceHighlight[];
  stackEntries?: StackedWebEntry[];
  activeStackIndex?: number;
  stackQuery?: string;
  sectionView?: { originalId: string; showFull?: boolean };
  wikiComplete?: boolean;
  chat?: ChatNodeMetadata;
  aiDescription?: { parentChatId: string };
}

export interface NoteAggregatorAttachment {
  /** Registered aggregator extension id (e.g. "subgoals"). */
  kind: string;
  /**
   * Stable UID of the destination canvas (`caseDef.id` for a root folder canvas,
   * or `archive.id` for a nested archive canvas). Undefined means current canvas.
   */
  targetCanvasUid?: string;
  /** Last-known title of the destination canvas for broken-target UI diagnostics. */
  targetLastKnownTitle?: string;
  /** Extension-specific options (e.g. `{ collapsible: true }`). */
  options?: Record<string, unknown>;
}

export interface SubgoalAggregatorConfig {
  /** Legacy archive-scoped target (kept for backward compatibility). */
  targetArchiveId?: string | null;
  /** Stable UID of any destination canvas in the vault (`caseId` or `archive.id`). */
  targetCanvasUid?: string;
  /** Snapshot of destination canvas title for broken-destination warnings. */
  targetLastKnownTitle?: string;
  collapsible?: boolean;
}

export interface FieldNote {
  mathRenderer?: MathRenderer;
  id: string;
  title: string;
  html: string;
  plainText: string;
  tags: string[];
  color?: CardColor;
  linkedSubgoalId?: string;
  citedSourceIds: string[];
  subgoalAggregator?: SubgoalAggregatorConfig;
  aggregators?: NoteAggregatorAttachment[];
  pinnedToCanvas: boolean;
  updatedAt: string;
}

export interface CanvasImageModel {
  id: string;
  title: string;
  src: string;
  caption?: string;
  naturalWidth?: number;
  naturalHeight?: number;
  createdAt: string;
}

export interface PdfHighlightRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PdfHighlight {
  id: string;
  page: number;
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

export interface PdfPageRange {
  start: number;
  end: number;
}

export interface PdfNodeModel {
  id: string;
  title: string;
  src: string;
  fileName: string;
  pageCount: number;
  currentPage: number;
  zoom: number;
  highlights: PdfHighlight[];
  userNote?: string;
  extractedText?: string;
  viewSettings?: PdfViewSettings;
  pageRange?: PdfPageRange;
  showFullDocument?: boolean;
  createdAt: string;
}

export type SymlinkTargetKind =
  | "note"
  | "source"
  | "goal"
  | "flashcard"
  | "image"
  | "pdf"
  | "archive"
  | "graph"
  | "group";

export interface SymlinkNodeModel {
  id: string;
  targetCaseId: string;
  targetId: string;
  targetKind: SymlinkTargetKind;
  alias?: string;
  /** Compact live reference placed from the bookmark shelf. */
  bookmark?: boolean;
  createdAt: string;
}

export interface GoalChecklistItem {
  id: string;
  text: string;
  completed: boolean;
}

export type GraphChartType = "bar" | "horizontal" | "line" | "area" | "donut" | "scatter" | "list";

export interface GraphDataRow {
  id: string;
  label: string;
  value: string;
}

export type SplitRule = "chapters" | "subchapters" | "both" | "allHeadings" | "pages" | "currentPage" | "custom" | "paragraphs";
export interface FunctionNodeModel {
  id: string;
  kind: "split" | "select";
  selectedPartKey?: string;
  rule: SplitRule;
  chunkSize: string;
  customRanges?: string;
}

export interface GraphNodeModel {
  id: string;
  title: string;
  chartType: GraphChartType;
  rows: GraphDataRow[];
  dataPanelHidden?: boolean;
  presentation?: {
    xAxisLabel?: string;
    yAxisLabel?: string;
    seriesLabel?: string;
    valueUnit?: string;
    showValueLabels?: boolean;
    showLegend?: boolean;
    showGrid?: boolean;
    color?: string;
  };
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
  stack?: { activeMemberId?: string; originalId?: string };
  id: string;
  title: string;
  html: string;
  plainText: string;
  outputs: ArchiveOutputPort[];
  showInheritedOutputs: boolean;
  memberIds: string[];
  parentArchiveId?: string | null;
  subgoals?: ResearchSubgoal[];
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
