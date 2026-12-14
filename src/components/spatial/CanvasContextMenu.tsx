import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  Archive,
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  ArrowUpRight,
  ChevronDown,
  Copy,
  ExternalLink,
  FilePlus2,
  FileUp,
  FolderMinus,
  FolderOpen,
  FolderPlus,
  Globe,
  Hand,
  Highlighter,
  ImagePlus,
  Layers,
  LayoutGrid,
  Link2,
  Maximize2,
  MessageSquareQuote,
  MousePointer2,
  Orbit,
  PanelRight,
  Pencil,
  Plus,
  Quote,
  Redo2,
  Search,
  Settings,
  Sparkles,
  Target,
  Trash2,
  Undo2,
  Ungroup,
  ZoomIn,
} from "lucide-react";
import {
  CanvasCursorMode,
  CardColor,
  EvidenceEdgeKind,
  SymlinkTargetKind,
} from "@/types/investigation";
import { cn } from "@/lib/utils";

export type ContextMenuTarget =
  | { kind: "pane"; x: number; y: number; flowPos: { x: number; y: number } }
  | { kind: "browser"; x: number; y: number; nodeId: string }
  | { kind: "note"; x: number; y: number; nodeId: string }
  | { kind: "goal"; x: number; y: number; nodeId: string }
  | { kind: "flashcard"; x: number; y: number; nodeId: string }
  | { kind: "image"; x: number; y: number; nodeId: string }
  | { kind: "pdf"; x: number; y: number; nodeId: string }
  | { kind: "archive"; x: number; y: number; nodeId: string }
  | { kind: "symlink"; x: number; y: number; nodeId: string }
  | { kind: "group"; x: number; y: number; groupId: string }
  | { kind: "edge"; x: number; y: number; edgeId: string }
  | { kind: "multi"; x: number; y: number; nodeIds: string[] };

const COLOR_SWATCHES: { color: CardColor; bg: string; label: string }[] = [
  { color: "white", bg: "bg-white border-zinc-300", label: "White" },
  { color: "sage", bg: "bg-[#d1edd8] border-emerald-400", label: "Sage" },
  { color: "lavender", bg: "bg-[#e3dcff] border-violet-400", label: "Lavender" },
  { color: "sky", bg: "bg-[#d6e9ff] border-blue-400", label: "Sky" },
  { color: "yellow", bg: "bg-[#fcf1b1] border-amber-400", label: "Yellow" },
  { color: "rose", bg: "bg-[#ffdce0] border-rose-400", label: "Rose" },
];

const EDGE_KINDS: { kind: EvidenceEdgeKind; dot: string; label: string }[] = [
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

export function CanvasContextMenu({
  target,
  onClose,
  actions,
}: CanvasContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number }>({
    left: target?.x ?? 0,
    top: target?.y ?? 0,
  });

  useLayoutEffect(() => {
    if (!target) return;
    const el = menuRef.current;
    const w = el?.offsetWidth || 230;
    const h = el?.offsetHeight || 300;
    const pad = 10;
    const left = Math.max(pad, Math.min(target.x, window.innerWidth - w - pad));
    const top = Math.max(pad, Math.min(target.y, window.innerHeight - h - pad));
    setPos({ left, top });
  }, [target]);

  useEffect(() => {
    if (!target) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    const handlePointerDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKey);
    window.addEventListener("mousedown", handlePointerDown);
    return () => {
      window.removeEventListener("keydown", handleKey);
      window.removeEventListener("mousedown", handlePointerDown);
    };
  }, [target, onClose]);

  if (!target) return null;

  const run = (fn: () => void) => {
    onClose();
    fn();
  };

  return (
    <div
      ref={menuRef}
      role="menu"
      aria-label="Canvas context menu"
      style={{ left: pos.left, top: pos.top }}
      onContextMenu={(e) => e.preventDefault()}
      className="fixed z-50 min-w-[228px] rounded-xl border border-zinc-200 bg-white/98 p-1.5 text-zinc-800 shadow-xl backdrop-blur-md"
    >
      {/* 1. EMPTY CANVAS PANE */}
      {target.kind === "pane" && (
        <>
          <MenuItem
            icon={<Search className="h-3.5 w-3.5 text-blue-600" />}
            label="Append Wikipedia / Web page"
            shortcut="/"
            onClick={() => run(() => actions.onAppendWebAt(target.flowPos))}
          />
          <MenuItem
            icon={<MessageSquareQuote className="h-3.5 w-3.5 text-sky-600" />}
            label="Search in sentences (stacked web)"
            onClick={() =>
              run(() => actions.onSearchSentencesAt(target.flowPos))
            }
          />
          <MenuItem
            icon={<FilePlus2 className="h-3.5 w-3.5 text-emerald-600" />}
            label="New note here"
            shortcut="N"
            onClick={() => run(() => actions.onCreateNoteAt(target.flowPos))}
          />
          <MenuItem
            icon={<Target className="h-3.5 w-3.5 text-amber-600" />}
            label="New goal / TODO here"
            shortcut="T"
            onClick={() => run(() => actions.onCreateGoalAt(target.flowPos))}
          />
          <MenuItem
            icon={<Layers className="h-3.5 w-3.5 text-violet-600" />}
            label="New flashcard stack here"
            shortcut="D"
            onClick={() =>
              run(() => actions.onCreateFlashcardAt(target.flowPos))
            }
          />
          <MenuItem
            icon={<ImagePlus className="h-3.5 w-3.5 text-emerald-600" />}
            label="Add image here…"
            onClick={() => run(() => actions.onAddImageAt(target.flowPos))}
          />
          <MenuItem
            icon={<FileUp className="h-3.5 w-3.5 text-rose-600" />}
            label="Add PDF here…"
            onClick={() => run(() => actions.onAddPdfAt(target.flowPos))}
          />
          <MenuItem
            icon={<FolderPlus className="h-3.5 w-3.5 text-violet-600" />}
            label="New section group here"
            shortcut="G"
            onClick={() => run(() => actions.onCreateGroupAt(target.flowPos))}
          />
          <MenuDivider />
          <MenuItem
            icon={<Sparkles className="h-3.5 w-3.5 text-zinc-900" />}
            label="Organize canvas with AI"
            onClick={() => run(actions.onOpenAiOrganize)}
          />
          <MenuItem
            icon={<Orbit className="h-3.5 w-3.5 text-zinc-500" />}
            label="Arrange reading tree (L→R)"
            shortcut="A"
            onClick={() => run(actions.onForceArrange)}
          />
          <MenuItem
            icon={<LayoutGrid className="h-3.5 w-3.5 text-zinc-500" />}
            label="Tidy grid layout"
            shortcut="⇧A"
            onClick={() => run(actions.onTidyArrange)}
          />
          <MenuItem
            icon={<Maximize2 className="h-3.5 w-3.5 text-zinc-500" />}
            label="Fit entire board"
            shortcut="F"
            onClick={() => run(actions.onFitBoard)}
          />
          <MenuItem
            icon={<Target className="h-3.5 w-3.5 text-zinc-500" />}
            label="Toggle subgoals HUD"
            shortcut="S"
            onClick={() => run(actions.onToggleSubgoals)}
          />
          <MenuItem
            icon={
              actions.cursorMode === "pan" ? (
                <MousePointer2 className="h-3.5 w-3.5 text-zinc-500" />
              ) : (
                <Hand className="h-3.5 w-3.5 text-zinc-500" />
              )
            }
            label="Cursor"
            shortcut={actions.toggleCursorKey}
            onClick={() =>
              run(() =>
                actions.onSetCursorMode(
                  actions.cursorMode === "pan" ? "select" : "pan"
                )
              )
            }
          />
          <MenuItem
            icon={<Settings className="h-3.5 w-3.5 text-zinc-500" />}
            label="Settings"
            shortcut="⌘,"
            onClick={() => run(actions.onOpenSettings)}
          />
          {(actions.canUndo || actions.canRedo) && (
            <>
              <MenuDivider />
              {actions.canUndo && (
                <MenuItem
                  icon={<Undo2 className="h-3.5 w-3.5 text-zinc-500" />}
                  label={
                    actions.undoLabel ? `Undo: ${actions.undoLabel}` : "Undo"
                  }
                  shortcut="⌘Z"
                  onClick={() => run(actions.onUndo)}
                />
              )}
              {actions.canRedo && (
                <MenuItem
                  icon={<Redo2 className="h-3.5 w-3.5 text-zinc-500" />}
                  label="Redo"
                  shortcut="⌘⇧Z"
                  onClick={() => run(actions.onRedo)}
                />
              )}
            </>
          )}
        </>
      )}

      {/* 2. BROWSER / WIKIPEDIA CARD */}
      {target.kind === "browser" && (() => {
        const meta = actions.getNodeMeta(target.nodeId);
        return (
          <>
            <MenuItem
              icon={<Maximize2 className="h-3.5 w-3.5 text-zinc-500" />}
              label="Open in side reader"
              shortcut="↵"
              onClick={() =>
                run(() => actions.onOpenInspector("browser", target.nodeId))
              }
            />
            <MenuItem
              icon={<PanelRight className="h-3.5 w-3.5 text-emerald-600" />}
              label={
                meta.notePanelOpen
                  ? "Hide side summary note"
                  : "Show side summary note"
              }
              onClick={() =>
                run(() => actions.onToggleBrowserNotePanel(target.nodeId))
              }
            />
            <MenuItem
              icon={<Highlighter className="h-3.5 w-3.5 text-amber-500" />}
              label="Highlight selected text"
              onClick={() =>
                run(() => actions.onHighlightSelection(target.nodeId))
              }
            />
            <MenuItem
              icon={<MessageSquareQuote className="h-3.5 w-3.5 text-sky-600" />}
              label={
                meta.isStackedWeb
                  ? "Add more sentences to stack"
                  : "Search selection in sentences"
              }
              onClick={() =>
                run(() => actions.onSearchInSentencesFromCard(target.nodeId))
              }
            />
            <MenuItem
              icon={<Quote className="h-3.5 w-3.5 text-amber-600" />}
              label="Extract excerpt to note"
              shortcut="E"
              onClick={() => run(() => actions.onExtractQuote(target.nodeId))}
            />
            <MenuItem
              icon={<Globe className="h-3.5 w-3.5 text-blue-600" />}
              label={
                meta.viewMode === "live"
                  ? "Switch to Reader mode"
                  : "Switch to Live Web frame"
              }
              onClick={() => run(() => actions.onToggleViewMode(target.nodeId))}
            />
            <MenuDivider />
            <MenuItem
              icon={<ArrowRight className="h-3.5 w-3.5 text-emerald-600" />}
              label="Chain follow-up note"
              shortcut="Tab"
              onClick={() => run(() => actions.onChainForward(target.nodeId))}
            />
            <MenuItem
              icon={<ArrowLeft className="h-3.5 w-3.5 text-violet-600" />}
              label="Chain premise backwards"
              shortcut="⇧Tab"
              onClick={() => run(() => actions.onChainBackwards(target.nodeId))}
            />
            <MenuItem
              icon={<Link2 className="h-3.5 w-3.5 text-zinc-500" />}
              label="Link to another card..."
              shortcut="L"
              onClick={() => run(() => actions.onStartLinkMode(target.nodeId))}
            />
            <MenuItem
              icon={<Search className="h-3.5 w-3.5 text-zinc-500" />}
              label="Spawn linked page..."
              shortcut="/"
              onClick={() => run(() => actions.onBrowseFromCard(target.nodeId))}
            />
            <MenuDivider />
            <ColorRow
              active={meta.color}
              onPick={(c) => run(() => actions.onSetColor([target.nodeId], c))}
            />
            {meta.inGroup ? (
              <MenuItem
                icon={<FolderMinus className="h-3.5 w-3.5 text-zinc-500" />}
                label="Remove from section"
                onClick={() =>
                  run(() => actions.onRemoveFromGroup(target.nodeId))
                }
              />
            ) : (
              <MenuItem
                icon={<FolderPlus className="h-3.5 w-3.5 text-zinc-500" />}
                label="Wrap in section group"
                shortcut="G"
                onClick={() => run(() => actions.onGroupIds([target.nodeId]))}
              />
            )}
            <MenuItem
              icon={<Copy className="h-3.5 w-3.5 text-zinc-500" />}
              label="Clone source"
              onClick={() => run(() => actions.onCloneSource(target.nodeId))}
            />
            <MenuItem
              icon={<Link2 className="h-3.5 w-3.5 text-indigo-600" />}
              label="Create symlink here"
              onClick={() =>
                run(() => actions.onCreateSymlinkHere("source", target.nodeId))
              }
            />
            <MenuItem
              icon={<FolderPlus className="h-3.5 w-3.5 text-indigo-600" />}
              label="Symlink to folder / archive…"
              onClick={() =>
                run(() => actions.onSymlinkToFolder("source", target.nodeId))
              }
            />
            <MenuItem
              icon={<ChevronDown className="h-3.5 w-3.5 text-zinc-500" />}
              label={meta.collapsed ? "Expand card" : "Collapse card"}
              shortcut="M"
              onClick={() => run(() => actions.onToggleCollapse(target.nodeId))}
            />
            <MenuItem
              icon={<Archive className="h-3.5 w-3.5 text-amber-700" />}
              label="Collapse into Archive note"
              shortcut="⇧G"
              onClick={() =>
                run(() => actions.onCollapseIntoArchive([target.nodeId]))
              }
            />
            <MenuItem
              icon={<ZoomIn className="h-3.5 w-3.5 text-zinc-500" />}
              label="Zoom to card"
              shortcut="Z"
              onClick={() => run(() => actions.onZoomToNode(target.nodeId))}
            />
            <MenuDivider />
            <MenuItem
              icon={<ExternalLink className="h-3.5 w-3.5 text-zinc-500" />}
              label="Open original URL"
              onClick={() =>
                run(() => actions.onOpenExternalUrl(target.nodeId))
              }
            />
            <MenuItem
              danger
              icon={<Trash2 className="h-3.5 w-3.5" />}
              label="Remove browser card"
              shortcut="⌫"
              onClick={() =>
                run(() => actions.onDeleteNode("browser", target.nodeId))
              }
            />
          </>
        );
      })()}

      {/* 3. PERSONAL FIELD NOTE CARD */}
      {target.kind === "note" && (() => {
        const meta = actions.getNodeMeta(target.nodeId);
        return (
          <>
            <MenuItem
              icon={<Pencil className="h-3.5 w-3.5 text-emerald-600" />}
              label="Edit in note sheet"
              shortcut="↵"
              onClick={() =>
                run(() => actions.onOpenInspector("note", target.nodeId))
              }
            />
            <MenuItem
              icon={<ArrowRight className="h-3.5 w-3.5 text-emerald-600" />}
              label="Chain follow-up note"
              shortcut="Tab"
              onClick={() => run(() => actions.onChainForward(target.nodeId))}
            />
            <MenuItem
              icon={<ArrowLeft className="h-3.5 w-3.5 text-violet-600" />}
              label="Chain premise backwards"
              shortcut="⇧Tab"
              onClick={() => run(() => actions.onChainBackwards(target.nodeId))}
            />
            <MenuItem
              icon={<Link2 className="h-3.5 w-3.5 text-zinc-500" />}
              label="Link to another card..."
              shortcut="L"
              onClick={() => run(() => actions.onStartLinkMode(target.nodeId))}
            />
            <MenuItem
              icon={<Search className="h-3.5 w-3.5 text-blue-600" />}
              label="Append related Wikipedia..."
              shortcut="/"
              onClick={() => run(() => actions.onBrowseFromCard(target.nodeId))}
            />
            <MenuDivider />
            <ColorRow
              active={meta.color}
              onPick={(c) => run(() => actions.onSetColor([target.nodeId], c))}
            />
            {meta.inGroup ? (
              <MenuItem
                icon={<FolderMinus className="h-3.5 w-3.5 text-zinc-500" />}
                label="Remove from section"
                onClick={() =>
                  run(() => actions.onRemoveFromGroup(target.nodeId))
                }
              />
            ) : (
              <MenuItem
                icon={<FolderPlus className="h-3.5 w-3.5 text-zinc-500" />}
                label="Wrap in section group"
                shortcut="G"
                onClick={() => run(() => actions.onGroupIds([target.nodeId]))}
              />
            )}
            <MenuItem
              icon={<Copy className="h-3.5 w-3.5 text-zinc-500" />}
              label="Duplicate note"
              onClick={() => run(() => actions.onDuplicateNote(target.nodeId))}
            />
            <MenuItem
              icon={<Link2 className="h-3.5 w-3.5 text-indigo-600" />}
              label="Create symlink here"
              onClick={() =>
                run(() => actions.onCreateSymlinkHere("note", target.nodeId))
              }
            />
            <MenuItem
              icon={<FolderPlus className="h-3.5 w-3.5 text-indigo-600" />}
              label="Symlink to folder / archive…"
              onClick={() =>
                run(() => actions.onSymlinkToFolder("note", target.nodeId))
              }
            />
            <MenuItem
              icon={<ChevronDown className="h-3.5 w-3.5 text-zinc-500" />}
              label={meta.collapsed ? "Expand note" : "Collapse note"}
              shortcut="M"
              onClick={() => run(() => actions.onToggleCollapse(target.nodeId))}
            />
            <MenuItem
              icon={<Archive className="h-3.5 w-3.5 text-amber-700" />}
              label="Collapse into Archive note"
              shortcut="⇧G"
              onClick={() =>
                run(() => actions.onCollapseIntoArchive([target.nodeId]))
              }
            />
            <MenuItem
              icon={<ZoomIn className="h-3.5 w-3.5 text-zinc-500" />}
              label="Zoom to note"
              shortcut="Z"
              onClick={() => run(() => actions.onZoomToNode(target.nodeId))}
            />
            <MenuDivider />
            <MenuItem
              danger
              icon={<Trash2 className="h-3.5 w-3.5" />}
              label="Delete note"
              shortcut="⌫"
              onClick={() =>
                run(() => actions.onDeleteNode("note", target.nodeId))
              }
            />
          </>
        );
      })()}

      {/* 4. GOAL / TODO CHECKLIST NODE */}
      {target.kind === "goal" && (() => {
        const meta = actions.getNodeMeta(target.nodeId);
        return (
          <>
            <MenuItem
              icon={<Plus className="h-3.5 w-3.5 text-amber-600" />}
              label="Add sub-question item"
              onClick={() => run(() => actions.onAddGoalSubItem(target.nodeId))}
            />
            <MenuItem
              icon={<ArrowRight className="h-3.5 w-3.5 text-emerald-600" />}
              label="Chain linked note"
              shortcut="Tab"
              onClick={() => run(() => actions.onChainForward(target.nodeId))}
            />
            <MenuItem
              icon={<Link2 className="h-3.5 w-3.5 text-zinc-500" />}
              label="Link to another card..."
              shortcut="L"
              onClick={() => run(() => actions.onStartLinkMode(target.nodeId))}
            />
            <MenuDivider />
            <ColorRow
              active={meta.color}
              onPick={(c) => run(() => actions.onSetColor([target.nodeId], c))}
            />
            {meta.inGroup ? (
              <MenuItem
                icon={<FolderMinus className="h-3.5 w-3.5 text-zinc-500" />}
                label="Remove from section"
                onClick={() =>
                  run(() => actions.onRemoveFromGroup(target.nodeId))
                }
              />
            ) : (
              <MenuItem
                icon={<FolderPlus className="h-3.5 w-3.5 text-zinc-500" />}
                label="Wrap in section group"
                shortcut="G"
                onClick={() => run(() => actions.onGroupIds([target.nodeId]))}
              />
            )}
            <MenuItem
              icon={<Link2 className="h-3.5 w-3.5 text-indigo-600" />}
              label="Create symlink here"
              onClick={() =>
                run(() => actions.onCreateSymlinkHere("goal", target.nodeId))
              }
            />
            <MenuItem
              icon={<FolderPlus className="h-3.5 w-3.5 text-indigo-600" />}
              label="Symlink to folder / archive…"
              onClick={() =>
                run(() => actions.onSymlinkToFolder("goal", target.nodeId))
              }
            />
            <MenuItem
              icon={<ZoomIn className="h-3.5 w-3.5 text-zinc-500" />}
              label="Zoom to goal"
              shortcut="Z"
              onClick={() => run(() => actions.onZoomToNode(target.nodeId))}
            />
            <MenuDivider />
            <MenuItem
              danger
              icon={<Trash2 className="h-3.5 w-3.5" />}
              label="Delete goal node"
              shortcut="⌫"
              onClick={() =>
                run(() => actions.onDeleteNode("goal", target.nodeId))
              }
            />
          </>
        );
      })()}

      {/* 4B. 3D FLASHCARD STACK NODE */}
      {target.kind === "flashcard" && (() => {
        const meta = actions.getNodeMeta(target.nodeId);
        return (
          <>
            <MenuItem
              icon={<Plus className="h-3.5 w-3.5 text-violet-600" />}
              label="Add card to stack"
              onClick={() =>
                run(() => actions.onAddFlashcardCard(target.nodeId))
              }
            />
            <MenuItem
              icon={<Layers className="h-3.5 w-3.5 text-violet-600" />}
              label="Study in Flashcards tab"
              shortcut="⌘2"
              onClick={() => run(actions.onOpenFlashcardsTab)}
            />
            <MenuItem
              icon={<ArrowRight className="h-3.5 w-3.5 text-emerald-600" />}
              label="Chain follow-up note"
              shortcut="Tab"
              onClick={() => run(() => actions.onChainForward(target.nodeId))}
            />
            <MenuItem
              icon={<Link2 className="h-3.5 w-3.5 text-zinc-500" />}
              label="Link to another card..."
              shortcut="L"
              onClick={() => run(() => actions.onStartLinkMode(target.nodeId))}
            />
            <MenuDivider />
            <ColorRow
              active={meta.color}
              onPick={(c) => run(() => actions.onSetColor([target.nodeId], c))}
            />
            {meta.inGroup ? (
              <MenuItem
                icon={<FolderMinus className="h-3.5 w-3.5 text-zinc-500" />}
                label="Remove from section"
                onClick={() =>
                  run(() => actions.onRemoveFromGroup(target.nodeId))
                }
              />
            ) : (
              <MenuItem
                icon={<FolderPlus className="h-3.5 w-3.5 text-zinc-500" />}
                label="Wrap in section group"
                shortcut="G"
                onClick={() => run(() => actions.onGroupIds([target.nodeId]))}
              />
            )}
            <MenuItem
              icon={<Link2 className="h-3.5 w-3.5 text-indigo-600" />}
              label="Create symlink here"
              onClick={() =>
                run(() => actions.onCreateSymlinkHere("flashcard", target.nodeId))
              }
            />
            <MenuItem
              icon={<FolderPlus className="h-3.5 w-3.5 text-indigo-600" />}
              label="Symlink to folder / archive…"
              onClick={() =>
                run(() => actions.onSymlinkToFolder("flashcard", target.nodeId))
              }
            />
            <MenuItem
              icon={<Archive className="h-3.5 w-3.5 text-amber-700" />}
              label="Collapse into Archive note"
              shortcut="⇧G"
              onClick={() =>
                run(() => actions.onCollapseIntoArchive([target.nodeId]))
              }
            />
            <MenuItem
              icon={<ZoomIn className="h-3.5 w-3.5 text-zinc-500" />}
              label="Zoom to stack"
              shortcut="Z"
              onClick={() => run(() => actions.onZoomToNode(target.nodeId))}
            />
            <MenuDivider />
            <MenuItem
              danger
              icon={<Trash2 className="h-3.5 w-3.5" />}
              label="Delete flashcard stack"
              shortcut="⌫"
              onClick={() =>
                run(() => actions.onDeleteNode("flashcard", target.nodeId))
              }
            />
          </>
        );
      })()}

      {/* 4B-2. IMAGE CARD */}
      {target.kind === "image" && (() => {
        const meta = actions.getNodeMeta(target.nodeId);
        return (
          <>
            <MenuItem
              icon={<Maximize2 className="h-3.5 w-3.5 text-zinc-500" />}
              label="Inspect image & caption"
              shortcut="↵"
              onClick={() =>
                run(() => actions.onOpenInspector("image", target.nodeId))
              }
            />
            <MenuItem
              icon={<ArrowRight className="h-3.5 w-3.5 text-emerald-600" />}
              label="Chain follow-up note"
              shortcut="Tab"
              onClick={() => run(() => actions.onChainForward(target.nodeId))}
            />
            <MenuItem
              icon={<Link2 className="h-3.5 w-3.5 text-zinc-500" />}
              label="Link to another card..."
              shortcut="L"
              onClick={() => run(() => actions.onStartLinkMode(target.nodeId))}
            />
            <MenuDivider />
            <ColorRow
              active={meta.color}
              onPick={(c) => run(() => actions.onSetColor([target.nodeId], c))}
            />
            {meta.inGroup ? (
              <MenuItem
                icon={<FolderMinus className="h-3.5 w-3.5 text-zinc-500" />}
                label="Remove from section"
                onClick={() =>
                  run(() => actions.onRemoveFromGroup(target.nodeId))
                }
              />
            ) : (
              <MenuItem
                icon={<FolderPlus className="h-3.5 w-3.5 text-zinc-500" />}
                label="Wrap in section group"
                shortcut="G"
                onClick={() => run(() => actions.onGroupIds([target.nodeId]))}
              />
            )}
            <MenuItem
              icon={<Link2 className="h-3.5 w-3.5 text-indigo-600" />}
              label="Create symlink here"
              onClick={() =>
                run(() => actions.onCreateSymlinkHere("image", target.nodeId))
              }
            />
            <MenuItem
              icon={<FolderPlus className="h-3.5 w-3.5 text-indigo-600" />}
              label="Symlink to folder / archive…"
              onClick={() =>
                run(() => actions.onSymlinkToFolder("image", target.nodeId))
              }
            />
            <MenuItem
              icon={<ChevronDown className="h-3.5 w-3.5 text-zinc-500" />}
              label={meta.collapsed ? "Expand image" : "Collapse image"}
              shortcut="M"
              onClick={() => run(() => actions.onToggleCollapse(target.nodeId))}
            />
            <MenuItem
              icon={<Archive className="h-3.5 w-3.5 text-amber-700" />}
              label="Collapse into Archive note"
              shortcut="⇧G"
              onClick={() =>
                run(() => actions.onCollapseIntoArchive([target.nodeId]))
              }
            />
            <MenuItem
              icon={<ZoomIn className="h-3.5 w-3.5 text-zinc-500" />}
              label="Zoom to image"
              shortcut="Z"
              onClick={() => run(() => actions.onZoomToNode(target.nodeId))}
            />
            <MenuDivider />
            <MenuItem
              danger
              icon={<Trash2 className="h-3.5 w-3.5" />}
              label="Delete image"
              shortcut="⌫"
              onClick={() =>
                run(() => actions.onDeleteNode("image", target.nodeId))
              }
            />
          </>
        );
      })()}

      {/* 4B-3. PDF DOCUMENT NODE */}
      {target.kind === "pdf" && (() => {
        const meta = actions.getNodeMeta(target.nodeId);
        return (
          <>
            <MenuItem
              icon={<Maximize2 className="h-3.5 w-3.5 text-rose-600" />}
              label="Open in full PDF reader"
              shortcut="↵"
              onClick={() =>
                run(() => actions.onOpenInspector("pdf", target.nodeId))
              }
            />
            <MenuItem
              icon={<ArrowRight className="h-3.5 w-3.5 text-emerald-600" />}
              label="Chain follow-up note"
              shortcut="Tab"
              onClick={() => run(() => actions.onChainForward(target.nodeId))}
            />
            <MenuItem
              icon={<Link2 className="h-3.5 w-3.5 text-zinc-500" />}
              label="Link to another card..."
              shortcut="L"
              onClick={() => run(() => actions.onStartLinkMode(target.nodeId))}
            />
            <MenuDivider />
            <ColorRow
              active={meta.color}
              onPick={(c) => run(() => actions.onSetColor([target.nodeId], c))}
            />
            {meta.inGroup ? (
              <MenuItem
                icon={<FolderMinus className="h-3.5 w-3.5 text-zinc-500" />}
                label="Remove from section"
                onClick={() =>
                  run(() => actions.onRemoveFromGroup(target.nodeId))
                }
              />
            ) : (
              <MenuItem
                icon={<FolderPlus className="h-3.5 w-3.5 text-zinc-500" />}
                label="Wrap in section group"
                shortcut="G"
                onClick={() => run(() => actions.onGroupIds([target.nodeId]))}
              />
            )}
            <MenuItem
              icon={<Link2 className="h-3.5 w-3.5 text-indigo-600" />}
              label="Create symlink here"
              onClick={() =>
                run(() => actions.onCreateSymlinkHere("pdf", target.nodeId))
              }
            />
            <MenuItem
              icon={<FolderPlus className="h-3.5 w-3.5 text-indigo-600" />}
              label="Symlink to folder / archive…"
              onClick={() =>
                run(() => actions.onSymlinkToFolder("pdf", target.nodeId))
              }
            />
            <MenuItem
              icon={<ChevronDown className="h-3.5 w-3.5 text-zinc-500" />}
              label={meta.collapsed ? "Expand PDF" : "Collapse PDF"}
              shortcut="M"
              onClick={() => run(() => actions.onToggleCollapse(target.nodeId))}
            />
            <MenuItem
              icon={<Archive className="h-3.5 w-3.5 text-amber-700" />}
              label="Collapse into Archive note"
              shortcut="⇧G"
              onClick={() =>
                run(() => actions.onCollapseIntoArchive([target.nodeId]))
              }
            />
            <MenuItem
              icon={<ZoomIn className="h-3.5 w-3.5 text-zinc-500" />}
              label="Zoom to PDF"
              shortcut="Z"
              onClick={() => run(() => actions.onZoomToNode(target.nodeId))}
            />
            <MenuDivider />
            <MenuItem
              danger
              icon={<Trash2 className="h-3.5 w-3.5" />}
              label="Delete PDF"
              shortcut="⌫"
              onClick={() =>
                run(() => actions.onDeleteNode("pdf", target.nodeId))
              }
            />
          </>
        );
      })()}

      {/* 4c. COLLAPSIBLE ARCHIVE SUMMARIZATION NODE */}
      {target.kind === "archive" && (
        <>
          <MenuItem
            icon={<FolderOpen className="h-3.5 w-3.5 text-amber-800" />}
            label="Zoom inside archive"
            onClick={() =>
              run(() => actions.onZoomIntoArchive(target.nodeId))
            }
          />
          <MenuItem
            icon={<Pencil className="h-3.5 w-3.5 text-zinc-600" />}
            label="Edit summary & metadata"
            shortcut="↵"
            onClick={() =>
              run(() => actions.onOpenArchiveEditor(target.nodeId))
            }
          />
          <MenuItem
            icon={<Plus className="h-3.5 w-3.5 text-amber-700" />}
            label="Add output port"
            onClick={() =>
              run(() => actions.onAddArchiveOutputQuick(target.nodeId))
            }
          />
          <MenuItem
            icon={<Link2 className="h-3.5 w-3.5 text-zinc-500" />}
            label="Link to another card..."
            shortcut="L"
            onClick={() => run(() => actions.onStartLinkMode(target.nodeId))}
          />
          <MenuDivider />
          <MenuItem
            icon={<Link2 className="h-3.5 w-3.5 text-indigo-600" />}
            label="Create symlink here"
            onClick={() =>
              run(() => actions.onCreateSymlinkHere("archive", target.nodeId))
            }
          />
          <MenuItem
            icon={<FolderPlus className="h-3.5 w-3.5 text-indigo-600" />}
            label="Symlink to folder / archive…"
            onClick={() =>
              run(() => actions.onSymlinkToFolder("archive", target.nodeId))
            }
          />
          <MenuItem
            icon={<Archive className="h-3.5 w-3.5 text-amber-700" />}
            label="Nest inside parent Archive"
            shortcut="⇧G"
            onClick={() =>
              run(() => actions.onCollapseIntoArchive([target.nodeId]))
            }
          />
          <MenuItem
            icon={<ZoomIn className="h-3.5 w-3.5 text-zinc-500" />}
            label="Zoom to archive"
            shortcut="Z"
            onClick={() => run(() => actions.onZoomToNode(target.nodeId))}
          />
          <MenuDivider />
          <MenuItem
            danger
            icon={<Ungroup className="h-3.5 w-3.5" />}
            label="Unarchive (restore items)"
            onClick={() => run(() => actions.onUnarchive(target.nodeId))}
          />
        </>
      )}

      {/* 4d. UNIVERSAL SYMLINK NODE */}
      {target.kind === "symlink" && (() => {
        const meta = actions.getNodeMeta(target.nodeId);
        return (
          <>
            <MenuItem
              icon={<ArrowUpRight className="h-3.5 w-3.5 text-indigo-600" />}
              label="Jump to original node"
              shortcut="↵"
              onClick={() =>
                run(() => actions.onJumpToSymlinkTarget(target.nodeId))
              }
            />
            <MenuItem
              icon={<Maximize2 className="h-3.5 w-3.5 text-zinc-500" />}
              label="Open original in inspector"
              onClick={() =>
                run(() => actions.onOpenSymlinkTarget(target.nodeId))
              }
            />
            <MenuDivider />
            <MenuItem
              icon={<ArrowRight className="h-3.5 w-3.5 text-emerald-600" />}
              label="Chain follow-up note"
              shortcut="Tab"
              onClick={() => run(() => actions.onChainForward(target.nodeId))}
            />
            <MenuItem
              icon={<Link2 className="h-3.5 w-3.5 text-zinc-500" />}
              label="Link to another card..."
              shortcut="L"
              onClick={() => run(() => actions.onStartLinkMode(target.nodeId))}
            />
            <MenuDivider />
            <ColorRow
              active={meta.color}
              onPick={(c) => run(() => actions.onSetColor([target.nodeId], c))}
            />
            {meta.inGroup ? (
              <MenuItem
                icon={<FolderMinus className="h-3.5 w-3.5 text-zinc-500" />}
                label="Remove from section"
                onClick={() =>
                  run(() => actions.onRemoveFromGroup(target.nodeId))
                }
              />
            ) : (
              <MenuItem
                icon={<FolderPlus className="h-3.5 w-3.5 text-zinc-500" />}
                label="Wrap in section group"
                shortcut="G"
                onClick={() => run(() => actions.onGroupIds([target.nodeId]))}
              />
            )}
            <MenuItem
              icon={<ChevronDown className="h-3.5 w-3.5 text-zinc-500" />}
              label={meta.collapsed ? "Expand symlink" : "Collapse symlink"}
              shortcut="M"
              onClick={() => run(() => actions.onToggleCollapse(target.nodeId))}
            />
            <MenuItem
              icon={<ZoomIn className="h-3.5 w-3.5 text-zinc-500" />}
              label="Zoom to symlink"
              shortcut="Z"
              onClick={() => run(() => actions.onZoomToNode(target.nodeId))}
            />
            <MenuDivider />
            <MenuItem
              danger
              icon={<Trash2 className="h-3.5 w-3.5" />}
              label="Remove symlink (keeps original)"
              shortcut="⌫"
              onClick={() =>
                run(() => actions.onDeleteNode("symlink", target.nodeId))
              }
            />
          </>
        );
      })()}

      {/* 5. HEPTABASE SECTION GROUP FRAME */}
      {target.kind === "group" && (() => {
        const meta = actions.getNodeMeta(target.groupId);
        return (
          <>
            <MenuItem
              icon={<FilePlus2 className="h-3.5 w-3.5 text-emerald-600" />}
              label="New note inside section"
              onClick={() =>
                run(() => actions.onCreateNoteInGroup(target.groupId))
              }
            />
            <MenuItem
              icon={<Target className="h-3.5 w-3.5 text-amber-600" />}
              label="New goal inside section"
              onClick={() =>
                run(() => actions.onCreateGoalInGroup(target.groupId))
              }
            />
            <MenuDivider />
            <ColorRow
              active={meta.color}
              onPick={(c) => run(() => actions.onSetColor([target.groupId], c))}
            />
            <MenuItem
              icon={<Archive className="h-3.5 w-3.5 text-amber-700" />}
              label="Collapse section into Archive"
              shortcut="⇧G"
              onClick={() =>
                run(() => actions.onCollapseIntoArchive([target.groupId]))
              }
            />
            <MenuItem
              icon={<Maximize2 className="h-3.5 w-3.5 text-zinc-500" />}
              label="Fit section to contents"
              onClick={() => run(() => actions.onFitGroup(target.groupId))}
            />
            <MenuItem
              icon={<ZoomIn className="h-3.5 w-3.5 text-zinc-500" />}
              label="Zoom to section"
              shortcut="Z"
              onClick={() => run(() => actions.onZoomToNode(target.groupId))}
            />
            <MenuDivider />
            <MenuItem
              danger
              icon={<Ungroup className="h-3.5 w-3.5" />}
              label="Ungroup section (keep cards)"
              shortcut="⌫"
              onClick={() => run(() => actions.onUngroup(target.groupId))}
            />
          </>
        );
      })()}

      {/* 6. LINK / EDGE */}
      {target.kind === "edge" && (() => {
        const meta = actions.getEdgeMeta(target.edgeId);
        return (
          <>
            <MenuItem
              icon={<Pencil className="h-3.5 w-3.5 text-zinc-600" />}
              label="Rename link label"
              onClick={() => run(() => actions.onStartRenameEdge(target.edgeId))}
            />
            <div className="px-2 py-1.5">
              <p className="mb-1.5 text-[10px] font-medium text-zinc-400">
                Link type
              </p>
              <div className="flex flex-wrap gap-1">
                {EDGE_KINDS.map((k) => (
                  <button
                    key={k.kind}
                    type="button"
                    onClick={() =>
                      run(() => actions.onSetEdgeKind(target.edgeId, k.kind))
                    }
                    className={cn(
                      "inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-medium transition-colors",
                      meta?.kind === k.kind
                        ? "border-zinc-900 bg-zinc-900 text-white"
                        : "border-zinc-200 bg-zinc-50 text-zinc-700 hover:bg-zinc-100"
                    )}
                  >
                    <span className={cn("h-1.5 w-1.5 rounded-full", k.dot)} />
                    {k.label}
                  </button>
                ))}
              </div>
            </div>
            <MenuItem
              icon={<ArrowLeftRight className="h-3.5 w-3.5 text-zinc-500" />}
              label="Reverse direction"
              onClick={() => run(() => actions.onReverseEdge(target.edgeId))}
            />
            <MenuItem
              icon={<Sparkles className="h-3.5 w-3.5 text-zinc-500" />}
              label={
                meta?.manualHandles
                  ? "Unlock & snap to shortest side"
                  : "Snap to shortest side"
              }
              onClick={() =>
                run(() => actions.onOptimizeEdgePath(target.edgeId))
              }
            />
            <MenuDivider />
            <MenuItem
              danger
              icon={<Trash2 className="h-3.5 w-3.5" />}
              label="Delete link"
              shortcut="⌫"
              onClick={() => run(() => actions.onDeleteEdge(target.edgeId))}
            />
          </>
        );
      })()}

      {/* 7. MULTI-SELECTION */}
      {target.kind === "multi" && (
        <>
          <div className="px-2 py-1 text-[10px] font-medium text-zinc-400">
            {target.nodeIds.length} selected items
          </div>
          <MenuItem
            icon={<FolderPlus className="h-3.5 w-3.5 text-violet-600" />}
            label={`Group ${target.nodeIds.length} cards into section`}
            shortcut="G"
            onClick={() => run(() => actions.onGroupIds(target.nodeIds))}
          />
          <MenuItem
            icon={<Archive className="h-3.5 w-3.5 text-amber-700" />}
            label={`Collapse ${target.nodeIds.length} cards into Archive`}
            shortcut="⇧G"
            onClick={() =>
              run(() => actions.onCollapseIntoArchive(target.nodeIds))
            }
          />
          <ColorRow
            onPick={(c) => run(() => actions.onSetColor(target.nodeIds, c))}
          />
          <MenuItem
            icon={<Orbit className="h-3.5 w-3.5 text-zinc-500" />}
            label="Arrange reading tree (L→R)"
            shortcut="A"
            onClick={() => run(actions.onForceArrange)}
          />
          <MenuDivider />
          <MenuItem
            danger
            icon={<Trash2 className="h-3.5 w-3.5" />}
            label={`Delete ${target.nodeIds.length} items`}
            shortcut="⌫"
            onClick={() => run(() => actions.onDeleteMulti(target.nodeIds))}
          />
        </>
      )}
    </div>
  );
}

function MenuItem({
  icon,
  label,
  shortcut,
  danger,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  shortcut?: string;
  danger?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      className={cn(
        "flex w-full items-center justify-between gap-3 rounded-lg px-2 py-1.5 text-left text-xs transition-colors",
        danger
          ? "text-red-600 hover:bg-red-50 hover:text-red-700"
          : "text-zinc-700 hover:bg-zinc-100 hover:text-zinc-950"
      )}
    >
      <span className="flex min-w-0 items-center gap-2">
        <span className="shrink-0">{icon}</span>
        <span className="truncate">{label}</span>
      </span>
      {shortcut && (
        <kbd className="shrink-0 rounded bg-zinc-100 px-1 py-0.5 font-mono text-[10px] text-zinc-400">
          {shortcut}
        </kbd>
      )}
    </button>
  );
}

function MenuDivider() {
  return <div className="my-1 h-px bg-zinc-100" />;
}

function ColorRow({
  active,
  onPick,
}: {
  active?: CardColor;
  onPick: (color: CardColor) => void;
}) {
  return (
    <div className="flex items-center justify-between px-2 py-1.5">
      <span className="text-[11px] text-zinc-500">Color</span>
      <div className="flex items-center gap-1.5">
        {COLOR_SWATCHES.map((s) => (
          <button
            key={s.color}
            type="button"
            title={s.label}
            aria-label={`Color ${s.label}`}
            onClick={() => onPick(s.color)}
            className={cn(
              "h-4 w-4 rounded-full border transition-transform hover:scale-115",
              s.bg,
              active === s.color && "ring-2 ring-zinc-900 ring-offset-1"
            )}
          />
        ))}
      </div>
    </div>
  );
}
