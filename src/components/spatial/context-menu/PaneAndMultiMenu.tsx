import React from "react";
import { dispatchResearchCanvasAction } from "@/lib/commandActions";
import {
  Archive,
  Eye,
  EyeOff,
  FilePlus2,
  FileUp,
  FolderPlus,
  Hand,
  ImagePlus,
  Layers,
  LayoutGrid,
  Maximize2,
  MessageSquareQuote,
  MousePointer2,
  Orbit,
  Redo2,
  Search,
  Settings,
  Sparkles,
  Target,
  Trash2,
  Undo2,
  Wand2,
} from "lucide-react";
import type { CanvasContextMenuActions, ContextMenuTarget } from "./types";
import { ColorRow, MenuDivider, MenuItem } from "./primitives";

interface Props {
  target: Extract<ContextMenuTarget, { kind: "pane" | "multi" }>;
  actions: CanvasContextMenuActions;
  run: (fn: () => void) => void;
  show: (itemId: string) => boolean;
}

export function PaneAndMultiMenu({ target, actions, run, show }: Props) {
  return (
    <>
      {/* 1. EMPTY CANVAS PANE */}
      {target.kind === "pane" && (
        <>
          {show("pane.appendWeb") && (
            <MenuItem
              icon={<Search className="h-3.5 w-3.5 text-blue-600" />}
              label="Append Wikipedia / Web page"
              shortcut="/"
              onClick={() => run(() => actions.onAppendWebAt(target.flowPos))}
            />
          )}
          {show("pane.searchSentences") && (
            <MenuItem
              icon={<MessageSquareQuote className="h-3.5 w-3.5 text-sky-600" />}
              label="Search in sentences (stacked web)"
              onClick={() =>
                run(() => actions.onSearchSentencesAt(target.flowPos))
              }
            />
          )}
          {show("pane.newNote") && (
            <MenuItem
              icon={<FilePlus2 className="h-3.5 w-3.5 text-emerald-600" />}
              label="New note here"
              shortcut="N"
              onClick={() => run(() => actions.onCreateNoteAt(target.flowPos))}
            />
          )}
          {show("pane.newGoal") && (
            <MenuItem
              icon={<Target className="h-3.5 w-3.5 text-amber-600" />}
              label="New goal / TODO here"
              shortcut="T"
              onClick={() => run(() => actions.onCreateGoalAt(target.flowPos))}
            />
          )}
          {show("pane.newFlashcard") && (
            <MenuItem
              icon={<Layers className="h-3.5 w-3.5 text-violet-600" />}
              label="New flashcard stack here"
              shortcut="D"
              onClick={() =>
                run(() => actions.onCreateFlashcardAt(target.flowPos))
              }
            />
          )}
          {show("pane.addImage") && (
            <MenuItem
              icon={<ImagePlus className="h-3.5 w-3.5 text-emerald-600" />}
              label="Add image here…"
              onClick={() => run(() => actions.onAddImageAt(target.flowPos))}
            />
          )}
          {show("pane.addPdf") && (
            <MenuItem
              icon={<FileUp className="h-3.5 w-3.5 text-rose-600" />}
              label="Add PDF here…"
              onClick={() => run(() => actions.onAddPdfAt(target.flowPos))}
            />
          )}
          {show("pane.newGroup") && (
            <MenuItem
              icon={<FolderPlus className="h-3.5 w-3.5 text-violet-600" />}
              label="New section group here"
              shortcut="G"
              onClick={() => run(() => actions.onCreateGroupAt(target.flowPos))}
            />
          )}
          {show("pane.newChat") && (
            <MenuItem
              icon={<Sparkles className="h-3.5 w-3.5" />}
              label="New Chat Node"
              onClick={() =>
                run(() =>
                  dispatchResearchCanvasAction("newChat", undefined, target.flowPos)
                )
              }
            />
          )}
          {show("pane.newStack") && (
            <MenuItem
              icon={<Layers className="h-3.5 w-3.5" />}
              label="New Stack Note"
              onClick={() =>
                run(() =>
                  dispatchResearchCanvasAction("newStack", undefined, target.flowPos)
                )
              }
            />
          )}
          <MenuDivider />
          {show("pane.aiCommand") && (
            <MenuItem
              icon={<Wand2 className="h-3.5 w-3.5 text-indigo-600" />}
              label="AI Canvas Command…"
              shortcut="⌘J"
              onClick={() => run(actions.onOpenAiCanvasCommand)}
            />
          )}
          {show("pane.aiOrganize") && (
            <MenuItem
              icon={<Sparkles className="h-3.5 w-3.5 text-zinc-900" />}
              label="Organize canvas with AI"
              onClick={() => run(actions.onOpenAiOrganize)}
            />
          )}
          {show("pane.forceArrange") && (
            <MenuItem
              icon={<Orbit className="h-3.5 w-3.5 text-zinc-500" />}
              label="Arrange reading tree (L→R)"
              shortcut="A"
              onClick={() => run(actions.onForceArrange)}
            />
          )}
          {show("pane.tidyArrange") && (
            <MenuItem
              icon={<LayoutGrid className="h-3.5 w-3.5 text-zinc-500" />}
              label="Tidy grid layout"
              shortcut="⇧A"
              onClick={() => run(actions.onTidyArrange)}
            />
          )}
          {show("pane.fitBoard") && (
            <MenuItem
              icon={<Maximize2 className="h-3.5 w-3.5 text-zinc-500" />}
              label="Fit entire board"
              shortcut="F"
              onClick={() => run(actions.onFitBoard)}
            />
          )}
          {show("pane.toggleSubgoals") && (
            <MenuItem
              icon={<Target className="h-3.5 w-3.5 text-zinc-500" />}
              label="Toggle subgoals HUD"
              shortcut="S"
              onClick={() => run(actions.onToggleSubgoals)}
            />
          )}
          {show("pane.cursorMode") && (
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
          )}
          {show("pane.settings") && (
            <MenuItem
              icon={<Settings className="h-3.5 w-3.5 text-zinc-500" />}
              label="Settings"
              shortcut="⌘,"
              onClick={() => run(actions.onOpenSettings)}
            />
          )}
          {show("pane.undoRedo") && (actions.canUndo || actions.canRedo) && (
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

      {/* 7. MULTI-SELECTION */}
      {target.kind === "multi" && (() => {
        const allHidden = target.nodeIds.every((id) =>
          Boolean(actions.getNodeMeta(id).hidden)
        );
        return (
          <>
            <div className="px-2 py-1 text-[10px] font-medium text-zinc-400">
              {target.nodeIds.length} selected items
            </div>
            {show("multi.hide") && (
              <MenuItem
                icon={
                  allHidden ? (
                    <Eye className="h-3.5 w-3.5 text-emerald-600" />
                  ) : (
                    <EyeOff className="h-3.5 w-3.5 text-zinc-500" />
                  )
                }
                label={
                  allHidden
                    ? `Unhide ${target.nodeIds.length} cards`
                    : `Hide ${target.nodeIds.length} cards`
                }
                onClick={() =>
                  run(() => actions.onSetNodesHidden(target.nodeIds, !allHidden))
                }
              />
            )}
            {show("multi.group") && (
              <MenuItem
                icon={<FolderPlus className="h-3.5 w-3.5 text-violet-600" />}
                label={`Group ${target.nodeIds.length} cards into section`}
                shortcut="G"
                onClick={() => run(() => actions.onGroupIds(target.nodeIds))}
              />
            )}
            {show("multi.collapseArchive") && (
              <MenuItem
                icon={<Archive className="h-3.5 w-3.5 text-amber-700" />}
                label={`Collapse ${target.nodeIds.length} cards into Archive`}
                shortcut="⇧G"
                onClick={() =>
                  run(() => actions.onCollapseIntoArchive(target.nodeIds))
                }
              />
            )}
            {show("multi.color") && (
              <ColorRow
                onPick={(c) => run(() => actions.onSetColor(target.nodeIds, c))}
              />
            )}
            <MenuItem
              icon={<Orbit className="h-3.5 w-3.5 text-zinc-500" />}
              label="Arrange reading tree (L→R)"
              shortcut="A"
              onClick={() => run(actions.onForceArrange)}
            />
            <MenuDivider />
            {show("multi.delete") && (
              <MenuItem
                danger
                icon={<Trash2 className="h-3.5 w-3.5" />}
                label={`Delete ${target.nodeIds.length} items`}
                shortcut="⌫"
                onClick={() => run(() => actions.onDeleteMulti(target.nodeIds))}
              />
            )}
          </>
        );
      })()}
    </>
  );
}
