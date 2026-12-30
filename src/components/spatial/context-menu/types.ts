import type {
  CanvasCursorMode,
  CardColor,
  EvidenceEdgeKind,
  SymlinkTargetKind,
} from "@/types/investigation";

export type ContextMenuTarget =
  | { kind: "pane"; x: number; y: number; flowPos: { x: number; y: number }; nodesOpen?: boolean }
  | { kind: "browser"; x: number; y: number; nodeId: string }
  | { kind: "note"; x: number; y: number; nodeId: string }
  | { kind: "function"; x: number; y: number; nodeId: string }
  | { kind: "graph"; x: number; y: number; nodeId: string }
  | { kind: "goal"; x: number; y: number; nodeId: string }
  | { kind: "flashcard"; x: number; y: number; nodeId: string }
  | { kind: "image"; x: number; y: number; nodeId: string }
  | { kind: "pdf"; x: number; y: number; nodeId: string }
  | { kind: "archive"; x: number; y: number; nodeId: string }
  | { kind: "symlink"; x: number; y: number; nodeId: string }
  | { kind: "group"; x: number; y: number; groupId: string }
  | { kind: "edge"; x: number; y: number; edgeId: string }
  | { kind: "multi"; x: number; y: number; nodeIds: string[] };

export const COLOR_SWATCHES: { color: CardColor; bg: string; label: string }[] = [
  { color: "white", bg: "bg-white border-zinc-300", label: "White" },
  { color: "sage", bg: "bg-[#d1edd8] border-emerald-400", label: "Sage" },
  { color: "lavender", bg: "bg-[#e3dcff] border-violet-400", label: "Lavender" },
  { color: "sky", bg: "bg-[#d6e9ff] border-blue-400", label: "Sky" },
  { color: "yellow", bg: "bg-[#fcf1b1] border-amber-400", label: "Yellow" },
  { color: "rose", bg: "bg-[#ffdce0] border-rose-400", label: "Rose" },
];

export const EDGE_KINDS: { kind: EvidenceEdgeKind; dot: string; label: string }[] = [
  { kind: "SUPPORTS", dot: "bg-emerald-500", label: "Supports" },
  { kind: "PROVES", dot: "bg-zinc-900", label: "Proves" },
  { kind: "DERIVES", dot: "bg-indigo-500", label: "Derives" },
  { kind: "CITES", dot: "bg-blue-500", label: "Cites" },
  { kind: "CONTRADICTS", dot: "bg-red-500", label: "Contradicts" },
];

export interface CanvasContextMenuActions {
  // Pane
  onAppendWebAt: (pos: { x: number; y: number }) => void;
  onSearchSentencesAt: (pos: { x: number; y: number }) => void;
  onCreateNoteAt: (pos: { x: number; y: number }) => void;
  onCreateGoalAt: (pos: { x: number; y: number }) => void;
  onCreateFlashcardAt: (pos: { x: number; y: number }) => void;
  onAddImageAt: (pos: { x: number; y: number }) => void;
  onAddPdfAt: (pos: { x: number; y: number }) => void;
  onCreateGroupAt: (pos: { x: number; y: number }) => void;
  onOpenAiOrganize: () => void;
  onOpenAiCanvasCommand: () => void;
  onForceArrange: () => void;
  onTidyArrange: () => void;
  onFitBoard: () => void;
  onToggleSubgoals: () => void;
  onSetCursorMode: (mode: CanvasCursorMode) => void;
  cursorMode: CanvasCursorMode;
  toggleCursorKey: string;
  onOpenSettings: () => void;
  onUndo: () => void;
  onRedo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  undoLabel?: string;

  // Card / Node actions
  onOpenInspector: (kind: "browser" | "note" | "image" | "pdf", id: string) => void;
  onToggleBrowserNotePanel: (sourceId: string) => void;
  onHighlightSelection: (sourceId: string) => void;
  onSearchInSentencesFromCard: (sourceId: string) => void;
  onExtractQuote: (sourceId: string) => void;
  onToggleViewMode: (sourceId: string) => void;
  onOpenExternalUrl: (sourceId: string) => void;
  onChainForward: (nodeId: string) => void;
  onChainBackwards: (nodeId: string) => void;
  onStartLinkMode: (nodeId: string) => void;
  onBrowseFromCard: (nodeId: string) => void;
  onGroupIds: (ids: string[]) => void;
  onRemoveFromGroup: (nodeId: string) => void;
  onSetColor: (ids: string[], color: CardColor) => void;
  onSetNodesHidden: (ids: string[], hidden: boolean) => void;
  onToggleCollapse: (nodeId: string) => void;
  onZoomToNode: (nodeId: string) => void;
  onDuplicateNote: (noteId: string) => void;
  onCloneSource: (sourceId: string) => void;
  onCreateSymlinkHere: (kind: SymlinkTargetKind, nodeId: string) => void;
  onSymlinkToFolder: (kind: SymlinkTargetKind, nodeId: string) => void;
  onJumpToSymlinkTarget: (symlinkId: string) => void;
  onOpenSymlinkTarget: (symlinkId: string) => void;
  onAddGoalSubItem: (goalId: string) => void;
  onAddFlashcardCard: (deckId: string) => void;
  onOpenFlashcardsTab: () => void;
  onCollapseIntoArchive: (ids: string[]) => void;
  onZoomIntoArchive: (archiveId: string) => void;
  onOpenArchiveEditor: (archiveId: string) => void;
  onAddArchiveOutputQuick: (archiveId: string) => void;
  onUnarchive: (archiveId: string) => void;
  onDeleteNode: (
    kind: "browser" | "note" | "goal" | "flashcard" | "image" | "pdf" | "symlink",
    id: string
  ) => void;
  onDeleteMulti: (ids: string[]) => void;

  // Group actions
  onCreateNoteInGroup: (groupId: string) => void;
  onCreateGoalInGroup: (groupId: string) => void;
  onFitGroup: (groupId: string) => void;
  onUngroup: (groupId: string) => void;

  // Edge actions
  onStartRenameEdge: (edgeId: string) => void;
  onSetEdgeKind: (edgeId: string, kind: EvidenceEdgeKind) => void;
  onReverseEdge: (edgeId: string) => void;
  onOptimizeEdgePath: (edgeId: string) => void;
  onDeleteEdge: (edgeId: string) => void;

  // Helpers for dynamic labels
  getNodeMeta: (nodeId: string) => {
    inGroup: boolean;
    collapsed: boolean;
    color: CardColor;
    viewMode?: "reader" | "live";
    notePanelOpen?: boolean;
    isStackedWeb?: boolean;
    isChat?: boolean;
    chatResultCount?: number;
    hasWebFrame?: boolean;
    hasOriginalUrl?: boolean;
    aggregator?: boolean;
    canSplitWikipedia?: boolean;
    isWikiSection?: boolean;
    wikiFull?: boolean;
    hasPdf?: boolean;
    isPdfRange?: boolean;
    pdfFull?: boolean;
    hideStackOutput?: boolean;
    hidden?: boolean;
    isStack?: boolean;
    stackMember?: boolean;
  };
  getEdgeMeta: (edgeId: string) => {
    label: string;
    kind: EvidenceEdgeKind;
    manualHandles?: boolean;
  } | null;
}

interface CanvasContextMenuProps {
  target: ContextMenuTarget | null;
  onClose: () => void;
  actions: CanvasContextMenuActions;
}
