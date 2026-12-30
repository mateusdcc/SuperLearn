import React from "react";
import { useInvestigationStore } from "@/store/useInvestigationStore";
import { dispatchResearchCanvasAction, runCommandAction } from "@/lib/commandActions";
import {
  Archive,
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  Copy,
  ExternalLink,
  FilePlus2,
  FileUp,
  FolderMinus,
  FolderPlus,
  GitBranch,
  Globe,
  Highlighter,
  ImagePlus,
  Layers,
  Link2,
  Maximize2,
  MessageSquareQuote,
  PanelRight,
  Pencil,
  Quote,
  Search,
  Settings,
  Target,
  Trash2,
  ZoomIn,
} from "lucide-react";
import type { CanvasContextMenuActions, ContextMenuTarget } from "./types";
import { ColorRow, MenuDivider, MenuItem } from "./primitives";

interface Props {
  target: Extract<ContextMenuTarget, { kind: "browser" | "note" | "image" | "pdf" }>;
  actions: CanvasContextMenuActions;
  run: (fn: () => void) => void;
  show: (itemId: string) => boolean;
}

export function ContentNodeMenus({ target, actions, run, show }: Props) {
  return (
    <>
      {/* 2. BROWSER / WIKIPEDIA / AI CHAT CARD */}
      {target.kind === "browser" && (() => {
        const meta = actions.getNodeMeta(target.nodeId);
        return (
          <>
            {meta.isChat && (
              <>
                {show("chat.editPrompt") && (
                  <MenuItem
                    icon={<Pencil className="h-3.5 w-3.5 text-violet-600" />}
                    label="Edit Chat prompt"
                    onClick={() =>
                      run(() =>
                        dispatchResearchCanvasAction("editChatPrompt", target.nodeId)
                      )
                    }
                  />
                )}
                {(meta.chatResultCount ?? 0) > 1 && (
                  <>
                    {show("chat.cycleResults") && (
                      <>
                        <MenuItem
                          icon={<ArrowLeft className="h-3.5 w-3.5 text-zinc-500" />}
                          label="Previous AI result"
                          onClick={() =>
                            run(() =>
                              dispatchResearchCanvasAction(
                                "previousChatResult",
                                target.nodeId
                              )
                            )
                          }
                        />
                        <MenuItem
                          icon={<ArrowRight className="h-3.5 w-3.5 text-zinc-500" />}
                          label="Next AI result"
                          onClick={() =>
                            run(() =>
                              dispatchResearchCanvasAction("nextChatResult", target.nodeId)
                            )
                          }
                        />
                      </>
                    )}
                    {show("chat.deleteResult") && (
                      <MenuItem
                        danger
                        icon={<Trash2 className="h-3.5 w-3.5" />}
                        label="Delete current AI result"
                        onClick={() =>
                          run(() =>
                            dispatchResearchCanvasAction("deleteChatResult", target.nodeId)
                          )
                        }
                      />
                    )}
                  </>
                )}
                {show("chat.configure") && (
                  <MenuItem
                    icon={<Settings className="h-3.5 w-3.5 text-zinc-500" />}
                    label="Configure Chat Nodes"
                    onClick={() => run(() => runCommandAction("openChatSettings"))}
                  />
                )}
                <MenuDivider />
              </>
            )}
            {meta.hasWebFrame && show("browser.cropWebFrame") && (
              <MenuItem
                icon={<ImagePlus className="h-3.5 w-3.5" />}
                label="Crop live web image"
                onClick={() =>
                  run(() => dispatchResearchCanvasAction("cropWebFrame", target.nodeId))
                }
              />
            )}
            {show("browser.saveForLater") && (
              <MenuItem
                icon={<Quote className="h-3.5 w-3.5" />}
                label="Save passage for later"
                onClick={() =>
                  run(() =>
                    dispatchResearchCanvasAction("saveQuoteForLater", target.nodeId)
                  )
                }
              />
            )}
            {meta.canSplitWikipedia && show("browser.splitWikipedia") && (
              <MenuItem
                icon={<Layers className="h-3.5 w-3.5" />}
                label="Split Wikipedia into chapter stack"
                onClick={() =>
                  run(() => dispatchResearchCanvasAction("splitWikipedia", target.nodeId))
                }
              />
            )}
            {meta.isWikiSection && show("browser.toggleArticleSection") && (
              <MenuItem
                icon={<Globe className="h-3.5 w-3.5" />}
                label={
                  meta.wikiFull
                    ? "Show chapter only"
                    : "Show full Wikipedia article"
                }
                onClick={() =>
                  run(() =>
                    dispatchResearchCanvasAction("toggleArticleSection", target.nodeId)
                  )
                }
              />
            )}

            {show("node.openInspector") && (
              <MenuItem
                icon={<Maximize2 className="h-3.5 w-3.5 text-zinc-500" />}
                label="Open in side reader"
                shortcut="↵"
                onClick={() =>
                  run(() => actions.onOpenInspector("browser", target.nodeId))
                }
              />
            )}
            {show("browser.exploreCitations") && !meta.isChat && (
              <MenuItem
                icon={<GitBranch className="h-3.5 w-3.5 text-indigo-600" />}
                label="Explore citations & references…"
                onClick={() =>
                  run(() => {
                    const src = useInvestigationStore
                      .getState()
                      .getActiveSession()
                      .sources.find((s) => s.id === target.nodeId);
                    window.dispatchEvent(
                      new CustomEvent("superlearn:explore-citations", {
                        detail: {
                          sourceId: target.nodeId,
                          identifier: src?.url || src?.title || "",
                          title: src?.title || "Paper",
                        },
                      })
                    );
                  })
                }
              />
            )}
            {show("browser.toggleNotePanel") && (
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
            )}
            {show("browser.highlight") && (
              <MenuItem
                icon={<Highlighter className="h-3.5 w-3.5 text-amber-500" />}
                label="Highlight selected text"
                onClick={() =>
                  run(() => actions.onHighlightSelection(target.nodeId))
                }
              />
            )}
            {show("browser.searchSentences") && (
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
            )}
            {show("browser.extractQuote") && (
              <MenuItem
                icon={<Quote className="h-3.5 w-3.5 text-amber-600" />}
                label="Extract excerpt to note"
                shortcut="E"
                onClick={() => run(() => actions.onExtractQuote(target.nodeId))}
              />
            )}
            {meta.hasOriginalUrl && show("browser.toggleViewMode") && (
              <MenuItem
                icon={<Globe className="h-3.5 w-3.5 text-blue-600" />}
                label={
                  meta.viewMode === "live"
                    ? "Switch to Reader mode"
                    : "Switch to Live Web frame"
                }
                onClick={() => run(() => actions.onToggleViewMode(target.nodeId))}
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
            {show("node.chainBackward") && (
              <MenuItem
                icon={<ArrowLeft className="h-3.5 w-3.5 text-violet-600" />}
                label="Chain follow-up to the left"
                shortcut="⇧Tab"
                onClick={() => run(() => actions.onChainBackwards(target.nodeId))}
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
            {show("node.browseFromCard") && (
              <MenuItem
                icon={<Search className="h-3.5 w-3.5 text-zinc-500" />}
                label="Spawn linked page..."
                shortcut="/"
                onClick={() => run(() => actions.onBrowseFromCard(target.nodeId))}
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
            {show("node.duplicate") && (
              <MenuItem
                icon={<Copy className="h-3.5 w-3.5 text-zinc-500" />}
                label={meta.isChat ? "Clone Chat node" : "Clone source"}
                onClick={() => run(() => actions.onCloneSource(target.nodeId))}
              />
            )}
            {show("node.symlinkHere") && (
              <MenuItem
                icon={<Link2 className="h-3.5 w-3.5 text-indigo-600" />}
                label="Create symlink here"
                onClick={() =>
                  run(() => actions.onCreateSymlinkHere("source", target.nodeId))
                }
              />
            )}
            {show("node.symlinkToFolder") && (
              <MenuItem
                icon={<FolderPlus className="h-3.5 w-3.5 text-indigo-600" />}
                label="Symlink to folder / archive…"
                onClick={() =>
                  run(() => actions.onSymlinkToFolder("source", target.nodeId))
                }
              />
            )}
            {show("node.collapse") && (
              <MenuItem
                icon={<ChevronDown className="h-3.5 w-3.5 text-zinc-500" />}
                label={meta.collapsed ? "Expand card" : "Collapse card"}
                shortcut="M"
                onClick={() => run(() => actions.onToggleCollapse(target.nodeId))}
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
                label="Zoom to card"
                shortcut="Z"
                onClick={() => run(() => actions.onZoomToNode(target.nodeId))}
              />
            )}
            <MenuDivider />
            {meta.hasOriginalUrl && show("browser.openExternalUrl") && (
              <MenuItem
                icon={<ExternalLink className="h-3.5 w-3.5 text-zinc-500" />}
                label="Open original URL"
                onClick={() =>
                  run(() => actions.onOpenExternalUrl(target.nodeId))
                }
              />
            )}
            {show("node.delete") && (
              <MenuItem
                danger
                icon={<Trash2 className="h-3.5 w-3.5" />}
                label={meta.isChat ? "Remove Chat node" : "Remove browser card"}
                shortcut="⌫"
                onClick={() =>
                  run(() => actions.onDeleteNode("browser", target.nodeId))
                }
              />
            )}
          </>
        );
      })()}

      {/* 3. PERSONAL FIELD NOTE CARD */}
      {target.kind === "note" && (() => {
        const meta = actions.getNodeMeta(target.nodeId);
        return (
          <>
            {show("note.toggleAggregator") && (
              <MenuItem
                icon={<Target className="h-3.5 w-3.5" />}
                label={
                  meta.aggregator
                    ? "Convert to regular note"
                    : "Convert to subgoal aggregator"
                }
                onClick={() =>
                  run(() =>
                    dispatchResearchCanvasAction(
                      "toggleSubgoalAggregator",
                      target.nodeId
                    )
                  )
                }
              />
            )}
            {meta.aggregator && show("note.aggregatorMeta") && (
              <MenuItem
                icon={<Settings className="h-3.5 w-3.5" />}
                label="Subgoal note metadata"
                onClick={() =>
                  run(() =>
                    dispatchResearchCanvasAction("subgoalNoteMetadata", target.nodeId)
                  )
                }
              />
            )}

            {show("node.openInspector") && (
              <MenuItem
                icon={<Pencil className="h-3.5 w-3.5 text-emerald-600" />}
                label="Edit in note sheet"
                shortcut="↵"
                onClick={() =>
                  run(() => actions.onOpenInspector("note", target.nodeId))
                }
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
            {show("node.chainBackward") && (
              <MenuItem
                icon={<ArrowLeft className="h-3.5 w-3.5 text-violet-600" />}
                label="Chain follow-up to the left"
                shortcut="⇧Tab"
                onClick={() => run(() => actions.onChainBackwards(target.nodeId))}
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
            {show("node.browseFromCard") && (
              <MenuItem
                icon={<Search className="h-3.5 w-3.5 text-blue-600" />}
                label="Append related Wikipedia..."
                shortcut="/"
                onClick={() => run(() => actions.onBrowseFromCard(target.nodeId))}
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
            {show("node.duplicate") && (
              <MenuItem
                icon={<Copy className="h-3.5 w-3.5 text-zinc-500" />}
                label="Duplicate note"
                onClick={() => run(() => actions.onDuplicateNote(target.nodeId))}
              />
            )}
            {show("node.symlinkHere") && (
              <MenuItem
                icon={<Link2 className="h-3.5 w-3.5 text-indigo-600" />}
                label="Create symlink here"
                onClick={() =>
                  run(() => actions.onCreateSymlinkHere("note", target.nodeId))
                }
              />
            )}
            {show("node.symlinkToFolder") && (
              <MenuItem
                icon={<FolderPlus className="h-3.5 w-3.5 text-indigo-600" />}
                label="Symlink to folder / archive…"
                onClick={() =>
                  run(() => actions.onSymlinkToFolder("note", target.nodeId))
                }
              />
            )}
            {show("node.collapse") && (
              <MenuItem
                icon={<ChevronDown className="h-3.5 w-3.5 text-zinc-500" />}
                label={meta.collapsed ? "Expand note" : "Collapse note"}
                shortcut="M"
                onClick={() => run(() => actions.onToggleCollapse(target.nodeId))}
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
                label="Zoom to note"
                shortcut="Z"
                onClick={() => run(() => actions.onZoomToNode(target.nodeId))}
              />
            )}
            <MenuDivider />
            {show("node.delete") && (
              <MenuItem
                danger
                icon={<Trash2 className="h-3.5 w-3.5" />}
                label="Delete note"
                shortcut="⌫"
                onClick={() =>
                  run(() => actions.onDeleteNode("note", target.nodeId))
                }
              />
            )}
          </>
        );
      })()}

      {/* 4B-2. IMAGE CARD */}
      {target.kind === "image" && (() => {
        const meta = actions.getNodeMeta(target.nodeId);
        return (
          <>
            {show("node.openInspector") && (
              <MenuItem
                icon={<Maximize2 className="h-3.5 w-3.5 text-zinc-500" />}
                label="Inspect image & caption"
                shortcut="↵"
                onClick={() =>
                  run(() => actions.onOpenInspector("image", target.nodeId))
                }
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
                  run(() => actions.onCreateSymlinkHere("image", target.nodeId))
                }
              />
            )}
            {show("node.symlinkToFolder") && (
              <MenuItem
                icon={<FolderPlus className="h-3.5 w-3.5 text-indigo-600" />}
                label="Symlink to folder / archive…"
                onClick={() =>
                  run(() => actions.onSymlinkToFolder("image", target.nodeId))
                }
              />
            )}
            {show("node.collapse") && (
              <MenuItem
                icon={<ChevronDown className="h-3.5 w-3.5 text-zinc-500" />}
                label={meta.collapsed ? "Expand image" : "Collapse image"}
                shortcut="M"
                onClick={() => run(() => actions.onToggleCollapse(target.nodeId))}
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
                label="Zoom to image"
                shortcut="Z"
                onClick={() => run(() => actions.onZoomToNode(target.nodeId))}
              />
            )}
            <MenuDivider />
            {show("node.delete") && (
              <MenuItem
                danger
                icon={<Trash2 className="h-3.5 w-3.5" />}
                label="Delete image"
                shortcut="⌫"
                onClick={() =>
                  run(() => actions.onDeleteNode("image", target.nodeId))
                }
              />
            )}
          </>
        );
      })()}

      {/* 4B-3. PDF DOCUMENT NODE */}
      {target.kind === "pdf" && (() => {
        const meta = actions.getNodeMeta(target.nodeId);
        return (
          <>
            {meta.hasPdf && (
              <>
                {show("pdf.splitCurrentPage") && (
                  <MenuItem
                    icon={<Layers className="h-3.5 w-3.5" />}
                    label="Split PDF at current page"
                    onClick={() =>
                      run(() =>
                        dispatchResearchCanvasAction("splitPdf", target.nodeId)
                      )
                    }
                  />
                )}
                {show("pdf.splitPageRange") && (
                  <MenuItem
                    icon={<FilePlus2 className="h-3.5 w-3.5" />}
                    label="Split PDF by page range…"
                    onClick={() =>
                      run(() =>
                        dispatchResearchCanvasAction("splitPdfRanges", target.nodeId)
                      )
                    }
                  />
                )}
              </>
            )}
            {meta.isPdfRange && show("pdf.toggleFullPdf") && (
              <MenuItem
                icon={<FileUp className="h-3.5 w-3.5" />}
                label={meta.pdfFull ? "Show page range only" : "Show full PDF"}
                onClick={() =>
                  run(() =>
                    dispatchResearchCanvasAction("toggleFullPdf", target.nodeId)
                  )
                }
              />
            )}

            {show("node.openInspector") && (
              <MenuItem
                icon={<Maximize2 className="h-3.5 w-3.5 text-rose-600" />}
                label="Open in full PDF reader"
                shortcut="↵"
                onClick={() =>
                  run(() => actions.onOpenInspector("pdf", target.nodeId))
                }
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
                  run(() => actions.onCreateSymlinkHere("pdf", target.nodeId))
                }
              />
            )}
            {show("node.symlinkToFolder") && (
              <MenuItem
                icon={<FolderPlus className="h-3.5 w-3.5 text-indigo-600" />}
                label="Symlink to folder / archive…"
                onClick={() =>
                  run(() => actions.onSymlinkToFolder("pdf", target.nodeId))
                }
              />
            )}
            {show("node.collapse") && (
              <MenuItem
                icon={<ChevronDown className="h-3.5 w-3.5 text-zinc-500" />}
                label={meta.collapsed ? "Expand PDF" : "Collapse PDF"}
                shortcut="M"
                onClick={() => run(() => actions.onToggleCollapse(target.nodeId))}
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
                label="Zoom to PDF"
                shortcut="Z"
                onClick={() => run(() => actions.onZoomToNode(target.nodeId))}
              />
            )}
            <MenuDivider />
            {show("node.delete") && (
              <MenuItem
                danger
                icon={<Trash2 className="h-3.5 w-3.5" />}
                label="Delete PDF"
                shortcut="⌫"
                onClick={() =>
                  run(() => actions.onDeleteNode("pdf", target.nodeId))
                }
              />
            )}
          </>
        );
      })()}
    </>
  );
}
