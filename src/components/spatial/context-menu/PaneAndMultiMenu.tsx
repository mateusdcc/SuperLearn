import React, { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useInvestigationStore } from "@/store/useInvestigationStore";
import { dispatchResearchCanvasAction } from "@/lib/commandActions";
import {
  Archive,
  ChartColumn,
  ChevronRight,
  Boxes,
  Scissors,
  ScanLine,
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

function NodesMenu({ target, actions, run, show }: Omit<Props, "target"> & { target: Extract<ContextMenuTarget, { kind: "pane" }> }) {
  const anchor = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(Boolean(target.nodesOpen));
  const categoryAnchor = useRef<HTMLButtonElement | null>(null);
  const categoryPanel = useRef<HTMLDivElement>(null);
  const [category, setCategory] = useState<string | null>(null);
  const [categoryPos, setCategoryPos] = useState({ left: 0, top: 0 });
  const [pos, setPos] = useState({ left: 0, top: 0 });
  const items = [
    { label: "Sources", entries: [
      { id: "pane.researchHarvest", label: "Harvest resources on topic…", icon: Sparkles, shortcut: "⌘⇧H", run: () => useInvestigationStore.getState().setOmnibarOpen(true, "", target.flowPos, "harvest", null) },
      { id: "pane.appendWeb", label: "Append Wikipedia / Web page", icon: Search, shortcut: "/", run: () => actions.onAppendWebAt(target.flowPos) },
      { id: "pane.searchSentences", label: "Search in sentences (stacked web)", icon: MessageSquareQuote, run: () => actions.onSearchSentencesAt(target.flowPos) },
      { id: "pane.addPdf", label: "Add PDF here…", icon: FileUp, run: () => actions.onAddPdfAt(target.flowPos) },
      { id: "pane.addImage", label: "Add image here…", icon: ImagePlus, run: () => actions.onAddImageAt(target.flowPos) },
    ] },
    { label: "Notes & learning", entries: [
      { id: "pane.newNote", label: "New note here", icon: FilePlus2, shortcut: "N", run: () => actions.onCreateNoteAt(target.flowPos) },
      { id: "pane.newChat", label: "New Chat Node", icon: Sparkles, run: () => dispatchResearchCanvasAction("newChat", undefined, target.flowPos) },
      { id: "pane.newGoal", label: "New goal / TODO here", icon: Target, shortcut: "T", run: () => actions.onCreateGoalAt(target.flowPos) },
      { id: "pane.newFlashcard", label: "New flashcard stack here", icon: Layers, shortcut: "D", run: () => actions.onCreateFlashcardAt(target.flowPos) },
    ] },
    { label: "Visualization", entries: [
      { id: "pane.newGraph", label: "New Stats node", icon: ChartColumn, run: () => dispatchResearchCanvasAction("newGraph", undefined, target.flowPos) },
    ] },
    { label: "Organization", entries: [
      { id: "pane.newGroup", label: "New section group here", icon: FolderPlus, shortcut: "G", run: () => actions.onCreateGroupAt(target.flowPos) },
      { id: "pane.newStack", label: "New Stack Note", icon: Layers, run: () => dispatchResearchCanvasAction("newStack", undefined, target.flowPos) },
    ] },
    { label: "Meta nodes", entries: [
      { id: "pane.newSplitFunction", label: "Split", icon: Scissors, run: () => dispatchResearchCanvasAction("newSplitFunction", undefined, target.flowPos) },
      { id: "pane.newSelectFunction", label: "Select", icon: ScanLine, run: () => dispatchResearchCanvasAction("newSelectFunction", undefined, target.flowPos) },
    ] },
  ];
  useLayoutEffect(() => {
    setOpen(Boolean(target.nodesOpen));
    setCategory(null);
  }, [target]);
  useLayoutEffect(() => {
    if (!open) return;
    const position = () => {
      const rect = anchor.current?.getBoundingClientRect();
      if (!rect || !panel.current) return;
      const w = panel.current.offsetWidth;
      const h = panel.current.offsetHeight;
      const roomRight = window.innerWidth - rect.right - 8;
      const roomLeft = rect.left - 8;
      const cascadeWidth = w + 258 + 8;
      const openRight = roomRight >= cascadeWidth || (roomLeft < cascadeWidth && roomRight >= roomLeft);
      const left = openRight ? rect.right + 4 : rect.left - w - 4;
      setPos({ left: Math.max(8, Math.min(left, window.innerWidth - w - 8)), top: Math.max(8, Math.min(rect.top, window.innerHeight - h - 8)) });
    };
    position();
    const frame = requestAnimationFrame(position);
    window.addEventListener("resize", position);
    return () => { cancelAnimationFrame(frame); window.removeEventListener("resize", position); };
  }, [open, target]);

  useLayoutEffect(() => {
    if (!category || !open) return;
    const place = () => {
      const rect = categoryAnchor.current?.getBoundingClientRect();
      const element = categoryPanel.current;
      if (!rect || !element) return;
      const w = element.offsetWidth, h = element.offsetHeight;
      const parentOnLeft = pos.left < (anchor.current?.getBoundingClientRect().left ?? 0);
      const right = rect.right + 2, left = rect.left - w - 2;
      const x = parentOnLeft && left >= 8 ? left : right + w <= window.innerWidth - 8 ? right : left;
      setCategoryPos({ left: Math.max(8, Math.min(x, window.innerWidth - w - 8)), top: Math.max(8, Math.min(rect.top, window.innerHeight - h - 8)) });
    };
    place();
    const frame = requestAnimationFrame(place);
    window.addEventListener("resize", place);
    return () => { cancelAnimationFrame(frame); window.removeEventListener("resize", place); };
  }, [category, open, pos]);

  const groups = items.map(group => ({ ...group, entries: group.entries.filter(item => show(item.id)) })).filter(group => group.entries.length);
  const selected = groups.find(group => group.label === category);
  const closeCategory = () => { setCategory(null); categoryAnchor.current?.focus(); };
  const rowClass = "flex w-full items-center justify-between gap-3 rounded-lg px-2 py-1.5 text-left text-xs text-zinc-700 hover:bg-white/80";
  const groupIcons = [Search, Layers, ChartColumn, FolderPlus, Boxes];
  return <>
    <button ref={anchor} type="button" role="menuitem" aria-haspopup="menu" aria-expanded={open}
      onMouseEnter={() => setOpen(true)} onClick={() => setOpen(true)}
      onKeyDown={(event) => {
        if (event.key === "ArrowRight") { event.preventDefault(); setOpen(true); requestAnimationFrame(() => panel.current?.querySelector("button")?.focus()); }
      }}
      className={rowClass + (open ? " bg-white/70" : "")}>
      <span className="flex items-center gap-2"><Boxes className="h-3.5 w-3.5 text-zinc-600" />Nodes</span>
      <ChevronRight className="h-3.5 w-3.5 text-zinc-400" />
    </button>
    {open && createPortal(
      <div ref={panel} data-nodes-submenu role="menu" aria-label="Nodes submenu" style={pos}
        onContextMenu={event => event.preventDefault()} onKeyDown={event => {
          if (event.key === "ArrowLeft") { event.preventDefault(); setOpen(false); setCategory(null); anchor.current?.focus(); }
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            const rows = Array.from(panel.current?.querySelectorAll("button") || []);
            const index = rows.indexOf(document.activeElement as HTMLButtonElement);
            rows[(index + (event.key === "ArrowDown" ? 1 : rows.length - 1)) % rows.length]?.focus();
          }
        }}
        className="canvas-menu-glass fixed z-[60] w-[194px] rounded-xl p-1.5 text-zinc-800 shadow-xl">
        {groups.map(group => {
          const Icon = groupIcons[items.findIndex(item => item.label === group.label)];
          const activate = (element: HTMLButtonElement) => { categoryAnchor.current = element; setCategory(group.label); };
          return <button key={group.label} type="button" role="menuitem" aria-haspopup="menu" aria-expanded={category === group.label}
            onMouseEnter={event => activate(event.currentTarget)} onClick={event => activate(event.currentTarget)}
            onKeyDown={event => { if (event.key === "ArrowRight" || event.key === "Enter") {
              event.preventDefault(); activate(event.currentTarget); requestAnimationFrame(() => categoryPanel.current?.querySelector("button")?.focus());
            } }}
            className={rowClass + (category === group.label ? " bg-white/70" : "")}>
            <span className="flex items-center gap-2"><Icon className="h-3.5 w-3.5 text-zinc-500" />{group.label}</span>
            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
          </button>;
        })}
      </div>, document.body)}
    {open && selected && createPortal(
      <div ref={categoryPanel} data-nodes-submenu role="menu" aria-label={selected.label + " submenu"} style={categoryPos}
        onContextMenu={event => event.preventDefault()} onKeyDown={event => {
          if (event.key === "ArrowLeft") { event.preventDefault(); closeCategory(); }
          if (event.key === "ArrowUp" || event.key === "ArrowDown") {
            event.preventDefault();
            const rows = Array.from(categoryPanel.current?.querySelectorAll("button") || []);
            const index = rows.indexOf(document.activeElement as HTMLButtonElement);
            rows[(index + (event.key === "ArrowDown" ? 1 : rows.length - 1)) % rows.length]?.focus();
          }
        }}
        className="canvas-menu-glass fixed z-[61] max-h-[calc(100dvh-16px)] w-[258px] overflow-y-auto rounded-xl p-1.5 text-zinc-800 shadow-xl">
        {selected.entries.map(({ id, label, icon: Icon, shortcut, run: action }) =>
          <MenuItem key={id} icon={<Icon className="h-3.5 w-3.5 text-zinc-500" />} label={label} shortcut={shortcut} onClick={() => run(action)} />)}
      </div>, document.body)}
  </>;

}

export function PaneAndMultiMenu({ target, actions, run, show }: Props) {
  return (
    <>
      {/* 1. EMPTY CANVAS PANE */}
      {target.kind === "pane" && (
        <>
          <NodesMenu target={target} actions={actions} run={run} show={show} />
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
