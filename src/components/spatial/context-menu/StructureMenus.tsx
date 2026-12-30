import React from "react";
import {
  Archive,
  ArrowLeftRight,
  ArrowRight,
  ArrowUpRight,
  ChevronDown,
  FilePlus2,
  FolderMinus,
  FolderOpen,
  FolderPlus,
  Layers,
  Link2,
  Maximize2,
  Pencil,
  Plus,
  Sparkles,
  Target,
  Trash2,
  Ungroup,
  ZoomIn,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { dispatchResearchCanvasAction } from "@/lib/commandActions";
import { EDGE_KINDS, type CanvasContextMenuActions, type ContextMenuTarget } from "./types";
import { ColorRow, MenuDivider, MenuItem } from "./primitives";

interface Props {
  target: Extract<
    ContextMenuTarget,
    { kind: "goal" | "flashcard" | "archive" | "symlink" | "group" | "edge" }
  >;
  actions: CanvasContextMenuActions;
  run: (fn: () => void) => void;
  show: (itemId: string) => boolean;
}

export function StructureMenus({ target, actions, run, show }: Props) {
  return (
    <>
      {/* 4. GOAL / TODO CHECKLIST NODE */}
      {target.kind === "goal" && (() => {
        const meta = actions.getNodeMeta(target.nodeId);
        return (
          <>
            {show("goal.addSubItem") && (
              <MenuItem
                icon={<Plus className="h-3.5 w-3.5 text-amber-600" />}
                label="Add sub-question item"
                onClick={() => run(() => actions.onAddGoalSubItem(target.nodeId))}
              />
            )}
            {show("node.chainForward") && (
              <MenuItem
                icon={<ArrowRight className="h-3.5 w-3.5 text-emerald-600" />}
                label="Chain linked note"
                shortcut="Tab"
                onClick={() => run(() => actions.onChainForward(target.nodeId))}
              />
            )}
            {show("node.link") && (
              <MenuItem
                icon={<Link2 className="h-3.5 w-3.5 text-zinc-500" />}
                label="Link to another card..."
                shortcut="L"
                onClick={() => run(() => actions.onStartLinkMode(target.nodeId))}
              />
            )}
            <MenuDivider />
            {show("node.color") && (
              <ColorRow
                active={meta.color}
                onPick={(c) => run(() => actions.onSetColor([target.nodeId], c))}
              />
            )}
            {show("node.group") &&
              (meta.inGroup ? (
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
              ))}
            {show("node.symlinkHere") && (
              <MenuItem
                icon={<Link2 className="h-3.5 w-3.5 text-indigo-600" />}
                label="Create symlink here"
                onClick={() =>
                  run(() => actions.onCreateSymlinkHere("goal", target.nodeId))
                }
              />
            )}
            {show("node.symlinkToFolder") && (
              <MenuItem
                icon={<FolderPlus className="h-3.5 w-3.5 text-indigo-600" />}
                label="Symlink to folder / archive…"
                onClick={() =>
                  run(() => actions.onSymlinkToFolder("goal", target.nodeId))
                }
              />
            )}
            {show("node.zoom") && (
              <MenuItem
                icon={<ZoomIn className="h-3.5 w-3.5 text-zinc-500" />}
                label="Zoom to goal"
                shortcut="Z"
                onClick={() => run(() => actions.onZoomToNode(target.nodeId))}
              />
            )}
            <MenuDivider />
            {show("node.delete") && (
              <MenuItem
                danger
                icon={<Trash2 className="h-3.5 w-3.5" />}
                label="Delete goal node"
                shortcut="⌫"
                onClick={() =>
                  run(() => actions.onDeleteNode("goal", target.nodeId))
                }
              />
            )}
          </>
        );
      })()}

      {/* 4B. 3D FLASHCARD STACK NODE */}
      {target.kind === "flashcard" && (() => {
        const meta = actions.getNodeMeta(target.nodeId);
        return (
          <>
            {show("flashcard.addCard") && (
              <MenuItem
                icon={<Plus className="h-3.5 w-3.5 text-violet-600" />}
                label="Add card to stack"
                onClick={() =>
                  run(() => actions.onAddFlashcardCard(target.nodeId))
                }
              />
            )}
            {show("flashcard.studyTab") && (
              <MenuItem
                icon={<Layers className="h-3.5 w-3.5 text-violet-600" />}
                label="Study in Flashcards tab"
                shortcut="⌘2"
                onClick={() => run(actions.onOpenFlashcardsTab)}
              />
            )}
            {show("node.chainForward") && (
              <MenuItem
                icon={<ArrowRight className="h-3.5 w-3.5 text-emerald-600" />}
                label="Chain follow-up note"
                shortcut="Tab"
                onClick={() => run(() => actions.onChainForward(target.nodeId))}
              />
            )}
            {show("node.link") && (
              <MenuItem
                icon={<Link2 className="h-3.5 w-3.5 text-zinc-500" />}
                label="Link to another card..."
                shortcut="L"
                onClick={() => run(() => actions.onStartLinkMode(target.nodeId))}
              />
            )}
            <MenuDivider />
            {show("node.color") && (
              <ColorRow
                active={meta.color}
                onPick={(c) => run(() => actions.onSetColor([target.nodeId], c))}
              />
            )}
            {show("node.group") &&
              (meta.inGroup ? (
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
              ))}
            {show("node.symlinkHere") && (
              <MenuItem
                icon={<Link2 className="h-3.5 w-3.5 text-indigo-600" />}
                label="Create symlink here"
                onClick={() =>
                  run(() => actions.onCreateSymlinkHere("flashcard", target.nodeId))
                }
              />
            )}
            {show("node.symlinkToFolder") && (
              <MenuItem
                icon={<FolderPlus className="h-3.5 w-3.5 text-indigo-600" />}
                label="Symlink to folder / archive…"
                onClick={() =>
                  run(() => actions.onSymlinkToFolder("flashcard", target.nodeId))
                }
              />
            )}
            {show("node.collapseArchive") && (
              <MenuItem
                icon={<Archive className="h-3.5 w-3.5 text-amber-700" />}
                label="Collapse into Archive note"
                shortcut="⇧G"
                onClick={() =>
                  run(() => actions.onCollapseIntoArchive([target.nodeId]))
                }
              />
            )}
            {show("node.zoom") && (
              <MenuItem
                icon={<ZoomIn className="h-3.5 w-3.5 text-zinc-500" />}
                label="Zoom to stack"
                shortcut="Z"
                onClick={() => run(() => actions.onZoomToNode(target.nodeId))}
              />
            )}
            <MenuDivider />
            {show("node.delete") && (
              <MenuItem
                danger
                icon={<Trash2 className="h-3.5 w-3.5" />}
                label="Delete flashcard stack"
                shortcut="⌫"
                onClick={() =>
                  run(() => actions.onDeleteNode("flashcard", target.nodeId))
                }
              />
            )}
          </>
        );
      })()}

      {/* 4c. COLLAPSIBLE ARCHIVE / STACK NODE */}
      {target.kind === "archive" && actions.getNodeMeta(target.nodeId).isStack && (
        <>
          {show("stack.openContents") && (
            <MenuItem
              icon={<FolderOpen className="h-3.5 w-3.5" />}
              label="Open stack contents"
              onClick={() => run(() => actions.onZoomIntoArchive(target.nodeId))}
            />
          )}
          {show("stack.editMeta") && (
            <MenuItem
              icon={<Pencil className="h-3.5 w-3.5" />}
              label="Edit stack metadata"
              onClick={() => run(() => actions.onOpenArchiveEditor(target.nodeId))}
            />
          )}
          {show("stack.dissolve") && (
            <MenuItem
              icon={<Ungroup className="h-3.5 w-3.5" />}
              label="Dissolve stack"
              onClick={() => run(() => actions.onUnarchive(target.nodeId))}
            />
          )}
          {show("node.delete") && (
            <>
              <MenuDivider />
              <MenuItem
                icon={<Trash2 className="h-3.5 w-3.5" />}
                label="Delete stack"
                shortcut="⌫"
                danger
                onClick={() => run(() => dispatchResearchCanvasAction("deleteStack", target.nodeId))}
              />
            </>
          )}
        </>
      )}
      {target.kind === "archive" && !actions.getNodeMeta(target.nodeId).isStack && (
        <>
          {show("archive.zoomInside") && (
            <MenuItem
              icon={<FolderOpen className="h-3.5 w-3.5 text-amber-800" />}
              label="Zoom inside archive"
              onClick={() =>
                run(() => actions.onZoomIntoArchive(target.nodeId))
              }
            />
          )}
          {show("node.openInspector") && (
            <MenuItem
              icon={<Pencil className="h-3.5 w-3.5 text-zinc-600" />}
              label="Edit summary & metadata"
              shortcut="↵"
              onClick={() =>
                run(() => actions.onOpenArchiveEditor(target.nodeId))
              }
            />
          )}
          {show("archive.addOutput") && (
            <MenuItem
              icon={<Plus className="h-3.5 w-3.5 text-amber-700" />}
              label="Add output port"
              onClick={() =>
                run(() => actions.onAddArchiveOutputQuick(target.nodeId))
              }
            />
          )}
          {show("node.link") && (
            <MenuItem
              icon={<Link2 className="h-3.5 w-3.5 text-zinc-500" />}
              label="Link to another card..."
              shortcut="L"
              onClick={() => run(() => actions.onStartLinkMode(target.nodeId))}
            />
          )}
          <MenuDivider />
          {show("node.symlinkHere") && (
            <MenuItem
              icon={<Link2 className="h-3.5 w-3.5 text-indigo-600" />}
              label="Create symlink here"
              onClick={() =>
                run(() => actions.onCreateSymlinkHere("archive", target.nodeId))
              }
            />
          )}
          {show("node.symlinkToFolder") && (
            <MenuItem
              icon={<FolderPlus className="h-3.5 w-3.5 text-indigo-600" />}
              label="Symlink to folder / archive…"
              onClick={() =>
                run(() => actions.onSymlinkToFolder("archive", target.nodeId))
              }
            />
          )}
          {show("node.collapseArchive") && (
            <MenuItem
              icon={<Archive className="h-3.5 w-3.5 text-amber-700" />}
              label="Nest inside parent Archive"
              shortcut="⇧G"
              onClick={() =>
                run(() => actions.onCollapseIntoArchive([target.nodeId]))
              }
            />
          )}
          {show("node.zoom") && (
            <MenuItem
              icon={<ZoomIn className="h-3.5 w-3.5 text-zinc-500" />}
              label="Zoom to archive"
              shortcut="Z"
              onClick={() => run(() => actions.onZoomToNode(target.nodeId))}
            />
          )}
          <MenuDivider />
          {show("archive.unarchive") && (
            <MenuItem
              danger
              icon={<Ungroup className="h-3.5 w-3.5" />}
              label="Unarchive (restore items)"
              onClick={() => run(() => actions.onUnarchive(target.nodeId))}
            />
          )}
        </>
      )}

      {/* 4d. UNIVERSAL SYMLINK NODE */}
      {target.kind === "symlink" && (() => {
        const meta = actions.getNodeMeta(target.nodeId);
        return (
          <>
            {show("symlink.jumpOriginal") && (
              <MenuItem
                icon={<ArrowUpRight className="h-3.5 w-3.5 text-indigo-600" />}
                label="Jump to original node"
                shortcut="↵"
                onClick={() =>
                  run(() => actions.onJumpToSymlinkTarget(target.nodeId))
                }
              />
            )}
            {show("symlink.openOriginal") && (
              <MenuItem
                icon={<Maximize2 className="h-3.5 w-3.5 text-zinc-500" />}
                label="Open original in inspector"
                onClick={() =>
                  run(() => actions.onOpenSymlinkTarget(target.nodeId))
                }
              />
            )}
            <MenuDivider />
            {show("node.chainForward") && (
              <MenuItem
                icon={<ArrowRight className="h-3.5 w-3.5 text-emerald-600" />}
                label="Chain follow-up note"
                shortcut="Tab"
                onClick={() => run(() => actions.onChainForward(target.nodeId))}
              />
            )}
            {show("node.link") && (
              <MenuItem
                icon={<Link2 className="h-3.5 w-3.5 text-zinc-500" />}
                label="Link to another card..."
                shortcut="L"
                onClick={() => run(() => actions.onStartLinkMode(target.nodeId))}
              />
            )}
            <MenuDivider />
            {show("node.color") && (
              <ColorRow
                active={meta.color}
                onPick={(c) => run(() => actions.onSetColor([target.nodeId], c))}
              />
            )}
            {show("node.group") &&
              (meta.inGroup ? (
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
              ))}
            {show("node.collapse") && (
              <MenuItem
                icon={<ChevronDown className="h-3.5 w-3.5 text-zinc-500" />}
                label={meta.collapsed ? "Expand symlink" : "Collapse symlink"}
                shortcut="M"
                onClick={() => run(() => actions.onToggleCollapse(target.nodeId))}
              />
            )}
            {show("node.zoom") && (
              <MenuItem
                icon={<ZoomIn className="h-3.5 w-3.5 text-zinc-500" />}
                label="Zoom to symlink"
                shortcut="Z"
                onClick={() => run(() => actions.onZoomToNode(target.nodeId))}
              />
            )}
            <MenuDivider />
            {show("node.delete") && (
              <MenuItem
                danger
                icon={<Trash2 className="h-3.5 w-3.5" />}
                label="Remove symlink (keeps original)"
                shortcut="⌫"
                onClick={() =>
                  run(() => actions.onDeleteNode("symlink", target.nodeId))
                }
              />
            )}
          </>
        );
      })()}

      {/* 5. HEPTABASE SECTION GROUP FRAME */}
      {target.kind === "group" && (() => {
        const meta = actions.getNodeMeta(target.groupId);
        return (
          <>
            {show("group.newNote") && (
              <MenuItem
                icon={<FilePlus2 className="h-3.5 w-3.5 text-emerald-600" />}
                label="New note inside section"
                onClick={() =>
                  run(() => actions.onCreateNoteInGroup(target.groupId))
                }
              />
            )}
            {show("group.newGoal") && (
              <MenuItem
                icon={<Target className="h-3.5 w-3.5 text-amber-600" />}
                label="New goal inside section"
                onClick={() =>
                  run(() => actions.onCreateGoalInGroup(target.groupId))
                }
              />
            )}
            <MenuDivider />
            {show("group.color") && (
              <ColorRow
                active={meta.color}
                onPick={(c) => run(() => actions.onSetColor([target.groupId], c))}
              />
            )}
            {show("group.collapseArchive") && (
              <MenuItem
                icon={<Archive className="h-3.5 w-3.5 text-amber-700" />}
                label="Collapse section into Archive"
                shortcut="⇧G"
                onClick={() =>
                  run(() => actions.onCollapseIntoArchive([target.groupId]))
                }
              />
            )}
            {show("group.fit") && (
              <MenuItem
                icon={<Maximize2 className="h-3.5 w-3.5 text-zinc-500" />}
                label="Fit section to contents"
                onClick={() => run(() => actions.onFitGroup(target.groupId))}
              />
            )}
            {show("group.zoom") && (
              <MenuItem
                icon={<ZoomIn className="h-3.5 w-3.5 text-zinc-500" />}
                label="Zoom to section"
                shortcut="Z"
                onClick={() => run(() => actions.onZoomToNode(target.groupId))}
              />
            )}
            <MenuDivider />
            {show("group.ungroup") && (
              <MenuItem
                danger
                icon={<Ungroup className="h-3.5 w-3.5" />}
                label="Ungroup section (keep cards)"
                shortcut="⌫"
                onClick={() => run(() => actions.onUngroup(target.groupId))}
              />
            )}
          </>
        );
      })()}

      {/* 6. LINK / EDGE */}
      {target.kind === "edge" && (() => {
        const meta = actions.getEdgeMeta(target.edgeId);
        return (
          <>
            {show("edge.rename") && (
              <MenuItem
                icon={<Pencil className="h-3.5 w-3.5 text-zinc-600" />}
                label="Rename link label"
                onClick={() => run(() => actions.onStartRenameEdge(target.edgeId))}
              />
            )}
            {show("edge.kind") && (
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
            )}
            {show("edge.reverse") && (
              <MenuItem
                icon={<ArrowLeftRight className="h-3.5 w-3.5 text-zinc-500" />}
                label="Reverse direction"
                onClick={() => run(() => actions.onReverseEdge(target.edgeId))}
              />
            )}
            {show("edge.optimize") && (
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
            )}
            <MenuDivider />
            {show("edge.delete") && (
              <MenuItem
                danger
                icon={<Trash2 className="h-3.5 w-3.5" />}
                label="Delete link"
                shortcut="⌫"
                onClick={() => run(() => actions.onDeleteEdge(target.edgeId))}
              />
            )}
          </>
        );
      })()}
    </>
  );
}
