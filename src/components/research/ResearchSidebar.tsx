import { resolveSymlinkTarget } from "@/lib/bookmarks";
import { navigateWorkspace, queueWorkspaceNavigation } from "@/lib/workspaceNavigation";
import React, {
  memo,
  useCallback,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { useInView } from "framer-motion";
import {
  Archive,
  ChartColumn,
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Copy,
  FilePlus2,
  FileText,
  FileUp,
  Folder,
  FolderInput,
  FolderOpen,
  FolderPlus,
  Globe,
  HardDrive,
  Image as ImageIcon,
  ImagePlus,
  Layers,
  Link2,
  Pencil,
  Search,
  SlidersHorizontal,
  Target,
  Trash2,
  Ungroup,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { useInvestigationStore } from "@/store/useInvestigationStore";
import {
  ArchiveNodeModel,
  CardColor,
  CaseDefinition,
  CaseSessionState,
  SymlinkTargetKind,
} from "@/types/investigation";
import {
  countArchiveTotalItems,
  getArchiveBreadcrumbPath,
  getCardOwnerArchiveId,
} from "@/lib/archiveUtils";
import {
  analyzeCanvasDeletionImpact,
  type CanvasDeletionImpact,
} from "@/lib/aggregators";
import { isTauriRuntime, revealInFinder } from "@/services/tauriBridge";
import { CanvasDeleteWarningDialog } from "./CanvasDeleteWarningDialog";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";

import {
  CLUSTER_TONES,
  DRAG_MIME,
  FILE_PAGE_SIZE,
  indexFolder,
  type DragMovePayload,
  type ExplorerFile,
  type ExplorerScope,
  type FileCluster,
  type MovableKind,
  type SidebarMenuTarget,
} from "./sidebar/folderIndex";
import {
  ExplorerFilePage,
  ExplorerFileRow,
  SidebarContextMenu,
  SidebarMenuItem,
  SidebarMenuSeparator,
} from "./sidebar/ExplorerPrimitives";

export const ResearchSidebar = memo(function ResearchSidebar() {
  const fileViewport = useRef<HTMLDivElement>(null);
  const activeVault = useInvestigationStore((s) => s.activeVault);
  const cases = useInvestigationStore((s) => s.cases);
  const activeCaseId = useInvestigationStore((s) => s.activeCaseId);
  const sessions = useInvestigationStore((s) => s.sessions);
  const activeArchiveId = useInvestigationStore((s) => s.activeArchiveId);
  const selectedItem = useInvestigationStore((s) => s.selectedItem);

  const selectCase = useInvestigationStore((s) => s.selectCase);
  const createVaultFolder = useInvestigationStore((s) => s.createVaultFolder);
  const renameVaultFolder = useInvestigationStore((s) => s.renameVaultFolder);
  const deleteVaultFolder = useInvestigationStore((s) => s.deleteVaultFolder);
  const unarchiveNode = useInvestigationStore((s) => s.unarchiveNode);
  const updateArchiveNode = useInvestigationStore((s) => s.updateArchiveNode);
  const moveItemToFolder = useInvestigationStore((s) => s.moveItemToFolder);

  const setSelectedItem = useInvestigationStore((s) => s.setSelectedItem);
  const setSelectedCanvasIds = useInvestigationStore(
    (s) => s.setSelectedCanvasIds
  );
  const setRightPanelOpen = useInvestigationStore((s) => s.setRightPanelOpen);
  const setMobileInspectorOpen = useInvestigationStore(
    (s) => s.setMobileInspectorOpen
  );
  const setWorkspaceMode = useInvestigationStore((s) => s.setWorkspaceMode);
  const setOmnibarOpen = useInvestigationStore((s) => s.setOmnibarOpen);
  const setVaultManagerOpen = useInvestigationStore(
    (s) => s.setVaultManagerOpen
  );

  const createFieldNote = useInvestigationStore((s) => s.createFieldNote);
  const updateFieldNote = useInvestigationStore((s) => s.updateFieldNote);
  const duplicateFieldNote = useInvestigationStore((s) => s.duplicateFieldNote);
  const deleteFieldNote = useInvestigationStore((s) => s.deleteFieldNote);
  const removeSource = useInvestigationStore((s) => s.removeSource);
  const deleteGoalNode = useInvestigationStore((s) => s.deleteGoalNode);
  const deleteFlashcardDeck = useInvestigationStore(
    (s) => s.deleteFlashcardDeck
  );
  const updateImageNode = useInvestigationStore((s) => s.updateImageNode);
  const deleteImageNode = useInvestigationStore((s) => s.deleteImageNode);
  const updatePdfNode = useInvestigationStore((s) => s.updatePdfNode);
  const deletePdfNode = useInvestigationStore((s) => s.deletePdfNode);
  const cloneSource = useInvestigationStore((s) => s.cloneSource);
  const createSymlinkNode = useInvestigationStore((s) => s.createSymlinkNode);
  const deleteSymlinkNode = useInvestigationStore((s) => s.deleteSymlinkNode);

  const [filterText, setFilterText] = useState("");
  const [expandedFolders, setExpandedFolders] = useState<
    Record<string, boolean>
  >(() => ({ [activeCaseId]: true }));

  // Zero-flicker sidebar context menu
  const [menuTarget, setMenuTarget] = useState<SidebarMenuTarget | null>(null);

  // Drag-and-drop highlight state (key = "root:<caseId>" or "arch:<caseId>:<archId>")
  const [dropTargetKey, setDropTargetKey] = useState<string | null>(null);
  const activeDragRef = useRef<DragMovePayload | null>(null);

  // Move-to dialog state (accessible alternative to drag & drop)
  const [moveDialog, setMoveDialog] = useState<DragMovePayload | null>(null);

  // Canvas / folder delete confirmation warning (with aggregator impact)
  const [deleteWarning, setDeleteWarning] = useState<{
    impact: CanvasDeletionImpact;
    confirmLabel: string;
    onConfirm: () => void;
  } | null>(null);

  // Inline create folder/subfolder prompt
  const [creatingFolder, setCreatingFolder] = useState<{
    parentArchiveId: string | null;
    rootFolderId?: string;
  } | null>(null);
  const [newFolderName, setNewFolderName] = useState("");

  // Inline rename prompt
  const [renaming, setRenaming] = useState<{
    kind: "root" | "archive" | "note" | "image" | "pdf";
    caseId?: string;
    id: string;
    draft: string;
  } | null>(null);

  // Ensure active root folder & active archive ancestors stay expanded
  useEffect(() => {
    setExpandedFolders((prev) => {
      if (prev[activeCaseId]) return prev;
      return { ...prev, [activeCaseId]: true };
    });
  }, [activeCaseId]);

  useEffect(() => {
    if (!activeArchiveId) return;
    const path = getArchiveBreadcrumbPath(
      activeArchiveId,
      useInvestigationStore.getState().getActiveSession().archives
    );
    setExpandedFolders((prev) => {
      if (path.every((folder) => prev[folder.id])) return prev;
      const next = { ...prev };
      for (const folder of path) next[folder.id] = true;
      return next;
    });
  }, [activeArchiveId, activeCaseId]);

  const toggleExpand = (id: string) => {
    setExpandedFolders((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const expandAllFolders = () => {
    const next: Record<string, boolean> = {};
    for (const c of cases) {
      next[c.id] = true;
      const sess = sessions[c.id];
      for (const a of sess?.archives || []) {
        next[a.id] = true;
      }
    }
    setExpandedFolders(next);
  };

  const collapseAllFolders = () => {
    setExpandedFolders({});
  };

  const openInspector = (
    type: "note" | "source" | "archive" | "folder" | "image" | "pdf",
    id: string
  ) => {
    setSelectedItem({ type, id });
    setRightPanelOpen(true);
    if (window.innerWidth < 1100) {
      setMobileInspectorOpen(true);
    }
  };

  const handleOpenRootFolder = (caseId: string) => {
    navigateWorkspace({ caseId, archiveId: null, mode: "canvas" }, () => {
      setExpandedFolders((prev) =>
        prev[caseId] ? prev : { ...prev, [caseId]: true }
      );
    });
  };

  const handleOpenSubfolder = (caseId: string, archiveId: string) => {
    navigateWorkspace({ caseId, archiveId, mode: "canvas" }, () => {
      setExpandedFolders((prev) =>
        prev[caseId] && prev[archiveId]
          ? prev
          : {
              ...prev,
              [caseId]: true,
              [archiveId]: true,
            }
      );
    });
  };

  const handleCommitCreateFolder = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!creatingFolder) return;
    const clean = newFolderName.trim();
    if (!clean) {
      setCreatingFolder(null);
      return;
    }
    const { rootFolderId, parentArchiveId } = creatingFolder;
    setNewFolderName("");
    setCreatingFolder(null);
    queueWorkspaceNavigation(`Creating ${clean}…`, () => {
      if (
        rootFolderId &&
        rootFolderId !== useInvestigationStore.getState().activeCaseId
      ) {
        selectCase(rootFolderId);
      }
      const createdId = createVaultFolder(clean, parentArchiveId);
      setExpandedFolders((prev) => ({ ...prev, [createdId]: true }));
      setWorkspaceMode("canvas");
      toast.success(`Created folder "${clean}"`);
    });
  };

  const handleCommitRename = () => {
    if (!renaming) return;
    const clean = renaming.draft.trim();
    if (clean) {
      if (renaming.kind === "root") {
        renameVaultFolder(renaming.id, clean);
      } else if (renaming.kind === "archive") {
        if (renaming.caseId && renaming.caseId !== activeCaseId) {
          selectCase(renaming.caseId);
        }
        updateArchiveNode(renaming.id, { title: clean });
      } else if (renaming.kind === "note") {
        if (renaming.caseId && renaming.caseId !== activeCaseId) {
          selectCase(renaming.caseId);
        }
        updateFieldNote(renaming.id, { title: clean });
      } else if (renaming.kind === "image") {
        if (renaming.caseId && renaming.caseId !== activeCaseId) {
          selectCase(renaming.caseId);
        }
        updateImageNode(renaming.id, { title: clean });
      } else if (renaming.kind === "pdf") {
        if (renaming.caseId && renaming.caseId !== activeCaseId) {
          selectCase(renaming.caseId);
        }
        updatePdfNode(renaming.id, { title: clean });
      }
      toast.success(`Renamed to "${clean}"`);
    }
    setRenaming(null);
  };

  const startDragItem = useCallback(
    (e: React.DragEvent, payload: DragMovePayload) => {
      e.stopPropagation();
      activeDragRef.current = payload;
      try {
        e.dataTransfer.setData(DRAG_MIME, JSON.stringify(payload));
        e.dataTransfer.effectAllowed = "move";
      } catch {
        // ignore
      }
    },
    []
  );

  const readDragPayload = (e: React.DragEvent): DragMovePayload | null => {
    try {
      const raw = e.dataTransfer.getData(DRAG_MIME);
      if (raw) return JSON.parse(raw) as DragMovePayload;
    } catch {
      // fall through
    }
    return activeDragRef.current;
  };

  const handleDropOnFolder = (
    e: React.DragEvent,
    targetCaseId: string,
    targetArchiveId: string | null,
    targetName: string
  ) => {
    e.preventDefault();
    e.stopPropagation();
    setDropTargetKey(null);
    const payload = readDragPayload(e);
    activeDragRef.current = null;
    if (!payload) return;

    const moved = moveItemToFolder(
      payload.kind,
      payload.itemId,
      payload.sourceCaseId,
      targetCaseId,
      targetArchiveId
    );
    if (moved) {
      setExpandedFolders((prev) => ({
        ...prev,
        [targetCaseId]: true,
        ...(targetArchiveId ? { [targetArchiveId]: true } : {}),
      }));
      toast.success(`Moved "${payload.title}" to "${targetName}"`);
    }
  };

  const normalizedFilter = useDeferredValue(filterText).trim().toLowerCase();
  const folderIndexes = useMemo(
    () =>
      new Map(
        cases.map((folder) => [folder.id, indexFolder(folder, sessions[folder.id])])
      ),
    [cases, sessions]
  );

  // Compute vault totals for the quiet footer
  const vaultStats = useMemo(() => {
    let notesCount = 0;
    let sourcesCount = 0;
    let subfoldersCount = 0;
    for (const c of cases) {
      const sess = sessions[c.id];
      if (sess) {
        notesCount += sess.notes.length;
        sourcesCount += sess.sources.length;
        subfoldersCount += (sess.archives || []).length;
      } else {
        notesCount += c.starterNotes.length;
        sourcesCount += c.starterSources.length;
      }
    }
    return {
      folders: cases.length + subfoldersCount,
      notes: notesCount,
      sources: sourcesCount,
    };
  }, [cases, sessions]);

  const renderScopeFiles = (
    rootDef: CaseDefinition,
    sess: CaseSessionState | undefined,
    scopeArchiveId: string | null,
    depth: number
  ) => {
    const archives = sess?.archives || [];
    const isRootActive = rootDef.id === activeCaseId;
    const scope = folderIndexes.get(rootDef.id)?.get(scopeArchiveId);
    const childArchives = scope?.archives ?? [];
    const matches = ({ title }: { title: string }) =>
      title.toLowerCase().includes(normalizedFilter);
    const scopedNotes = scope?.notes.filter(matches) ?? [];
    const scopedSources =
      scope?.sources.filter(
        (source) =>
          matches(source) ||
          source.domain.toLowerCase().includes(normalizedFilter)
      ) ?? [];
    const scopedGraphs = scope?.graphs.filter(matches) ?? [];
    const scopedGoals = scope?.goals.filter(matches) ?? [];
    const scopedFlashcards =
      scope?.flashcards.filter(
        (deck) =>
          matches(deck) || deck.category.toLowerCase().includes(normalizedFilter)
      ) ?? [];
    const scopedImages = scope?.images.filter(matches) ?? [];
    const scopedPdfs = scope?.pdfs.filter(matches) ?? [];
    const scopedSymlinks = (scope?.symlinks ?? []).map((sym) => {
      const liveTitle = sym.alias || resolveSymlinkTarget(sym, sessions)?.title || "Missing Target";
      return { sym, title: liveTitle };
    }).filter(({ title }) => title.toLowerCase().includes(normalizedFilter));

    const rows = new Map<string, () => React.ReactNode>([
      ...scopedNotes.map((note) => [
        note.id,
        () => (
          <ExplorerFileRow
            key={note.id}
            selected={
              isRootActive &&
              selectedItem?.type === "note" &&
              selectedItem.id === note.id
            }
            icon={<FileText className="h-3.5 w-3.5 text-emerald-600/80" />}
            title={note.title}
            isRenaming={renaming?.kind === "note" && renaming.id === note.id}
            renameDraft={renaming?.draft}
            onRenameChange={(draft) =>
              setRenaming((prev) => (prev ? { ...prev, draft } : null))
            }
            onRenameCommit={handleCommitRename}
            onRenameCancel={() => setRenaming(null)}
            onDragStart={(e) =>
              startDragItem(e, {
                kind: "note",
                itemId: note.id,
                sourceCaseId: rootDef.id,
                title: note.title,
              })
            }
            onClick={() =>
              navigateWorkspace(
                { caseId: rootDef.id, archiveId: scopeArchiveId, mode: "canvas" },
                () => {
                  setSelectedCanvasIds([note.id]);
                  openInspector("note", note.id);
                }
              )
            }
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setMenuTarget({
                kind: "file",
                x: e.clientX,
                y: e.clientY,
                fileKind: "note",
                itemId: note.id,
                title: note.title,
                rootDef,
                scopeArchiveId,
              });
            }}
          />
        ),
      ] as const),

      ...scopedSources.map((src) => [
        src.id,
        () => (
          <ExplorerFileRow
            key={src.id}
            selected={
              isRootActive &&
              selectedItem?.type === "source" &&
              selectedItem.id === src.id
            }
            icon={<Globe className="h-3.5 w-3.5 text-sky-600/80" />}
            title={src.title}
            badge={
              src.stackEntries?.length ? `${src.stackEntries.length}` : undefined
            }
            onDragStart={(e) =>
              startDragItem(e, {
                kind: "source",
                itemId: src.id,
                sourceCaseId: rootDef.id,
                title: src.title,
              })
            }
            onClick={() =>
              navigateWorkspace(
                { caseId: rootDef.id, archiveId: scopeArchiveId, mode: "canvas" },
                () => {
                  setSelectedCanvasIds([src.id]);
                  openInspector("source", src.id);
                }
              )
            }
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setMenuTarget({
                kind: "file",
                x: e.clientX,
                y: e.clientY,
                fileKind: "source",
                itemId: src.id,
                title: src.title,
                rootDef,
                scopeArchiveId,
              });
            }}
          />
        ),
      ] as const),

      ...scopedGraphs.map((graph) => [
        graph.id,
        () => (
          <ExplorerFileRow
            key={graph.id}
            selected={false}
            icon={<ChartColumn className="h-3.5 w-3.5 text-indigo-600" />}
            title={graph.title}
            onDragStart={(e) => startDragItem(e, { kind: "graph", itemId: graph.id, sourceCaseId: rootDef.id, title: graph.title })}
            onClick={() => navigateWorkspace({ caseId: rootDef.id, archiveId: scopeArchiveId, mode: "canvas" }, () => {
              setSelectedCanvasIds([graph.id]);
              useInvestigationStore.getState().setSelectedItem({ type: "graph", id: graph.id });
              useInvestigationStore.getState().setRightPanelOpen(true);
              window.dispatchEvent(new CustomEvent("superlearn:focus-node", { detail: { nodeId: graph.id } }));
            })}
            onContextMenu={(e) => {
              e.preventDefault(); e.stopPropagation();
              setMenuTarget({ kind: "file", x: e.clientX, y: e.clientY, fileKind: "graph", itemId: graph.id, title: graph.title, rootDef, scopeArchiveId });
            }}
          />
        ),
      ] as const),
      ...scopedGoals.map((g) => [
        g.id,
        () => (
          <ExplorerFileRow
            key={g.id}
            selected={false}
            icon={<Target className="h-3.5 w-3.5 text-amber-600/80" />}
            title={g.title}
            badge={`${g.items.filter((i) => i.completed).length}/${g.items.length}`}
            onDragStart={(e) =>
              startDragItem(e, {
                kind: "goal",
                itemId: g.id,
                sourceCaseId: rootDef.id,
                title: g.title,
              })
            }
            onClick={() =>
              navigateWorkspace(
                { caseId: rootDef.id, archiveId: scopeArchiveId, mode: "canvas" },
                () => {
                  setSelectedCanvasIds([g.id]);
                }
              )
            }
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setMenuTarget({
                kind: "file",
                x: e.clientX,
                y: e.clientY,
                fileKind: "goal",
                itemId: g.id,
                title: g.title,
                rootDef,
                scopeArchiveId,
              });
            }}
          />
        ),
      ] as const),

      ...scopedFlashcards.map((fc) => [
        fc.id,
        () => (
          <ExplorerFileRow
            key={fc.id}
            selected={false}
            icon={<Layers className="h-3.5 w-3.5 text-violet-600/80" />}
            title={fc.title}
            badge={`${fc.cards.length}`}
            onDragStart={(e) =>
              startDragItem(e, {
                kind: "flashcard",
                itemId: fc.id,
                sourceCaseId: rootDef.id,
                title: fc.title,
              })
            }
            onClick={() =>
              navigateWorkspace(
                { caseId: rootDef.id, archiveId: scopeArchiveId, mode: "canvas" },
                () => {
                  setSelectedCanvasIds([fc.id]);
                }
              )
            }
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setMenuTarget({
                kind: "file",
                x: e.clientX,
                y: e.clientY,
                fileKind: "flashcard",
                itemId: fc.id,
                title: fc.title,
                rootDef,
                scopeArchiveId,
              });
            }}
          />
        ),
      ] as const),

      ...scopedImages.map((img) => [
        img.id,
        () => (
          <ExplorerFileRow
            key={img.id}
            selected={
              isRootActive &&
              selectedItem?.type === "image" &&
              selectedItem.id === img.id
            }
            icon={<ImageIcon className="h-3.5 w-3.5 text-zinc-500" />}
            title={img.title}
            isRenaming={renaming?.kind === "image" && renaming.id === img.id}
            renameDraft={renaming?.draft}
            onRenameChange={(draft) =>
              setRenaming((prev) => (prev ? { ...prev, draft } : null))
            }
            onRenameCommit={handleCommitRename}
            onRenameCancel={() => setRenaming(null)}
            onDragStart={(e) =>
              startDragItem(e, {
                kind: "image",
                itemId: img.id,
                sourceCaseId: rootDef.id,
                title: img.title,
              })
            }
            onClick={() =>
              navigateWorkspace(
                { caseId: rootDef.id, archiveId: scopeArchiveId, mode: "canvas" },
                () => {
                  setSelectedCanvasIds([img.id]);
                  openInspector("image", img.id);
                }
              )
            }
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setMenuTarget({
                kind: "file",
                x: e.clientX,
                y: e.clientY,
                fileKind: "image",
                itemId: img.id,
                title: img.title,
                rootDef,
                scopeArchiveId,
              });
            }}
          />
        ),
      ] as const),

      ...scopedPdfs.map((pdf) => [
        pdf.id,
        () => (
          <ExplorerFileRow
            key={pdf.id}
            selected={
              isRootActive &&
              selectedItem?.type === "pdf" &&
              selectedItem.id === pdf.id
            }
            icon={<FileText className="h-3.5 w-3.5 text-rose-600/85" />}
            title={pdf.title}
            badge={pdf.pageCount ? `${pdf.pageCount}p` : "PDF"}
            isRenaming={renaming?.kind === "pdf" && renaming.id === pdf.id}
            renameDraft={renaming?.draft}
            onRenameChange={(draft) =>
              setRenaming((prev) => (prev ? { ...prev, draft } : null))
            }
            onRenameCommit={handleCommitRename}
            onRenameCancel={() => setRenaming(null)}
            onDragStart={(e) =>
              startDragItem(e, {
                kind: "pdf",
                itemId: pdf.id,
                sourceCaseId: rootDef.id,
                title: pdf.title,
              })
            }
            onClick={() =>
              navigateWorkspace(
                { caseId: rootDef.id, archiveId: scopeArchiveId, mode: "canvas" },
                () => {
                  setSelectedCanvasIds([pdf.id]);
                  openInspector("pdf", pdf.id);
                }
              )
            }
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setMenuTarget({
                kind: "file",
                x: e.clientX,
                y: e.clientY,
                fileKind: "pdf",
                itemId: pdf.id,
                title: pdf.title,
                rootDef,
                scopeArchiveId,
              });
            }}
          />
        ),
      ] as const),

      ...scopedSymlinks.map(({ sym, title: symTitle }) => [
        sym.id,
        () => (
          <ExplorerFileRow
            key={sym.id}
            selected={false}
            icon={<Link2 className="h-3.5 w-3.5 text-indigo-600/85" />}
            title={symTitle}
            badge={sym.bookmark ? "Bookmark" : "↗"}
            onDragStart={(e) =>
              startDragItem(e, {
                kind: "symlink",
                itemId: sym.id,
                sourceCaseId: rootDef.id,
                title: symTitle,
              })
            }
            onClick={() => {
              const target = resolveSymlinkTarget(sym, sessions);
              if (!target) return void toast.info("Original node not found");
              const targetSess = sessions[target.caseId];
              const ownerArchId = target.kind === "group"
                ? targetSess.groups.find((group) => group.id === target.id)?.archiveId ?? null
                : getCardOwnerArchiveId(sym.targetId, targetSess.archives || []);
              navigateWorkspace(
                { caseId: target.caseId, archiveId: ownerArchId, mode: "canvas" },
                () => {
                  setSelectedCanvasIds([sym.targetId]);
                  if (sym.targetKind === "note") openInspector("note", sym.targetId);
                  else if (sym.targetKind === "source") openInspector("source", sym.targetId);
                  else if (sym.targetKind === "image") openInspector("image", sym.targetId);
                  else if (sym.targetKind === "pdf") openInspector("pdf", sym.targetId);
                  else if (sym.targetKind === "archive") openInspector("archive", sym.targetId);
                }
              );
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setMenuTarget({
                kind: "file",
                x: e.clientX,
                y: e.clientY,
                fileKind: "symlink",
                itemId: sym.id,
                title: symTitle,
                rootDef,
                scopeArchiveId,
              });
            }}
          />
        ),
      ] as const),
    ]);

    const files: ExplorerFile[] = [];
    for (const cluster of scope?.clusters ?? []) {
      const start = files.length;
      for (const id of cluster.ids) {
        const render = rows.get(id);
        if (render) files.push({ id, cluster, render });
      }
      if (files.length > start) {
        files.splice(start, 0, { id: `heading-${cluster.id}`, cluster });
      }
    }
    const windowed = rows.size > FILE_PAGE_SIZE * 2;
    const pages = windowed
      ? Array.from(
          { length: Math.ceil(files.length / FILE_PAGE_SIZE) },
          (_, index) =>
            files.slice(index * FILE_PAGE_SIZE, (index + 1) * FILE_PAGE_SIZE)
        )
      : [files];

    return (
      <>
        {/* Nested sub-folders / Archives */}
        {childArchives.map((arch: ArchiveNodeModel) => {
          const isOpen =
            normalizedFilter.length > 0 || Boolean(expandedFolders[arch.id]);
          const isCurrentCanvas =
            isRootActive && activeArchiveId === arch.id;
          const totalItems = countArchiveTotalItems(arch.id, archives);
          const isRenamingThis =
            renaming?.kind === "archive" && renaming.id === arch.id;
          const archDropKey = `arch:${rootDef.id}:${arch.id}`;
          const isDropOver = dropTargetKey === archDropKey;

          return (
            <div
              key={arch.id}
              data-testid={`sidebar-archive-branch-${arch.id}`}
            >
              <div
                data-testid={`sidebar-archive-folder-${arch.id}`}
                draggable={!isRenamingThis}
                onDragStart={(e) =>
                  startDragItem(e, {
                    kind: "archive",
                    itemId: arch.id,
                    sourceCaseId: rootDef.id,
                    title: arch.title,
                  })
                }
                onDragOver={(e) => {
                  if (activeDragRef.current) {
                    e.preventDefault();
                    e.stopPropagation();
                    e.dataTransfer.dropEffect = "move";
                    if (dropTargetKey !== archDropKey) setDropTargetKey(archDropKey);
                  }
                }}
                onDragLeave={() => {
                  if (dropTargetKey === archDropKey) setDropTargetKey(null);
                }}
                onDrop={(e) =>
                  handleDropOnFolder(e, rootDef.id, arch.id, arch.title)
                }
                style={{ paddingLeft: `${Math.max(0, depth - 1) * 12 + 4}px` }}
                onClick={() => handleOpenSubfolder(rootDef.id, arch.id)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setMenuTarget({
                    kind: "archive",
                    x: e.clientX,
                    y: e.clientY,
                    rootDef,
                    archive: arch,
                  });
                }}
                className={cn(
                  "group flex cursor-pointer items-center gap-1 rounded-md py-1 pr-1.5 text-[12px] transition-colors select-none",
                  isDropOver
                    ? "bg-zinc-200/80 ring-1 ring-zinc-900"
                    : isCurrentCanvas
                    ? "bg-[#f3ead8] font-medium text-[#5e4726]"
                    : "text-zinc-700 hover:bg-zinc-100/90 hover:text-zinc-950"
                )}
              >
                <button
                  type="button"
                  aria-label={`Toggle subfolder ${arch.title}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleExpand(arch.id);
                  }}
                  className="flex h-4 w-4 shrink-0 items-center justify-center rounded text-zinc-400 hover:bg-black/5 hover:text-zinc-700"
                >
                  {isOpen ? (
                    <ChevronDown className="h-3 w-3" />
                  ) : (
                    <ChevronRight className="h-3 w-3" />
                  )}
                </button>

                <Archive
                  className={cn(
                    "h-3.5 w-3.5 shrink-0",
                    isCurrentCanvas ? "text-[#8a6a38]" : "text-amber-700/75"
                  )}
                />

                {isRenamingThis ? (
                  <input
                    autoFocus
                    value={renaming.draft}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) =>
                      setRenaming({ ...renaming, draft: e.target.value })
                    }
                    onBlur={handleCommitRename}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") handleCommitRename();
                      if (e.key === "Escape") setRenaming(null);
                    }}
                    className="min-w-0 flex-1 rounded border border-zinc-300 bg-white px-1 py-0 text-xs text-zinc-900 focus:outline-none"
                  />
                ) : (
                  <span className="min-w-0 flex-1 truncate">{arch.title}</span>
                )}

                <span className="shrink-0 font-mono text-[9.5px] text-zinc-400 group-hover:hidden">
                  {totalItems}
                </span>

                <div className="hidden shrink-0 items-center gap-0.5 group-hover:flex">
                  <button
                    type="button"
                    aria-label={`Edit metadata for ${arch.title}`}
                    title="Summary, outputs & folder metadata"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (rootDef.id !== activeCaseId) {
                        selectCase(rootDef.id);
                      }
                      openInspector("archive", arch.id);
                    }}
                    className="rounded p-0.5 text-zinc-400 hover:bg-black/10 hover:text-zinc-900"
                  >
                    <SlidersHorizontal className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Jump into folder ${arch.title}`}
                    title="Open folder canvas"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleOpenSubfolder(rootDef.id, arch.id);
                    }}
                    className="rounded p-0.5 text-zinc-500 hover:bg-zinc-900 hover:text-white"
                  >
                    <FolderOpen className="h-3 w-3" />
                  </button>
                </div>
              </div>

              {isOpen && (
                <div>{renderScopeFiles(rootDef, sess, arch.id, depth + 1)}</div>
              )}
            </div>
          );
        })}

        {files.length > 0 && (
          <div style={{ paddingLeft: `${Math.max(0, depth - 1) * 12}px` }}>
            {pages.map((page) => (
              <ExplorerFilePage
                key={page[0].id}
                rows={page}
                viewport={fileViewport}
                windowed={windowed}
              />
            ))}
          </div>
        )}
      </>
    );
  };

  const runMenuAction = (fn: () => void) => {
    setMenuTarget(null);
    fn();
  };

  return (
    <aside
      data-testid="vault-file-explorer"
      className="flex h-full flex-col border-r border-border bg-[#fbfbfc]"
    >
      {/* Clean Vault Explorer Header (Vault-scoped actions only; per-folder metadata lives on each folder row!) */}
      <div className="flex h-10 shrink-0 items-center justify-between gap-1 border-b border-border/80 px-2.5">
        <button
          type="button"
          onClick={() => setVaultManagerOpen(true, "home")}
          title={
            activeVault
              ? `${activeVault.name} (${activeVault.path}) — click to manage vaults`
              : "Switch or create local vault"
          }
          className="flex min-w-0 items-center gap-1.5 rounded px-1 py-0.5 text-left transition-colors hover:bg-zinc-200/70"
        >
          <HardDrive className="h-3 w-3 shrink-0 text-zinc-400" />
          <span className="truncate text-[11px] font-semibold tracking-wide text-zinc-600 uppercase">
            {activeVault?.name || "Vault"}
          </span>
        </button>
        <div className="flex shrink-0 items-center gap-0.5">
          <button
            type="button"
            aria-label="New note in folder"
            title="New note in active folder (N)"
            onClick={() => {
              const n = createFieldNote();
              setRightPanelOpen(true);
              toast.success(`Created "${n.title}"`);
            }}
            className="rounded p-1.5 text-zinc-500 transition-colors hover:bg-zinc-200/70 hover:text-zinc-900"
          >
            <FilePlus2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            aria-label="New vault folder"
            title="New folder (canvas)"
            onClick={() => {
              setCreatingFolder({ parentArchiveId: null });
              setNewFolderName("");
            }}
            className="rounded p-1.5 text-zinc-500 transition-colors hover:bg-zinc-200/70 hover:text-zinc-900"
          >
            <FolderPlus className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Inline New Folder input bar */}
      {creatingFolder && (
        <form
          onSubmit={handleCommitCreateFolder}
          className="border-b border-border bg-white px-2.5 py-2"
        >
          <p className="mb-1 text-[10px] font-medium text-zinc-500">
            {creatingFolder.parentArchiveId
              ? "New subfolder canvas"
              : "New vault folder (canvas)"}
          </p>
          <div className="flex items-center gap-1">
            <input
              autoFocus
              aria-label="New folder name"
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") setCreatingFolder(null);
              }}
              placeholder="Folder name..."
              className="min-w-0 flex-1 rounded-md border border-zinc-300 bg-white px-2 py-1 text-xs text-zinc-900 focus:border-zinc-500 focus:outline-none"
            />
            <button
              type="submit"
              className="rounded-md bg-zinc-900 px-2 py-1 text-[11px] font-medium text-white hover:bg-zinc-800"
            >
              Add
            </button>
            <button
              type="button"
              onClick={() => setCreatingFolder(null)}
              className="rounded p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        </form>
      )}

      {/* Quick Vault Filter (fixed pl-8 so icon never overlaps placeholder text) */}
      <div className="shrink-0 px-2.5 py-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
          <input
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
            placeholder="Filter vault..."
            className="w-full rounded-md border border-zinc-200/90 bg-white py-1 pl-8 pr-6 text-[11.5px] text-zinc-800 placeholder:text-zinc-400 focus:border-zinc-400 focus:outline-none"
          />
          {filterText && (
            <button
              type="button"
              onClick={() => setFilterText("")}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-zinc-400 hover:text-zinc-700"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>
      </div>

      {/* Recursive Obsidian-style File Explorer Tree + Empty-Space Right-Click Menu */}
      <ScrollArea
        className="flex-1 px-1.5 pb-2"
        viewportRef={fileViewport}
        onContextMenu={(e) => {
          e.preventDefault();
          setMenuTarget({ kind: "empty", x: e.clientX, y: e.clientY });
        }}
      >
        <div
          className="min-h-full space-y-0.5 pb-12"
          onContextMenu={(e) => {
            e.preventDefault();
            setMenuTarget({ kind: "empty", x: e.clientX, y: e.clientY });
          }}
        >
          {cases.map((folderDef) => {
            const sess = sessions[folderDef.id];
            const isActiveRoot =
              folderDef.id === activeCaseId && activeArchiveId === null;
            const isExpanded =
              normalizedFilter.length > 0 ||
              Boolean(expandedFolders[folderDef.id]);
            const subgoals = sess ? sess.subgoals : folderDef.subgoals;
            const answeredCount = subgoals.filter(
              (sg) => sg.answer && sg.answer.trim().length > 0
            ).length;
            const isRenamingThis =
              renaming?.kind === "root" && renaming.id === folderDef.id;
            const rootDropKey = `root:${folderDef.id}`;
            const isDropOver = dropTargetKey === rootDropKey;

            return (
              <div
                key={folderDef.id}
                data-testid={`vault-folder-${folderDef.id}`}
              >
                <div
                  data-testid={`sidebar-root-folder-${folderDef.id}`}
                  onDragOver={(e) => {
                    if (activeDragRef.current) {
                      e.preventDefault();
                      e.stopPropagation();
                      e.dataTransfer.dropEffect = "move";
                      if (dropTargetKey !== rootDropKey) {
                        setDropTargetKey(rootDropKey);
                      }
                    }
                  }}
                  onDragLeave={() => {
                    if (dropTargetKey === rootDropKey) setDropTargetKey(null);
                  }}
                  onDrop={(e) =>
                    handleDropOnFolder(e, folderDef.id, null, folderDef.title)
                  }
                  onClick={() => handleOpenRootFolder(folderDef.id)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setMenuTarget({
                      kind: "rootFolder",
                      x: e.clientX,
                      y: e.clientY,
                      folderDef,
                    });
                  }}
                  className={cn(
                    "group flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-1.5 text-[12.5px] transition-colors select-none",
                    isDropOver
                      ? "bg-zinc-200/80 ring-1 ring-zinc-900"
                      : isActiveRoot
                      ? "bg-[#f3ead8] font-medium text-[#5e4726]"
                      : folderDef.id === activeCaseId
                      ? "bg-zinc-100/80 font-medium text-zinc-800"
                      : "text-zinc-700 hover:bg-zinc-100/90 hover:text-zinc-950"
                  )}
                >
                  <button
                    type="button"
                    aria-label={`Toggle folder ${folderDef.title}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleExpand(folderDef.id);
                    }}
                    className="flex h-4 w-4 shrink-0 items-center justify-center rounded text-zinc-400 hover:bg-black/5 hover:text-zinc-700"
                  >
                    {isExpanded ? (
                      <ChevronDown className="h-3 w-3" />
                    ) : (
                      <ChevronRight className="h-3 w-3" />
                    )}
                  </button>

                  {isExpanded ? (
                    <FolderOpen className="h-3.5 w-3.5 shrink-0 text-zinc-600" />
                  ) : (
                    <Folder className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
                  )}

                  {isRenamingThis ? (
                    <input
                      autoFocus
                      value={renaming.draft}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) =>
                        setRenaming({ ...renaming, draft: e.target.value })
                      }
                      onBlur={handleCommitRename}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") handleCommitRename();
                        if (e.key === "Escape") setRenaming(null);
                      }}
                      className="min-w-0 flex-1 rounded border border-zinc-300 bg-white px-1 py-0 text-xs text-zinc-900 focus:outline-none"
                    />
                  ) : (
                    <span className="min-w-0 flex-1 truncate">
                      {folderDef.title}
                    </span>
                  )}

                  {subgoals.length > 0 && (
                    <span
                      title={`${answeredCount} answered · ${subgoals.length} subgoals`}
                      className="shrink-0 font-mono text-[9.5px] text-zinc-400 group-hover:hidden"
                    >
                      {subgoals.length}
                    </span>
                  )}

                  <div className="hidden shrink-0 items-center gap-0.5 group-hover:flex">
                    <button
                      type="button"
                      aria-label={`Edit metadata for ${folderDef.title}`}
                      title="Folder metadata & subgoals"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (folderDef.id !== activeCaseId) {
                          selectCase(folderDef.id);
                        }
                        openInspector("folder", folderDef.id);
                      }}
                      className="rounded p-0.5 text-zinc-400 hover:bg-black/10 hover:text-zinc-900"
                    >
                      <SlidersHorizontal className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      aria-label={`New subfolder in ${folderDef.title}`}
                      title="New subfolder canvas"
                      onClick={(e) => {
                        e.stopPropagation();
                        setCreatingFolder({
                          parentArchiveId: "__ROOT__",
                          rootFolderId: folderDef.id,
                        });
                        setNewFolderName("");
                      }}
                      className="rounded p-0.5 text-zinc-400 hover:bg-black/10 hover:text-zinc-900"
                    >
                      <FolderPlus className="h-3 w-3" />
                    </button>
                  </div>
                </div>

                {isExpanded && (
                  <div className="pl-3">
                    {renderScopeFiles(folderDef, sess, null, 1)}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </ScrollArea>

      {/* Quiet Obsidian-style Vault Footer */}
      <div className="flex shrink-0 items-center justify-between gap-1 border-t border-border/80 px-2.5 py-1.5 text-[10.5px] text-zinc-400">
        <span className="truncate font-mono">
          {vaultStats.folders} folders · {vaultStats.notes} notes ·{" "}
          {vaultStats.sources} web
        </span>
        <button
          type="button"
          title="Append Wikipedia / web page (/)"
          onClick={() => {
            navigateWorkspace({ mode: "canvas" }, () => setOmnibarOpen(true));
          }}
          className="inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] font-medium text-zinc-500 hover:bg-zinc-200/70 hover:text-zinc-900"
        >
          <Search className="h-2.5 w-2.5" />
          Clip
        </button>
      </div>

      {/* Zero-Flicker Custom Context Menu (Empty Space / Root Folder / Subfolder / File) */}
      <SidebarContextMenu target={menuTarget} onClose={() => setMenuTarget(null)}>
        {menuTarget?.kind === "empty" && (
          <>
            <SidebarMenuItem
              icon={<FolderPlus className="h-3.5 w-3.5 text-zinc-600" />}
              label="New folder (canvas)"
              onClick={() =>
                runMenuAction(() => {
                  setCreatingFolder({ parentArchiveId: null });
                  setNewFolderName("");
                })
              }
            />
            <SidebarMenuItem
              icon={<FilePlus2 className="h-3.5 w-3.5 text-emerald-600" />}
              label="New note in active folder"
              onClick={() =>
                runMenuAction(() => {
                  const n = createFieldNote();
                  setRightPanelOpen(true);
                  toast.success(`Created "${n.title}"`);
                })
              }
            />
            <SidebarMenuItem
              icon={<ImagePlus className="h-3.5 w-3.5 text-zinc-600" />}
              label="Add image to canvas…"
              onClick={() =>
                runMenuAction(() => {
                  navigateWorkspace({ mode: "canvas" }, () => {
                    window.dispatchEvent(new CustomEvent("superlearn:add-image"));
                  });
                })
              }
            />
            <SidebarMenuItem
              icon={<FileUp className="h-3.5 w-3.5 text-rose-600" />}
              label="Add PDF to canvas…"
              onClick={() =>
                runMenuAction(() => {
                  navigateWorkspace({ mode: "canvas" }, () => {
                    window.dispatchEvent(new CustomEvent("superlearn:add-pdf"));
                  });
                })
              }
            />
            <SidebarMenuSeparator />
            <SidebarMenuItem
              icon={<ChevronsUpDown className="h-3.5 w-3.5 text-zinc-500" />}
              label="Expand all folders"
              onClick={() => runMenuAction(expandAllFolders)}
            />
            <SidebarMenuItem
              icon={<ChevronsDownUp className="h-3.5 w-3.5 text-zinc-500" />}
              label="Collapse all folders"
              onClick={() => runMenuAction(collapseAllFolders)}
            />
            <SidebarMenuSeparator />
            {isTauriRuntime() && activeVault?.path && (
              <SidebarMenuItem
                icon={<HardDrive className="h-3.5 w-3.5 text-zinc-500" />}
                label="Reveal vault in Finder"
                onClick={() =>
                  runMenuAction(() => {
                    void revealInFinder(activeVault.path).catch(() =>
                      toast.error("Could not reveal vault in Finder")
                    );
                  })
                }
              />
            )}
            <SidebarMenuItem
              icon={<HardDrive className="h-3.5 w-3.5 text-zinc-500" />}
              label="Switch / Create Vault…"
              onClick={() =>
                runMenuAction(() => setVaultManagerOpen(true, "home"))
              }
            />
          </>
        )}

        {menuTarget?.kind === "rootFolder" && (
          <>
            <SidebarMenuItem
              icon={<FolderOpen className="h-3.5 w-3.5 text-zinc-500" />}
              label="Open folder canvas"
              onClick={() =>
                runMenuAction(() => handleOpenRootFolder(menuTarget.folderDef.id))
              }
            />
            <SidebarMenuItem
              icon={<SlidersHorizontal className="h-3.5 w-3.5 text-zinc-500" />}
              label="Folder metadata & subgoals"
              onClick={() =>
                runMenuAction(() => {
                  if (menuTarget.folderDef.id !== activeCaseId) {
                    selectCase(menuTarget.folderDef.id);
                  }
                  openInspector("folder", menuTarget.folderDef.id);
                })
              }
            />
            <SidebarMenuItem
              icon={<FilePlus2 className="h-3.5 w-3.5 text-emerald-600" />}
              label="New note in folder"
              onClick={() =>
                runMenuAction(() =>
                  navigateWorkspace(
                    {
                      caseId: menuTarget.folderDef.id,
                      archiveId: null,
                      mode: "canvas",
                    },
                    () => {
                      const note = createFieldNote();
                      setRightPanelOpen(true);
                      toast.success(`Created "${note.title}"`);
                    }
                  )
                )
              }
            />
            <SidebarMenuItem
              icon={<FolderPlus className="h-3.5 w-3.5 text-zinc-500" />}
              label="New subfolder canvas"
              onClick={() =>
                runMenuAction(() => {
                  setCreatingFolder({
                    parentArchiveId: "__ROOT__",
                    rootFolderId: menuTarget.folderDef.id,
                  });
                  setNewFolderName("");
                })
              }
            />
            <SidebarMenuItem
              icon={<Pencil className="h-3.5 w-3.5 text-zinc-500" />}
              label="Rename folder"
              onClick={() =>
                runMenuAction(() =>
                  setRenaming({
                    kind: "root",
                    id: menuTarget.folderDef.id,
                    draft: menuTarget.folderDef.title,
                  })
                )
              }
            />
            {cases.length > 1 && (
              <>
                <SidebarMenuSeparator />
                <SidebarMenuItem
                  danger
                  icon={<Trash2 className="h-3.5 w-3.5" />}
                  label="Delete folder"
                  onClick={() =>
                    runMenuAction(() => {
                      const folderDef = menuTarget.folderDef;
                      const state = useInvestigationStore.getState();
                      const impact = analyzeCanvasDeletionImpact(
                        folderDef.id,
                        null,
                        state.cases,
                        state.sessions
                      );
                      setDeleteWarning({
                        impact,
                        confirmLabel: "Delete folder",
                        onConfirm: () => {
                          setDeleteWarning(null);
                          const removeFolder = () => {
                            deleteVaultFolder(folderDef.id);
                            toast.info(`Deleted folder "${folderDef.title}"`);
                          };
                          if (folderDef.id === useInvestigationStore.getState().activeCaseId) {
                            queueWorkspaceNavigation("Opening vault…", removeFolder);
                          } else {
                            removeFolder();
                          }
                        },
                      });
                    })
                  }
                />
              </>
            )}
          </>
        )}

        {menuTarget?.kind === "archive" && (
          <>
            <SidebarMenuItem
              icon={<FolderOpen className="h-3.5 w-3.5 text-amber-700" />}
              label="Open folder canvas"
              onClick={() =>
                runMenuAction(() =>
                  handleOpenSubfolder(menuTarget.rootDef.id, menuTarget.archive.id)
                )
              }
            />
            <SidebarMenuItem
              icon={<SlidersHorizontal className="h-3.5 w-3.5 text-zinc-500" />}
              label="Summary, outputs & metadata"
              onClick={() =>
                runMenuAction(() => {
                  if (menuTarget.rootDef.id !== activeCaseId) {
                    selectCase(menuTarget.rootDef.id);
                  }
                  openInspector("archive", menuTarget.archive.id);
                })
              }
            />
            <SidebarMenuItem
              icon={<FolderPlus className="h-3.5 w-3.5 text-zinc-500" />}
              label="New subfolder inside"
              onClick={() =>
                runMenuAction(() => {
                  setCreatingFolder({
                    parentArchiveId: menuTarget.archive.id,
                    rootFolderId: menuTarget.rootDef.id,
                  });
                  setNewFolderName("");
                })
              }
            />
            <SidebarMenuItem
              icon={<FolderInput className="h-3.5 w-3.5 text-zinc-500" />}
              label="Move to…"
              onClick={() =>
                runMenuAction(() =>
                  setMoveDialog({
                    kind: "archive",
                    itemId: menuTarget.archive.id,
                    sourceCaseId: menuTarget.rootDef.id,
                    title: menuTarget.archive.title,
                    action: "move",
                  })
                )
              }
            />
            <SidebarMenuItem
              icon={<Link2 className="h-3.5 w-3.5 text-indigo-600" />}
              label="Create symlink in…"
              onClick={() =>
                runMenuAction(() =>
                  setMoveDialog({
                    kind: "archive",
                    itemId: menuTarget.archive.id,
                    sourceCaseId: menuTarget.rootDef.id,
                    title: menuTarget.archive.title,
                    action: "symlink",
                  })
                )
              }
            />
            <SidebarMenuItem
              icon={<Pencil className="h-3.5 w-3.5 text-zinc-500" />}
              label="Rename folder"
              onClick={() =>
                runMenuAction(() =>
                  setRenaming({
                    kind: "archive",
                    caseId: menuTarget.rootDef.id,
                    id: menuTarget.archive.id,
                    draft: menuTarget.archive.title,
                  })
                )
              }
            />
            <SidebarMenuSeparator />
            <SidebarMenuItem
              danger
              icon={<Ungroup className="h-3.5 w-3.5" />}
              label="Unarchive (restore items)"
              onClick={() =>
                runMenuAction(() => {
                  const targetRootId = menuTarget.rootDef.id;
                  const targetArchive = menuTarget.archive;
                  const state = useInvestigationStore.getState();
                  const impact = analyzeCanvasDeletionImpact(
                    targetRootId,
                    targetArchive.id,
                    state.cases,
                    state.sessions
                  );
                  const doUnarchive = () => {
                    if (targetRootId !== useInvestigationStore.getState().activeCaseId) {
                      selectCase(targetRootId);
                    }
                    unarchiveNode(targetArchive.id);
                    toast.info(`Unarchived "${targetArchive.title}"`);
                  };
                  if (impact.brokenIncomingAggregators.length > 0) {
                    setDeleteWarning({
                      impact,
                      confirmLabel: "Unarchive anyway",
                      onConfirm: () => {
                        setDeleteWarning(null);
                        doUnarchive();
                      },
                    });
                  } else {
                    doUnarchive();
                  }
                })
              }
            />
          </>
        )}

        {menuTarget?.kind === "file" && (
          <>
            {menuTarget.fileKind === "symlink" ? (
              <SidebarMenuItem
                icon={<ArrowUpRight className="h-3.5 w-3.5 text-indigo-600" />}
                label="Jump to original"
                onClick={() =>
                  runMenuAction(() => {
                    const srcSess = sessions[menuTarget.rootDef.id];
                    const sym = (srcSess?.symlinks || []).find(
                      (x) => x.id === menuTarget.itemId
                    );
                    if (!sym) return;
                    const target = resolveSymlinkTarget(sym, sessions);
                    if (!target) return void toast.info("Original node not found");
                    const targetSess = sessions[target.caseId];
                    const ownerArchId = target.kind === "group"
                      ? targetSess.groups.find((group) => group.id === target.id)?.archiveId ?? null
                      : getCardOwnerArchiveId(sym.targetId, targetSess.archives || []);
                    navigateWorkspace(
                      { caseId: target.caseId, archiveId: ownerArchId, mode: "canvas" },
                      () => {
                        setSelectedCanvasIds([sym.targetId]);
                        if (sym.targetKind === "note") openInspector("note", sym.targetId);
                        else if (sym.targetKind === "source") openInspector("source", sym.targetId);
                        else if (sym.targetKind === "image") openInspector("image", sym.targetId);
                        else if (sym.targetKind === "archive") openInspector("archive", sym.targetId);
                      }
                    );
                  })
                }
              />
            ) : (
              <SidebarMenuItem
                icon={<FolderOpen className="h-3.5 w-3.5 text-zinc-500" />}
                label="Open"
                onClick={() =>
                  runMenuAction(() =>
                    navigateWorkspace(
                      {
                        caseId: menuTarget.rootDef.id,
                        archiveId: menuTarget.scopeArchiveId,
                        mode: "canvas",
                      },
                      () => {
                        setSelectedCanvasIds([menuTarget.itemId]);
                        if (
                          menuTarget.fileKind === "note" ||
                          menuTarget.fileKind === "source" ||
                          menuTarget.fileKind === "image" ||
                          menuTarget.fileKind === "pdf"
                        ) {
                          openInspector(menuTarget.fileKind, menuTarget.itemId);
                        }
                      }
                    )
                  )
                }
              />
            )}
            <SidebarMenuItem
              icon={<FolderInput className="h-3.5 w-3.5 text-zinc-500" />}
              label="Move to…"
              onClick={() =>
                runMenuAction(() =>
                  setMoveDialog({
                    kind: menuTarget.fileKind,
                    itemId: menuTarget.itemId,
                    sourceCaseId: menuTarget.rootDef.id,
                    title: menuTarget.title,
                    action: "move",
                  })
                )
              }
            />
            {menuTarget.fileKind !== "symlink" && menuTarget.fileKind !== "graph" && (
              <SidebarMenuItem
                icon={<Link2 className="h-3.5 w-3.5 text-indigo-600" />}
                label="Create symlink in…"
                onClick={() =>
                  runMenuAction(() =>
                    setMoveDialog({
                      kind: menuTarget.fileKind,
                      itemId: menuTarget.itemId,
                      sourceCaseId: menuTarget.rootDef.id,
                      title: menuTarget.title,
                      action: "symlink",
                    })
                  )
                }
              />
            )}
            {menuTarget.fileKind === "source" && (
              <SidebarMenuItem
                icon={<Copy className="h-3.5 w-3.5 text-zinc-500" />}
                label="Clone source"
                onClick={() =>
                  runMenuAction(() => {
                    if (menuTarget.rootDef.id !== activeCaseId) {
                      selectCase(menuTarget.rootDef.id);
                    }
                    const cloned = cloneSource(menuTarget.itemId, {
                      targetArchiveId: menuTarget.scopeArchiveId,
                    });
                    if (cloned) toast.success(`Cloned "${cloned.title}"`);
                  })
                }
              />
            )}
            {(menuTarget.fileKind === "note" ||
              menuTarget.fileKind === "image" ||
              menuTarget.fileKind === "pdf") && (
              <SidebarMenuItem
                icon={<Pencil className="h-3.5 w-3.5 text-zinc-500" />}
                label="Rename"
                onClick={() =>
                  runMenuAction(() =>
                    setRenaming({
                      kind: menuTarget.fileKind as "note" | "image" | "pdf",
                      caseId: menuTarget.rootDef.id,
                      id: menuTarget.itemId,
                      draft: menuTarget.title,
                    })
                  )
                }
              />
            )}
            {menuTarget.fileKind === "note" && (
              <SidebarMenuItem
                icon={<Copy className="h-3.5 w-3.5 text-zinc-500" />}
                label="Duplicate"
                onClick={() =>
                  runMenuAction(() => {
                    if (menuTarget.rootDef.id !== activeCaseId) {
                      selectCase(menuTarget.rootDef.id);
                    }
                    const clone = duplicateFieldNote(menuTarget.itemId);
                    if (clone) toast.success(`Duplicated "${clone.title}"`);
                  })
                }
              />
            )}
            <SidebarMenuSeparator />
            <SidebarMenuItem
              danger
              icon={<Trash2 className="h-3.5 w-3.5" />}
              label={
                menuTarget.fileKind === "symlink"
                  ? "Remove symlink"
                  : "Delete"
              }
              onClick={() =>
                runMenuAction(() => {
                  if (menuTarget.rootDef.id !== activeCaseId) {
                    selectCase(menuTarget.rootDef.id);
                  }
                  if (menuTarget.fileKind === "note") {
                    deleteFieldNote(menuTarget.itemId);
                    toast.info("Deleted note");
                  } else if (menuTarget.fileKind === "source") {
                    removeSource(menuTarget.itemId);
                    toast.info("Deleted web note");
                  } else if (menuTarget.fileKind === "graph") {
                    useInvestigationStore.getState().deleteCanvasItems([menuTarget.itemId]);
                    toast.info("Deleted graph");
                  } else if (menuTarget.fileKind === "goal") {
                    deleteGoalNode(menuTarget.itemId);
                    toast.info("Deleted goal card");
                  } else if (menuTarget.fileKind === "flashcard") {
                    deleteFlashcardDeck(menuTarget.itemId);
                    toast.info("Deleted flashcard stack");
                  } else if (menuTarget.fileKind === "image") {
                    deleteImageNode(menuTarget.itemId);
                    toast.info("Deleted image");
                  } else if (menuTarget.fileKind === "pdf") {
                    deletePdfNode(menuTarget.itemId);
                    toast.info("Deleted PDF");
                  } else if (menuTarget.fileKind === "symlink") {
                    deleteSymlinkNode(menuTarget.itemId);
                    toast.info("Removed symlink (original preserved)");
                  }
                })
              }
            />
          </>
        )}
      </SidebarContextMenu>

      {/* Accessible Move-To / Symlink-In Folder Picker Dialog */}
      <Dialog open={Boolean(moveDialog)} onOpenChange={(o) => !o && setMoveDialog(null)}>
        <DialogContent className="max-w-sm" aria-describedby={undefined}>
          <DialogHeader>
            <DialogTitle className="text-sm">
              {moveDialog?.action === "symlink"
                ? `Create symlink to “${moveDialog?.title}” in…`
                : `Move “${moveDialog?.title}” to…`}
            </DialogTitle>
          </DialogHeader>
          {moveDialog && (
            <ScrollArea className="max-h-[300px] pr-1">
              <div className="space-y-1">
                {cases.map((c) => {
                  const sess = sessions[c.id];
                  const archives = sess?.archives || [];
                  return (
                    <div key={c.id} className="space-y-0.5">
                      <button
                        type="button"
                        onClick={() => {
                          if (moveDialog.action === "symlink" && moveDialog.kind !== "symlink") {
                            const created = createSymlinkNode(
                              moveDialog.kind as SymlinkTargetKind,
                              moveDialog.itemId,
                              {
                                targetCaseId: moveDialog.sourceCaseId,
                                destCaseId: c.id,
                                destArchiveId: null,
                              }
                            );
                            if (created) {
                              setExpandedFolders((prev) => ({ ...prev, [c.id]: true }));
                              toast.success(`Symlinked "${moveDialog.title}" into "${c.title}"`);
                            }
                          } else {
                            const ok = moveItemToFolder(
                              moveDialog.kind,
                              moveDialog.itemId,
                              moveDialog.sourceCaseId,
                              c.id,
                              null
                            );
                            if (ok) {
                              setExpandedFolders((prev) => ({ ...prev, [c.id]: true }));
                              toast.success(`Moved "${moveDialog.title}" to "${c.title}"`);
                            }
                          }
                          setMoveDialog(null);
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-zinc-800 hover:bg-zinc-100"
                      >
                        <Folder className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
                        <span className="truncate">{c.title}</span>
                      </button>
                      {archives
                        .filter((a) => !(moveDialog.kind === "archive" && a.id === moveDialog.itemId))
                        .map((a) => (
                          <button
                            key={a.id}
                            type="button"
                            onClick={() => {
                              if (moveDialog.action === "symlink" && moveDialog.kind !== "symlink") {
                                const created = createSymlinkNode(
                                  moveDialog.kind as SymlinkTargetKind,
                                  moveDialog.itemId,
                                  {
                                    targetCaseId: moveDialog.sourceCaseId,
                                    destCaseId: c.id,
                                    destArchiveId: a.id,
                                  }
                                );
                                if (created) {
                                  setExpandedFolders((prev) => ({
                                    ...prev,
                                    [c.id]: true,
                                    [a.id]: true,
                                  }));
                                  toast.success(`Symlinked "${moveDialog.title}" into "${a.title}"`);
                                }
                              } else {
                                const ok = moveItemToFolder(
                                  moveDialog.kind,
                                  moveDialog.itemId,
                                  moveDialog.sourceCaseId,
                                  c.id,
                                  a.id
                                );
                                if (ok) {
                                  setExpandedFolders((prev) => ({
                                    ...prev,
                                    [c.id]: true,
                                    [a.id]: true,
                                  }));
                                  toast.success(`Moved "${moveDialog.title}" to "${a.title}"`);
                                }
                              }
                              setMoveDialog(null);
                            }}
                            className="flex w-full items-center gap-2 rounded-lg py-1.5 pl-7 pr-2.5 text-left text-xs text-zinc-600 hover:bg-zinc-100 hover:text-zinc-950"
                          >
                            <Archive className="h-3.5 w-3.5 shrink-0 text-amber-700/80" />
                            <span className="truncate">{a.title}</span>
                          </button>
                        ))}
                    </div>
                  );
                })}
              </div>
            </ScrollArea>
          )}
        </DialogContent>
      </Dialog>

      <CanvasDeleteWarningDialog
        open={Boolean(deleteWarning)}
        impact={deleteWarning?.impact ?? null}
        confirmLabel={deleteWarning?.confirmLabel}
        onCancel={() => setDeleteWarning(null)}
        onConfirm={() => deleteWarning?.onConfirm()}
      />
    </aside>
  );
});
