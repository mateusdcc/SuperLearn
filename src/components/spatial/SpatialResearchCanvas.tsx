import { navigateWorkspace, readWorkspaceNavigation } from "@/lib/workspaceNavigation";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { shallow } from "zustand/shallow";
import {
  applyNodeChanges,
  Background,
  BackgroundVariant,
  Connection,
  ConnectionMode,
  Controls,
  Edge,
  getViewportForBounds,
  MarkerType,
  Node,
  NodeChange,
  Position,
  ReactFlow,
  ReactFlowProvider,
  SelectionMode,
  useReactFlow,
  useStore,
  type OnNodeDrag,
  type ReactFlowProps,
  type Viewport,
} from "@xyflow/react";
import {
  Archive,
  ArrowLeft,
  Check,
  ChevronRight,
  FileUp,
  FolderPlus,
  Hand,
  ImagePlus,
  Keyboard,
  Layers,
  Link2,
  Maximize2,
  MessageSquarePlus,
  MessageSquareQuote,
  MessageSquareText,
  MousePointer2,
  Orbit,
  Plus,
  Search,
  SlidersHorizontal,
  Sparkles,
  Target,
  Undo2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { useInvestigationStore } from "@/store/useInvestigationStore";
import { fetchUrlArticle } from "@/services/tauriBridge";
import {
  ArchiveNodeModel,
  CanvasImageModel,
  EvidenceEdgeKind,
  FlashcardDeckNodeModel,
  GoalNodeModel,
  HighlightColor,
  PdfNodeModel,
  ResearchSubgoal,
  SymlinkNodeModel,
  SymlinkTargetKind,
} from "@/types/investigation";
import {
  extractImageFilesFromDataTransfer,
  ingestImageBlobToVault,
} from "@/lib/imageAssets";
import {
  extractPdfFilesFromDataTransfer,
  ingestPdfFileToVault,
} from "@/lib/pdfAssets";
import {
  ArchiveNodeData,
  ArchiveSpatialNode,
  BrowserArticleNode,
  CanvasReaderDetail,
  BrowserNodeData,
  FlashcardNodeData,
  FlashcardStackNode,
  GoalChecklistNode,
  GoalNodeData,
  GroupNodeData,
  GroupSectionNode,
  ImageNodeData,
  ImageSpatialNode,
  NoteNodeData,
  NoteSpatialNode,
  PdfNodeData,
  PdfSpatialNode,
  SymlinkNodeData,
  SymlinkSpatialNode,
} from "./SpatialNodes";
import { SemanticEdge, SemanticEdgeData } from "./SemanticEdge";
import {
  CanvasContextMenu,
  CanvasContextMenuActions,
  ContextMenuTarget,
} from "./CanvasContextMenu";
import { ResearchOmnibar } from "./ResearchOmnibar";
import { AiOrganizeDialog } from "./AiOrganizeDialog";
import { computeShortestHandles } from "@/lib/shortestHandles";
import {
  countArchiveTotalItems,
  getArchiveBreadcrumbPath,
  getCardOwnerArchiveId,
  getVisibleCardIdSet,
  resolveArchiveOutputs,
} from "@/lib/archiveUtils";
import { Button } from "@/components/ui/button";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
  Popover,
  PopoverAnchor,
  PopoverContent,
  PopoverTrigger,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/primitives";
import { cn } from "@/lib/utils";

const nodeTypes = {
  sectionGroup: GroupSectionNode,
  browserCard: BrowserArticleNode,
  noteCard: NoteSpatialNode,
  goalCard: GoalChecklistNode,
  flashcardCard: FlashcardStackNode,
  imageCard: ImageSpatialNode,
  pdfCard: PdfSpatialNode,
  symlinkCard: SymlinkSpatialNode,
  archiveCard: ArchiveSpatialNode,
};

const edgeTypes = {
  semantic: SemanticEdge,
};

const PRO_OPTIONS = { hideAttribution: true };
const LARGE_CANVAS_SIZE = 100;
const READER_DETAIL_ZOOM = 0.55;
const FIT_BOARD_OPTIONS = { padding: 0.14, includeHiddenNodes: true };
const SELECT_MODE_PAN_BUTTONS = [1];
const MULTI_SELECTION_KEYS = ["Shift", "Meta", "Control"];
const EMPTY_ARCHIVES: ArchiveNodeModel[] = [];
const EMPTY_GOALS: GoalNodeModel[] = [];
const EMPTY_FLASHCARDS: FlashcardDeckNodeModel[] = [];
const EMPTY_IMAGES: CanvasImageModel[] = [];
const EMPTY_PDFS: PdfNodeModel[] = [];
const EMPTY_SYMLINKS: SymlinkNodeModel[] = [];
const EMPTY_SUBGOALS: ResearchSubgoal[] = [];

const EDGE_COLORS: Record<EvidenceEdgeKind, string> = {
  PROVES: "#18181b",
  SUPPORTS: "#16a34a",
  CONTRADICTS: "#dc2626",
  DERIVES: "#6366f1",
  CITES: "#2563eb",
};

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  if (target.isContentEditable) return true;
  if (target.closest(".ProseMirror")) return true;
  return false;
}

function SpatialCanvasInner({ active }: { active: boolean }) {
  const rf = useReactFlow();
  const canvasRootRef = useRef<HTMLDivElement>(null);
  const scopeViewports = useRef(new Map<string, Viewport>());
  const activeViewportScope = useRef<string | null>(null);
  const [viewportReady, setViewportReady] = useState(false);
  const marqueeDraggingRef = useRef(false);
  const pendingSelection = useRef<string[] | null>(null);
  const groups = useInvestigationStore((s) => s.getActiveSession().groups);
  const sources = useInvestigationStore((s) => s.getActiveSession().sources);
  const notes = useInvestigationStore((s) => s.getActiveSession().notes);
  const goals = useInvestigationStore(
    (s) => s.getActiveSession().goals ?? EMPTY_GOALS
  );
  const flashcards = useInvestigationStore(
    (s) => s.getActiveSession().flashcards ?? EMPTY_FLASHCARDS
  );
  const images = useInvestigationStore(
    (s) => s.getActiveSession().images ?? EMPTY_IMAGES
  );
  const pdfs = useInvestigationStore(
    (s) => s.getActiveSession().pdfs ?? EMPTY_PDFS
  );
  const symlinks = useInvestigationStore(
    (s) => s.getActiveSession().symlinks ?? EMPTY_SYMLINKS
  );
  const archives = useInvestigationStore(
    (s) => s.getActiveSession().archives ?? EMPTY_ARCHIVES
  );
  const activeVaultPath = useInvestigationStore(
    (s) => s.activeVault?.path ?? null
  );
  const createImageNode = useInvestigationStore((s) => s.createImageNode);
  const updateImageNode = useInvestigationStore((s) => s.updateImageNode);
  const deleteImageNode = useInvestigationStore((s) => s.deleteImageNode);
  const createPdfNode = useInvestigationStore((s) => s.createPdfNode);
  const updatePdfNode = useInvestigationStore((s) => s.updatePdfNode);
  const deletePdfNode = useInvestigationStore((s) => s.deletePdfNode);
  const addPdfHighlight = useInvestigationStore((s) => s.addPdfHighlight);
  const removePdfHighlight = useInvestigationStore((s) => s.removePdfHighlight);
  const extractPdfQuoteToNote = useInvestigationStore(
    (s) => s.extractPdfQuoteToNote
  );
  const spawnImageFromPdf = useInvestigationStore((s) => s.spawnImageFromPdf);
  const pdfInputRef = useRef<HTMLInputElement>(null);
  const pendingPdfPosRef = useRef<{ x: number; y: number } | null>(null);
  const cloneSource = useInvestigationStore((s) => s.cloneSource);
  const createSymlinkNode = useInvestigationStore((s) => s.createSymlinkNode);
  const deleteSymlinkNode = useInvestigationStore((s) => s.deleteSymlinkNode);
  const [symlinkPickerTarget, setSymlinkPickerTarget] = useState<{
    kind: SymlinkTargetKind;
    nodeId: string;
    title: string;
  } | null>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const pendingImagePosRef = useRef<{ x: number; y: number } | null>(null);
  const activeCaseId = useInvestigationStore((s) => s.activeCaseId);
  const activeArchiveId = useInvestigationStore((s) => s.activeArchiveId);
  const collapseSelectionIntoArchive = useInvestigationStore(
    (s) => s.collapseSelectionIntoArchive
  );
  const unarchiveNode = useInvestigationStore((s) => s.unarchiveNode);
  const updateArchiveNode = useInvestigationStore((s) => s.updateArchiveNode);
  const addArchiveOutput = useInvestigationStore((s) => s.addArchiveOutput);
  const updateArchiveOutput = useInvestigationStore(
    (s) => s.updateArchiveOutput
  );
  const deleteArchiveOutput = useInvestigationStore(
    (s) => s.deleteArchiveOutput
  );
  const pushNoteFromArchiveOutput = useInvestigationStore(
    (s) => s.pushNoteFromArchiveOutput
  );
  const storeEdges = useInvestigationStore((s) => s.getActiveSession().edges);
  const cardLayouts = useInvestigationStore(
    (s) => s.getActiveSession().cardLayouts
  );
  const rootSubgoals = useInvestigationStore(
    (s) => s.getActiveSession().subgoals ?? EMPTY_SUBGOALS
  );
  const archiveBreadcrumbs = useMemo(
    () => getArchiveBreadcrumbPath(activeArchiveId, archives),
    [activeArchiveId, archives]
  );
  const currentArchiveObj =
    archiveBreadcrumbs[archiveBreadcrumbs.length - 1] || null;
  const subgoals = currentArchiveObj
    ? currentArchiveObj.subgoals ?? EMPTY_SUBGOALS
    : rootSubgoals;
  const historyPastLen = useInvestigationStore((s) => s.historyPast.length);
  const historyFutureLen = useInvestigationStore((s) => s.historyFuture.length);
  const lastUndoLabel = useInvestigationStore(
    (s) => s.historyPast[s.historyPast.length - 1]?.label
  );

  const selectedCanvasIds = useInvestigationStore((s) => s.selectedCanvasIds);
  const setSelectedCanvasIds = useInvestigationStore(
    (s) => s.setSelectedCanvasIds
  );
  const canvasCursorMode = useInvestigationStore((s) => s.canvasCursorMode);
  const setCanvasCursorMode = useInvestigationStore(
    (s) => s.setCanvasCursorMode
  );
  const appSettings = useInvestigationStore((s) => s.appSettings);
  const setSettingsOpen = useInvestigationStore((s) => s.setSettingsOpen);
  const setAiOrganizeOpen = useInvestigationStore((s) => s.setAiOrganizeOpen);
  const setSelectedItem = useInvestigationStore((s) => s.setSelectedItem);
  const setOmnibarOpen = useInvestigationStore((s) => s.setOmnibarOpen);
  const subgoalsHudOpen = useInvestigationStore((s) => s.subgoalsHudOpen);
  const setSubgoalsHudOpen = useInvestigationStore((s) => s.setSubgoalsHudOpen);
  const shortcutsOpen = useInvestigationStore((s) => s.shortcutsOpen);
  const setShortcutsOpen = useInvestigationStore((s) => s.setShortcutsOpen);
  const connectFromCardId = useInvestigationStore((s) => s.connectFromCardId);
  const setConnectFromCardId = useInvestigationStore(
    (s) => s.setConnectFromCardId
  );
  const setRightPanelOpen = useInvestigationStore((s) => s.setRightPanelOpen);

  const undo = useInvestigationStore((s) => s.undo);
  const redo = useInvestigationStore((s) => s.redo);
  const toggleSubgoal = useInvestigationStore((s) => s.toggleSubgoal);
  const addFolderSubgoal = useInvestigationStore((s) => s.addFolderSubgoal);
  const updateFolderSubgoal = useInvestigationStore(
    (s) => s.updateFolderSubgoal
  );
  const spawnBrowserCardFromArticle = useInvestigationStore(
    (s) => s.spawnBrowserCardFromArticle
  );
  const extractQuoteToNote = useInvestigationStore((s) => s.extractQuoteToNote);
  const createFieldNote = useInvestigationStore((s) => s.createFieldNote);
  const spawnLinkedNoteFromCard = useInvestigationStore(
    (s) => s.spawnLinkedNoteFromCard
  );
  const updateFieldNote = useInvestigationStore((s) => s.updateFieldNote);
  const deleteFieldNote = useInvestigationStore((s) => s.deleteFieldNote);
  const duplicateFieldNote = useInvestigationStore((s) => s.duplicateFieldNote);
  const updateSourceNote = useInvestigationStore((s) => s.updateSourceNote);
  const toggleSourceNotePanel = useInvestigationStore(
    (s) => s.toggleSourceNotePanel
  );
  const promoteSourceNoteToCard = useInvestigationStore(
    (s) => s.promoteSourceNoteToCard
  );
  const addSourceHighlight = useInvestigationStore((s) => s.addSourceHighlight);
  const removeSourceHighlight = useInvestigationStore(
    (s) => s.removeSourceHighlight
  );
  const removeSource = useInvestigationStore((s) => s.removeSource);
  const cycleStackedWebNote = useInvestigationStore(
    (s) => s.cycleStackedWebNote
  );
  const removeStackedWebEntry = useInvestigationStore(
    (s) => s.removeStackedWebEntry
  );

  const createGoalNode = useInvestigationStore((s) => s.createGoalNode);
  const updateGoalNodeTitle = useInvestigationStore(
    (s) => s.updateGoalNodeTitle
  );
  const addGoalItem = useInvestigationStore((s) => s.addGoalItem);
  const updateGoalItem = useInvestigationStore((s) => s.updateGoalItem);
  const deleteGoalItem = useInvestigationStore((s) => s.deleteGoalItem);
  const deleteGoalNode = useInvestigationStore((s) => s.deleteGoalNode);
  const pushNoteFromGoalItem = useInvestigationStore(
    (s) => s.pushNoteFromGoalItem
  );

  const createFlashcardDeck = useInvestigationStore(
    (s) => s.createFlashcardDeck
  );
  const updateFlashcardDeck = useInvestigationStore(
    (s) => s.updateFlashcardDeck
  );
  const addFlashcardToDeck = useInvestigationStore((s) => s.addFlashcardToDeck);
  const updateFlashcardCard = useInvestigationStore(
    (s) => s.updateFlashcardCard
  );
  const deleteFlashcardCard = useInvestigationStore(
    (s) => s.deleteFlashcardCard
  );
  const deleteFlashcardDeck = useInvestigationStore(
    (s) => s.deleteFlashcardDeck
  );
  const cycleFlashcardDeck = useInvestigationStore((s) => s.cycleFlashcardDeck);

  const updateCardLayout = useInvestigationStore((s) => s.updateCardLayout);
  const cycleCardColor = useInvestigationStore((s) => s.cycleCardColor);
  const setCardColor = useInvestigationStore((s) => s.setCardColor);
  const createGroupFromSelection = useInvestigationStore(
    (s) => s.createGroupFromSelection
  );
  const updateGroup = useInvestigationStore((s) => s.updateGroup);
  const fitGroupToMembers = useInvestigationStore((s) => s.fitGroupToMembers);
  const deleteGroup = useInvestigationStore((s) => s.deleteGroup);
  const deleteCanvasItems = useInvestigationStore((s) => s.deleteCanvasItems);
  const moveCanvasItems = useInvestigationStore((s) => s.moveCanvasItems);
  const assignCardToGroup = useInvestigationStore((s) => s.assignCardToGroup);
  const autoArrangeCanvas = useInvestigationStore((s) => s.autoArrangeCanvas);
  const forceArrangeCanvas = useInvestigationStore((s) => s.forceArrangeCanvas);

  const addEvidenceEdge = useInvestigationStore((s) => s.addEvidenceEdge);
  const updateEvidenceEdge = useInvestigationStore((s) => s.updateEvidenceEdge);
  const reverseEvidenceEdge = useInvestigationStore(
    (s) => s.reverseEvidenceEdge
  );
  const resetEdgeHandlesToAuto = useInvestigationStore(
    (s) => s.resetEdgeHandlesToAuto
  );
  const removeEvidenceEdge = useInvestigationStore((s) => s.removeEvidenceEdge);

  const [spawningForCardId, setSpawningForCardId] = useState<string | null>(
    null
  );
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [editingEdgeId, setEditingEdgeId] = useState<string | null>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuTarget | null>(
    null
  );
  const [expandedHudAnswerIds, setExpandedHudAnswerIds] = useState<
    Record<string, boolean>
  >({});
  const [hudNewSubgoal, setHudNewSubgoal] = useState("");
  const dragStartPosRef = useRef<Map<string, { x: number; y: number }>>(
    new Map()
  );

  const focusNodeInViewport = useCallback(
    (nodeId: string) => {
      const state = useInvestigationStore.getState();
      const { activeCaseId: caseId, activeArchiveId: archiveId } = state;
      requestAnimationFrame(() => {
        const current = useInvestigationStore.getState();
        if (current.activeCaseId !== caseId || current.activeArchiveId !== archiveId ||
            current.getActiveSession().workspaceMode !== "canvas") return;
        const node = rf.getNode(nodeId);
        if (!node) return;
        const absX =
          node.position.x +
          (node.parentId
            ? rf.getNode(node.parentId)?.position.x || 0
            : 0);
        const absY =
          node.position.y +
          (node.parentId
            ? rf.getNode(node.parentId)?.position.y || 0
            : 0);
        const w = (node.style?.width as number) || 380;
        const h = (node.style?.height as number) || 320;
        rf.setCenter(absX + w / 2, absY + h / 2, {
          zoom: Math.max(rf.getZoom(), 0.85),

        });
      });
    },
    [rf]
  );

  const handleJumpToSymlinkTarget = useCallback(
    (symlinkId: string) => {
      const state = useInvestigationStore.getState();
      const curSession = state.getActiveSession();
      const sym = (curSession.symlinks || []).find((x) => x.id === symlinkId);
      if (!sym) return;
      const targetSession = state.sessions[sym.targetCaseId];
      if (!targetSession) {
        toast.error("Original folder not found");
        return;
      }
      const ownerArchiveId = getCardOwnerArchiveId(
        sym.targetId,
        targetSession.archives || []
      );
      const scopeChanged =
        state.activeCaseId !== sym.targetCaseId ||
        state.activeArchiveId !== ownerArchiveId;

      if (scopeChanged) {
        navigateWorkspace({
          caseId: sym.targetCaseId,
          archiveId: ownerArchiveId,
          mode: "canvas",
        });
      }
      setSelectedCanvasIds([sym.targetId]);
      // Wait for React Flow to mount target node if scope changed
      const delay = scopeChanged ? 90 : 0;
      window.setTimeout(() => {
        focusNodeInViewport(sym.targetId);
      }, delay);
      toast.info("Jumped to original node");
    },
    [focusNodeInViewport, setSelectedCanvasIds]
  );

  const handleOpenSymlinkTarget = useCallback(
    (symlinkId: string) => {
      const state = useInvestigationStore.getState();
      const curSession = state.getActiveSession();
      const sym = (curSession.symlinks || []).find((x) => x.id === symlinkId);
      if (!sym) return;
      const targetSession = state.sessions[sym.targetCaseId];
      if (!targetSession) return;
      const ownerArchiveId = getCardOwnerArchiveId(
        sym.targetId,
        targetSession.archives || []
      );
      if (
        state.activeCaseId !== sym.targetCaseId ||
        state.activeArchiveId !== ownerArchiveId
      ) {
        navigateWorkspace({
          caseId: sym.targetCaseId,
          archiveId: ownerArchiveId,
          mode: "canvas",
        });
      }
      if (sym.targetKind === "note") {
        setSelectedItem({ type: "note", id: sym.targetId });
      } else if (sym.targetKind === "source") {
        setSelectedItem({ type: "source", id: sym.targetId });
      } else if (sym.targetKind === "image") {
        setSelectedItem({ type: "image", id: sym.targetId });
      } else if (sym.targetKind === "pdf") {
        setSelectedItem({ type: "pdf", id: sym.targetId });
      } else if (sym.targetKind === "archive") {
        setSelectedItem({ type: "archive", id: sym.targetId });
      } else {
        handleJumpToSymlinkTarget(symlinkId);
      }
    },
    [handleJumpToSymlinkTarget, setSelectedItem]
  );

  const handleOpenPdfInspector = useCallback(
    (pdfId: string) => {
      setSelectedItem({ type: "pdf", id: pdfId });
      setRightPanelOpen(true);
    },
    [setSelectedItem, setRightPanelOpen]
  );

  const handleDeletePdf = useCallback(
    (pdfId: string) => {
      deletePdfNode(pdfId);
      toast.info("Deleted PDF");
    },
    [deletePdfNode]
  );

  const handleExtractPdfQuote = useCallback(
    (pdfId: string, page: number, text: string) => {
      const created = extractPdfQuoteToNote(pdfId, page, text);
      if (created) {
        setRightPanelOpen(true);
        focusNodeInViewport(created.id);
        toast.success(`Extracted quote from p.${page} to note`);
      }
    },
    [extractPdfQuoteToNote, focusNodeInViewport, setRightPanelOpen]
  );

  const handleExtractImageFromPdf = useCallback(
    (
      pdfId: string,
      page: number,
      title: string,
      src: string,
      dims?: { naturalWidth?: number; naturalHeight?: number }
    ) => {
      const created = spawnImageFromPdf(pdfId, page, title, src, dims);
      if (created) {
        focusNodeInViewport(created.id);
      }
    },
    [spawnImageFromPdf, focusNodeInViewport]
  );

  const handleDeleteSymlink = useCallback(
    (symlinkId: string) => {
      deleteSymlinkNode(symlinkId);
      toast.info("Removed symlink (original preserved)");
    },
    [deleteSymlinkNode]
  );

  const openSymlinkDestinationPicker = useCallback(
    (kind: SymlinkTargetKind, nodeId: string) => {
      const s = useInvestigationStore.getState().getActiveSession();
      const title =
        kind === "note"
          ? s.notes.find((n) => n.id === nodeId)?.title
          : kind === "source"
            ? s.sources.find((x) => x.id === nodeId)?.title
            : kind === "goal"
              ? (s.goals || []).find((g) => g.id === nodeId)?.title
              : kind === "flashcard"
                ? (s.flashcards || []).find((f) => f.id === nodeId)?.title
                : kind === "image"
                  ? (s.images || []).find((i) => i.id === nodeId)?.title
                  : kind === "pdf"
                    ? (s.pdfs || []).find((p) => p.id === nodeId)?.title
                    : (s.archives || []).find((a) => a.id === nodeId)?.title;
      setSymlinkPickerTarget({
        kind,
        nodeId,
        title: title || "Node",
      });
    },
    []
  );

  const handleSpawnLink = useCallback(
    async (parentCardId: string, url: string, label: string) => {
      setSpawningForCardId(parentCardId);
      const toastId = toast.loading(`Loading "${label}" onto canvas...`);
      try {
        const article = await fetchUrlArticle(url);
        const created = spawnBrowserCardFromArticle(article, parentCardId);
        toast.success(`Spawned "${created.title}"`, { id: toastId });
        focusNodeInViewport(created.id);
      } catch (err) {
        toast.error((err as Error).message || `Could not fetch ${label}`, {
          id: toastId,
        });
      } finally {
        setSpawningForCardId(null);
      }
    },
    [spawnBrowserCardFromArticle, focusNodeInViewport]
  );

  const handleExtractQuote = useCallback(
    (sourceId: string, quoteText: string) => {
      const created = extractQuoteToNote(sourceId, quoteText);
      toast.success(`Extracted note "${created.title}"`);
      focusNodeInViewport(created.id);
    },
    [extractQuoteToNote, focusNodeInViewport]
  );

  const handleOpenSourceInspector = useCallback(
    (sourceId: string) => setSelectedItem({ type: "source", id: sourceId }),
    [setSelectedItem]
  );

  const handleOpenNoteEditor = useCallback(
    (noteId: string) => setSelectedItem({ type: "note", id: noteId }),
    [setSelectedItem]
  );

  const handleOpenImageInspector = useCallback(
    (imageId: string) => setSelectedItem({ type: "image", id: imageId }),
    [setSelectedItem]
  );

  const handleRenameImage = useCallback(
    (imageId: string, title: string) => updateImageNode(imageId, { title }),
    [updateImageNode]
  );

  const handleDeleteImage = useCallback(
    (imageId: string) => {
      deleteImageNode(imageId);
      toast.info("Deleted image");
    },
    [deleteImageNode]
  );

  const handleToggleCollapse = useCallback(
    (cardId: string) => {
      const cur = useInvestigationStore.getState().getActiveSession()
        .cardLayouts[cardId];
      updateCardLayout(
        cardId,
        { collapsed: !cur?.collapsed },
        cur?.collapsed ? "expand card" : "collapse card"
      );
    },
    [updateCardLayout]
  );

  const handleToggleViewMode = useCallback(
    (sourceId: string) => {
      const cur = useInvestigationStore.getState().getActiveSession()
        .cardLayouts[sourceId];
      updateCardLayout(sourceId, {
        viewMode: cur?.viewMode === "live" ? "reader" : "live",
      });
      if (rf.getZoom() < READER_DETAIL_ZOOM && rf.getNodes().length > LARGE_CANVAS_SIZE) {
        focusNodeInViewport(sourceId);
      }
    },
    [focusNodeInViewport, rf, updateCardLayout]
  );

  const handleToggleSourceNotePanel = useCallback(
    (sourceId: string) => {
      toggleSourceNotePanel(sourceId);
    },
    [toggleSourceNotePanel]
  );

  const handleUpdateSourceNote = useCallback(
    (sourceId: string, userNote: string) => {
      updateSourceNote(sourceId, userNote);
    },
    [updateSourceNote]
  );

  const handlePromoteSourceNote = useCallback(
    (sourceId: string) => {
      const created = promoteSourceNoteToCard(sourceId);
      if (created) {
        toast.success(`Promoted summary to "${created.title}"`);
        focusNodeInViewport(created.id);
      }
    },
    [promoteSourceNoteToCard, focusNodeInViewport]
  );

  const handleAddHighlight = useCallback(
    (sourceId: string, text: string, color: HighlightColor = "yellow") => {
      const created = addSourceHighlight(sourceId, text, color);
      if (created) toast.success("Highlighted passage");
    },
    [addSourceHighlight]
  );

  const handleRemoveHighlight = useCallback(
    (sourceId: string, highlightId: string) => {
      removeSourceHighlight(sourceId, highlightId);
      toast.info("Removed highlight");
    },
    [removeSourceHighlight]
  );

  const handleRenameGroup = useCallback(
    (id: string, title: string) => updateGroup(id, { title }),
    [updateGroup]
  );

  const handleDeleteGroup = useCallback(
    (id: string) => {
      deleteGroup(id);
      toast.info("Ungrouped section");
    },
    [deleteGroup]
  );

  const handleDeleteSource = useCallback(
    (id: string) => {
      removeSource(id);
      toast.info("Removed browser card");
    },
    [removeSource]
  );

  const handleCycleWebStack = useCallback(
    (sourceId: string, delta: number) => {
      cycleStackedWebNote(sourceId, delta);
    },
    [cycleStackedWebNote]
  );

  const handleRemoveWebStackEntry = useCallback(
    (sourceId: string, entryId: string) => {
      removeStackedWebEntry(sourceId, entryId);
      toast.info("Removed sentence from web stack");
    },
    [removeStackedWebEntry]
  );

  const handleAddMoreSentences = useCallback(
    (sourceId: string, query: string) => {
      setOmnibarOpen(true, query, null, "sentences", sourceId);
    },
    [setOmnibarOpen]
  );

  const handleRenameNote = useCallback(
    (id: string, title: string) => updateFieldNote(id, { title }),
    [updateFieldNote]
  );

  const handleDeleteNote = useCallback(
    (id: string) => {
      deleteFieldNote(id);
      toast.info("Deleted note");
    },
    [deleteFieldNote]
  );

  const handleToggleGoalItem = useCallback(
    (goalId: string, itemId: string, completed: boolean) => {
      updateGoalItem(goalId, itemId, { completed });
    },
    [updateGoalItem]
  );

  const handleEditGoalItem = useCallback(
    (goalId: string, itemId: string, text: string) => {
      updateGoalItem(goalId, itemId, { text });
    },
    [updateGoalItem]
  );

  const handlePushNoteFromGoal = useCallback(
    (goalId: string, itemId: string) => {
      const created = pushNoteFromGoalItem(goalId, itemId);
      if (created) {
        toast.success(`Pushed note "${created.title}"`);
        focusNodeInViewport(created.id);
      }
    },
    [pushNoteFromGoalItem, focusNodeInViewport]
  );

  const handleDeleteGoal = useCallback(
    (goalId: string) => {
      deleteGoalNode(goalId);
      toast.info("Removed goal node");
    },
    [deleteGoalNode]
  );

  const handleAddFlashcardCard = useCallback(
    (deckId: string) => {
      addFlashcardToDeck(deckId, "", "");
      toast.success("Added card to stack");
    },
    [addFlashcardToDeck]
  );

  const handleDeleteFlashcardDeck = useCallback(
    (deckId: string) => {
      deleteFlashcardDeck(deckId);
      toast.info("Deleted flashcard stack");
    },
    [deleteFlashcardDeck]
  );

  const handleRenameEdge = useCallback(
    (edgeId: string, label: string) => {
      updateEvidenceEdge(edgeId, { label });
      toast.success("Updated link label");
    },
    [updateEvidenceEdge]
  );

  const handleChangeEdgeKind = useCallback(
    (edgeId: string, kind: EvidenceEdgeKind) => {
      updateEvidenceEdge(edgeId, { kind });
    },
    [updateEvidenceEdge]
  );

  const handleReverseEdge = useCallback(
    (edgeId: string) => {
      reverseEvidenceEdge(edgeId);
      toast.success("Reversed link direction");
    },
    [reverseEvidenceEdge]
  );

  const handleDeleteEdge = useCallback(
    (edgeId: string) => {
      removeEvidenceEdge(edgeId);
      setSelectedEdgeId(null);
      toast.info("Deleted link");
    },
    [removeEvidenceEdge]
  );

  const handleOpenArchiveEditor = useCallback(
    (archiveId: string) => {
      setSelectedItem({ type: "archive", id: archiveId });
    },
    [setSelectedItem]
  );

  const handleZoomIntoArchive = useCallback(
    (archiveId: string) => {
      navigateWorkspace({ archiveId, mode: "canvas" });
    },
    []
  );

  const handleRenameArchive = useCallback(
    (archiveId: string, title: string) => {
      updateArchiveNode(archiveId, { title });
    },
    [updateArchiveNode]
  );

  const handleToggleInheritedOutputs = useCallback(
    (archiveId: string, show: boolean) => {
      updateArchiveNode(archiveId, { showInheritedOutputs: show });
    },
    [updateArchiveNode]
  );

  const handlePushNoteFromArchiveOutput = useCallback(
    (archiveId: string, outputId: string) => {
      const note = pushNoteFromArchiveOutput(archiveId, outputId);
      if (note) {
        toast.success(`Branched note "${note.title}"`);
        focusNodeInViewport(note.id);
      }
    },
    [pushNoteFromArchiveOutput, focusNodeInViewport]
  );

  const handleUnarchive = useCallback(
    (archiveId: string) => {
      unarchiveNode(archiveId);
      toast.info("Unarchived folder — restored items to canvas");
    },
    [unarchiveNode]
  );

  const handleCollapseIntoArchive = useCallback(
    (ids: string[]) => {
      if (ids.length === 0) {
        toast.info("Select one or more cards (or a section) first to collapse into an Archive");
        return;
      }
      const created = collapseSelectionIntoArchive(ids);
      if (created) {
        toast.success(
          `Collapsed ${created.memberIds.length} item${
            created.memberIds.length === 1 ? "" : "s"
          } into Archive "${created.title}"`
        );
        focusNodeInViewport(created.id);
      }
    },
    [collapseSelectionIntoArchive, focusNodeInViewport]
  );

  // Derive canonical nodes from Zustand store (filtered by active archive scope!)
  const storeNodes = useMemo<Node[]>(() => {
    const out: Node[] = [];
    const layouts = cardLayouts || {};
    const groupList = groups.filter((group) => (group.archiveId ?? null) === activeArchiveId);
    const groupIds = new Set(groupList.map((group) => group.id));
    const selectedIds = new Set(selectedCanvasIds);
    const visibleIds = getVisibleCardIdSet(
      {
        sources,
        notes,
        goals,
        flashcards,
        images,
        pdfs,
        symlinks,
        archives,
      } as Parameters<typeof getVisibleCardIdSet>[0],
      activeArchiveId
    );
    const archiveIdSet = new Set(archives.map((a) => a.id));

    const memberCounts = new Map<string, number>();
    for (const id of visibleIds) {
      const groupId = layouts[id]?.groupId;
      if (groupId) memberCounts.set(groupId, (memberCounts.get(groupId) ?? 0) + 1);
    }

    // React Flow requires section frames to precede their children.
    for (const grp of groupList) {
      const memberCount = memberCounts.get(grp.id) ?? 0;
      out.push({
        id: grp.id,
        type: "sectionGroup",
        position: { x: grp.x, y: grp.y },
        selected: selectedIds.has(grp.id),
        style: { width: grp.width, height: grp.height, zIndex: 0 },
        data: {
          groupId: grp.id,
          title: grp.title,
          color: grp.color,
          memberCount,
          onRename: handleRenameGroup,
          onCycleColor: cycleCardColor,
          onDelete: handleDeleteGroup,
        } as GroupNodeData,
      });
    }

    // 2. Live Browser / Wikipedia Cards
    for (const src of sources) {
      if (!visibleIds.has(src.id)) continue;
      const l = layouts[src.id] || {
        x: 100,
        y: 100,
        width: 430,
        height: 410,
        color: "white" as const,
      };
      const validParent =
        l.groupId && groupIds.has(l.groupId)
          ? l.groupId
          : undefined;
      out.push({
        id: src.id,
        type: "browserCard",
        parentId: validParent,
        position: { x: l.x, y: l.y },
        selected: selectedIds.has(src.id),
        style: {
          width: l.width,
          height: l.collapsed ? 86 : l.height,
          zIndex: selectedIds.has(src.id)
            ? 25
            : l.notePanelOpen
            ? 15
            : 10,
        },
        data: {
          source: src,
          color: l.color,
          collapsed: l.collapsed,
          viewMode: l.viewMode || "reader",
          notePanelOpen: Boolean(l.notePanelOpen),
          isConnectSource: connectFromCardId === src.id,
          spawningLinkUrl: spawningForCardId === src.id ? src.url : null,
          onSpawnLink: handleSpawnLink,
          onExtractQuote: handleExtractQuote,
          onAddHighlight: handleAddHighlight,
          onRemoveHighlight: handleRemoveHighlight,
          onOpenInspector: handleOpenSourceInspector,
          onToggleCollapse: handleToggleCollapse,
          onToggleViewMode: handleToggleViewMode,
          onToggleNotePanel: handleToggleSourceNotePanel,
          onUpdateSourceNote: handleUpdateSourceNote,
          onPromoteSourceNote: handlePromoteSourceNote,
          onCycleColor: cycleCardColor,
          onDelete: handleDeleteSource,
          onCycleWebStack: handleCycleWebStack,
          onRemoveWebStackEntry: handleRemoveWebStackEntry,
          onAddMoreSentences: handleAddMoreSentences,
        } as BrowserNodeData,
      });
    }

    // 3. Personal Field Note Cards
    for (const note of notes) {
      if (!visibleIds.has(note.id)) continue;
      const l = layouts[note.id] || {
        x: 200,
        y: 520,
        width: 310,
        height: 270,
        color: "sage" as const,
      };
      const validParent =
        l.groupId && groupIds.has(l.groupId)
          ? l.groupId
          : undefined;
      out.push({
        id: note.id,
        type: "noteCard",
        parentId: validParent,
        position: { x: l.x, y: l.y },
        selected: selectedIds.has(note.id),
        style: {
          width: l.width,
          height: l.collapsed ? 52 : l.height,
          zIndex: selectedIds.has(note.id) ? 20 : 10,
        },
        data: {
          note,
          color: l.color,
          collapsed: l.collapsed,
          isConnectSource: connectFromCardId === note.id,
          onOpenEditor: handleOpenNoteEditor,
          onRename: handleRenameNote,
          onCycleColor: cycleCardColor,
          onToggleCollapse: handleToggleCollapse,
          onDelete: handleDeleteNote,
        } as NoteNodeData,
      });
    }

    // 4. Goal / TODO Checklist Nodes
    for (const goal of goals || []) {
      if (!visibleIds.has(goal.id)) continue;
      const l = layouts[goal.id] || {
        x: 40,
        y: 604,
        width: 350,
        height: 245,
        color: "yellow" as const,
      };
      const validParent =
        l.groupId && groupIds.has(l.groupId)
          ? l.groupId
          : undefined;
      out.push({
        id: goal.id,
        type: "goalCard",
        parentId: validParent,
        position: { x: l.x, y: l.y },
        selected: selectedIds.has(goal.id),
        style: {
          width: l.width,
          height: l.height,
          zIndex: selectedIds.has(goal.id) ? 20 : 10,
        },
        data: {
          goal,
          color: l.color,
          isConnectSource: connectFromCardId === goal.id,
          onRenameTitle: updateGoalNodeTitle,
          onAddItem: addGoalItem,
          onToggleItem: handleToggleGoalItem,
          onEditItem: handleEditGoalItem,
          onDeleteItem: deleteGoalItem,
          onPushNote: handlePushNoteFromGoal,
          onCycleColor: cycleCardColor,
          onDeleteGoal: handleDeleteGoal,
        } as GoalNodeData,
      });
    }

    // 5. 3D Layered Flashcard Stack Nodes
    for (const deck of flashcards || []) {
      if (!visibleIds.has(deck.id)) continue;
      const l = layouts[deck.id] || {
        x: 430,
        y: 604,
        width: 320,
        height: 256,
        color: "lavender" as const,
      };
      const validParent =
        l.groupId && groupIds.has(l.groupId)
          ? l.groupId
          : undefined;
      out.push({
        id: deck.id,
        type: "flashcardCard",
        parentId: validParent,
        position: { x: l.x, y: l.y },
        selected: selectedIds.has(deck.id),
        style: {
          width: l.width,
          height: l.height,
          zIndex: selectedIds.has(deck.id) ? 20 : 10,
        },
        data: {
          deck,
          color: l.color,
          isConnectSource: connectFromCardId === deck.id,
          onUpdateDeck: updateFlashcardDeck,
          onAddCard: handleAddFlashcardCard,
          onUpdateCard: updateFlashcardCard,
          onDeleteCard: deleteFlashcardCard,
          onCycleCard: cycleFlashcardDeck,
          onCycleColor: cycleCardColor,
          onDeleteDeck: handleDeleteFlashcardDeck,
        } as FlashcardNodeData,
      });
    }

    // 5B. Spatial Image Cards
    for (const img of images || []) {
      if (!visibleIds.has(img.id)) continue;
      const l = layouts[img.id] || {
        x: 220,
        y: 220,
        width: 340,
        height: 280,
        color: "white" as const,
      };
      const validParent =
        l.groupId && groupIds.has(l.groupId) ? l.groupId : undefined;
      out.push({
        id: img.id,
        type: "imageCard",
        parentId: validParent,
        position: { x: l.x, y: l.y },
        selected: selectedIds.has(img.id),
        style: {
          width: l.width,
          height: l.collapsed ? 48 : l.height,
          zIndex: selectedIds.has(img.id) ? 20 : 10,
        },
        data: {
          image: img,
          color: l.color,
          collapsed: l.collapsed,
          isConnectSource: connectFromCardId === img.id,
          onOpenInspector: handleOpenImageInspector,
          onRename: handleRenameImage,
          onCycleColor: cycleCardColor,
          onToggleCollapse: handleToggleCollapse,
          onDelete: handleDeleteImage,
        } as ImageNodeData,
      });
    }

    // 5C. Interactive PDF Document Nodes
    for (const pdf of pdfs || []) {
      if (!visibleIds.has(pdf.id)) continue;
      const l = layouts[pdf.id] || {
        x: 200,
        y: 140,
        width: 460,
        height: 580,
        color: "white" as const,
      };
      const validParent =
        l.groupId && groupIds.has(l.groupId) ? l.groupId : undefined;
      out.push({
        id: pdf.id,
        type: "pdfCard",
        parentId: validParent,
        position: { x: l.x, y: l.y },
        selected: selectedIds.has(pdf.id),
        style: {
          width: l.width,
          height: l.collapsed ? 48 : l.height,
          zIndex: selectedIds.has(pdf.id) ? 20 : 10,
        },
        data: {
          pdf,
          color: l.color,
          collapsed: l.collapsed,
          isConnectSource: connectFromCardId === pdf.id,
          vaultPath: activeVaultPath,
          onUpdatePdf: updatePdfNode,
          onAddHighlight: addPdfHighlight,
          onRemoveHighlight: removePdfHighlight,
          onExtractQuote: handleExtractPdfQuote,
          onExtractImage: handleExtractImageFromPdf,
          onOpenInspector: handleOpenPdfInspector,
          onCycleColor: cycleCardColor,
          onToggleCollapse: handleToggleCollapse,
          onDelete: handleDeletePdf,
        } as PdfNodeData,
      });
    }

    // 5D. Universal Symlink Cards
    for (const sym of symlinks || []) {
      if (!visibleIds.has(sym.id)) continue;
      const l = layouts[sym.id] || {
        x: 240,
        y: 220,
        width: 320,
        height: 230,
        color: "lavender" as const,
      };
      const validParent =
        l.groupId && groupIds.has(l.groupId) ? l.groupId : undefined;
      out.push({
        id: sym.id,
        type: "symlinkCard",
        parentId: validParent,
        position: { x: l.x, y: l.y },
        selected: selectedIds.has(sym.id),
        style: {
          width: l.width,
          height: l.collapsed ? 52 : l.height,
          zIndex: selectedIds.has(sym.id) ? 21 : 11,
        },
        data: {
          symlink: sym,
          color: l.color,
          collapsed: l.collapsed,
          isConnectSource: connectFromCardId === sym.id,
          vaultPath: activeVaultPath,
          onJumpToOriginal: handleJumpToSymlinkTarget,
          onOpenOriginal: handleOpenSymlinkTarget,
          onCycleColor: cycleCardColor,
          onToggleCollapse: handleToggleCollapse,
          onDelete: handleDeleteSymlink,
        } as SymlinkNodeData,
      });
    }

    // 6. Collapsible Archival Summarization Nodes
    for (const arch of archives) {
      if (!visibleIds.has(arch.id)) continue;
      const l = layouts[arch.id] || {
        x: 200,
        y: 160,
        width: 380,
        height: 320,
        color: "white" as const,
      };
      const validParent =
        l.groupId && groupIds.has(l.groupId)
          ? l.groupId
          : undefined;
      const resolved = resolveArchiveOutputs(arch.id, archives, true);
      const totalItemCount = countArchiveTotalItems(arch.id, archives);
      const nestedFolderCount = arch.memberIds.filter((id) =>
        archiveIdSet.has(id)
      ).length;

      out.push({
        id: arch.id,
        type: "archiveCard",
        parentId: validParent,
        position: { x: l.x, y: l.y },
        selected: selectedIds.has(arch.id),
        style: {
          width: l.width,
          height: Math.max(
            l.height,
            230 + resolved.visible.length * 32
          ),
          zIndex: selectedIds.has(arch.id) ? 22 : 12,
        },
        data: {
          archive: arch,
          visibleOutputs: resolved.visible,
          inheritedOutputCount: resolved.inherited.length,
          totalItemCount,
          nestedFolderCount,
          isConnectSource: connectFromCardId === arch.id,
          onZoomIntoArchive: handleZoomIntoArchive,
          onOpenEditor: handleOpenArchiveEditor,
          onRename: handleRenameArchive,
          onAddOutput: addArchiveOutput,
          onRenameOutput: updateArchiveOutput,
          onDeleteOutput: deleteArchiveOutput,
          onToggleInheritedOutputs: handleToggleInheritedOutputs,
          onPushNoteFromOutput: handlePushNoteFromArchiveOutput,
          onUnarchive: handleUnarchive,
        } as ArchiveNodeData,
      });
    }

    return out;
  }, [
    groups,
    sources,
    notes,
    goals,
    flashcards,
    images,
    pdfs,
    symlinks,
    archives,
    activeArchiveId,
    activeVaultPath,
    updatePdfNode,
    addPdfHighlight,
    removePdfHighlight,
    handleExtractPdfQuote,
    handleExtractImageFromPdf,
    handleOpenPdfInspector,
    handleDeletePdf,
    handleJumpToSymlinkTarget,
    handleOpenSymlinkTarget,
    handleDeleteSymlink,
    cardLayouts,
    selectedCanvasIds,
    connectFromCardId,
    spawningForCardId,
    handleRenameGroup,
    cycleCardColor,
    handleDeleteGroup,
    handleSpawnLink,
    handleExtractQuote,
    handleAddHighlight,
    handleRemoveHighlight,
    handleOpenSourceInspector,
    handleToggleCollapse,
    handleToggleViewMode,
    handleToggleSourceNotePanel,
    handleUpdateSourceNote,
    handlePromoteSourceNote,
    handleDeleteSource,
    handleCycleWebStack,
    handleRemoveWebStackEntry,
    handleAddMoreSentences,
    handleOpenNoteEditor,
    handleOpenImageInspector,
    handleRenameImage,
    handleDeleteImage,
    handleRenameNote,
    handleDeleteNote,
    updateGoalNodeTitle,
    addGoalItem,
    handleToggleGoalItem,
    handleEditGoalItem,
    deleteGoalItem,
    handlePushNoteFromGoal,
    handleDeleteGoal,
    updateFlashcardDeck,
    handleAddFlashcardCard,
    updateFlashcardCard,
    deleteFlashcardCard,
    cycleFlashcardDeck,
    handleDeleteFlashcardDeck,
    handleZoomIntoArchive,
    handleOpenArchiveEditor,
    handleRenameArchive,
    addArchiveOutput,
    updateArchiveOutput,
    deleteArchiveOutput,
    handleToggleInheritedOutputs,
    handlePushNoteFromArchiveOutput,
    handleUnarchive,
  ]);

  const isDraggingRef = useRef(false);
  const scope = JSON.stringify([activeCaseId, activeArchiveId]);

  useLayoutEffect(() => {
    isDraggingRef.current = false;
    dragStartPosRef.current.clear();
    pendingSelection.current = null;
    marqueeDraggingRef.current = false;
    canvasRootRef.current?.removeAttribute("data-marquee-dragging");
    setContextMenu(null);
  }, [scope, active]);

  useLayoutEffect(() => {
    const root = canvasRootRef.current;
    if (!active || !viewportReady || !root || activeViewportScope.current === scope) return;
    const previousScope = activeViewportScope.current;
    if (previousScope !== null) scopeViewports.current.set(previousScope, rf.getViewport());
    activeViewportScope.current = scope;

    const saved = scopeViewports.current.get(scope);
    if (saved) {
      void rf.setViewport(saved);
      return;
    }

    if (storeNodes.length === 0) {
      void rf.setViewport({ x: 0, y: 0, zoom: 1 });
      return;
    }

    const nodeById = new Map(storeNodes.map((node) => [node.id, node]));
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const node of storeNodes) {
      const parent = node.parentId ? nodeById.get(node.parentId) : undefined;
      const x = node.position.x + (parent?.position.x ?? 0);
      const y = node.position.y + (parent?.position.y ?? 0);
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x + Number(node.style?.width ?? 320));
      maxY = Math.max(maxY, y + Number(node.style?.height ?? 260));
    }
    void rf.setViewport(getViewportForBounds(
      { x: minX, y: minY, width: maxX - minX, height: maxY - minY },
      root.clientWidth, root.clientHeight, 0.2, 1.75, 0.14
    ));
  }, [active, rf, scope, storeNodes, viewportReady]);

  const fitCanvasAfterChange = useCallback(() => {
    const scheduledScope = activeViewportScope.current;
    requestAnimationFrame(() => {
      if (activeViewportScope.current === scheduledScope &&
          useInvestigationStore.getState().getActiveSession().workspaceMode === "canvas") {
        void rf.fitView(FIT_BOARD_OPTIONS);
      }
    });
  }, [rf]);

  const handleOpenEdgeContextMenu = useCallback(
    (e: React.MouseEvent, edgeId: string) => {
      e.preventDefault();
      e.stopPropagation();
      setSelectedEdgeId(edgeId);
      setContextMenu({
        kind: "edge",
        x: e.clientX,
        y: e.clientY,
        edgeId,
      });
    },
    []
  );

  const handleDoneEditingEdge = useCallback(() => {
    setEditingEdgeId(null);
  }, []);

  // Keep untouched edge props stable while rerouting edges attached to moving nodes.
  const getEdges = useMemo(() => {
    const cache = new Map<string, { nodes: readonly (Node | undefined)[]; edge: Edge }>();
    const resolveRect = (n: Node, parent: Node | undefined) => {
      return {
        x: n.position.x + (parent?.position.x || 0),
        y: n.position.y + (parent?.position.y || 0),
        width: (n.style?.width as number) || n.measured?.width || 320,
        height: (n.style?.height as number) || n.measured?.height || 260,
      };
    };

    return (liveNodes: Node[]): Edge[] => {
      const nodeMap = new Map(liveNodes.map((node) => [node.id, node]));
      return storeEdges.flatMap((e) => {
        const source = nodeMap.get(e.source);
        const target = nodeMap.get(e.target);
        if (!source || !target) return [];
        const sourceParent = source.parentId ? nodeMap.get(source.parentId) : undefined;
        const targetParent = target.parentId ? nodeMap.get(target.parentId) : undefined;
        const nodes = [source, target, sourceParent, targetParent];
        const previous = cache.get(e.id);
        if (previous && nodes.every((node, index) => node === previous.nodes[index])) {
          return [previous.edge];
        }

        const sRect = resolveRect(source, sourceParent);
        const tRect = resolveRect(target, targetParent);
        const best =
          !e.manualHandles && appSettings.shortestSideArrows && sRect && tRect
            ? computeShortestHandles(sRect, tRect, e.sourceHandle, e.targetHandle)
            : {
                sourceHandle: e.sourceHandle || "right",
                targetHandle: e.targetHandle || "left",
              };

        const color = EDGE_COLORS[e.kind] || "#71717a";
        const isSelected = selectedEdgeId === e.id;
        const edge: Edge = {
          id: e.id,
          type: "semantic",
          source: e.source,
          target: e.target,
          sourceHandle: best.sourceHandle,
          targetHandle: best.targetHandle,
          selected: isSelected,
          style: {
            stroke: color,
            strokeWidth: isSelected ? 2.4 : 1.5,
            strokeDasharray: e.kind === "CONTRADICTS" ? "5 4" : undefined,
          },
          markerEnd: {
            type: MarkerType.ArrowClosed,
            width: 14,
            height: 14,
            color,
          },
          data: {
            label: e.label || e.kind.toLowerCase(),
            kind: e.kind,
            resolvedHandles: `${best.sourceHandle}->${best.targetHandle}`,
            forceEditing: editingEdgeId === e.id,
            onDoneEditing: handleDoneEditingEdge,
            onOpenContextMenu: handleOpenEdgeContextMenu,
            onRename: handleRenameEdge,
            onChangeKind: handleChangeEdgeKind,
            onReverse: handleReverseEdge,
            onDelete: handleDeleteEdge,
          } as SemanticEdgeData,
        };
        cache.set(e.id, { nodes, edge });
        return [edge];
      });
    };
  }, [
    scope,
    storeEdges,
    appSettings.shortestSideArrows,
    selectedEdgeId,
    editingEdgeId,
    handleDoneEditingEdge,
    handleOpenEdgeContextMenu,
    handleRenameEdge,
    handleChangeEdgeKind,
    handleReverseEdge,
    handleDeleteEdge,
  ]);

  const onNodesChange = useCallback(
    (changes: NodeChange[]) => {
      let selection: Set<string> | undefined;
      for (const change of changes) {
        if (change.type === "select") {
          selection ??= new Set(pendingSelection.current ??
            useInvestigationStore.getState().selectedCanvasIds);
          if (change.selected) selection.add(change.id);
          else selection.delete(change.id);
        } else if (change.type === "dimensions" && change.dimensions && change.resizing === false) {
          const dimensions = {
            width: Math.round(change.dimensions.width),
            height: Math.round(change.dimensions.height),
          };
          if (useInvestigationStore.getState().getActiveSession().groups.some((group) => group.id === change.id)) {
            updateGroup(change.id, dimensions, "resize section");
          } else {
            updateCardLayout(change.id, dimensions, "resize card");
          }
        }
      }
      if (!selection) return;
      if (marqueeDraggingRef.current) pendingSelection.current = [...selection];
      else setSelectedCanvasIds([...selection]);
    },
    [updateGroup, updateCardLayout, setSelectedCanvasIds]
  );

  const onNodeDragStart = useCallback<OnNodeDrag>((_, node, nodes) => {
    isDraggingRef.current = true;
    dragStartPosRef.current = new Map((nodes.length ? nodes : [node])
      .map(({ id, position }) => [id, { ...position }]));
  }, []);

  const onNodeDragStop = useCallback<OnNodeDrag>((_, node, nodes) => {
    isDraggingRef.current = false;
    const dragged = nodes.length ? nodes : [node];
    const moves = dragged.flatMap(({ id, position }) => {
      const start = dragStartPosRef.current.get(id);
      return start && (position.x !== start.x || position.y !== start.y)
        ? [{ id, x: position.x, y: position.y }]
        : [];
    });
    dragStartPosRef.current.clear();

    if (moves.length !== 1 || dragged.length !== 1 || node.type === "sectionGroup") {
      moveCanvasItems(moves);
      return;
    }

    const state = useInvestigationStore.getState();
    const groups = state.getActiveSession().groups.filter(
      (group) => (group.archiveId ?? null) === state.activeArchiveId
    );
    const parent = groups.find((group) => group.id === node.parentId);
    const centerX = node.position.x + (parent?.x ?? 0) + Number(node.style?.width ?? 300) / 2;
    const centerY = node.position.y + (parent?.y ?? 0) + Number(node.style?.height ?? 240) / 2;
    const target = groups.find((group) =>
      centerX >= group.x && centerX <= group.x + group.width &&
      centerY >= group.y && centerY <= group.y + group.height
    );
    moveCanvasItems(moves, { id: target?.id });
  }, [moveCanvasItems]);

  const onConnect = useCallback(
    (connection: Connection) => {
      if (!connection.source || !connection.target) return;
      addEvidenceEdge(
        connection.source,
        connection.target,
        "SUPPORTS",
        undefined,
        connection.sourceHandle || undefined,
        connection.targetHandle || undefined,
        true
      );
      toast.success("Connected cards (sides locked)");
    },
    [addEvidenceEdge]
  );

  const onNodeClick = useCallback(
    (_: React.MouseEvent, node: Node) => {
      setContextMenu(null);
      setSelectedEdgeId(null);
      if (connectFromCardId && connectFromCardId !== node.id) {
        addEvidenceEdge(connectFromCardId, node.id, "SUPPORTS", "links");
        setConnectFromCardId(null);
        toast.success("Linked cards");
      }
    },
    [connectFromCardId, addEvidenceEdge, setConnectFromCardId]
  );

  // ========================================================
  // COMPLETE CURSOR RIGHT-CLICK HANDLERS (PANE / NODE / EDGE)
  // ========================================================
  const onPaneContextMenu = useCallback(
    (e: MouseEvent | React.MouseEvent) => {
      e.preventDefault();
      const nodeIds = useInvestigationStore.getState().selectedCanvasIds;
      if (nodeIds.length > 1) {
        setContextMenu({ kind: "multi", x: e.clientX, y: e.clientY, nodeIds });
        return;
      }
      const flowPos = rf.screenToFlowPosition({
        x: e.clientX,
        y: e.clientY,
      });
      setContextMenu({
        kind: "pane",
        x: e.clientX,
        y: e.clientY,
        flowPos: { x: Math.round(flowPos.x), y: Math.round(flowPos.y) },
      });
    },
    [rf]
  );

  const onSelectionContextMenu = useCallback((event: React.MouseEvent, nodes: Node[]) => {
    event.preventDefault();
    event.stopPropagation();
    if (nodes.length > 1) {
      setContextMenu({
        kind: "multi",
        x: event.clientX,
        y: event.clientY,
        nodeIds: nodes.map((node) => node.id),
      });
    }
  }, []);

  const onNodeContextMenu = useCallback(
    (e: React.MouseEvent, node: Node) => {
      e.preventDefault();
      e.stopPropagation();

      const curSelected = useInvestigationStore.getState().selectedCanvasIds;
      if (curSelected.length > 1 && curSelected.includes(node.id)) {
        setContextMenu({
          kind: "multi",
          x: e.clientX,
          y: e.clientY,
          nodeIds: curSelected,
        });
        return;
      }

      setSelectedCanvasIds([node.id]);
      if (node.type === "sectionGroup") {
        setContextMenu({
          kind: "group",
          x: e.clientX,
          y: e.clientY,
          groupId: node.id,
        });
      } else if (node.type === "browserCard") {
        setContextMenu({
          kind: "browser",
          x: e.clientX,
          y: e.clientY,
          nodeId: node.id,
        });
      } else if (node.type === "noteCard") {
        setContextMenu({
          kind: "note",
          x: e.clientX,
          y: e.clientY,
          nodeId: node.id,
        });
      } else if (node.type === "goalCard") {
        setContextMenu({
          kind: "goal",
          x: e.clientX,
          y: e.clientY,
          nodeId: node.id,
        });
      } else if (node.type === "flashcardCard") {
        setContextMenu({
          kind: "flashcard",
          x: e.clientX,
          y: e.clientY,
          nodeId: node.id,
        });
      } else if (node.type === "imageCard") {
        setContextMenu({
          kind: "image",
          x: e.clientX,
          y: e.clientY,
          nodeId: node.id,
        });
      } else if (node.type === "pdfCard") {
        setContextMenu({
          kind: "pdf",
          x: e.clientX,
          y: e.clientY,
          nodeId: node.id,
        });
      } else if (node.type === "symlinkCard") {
        setContextMenu({
          kind: "symlink",
          x: e.clientX,
          y: e.clientY,
          nodeId: node.id,
        });
      } else if (node.type === "archiveCard") {
        setContextMenu({
          kind: "archive",
          x: e.clientX,
          y: e.clientY,
          nodeId: node.id,
        });
      }
    },
    [setSelectedCanvasIds]
  );

  const onEdgeContextMenu = useCallback(
    (e: React.MouseEvent, edge: Edge) => {
      e.preventDefault();
      e.stopPropagation();
      setSelectedEdgeId(edge.id);
      setContextMenu({
        kind: "edge",
        x: e.clientX,
        y: e.clientY,
        edgeId: edge.id,
      });
    },
    []
  );

  const contextMenuActions = useMemo<CanvasContextMenuActions>(
    () => ({
      onAppendWebAt: (pos) => setOmnibarOpen(true, "", pos, "wikipedia", null),
      onSearchSentencesAt: (pos) =>
        setOmnibarOpen(true, "", pos, "sentences", null),
      onCreateNoteAt: (pos) => {
        const n = createFieldNote(undefined, undefined, {
          x: pos.x,
          y: pos.y,
          color: "sage",
        });
        toast.success(`Created "${n.title}"`);
      },
      onCreateGoalAt: (pos) => {
        const g = createGoalNode(undefined, undefined, { x: pos.x, y: pos.y });
        toast.success(`Created goal "${g.title}"`);
      },
      onCreateFlashcardAt: (pos) => {
        const fc = createFlashcardDeck(undefined, undefined, {
          x: pos.x,
          y: pos.y,
        });
        toast.success(`Created stack "${fc.title}"`);
      },
      onAddImageAt: (pos) => {
        pendingImagePosRef.current = pos;
        imageInputRef.current?.click();
      },
      onAddPdfAt: (pos) => {
        const created = createPdfNode({ x: pos.x, y: pos.y });
        toast.success(`Created PDF node "${created.title}" — drop or upload a PDF`);
      },
      onCreateGroupAt: (pos) => {
        const grp = createGroupFromSelection([], undefined, pos);
        toast.success(`Created section "${grp.title}"`);
      },
      onOpenAiOrganize: () => setAiOrganizeOpen(true),
      onForceArrange: () => {
        forceArrangeCanvas();
        fitCanvasAfterChange();
        toast.success("Arranged reading tree (L→R)");
      },
      onTidyArrange: () => {
        autoArrangeCanvas();
        fitCanvasAfterChange();
        toast.success("Tidy-arranged board");
      },
      onFitBoard: () => rf.fitView(FIT_BOARD_OPTIONS),
      onToggleSubgoals: () =>
        setSubgoalsHudOpen(!useInvestigationStore.getState().subgoalsHudOpen),
      onSetCursorMode: (mode) => {
        setCanvasCursorMode(mode);
        toast.info(
          mode === "pan"
            ? "Pan mode — drag canvas to move"
            : "Select mode — drag to marquee-select cards"
        );
      },
      cursorMode: canvasCursorMode,
      toggleCursorKey: appSettings.hotkeys.toggleCursor.toUpperCase(),
      onOpenSettings: () => setSettingsOpen(true),
      onUndo: () => {
        const u = undo();
        if (u) toast.info(`Undid: ${u}`);
      },
      onRedo: () => {
        const r = redo();
        if (r) toast.info(`Redid: ${r}`);
      },
      canUndo: historyPastLen > 0,
      canRedo: historyFutureLen > 0,
      undoLabel: lastUndoLabel,

      onOpenInspector: (kind, id) => {
        setSelectedItem({
          type:
            kind === "browser"
              ? "source"
              : kind === "image"
                ? "image"
                : kind === "pdf"
                  ? "pdf"
                  : "note",
          id,
        });
        setRightPanelOpen(true);
      },
      onToggleBrowserNotePanel: (sourceId) =>
        handleToggleSourceNotePanel(sourceId),
      onHighlightSelection: (sourceId) => {
        const sel = window.getSelection()?.toString().trim() || "";
        if (sel.length < 3) {
          toast.info("Select a passage inside the article to highlight");
          return;
        }
        handleAddHighlight(sourceId, sel, "yellow");
        window.getSelection()?.removeAllRanges();
      },
      onSearchInSentencesFromCard: (sourceId) => {
        const s = useInvestigationStore.getState().getActiveSession();
        const src = s.sources.find((x) => x.id === sourceId);
        const sel = window.getSelection()?.toString().trim() || "";
        if (src?.stackEntries && src.stackEntries.length > 0 && !sel) {
          setOmnibarOpen(true, src.stackQuery || "", null, "sentences", sourceId);
          return;
        }
        const seed = sel.length >= 2 ? sel.slice(0, 80) : src?.stackQuery || "";
        setOmnibarOpen(true, seed, null, "sentences", null);
      },
      onExtractQuote: (sourceId) => {
        const src = useInvestigationStore
          .getState()
          .getActiveSession()
          .sources.find((s) => s.id === sourceId);
        if (!src) return;
        const sel = window.getSelection()?.toString().trim() || "";
        handleExtractQuote(sourceId, sel.length >= 4 ? sel : src.excerpt);
      },
      onToggleViewMode: (sourceId) => handleToggleViewMode(sourceId),
      onOpenExternalUrl: (sourceId) => {
        const src = useInvestigationStore
          .getState()
          .getActiveSession()
          .sources.find((s) => s.id === sourceId);
        if (src?.url) window.open(src.url, "_blank", "noopener,noreferrer");
      },
      onChainForward: (nodeId) => {
        const created = spawnLinkedNoteFromCard(nodeId, false);
        focusNodeInViewport(created.id);
      },
      onChainBackwards: (nodeId) => {
        const created = spawnLinkedNoteFromCard(nodeId, true);
        focusNodeInViewport(created.id);
      },
      onStartLinkMode: (nodeId) => {
        setConnectFromCardId(nodeId);
        toast.info("Link mode: click target card to connect");
      },
      onBrowseFromCard: (nodeId) => {
        setSelectedCanvasIds([nodeId]);
        setOmnibarOpen(true, "", null);
      },
      onGroupIds: (ids) => {
        const grp = createGroupFromSelection(ids);
        toast.success(`Grouped into "${grp.title}"`);
      },
      onRemoveFromGroup: (nodeId) => {
        assignCardToGroup(nodeId, undefined);
        toast.info("Removed from section");
      },
      onSetColor: (ids, color) => {
        for (const id of ids) setCardColor(id, color);
      },
      onToggleCollapse: (nodeId) => handleToggleCollapse(nodeId),
      onZoomToNode: (nodeId) => focusNodeInViewport(nodeId),
      onDuplicateNote: (noteId) => {
        const clone = duplicateFieldNote(noteId);
        if (clone) toast.success(`Duplicated "${clone.title}"`);
      },
      onCloneSource: (sourceId) => {
        const cloned = cloneSource(sourceId);
        if (cloned) {
          toast.success(`Cloned source "${cloned.title}"`);
          focusNodeInViewport(cloned.id);
        }
      },
      onCreateSymlinkHere: (kind, nodeId) => {
        const sym = createSymlinkNode(kind, nodeId);
        if (sym) {
          toast.success("Created symlink on canvas");
          focusNodeInViewport(sym.id);
        }
      },
      onSymlinkToFolder: (kind, nodeId) => {
        openSymlinkDestinationPicker(kind, nodeId);
      },
      onJumpToSymlinkTarget: (symlinkId) => handleJumpToSymlinkTarget(symlinkId),
      onOpenSymlinkTarget: (symlinkId) => handleOpenSymlinkTarget(symlinkId),
      onAddGoalSubItem: (goalId) => {
        addGoalItem(goalId, "New sub-question");
        toast.success("Added sub-question");
      },
      onAddFlashcardCard: (deckId) => handleAddFlashcardCard(deckId),
      onOpenFlashcardsTab: () => navigateWorkspace({ mode: "flashcards" }),
      onCollapseIntoArchive: (ids) => handleCollapseIntoArchive(ids),
      onZoomIntoArchive: (archiveId) => handleZoomIntoArchive(archiveId),
      onOpenArchiveEditor: (archiveId) => handleOpenArchiveEditor(archiveId),
      onAddArchiveOutputQuick: (archiveId) => {
        addArchiveOutput(archiveId, "New output");
        toast.success("Added output port");
      },
      onUnarchive: (archiveId) => handleUnarchive(archiveId),
      onDeleteNode: (kind, id) => {
        if (kind === "browser") removeSource(id);
        else if (kind === "note") deleteFieldNote(id);
        else if (kind === "flashcard") deleteFlashcardDeck(id);
        else if (kind === "image") deleteImageNode(id);
        else if (kind === "pdf") deletePdfNode(id);
        else if (kind === "symlink") {
          deleteSymlinkNode(id);
          toast.info("Removed symlink (original preserved)");
          return;
        } else deleteGoalNode(id);
        toast.info("Deleted card");
      },
      onDeleteMulti: (ids) => {
        deleteCanvasItems(ids);
        toast.info(`Deleted ${ids.length} items`);
      },

      onCreateNoteInGroup: (groupId) => {
        const grp = useInvestigationStore
          .getState()
          .getActiveSession()
          .groups.find((g) => g.id === groupId);
        if (!grp) return;
        const n = createFieldNote(undefined, undefined, {
          x: grp.x + 28,
          y: grp.y + 56,
          color: "sage",
        });
        assignCardToGroup(n.id, groupId);
      },
      onCreateGoalInGroup: (groupId) => {
        const grp = useInvestigationStore
          .getState()
          .getActiveSession()
          .groups.find((g) => g.id === groupId);
        if (!grp) return;
        const g = createGoalNode(undefined, undefined, {
          x: grp.x + 28,
          y: grp.y + 56,
        });
        assignCardToGroup(g.id, groupId);
      },
      onFitGroup: (groupId) => {
        fitGroupToMembers(groupId);
        toast.success("Fitted section to cards");
      },
      onUngroup: (groupId) => {
        deleteGroup(groupId);
        toast.info("Ungrouped section");
      },

      onStartRenameEdge: (edgeId) => {
        setSelectedEdgeId(edgeId);
        setEditingEdgeId(edgeId);
      },
      onSetEdgeKind: (edgeId, kind) => updateEvidenceEdge(edgeId, { kind }),
      onReverseEdge: (edgeId) => {
        reverseEvidenceEdge(edgeId);
        toast.success("Reversed link direction");
      },
      onOptimizeEdgePath: (edgeId) => {
        resetEdgeHandlesToAuto(edgeId);
        toast.success("Snapped link to shortest side");
      },
      onDeleteEdge: (edgeId) => handleDeleteEdge(edgeId),

      getNodeMeta: (nodeId) => {
        const s = useInvestigationStore.getState().getActiveSession();
        const grp = s.groups.find((g) => g.id === nodeId);
        if (grp) {
          return { inGroup: false, collapsed: false, color: grp.color };
        }
        const l = s.cardLayouts[nodeId];
        const src = s.sources.find((x) => x.id === nodeId);
        return {
          inGroup: Boolean(l?.groupId),
          collapsed: Boolean(l?.collapsed),
          color: l?.color || "white",
          viewMode: l?.viewMode,
          notePanelOpen: Boolean(l?.notePanelOpen),
          isStackedWeb: Boolean(src?.stackEntries && src.stackEntries.length > 0),
        };
      },
      getEdgeMeta: (edgeId) => {
        const e = useInvestigationStore
          .getState()
          .getActiveSession()
          .edges.find((x) => x.id === edgeId);
        return e
          ? {
              label: e.label || "",
              kind: e.kind,
              manualHandles: Boolean(e.manualHandles),
            }
          : null;
      },
    }),
    [
      setOmnibarOpen,
      createFieldNote,
      createGoalNode,
      createFlashcardDeck,
      createGroupFromSelection,
      forceArrangeCanvas,
      autoArrangeCanvas,
      fitCanvasAfterChange,
      rf,
      setSubgoalsHudOpen,
      setCanvasCursorMode,
      canvasCursorMode,
      appSettings.hotkeys.toggleCursor,
      setSettingsOpen,
      setAiOrganizeOpen,
      undo,
      redo,
      historyPastLen,
      historyFutureLen,
      lastUndoLabel,
      setSelectedItem,
      handleToggleSourceNotePanel,
      handleAddHighlight,
      handleExtractQuote,
      handleToggleViewMode,
      spawnLinkedNoteFromCard,
      focusNodeInViewport,
      setConnectFromCardId,
      setSelectedCanvasIds,
      assignCardToGroup,
      setCardColor,
      handleToggleCollapse,
      duplicateFieldNote,
      cloneSource,
      createSymlinkNode,
      openSymlinkDestinationPicker,
      handleJumpToSymlinkTarget,
      handleOpenSymlinkTarget,
      deleteSymlinkNode,
      handleCollapseIntoArchive,
      handleZoomIntoArchive,
      handleOpenArchiveEditor,
      addArchiveOutput,
      handleUnarchive,
      addGoalItem,
      removeSource,
      deleteFieldNote,
      deleteGoalNode,
      deleteFlashcardDeck,
      deleteImageNode,
      createPdfNode,
      deletePdfNode,
      setRightPanelOpen,
      handleAddFlashcardCard,
      deleteCanvasItems,
      fitGroupToMembers,
      deleteGroup,
      updateEvidenceEdge,
      reverseEvidenceEdge,
      resetEdgeHandlesToAuto,
      handleDeleteEdge,
    ]
  );

  const getViewportCenterPos = useCallback(
    (cardW = 340, cardH = 280) => {
      const rect = canvasRootRef.current?.getBoundingClientRect();
      const cx = rect ? rect.left + rect.width / 2 : window.innerWidth * 0.5;
      const cy = rect ? rect.top + rect.height / 2 : window.innerHeight * 0.48;
      const center = rf.screenToFlowPosition({ x: cx, y: cy });
      return {
        x: Math.round(center.x - cardW / 2),
        y: Math.round(center.y - cardH / 2),
      };
    },
    [rf]
  );

  const addImageFilesToCanvas = useCallback(
    async (files: File[], explicitPos?: { x: number; y: number } | null) => {
      if (files.length === 0) return;
      let offset = 0;
      for (const file of files) {
        try {
          const saved = await ingestImageBlobToVault(file, activeVaultPath);
          const basePos = explicitPos || getViewportCenterPos(340, 280);
          const created = createImageNode(saved.title, saved.src, {
            x: basePos.x + offset * 34,
            y: basePos.y + offset * 34,
            naturalWidth: saved.naturalWidth,
            naturalHeight: saved.naturalHeight,
          });
          toast.success(`Added image "${created.title}"`);
          offset++;
        } catch {
          toast.error(`Could not add image "${file.name || "clipboard"}"`);
        }
      }
    },
    [activeVaultPath, createImageNode, getViewportCenterPos]
  );

  const addPdfFilesToCanvas = useCallback(
    async (files: File[], explicitPos?: { x: number; y: number } | null) => {
      if (files.length === 0) return;
      let offset = 0;
      for (const file of files) {
        const toastId = toast.loading(`Loading PDF "${file.name}"...`);
        try {
          const saved = await ingestPdfFileToVault(file, activeVaultPath);
          const basePos = explicitPos || getViewportCenterPos(460, 580);
          const created = createPdfNode({
            title: saved.title,
            src: saved.src,
            fileName: saved.fileName,
            pageCount: saved.pageCount,
            extractedText: saved.extractedText,
            x: basePos.x + offset * 40,
            y: basePos.y + offset * 40,
          });
          focusNodeInViewport(created.id);
          toast.success(`Added PDF "${created.title}" (${created.pageCount} pages)`, {
            id: toastId,
          });
          offset++;
        } catch (err) {
          toast.error((err as Error).message || `Could not add PDF "${file.name}"`, {
            id: toastId,
          });
        }
      }
    },
    [activeVaultPath, createPdfNode, focusNodeInViewport, getViewportCenterPos]
  );

  const spawnPdfAtCenter = useCallback(() => {
    const pos = getViewportCenterPos(460, 580);
    const created = createPdfNode({ x: pos.x, y: pos.y });
    focusNodeInViewport(created.id);
    toast.success(`Added PDF node "${created.title}" — drop or upload a PDF`);
  }, [createPdfNode, focusNodeInViewport, getViewportCenterPos]);

  const spawnNoteAtCenter = useCallback(() => {
    const pos = getViewportCenterPos(310, 260);
    const note = createFieldNote(undefined, undefined, {
      x: pos.x,
      y: pos.y,
      color: "sage",
    });
    toast.success(`Created "${note.title}"`);
  }, [getViewportCenterPos, createFieldNote]);

  const spawnGoalAtCenter = useCallback(() => {
    const pos = getViewportCenterPos(350, 245);
    const goal = createGoalNode(undefined, undefined, {
      x: pos.x,
      y: pos.y,
    });
    toast.success(`Created goal "${goal.title}"`);
  }, [getViewportCenterPos, createGoalNode]);

  const spawnFlashcardAtCenter = useCallback(() => {
    const pos = getViewportCenterPos(320, 256);
    const fc = createFlashcardDeck(undefined, undefined, {
      x: pos.x,
      y: pos.y,
    });
    toast.success(`Created stack "${fc.title}"`);
  }, [getViewportCenterPos, createFlashcardDeck]);

  // Listen for macOS top menu bar & Command Palette canvas triggers + clipboard image paste
  useEffect(() => {
    if (!active) return;
    const onAddImageEvent = () => {
      pendingImagePosRef.current = null;
      imageInputRef.current?.click();
    };
    const onAddPdfEvent = () => {
      pendingPdfPosRef.current = null;
      pdfInputRef.current?.click();
    };
    const onFitEvent = () => {
      void rf.fitView(FIT_BOARD_OPTIONS);
    };
    const onNewNoteEvent = () => spawnNoteAtCenter();
    const onNewPdfEvent = () => spawnPdfAtCenter();
    const onNewGoalEvent = () => spawnGoalAtCenter();
    const onNewFlashcardEvent = () => spawnFlashcardAtCenter();
    const onFocusNodeEvent = (e: Event) => {
      const detail = (e as CustomEvent<{ nodeId?: string }>).detail;
      const nodeId = detail?.nodeId;
      if (!nodeId) return;
      setSelectedCanvasIds([nodeId]);
      setTimeout(() => focusNodeInViewport(nodeId), 60);
      setTimeout(() => focusNodeInViewport(nodeId), 220);
    };
    const onPaste = (e: ClipboardEvent) => {
      if (isTypingTarget(e.target)) return;
      const files = extractImageFilesFromDataTransfer(e.clipboardData);
      if (files.length === 0) return;
      e.preventDefault();
      void addImageFilesToCanvas(files, null);
    };
    window.addEventListener("superlearn:add-image", onAddImageEvent);
    window.addEventListener("superlearn:add-pdf", onAddPdfEvent);
    window.addEventListener("superlearn:fit-canvas", onFitEvent);
    window.addEventListener("superlearn:new-note", onNewNoteEvent);
    window.addEventListener("superlearn:new-pdf", onNewPdfEvent);
    window.addEventListener("superlearn:new-goal", onNewGoalEvent);
    window.addEventListener("superlearn:new-flashcard", onNewFlashcardEvent);
    window.addEventListener("superlearn:focus-node", onFocusNodeEvent);
    window.addEventListener("paste", onPaste);
    return () => {
      window.removeEventListener("superlearn:add-image", onAddImageEvent);
      window.removeEventListener("superlearn:add-pdf", onAddPdfEvent);
      window.removeEventListener("superlearn:fit-canvas", onFitEvent);
      window.removeEventListener("superlearn:new-note", onNewNoteEvent);
      window.removeEventListener("superlearn:new-pdf", onNewPdfEvent);
      window.removeEventListener("superlearn:new-goal", onNewGoalEvent);
      window.removeEventListener("superlearn:new-flashcard", onNewFlashcardEvent);
      window.removeEventListener("superlearn:focus-node", onFocusNodeEvent);
      window.removeEventListener("paste", onPaste);
    };
  }, [
    active,
    rf,
    spawnNoteAtCenter,
    spawnPdfAtCenter,
    spawnGoalAtCenter,
    spawnFlashcardAtCenter,
    addImageFilesToCanvas,
    focusNodeInViewport,
    setSelectedCanvasIds,
  ]);

  const runForceLayout = useCallback(() => {
    forceArrangeCanvas();
    fitCanvasAfterChange();
    toast.success("Arranged reading tree (L→R · ⌘Z to undo)");
  }, [forceArrangeCanvas, fitCanvasAfterChange]);

  // Spatial directional keyboard jump (Arrow keys / hjkl)
  const jumpSpatialFocus = useCallback(
    (dir: "left" | "right" | "up" | "down") => {
      const cardNodes = rf
        .getNodes()
        .filter((n) => n.type !== "sectionGroup");
      if (cardNodes.length === 0) return;

      const absCenter = (n: Node) => {
        const p = n.parentId ? rf.getNode(n.parentId)?.position : undefined;
        const w = (n.style?.width as number) || 320;
        const h = (n.style?.height as number) || 260;
        return {
          x: n.position.x + (p?.x || 0) + w / 2,
          y: n.position.y + (p?.y || 0) + h / 2,
        };
      };

      const curId = selectedCanvasIds[0];
      const curNode = cardNodes.find((n) => n.id === curId) || cardNodes[0];
      if (!curId) {
        setSelectedCanvasIds([curNode.id]);
        focusNodeInViewport(curNode.id);
        return;
      }

      const origin = absCenter(curNode);
      let best: { id: string; score: number } | null = null;

      for (const cand of cardNodes) {
        if (cand.id === curNode.id) continue;
        const c = absCenter(cand);
        const dx = c.x - origin.x;
        const dy = c.y - origin.y;
        const valid =
          (dir === "right" && dx > 30) ||
          (dir === "left" && dx < -30) ||
          (dir === "down" && dy > 30) ||
          (dir === "up" && dy < -30);
        if (!valid) continue;

        const primary =
          dir === "left" || dir === "right" ? Math.abs(dx) : Math.abs(dy);
        const secondary =
          dir === "left" || dir === "right" ? Math.abs(dy) : Math.abs(dx);
        const score = primary + secondary * 1.8;
        if (!best || score < best.score) {
          best = { id: cand.id, score };
        }
      }

      if (best) {
        setSelectedCanvasIds([best.id]);
        focusNodeInViewport(best.id);
      }
    },
    [rf, selectedCanvasIds, setSelectedCanvasIds, focusNodeInViewport]
  );

  // ========================================================
  // KEYBOARD-FIRST RESEARCH ENGINE BINDINGS + CTRL-Z UNDO
  // ========================================================
  useEffect(() => {
    if (!active) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (readWorkspaceNavigation()) return;
      const mod = e.metaKey || e.ctrlKey;

      // Cmd/Ctrl+L — Research Omnibar anywhere
      if (mod && e.key.toLowerCase() === "l") {
        e.preventDefault();
        setOmnibarOpen(true);
        return;
      }

      // Cmd/Ctrl+Z (Undo) & Cmd/Ctrl+Shift+Z / Ctrl+Y (Redo) outside text inputs
      if (mod && !isTypingTarget(e.target)) {
        if (e.key.toLowerCase() === "z" && !e.shiftKey) {
          e.preventDefault();
          const undone = undo();
          if (undone) toast.info(`Undid: ${undone}`);
          return;
        }
        if (
          (e.key.toLowerCase() === "z" && e.shiftKey) ||
          e.key.toLowerCase() === "y"
        ) {
          e.preventDefault();
          const redone = redo();
          if (redone) toast.info(`Redid: ${redone}`);
          return;
        }
      }

      if (isTypingTarget(e.target)) return;
      if (mod || e.altKey) return;

      const key = e.key;
      const lower = key.toLowerCase();

      // Fast keyboard viewport panning with Shift + Arrow Keys!
      if (e.shiftKey && key.startsWith("Arrow")) {
        e.preventDefault();
        const vp = rf.getViewport();
        const step = 220;
        const dx = key === "ArrowLeft" ? step : key === "ArrowRight" ? -step : 0;
        const dy = key === "ArrowUp" ? step : key === "ArrowDown" ? -step : 0;
        rf.setViewport({ x: vp.x + dx, y: vp.y + dy, zoom: vp.zoom });
        return;
      }

      // Tab / Shift+Tab — rapid typing-first forward/backward concept chaining!
      if (key === "Tab" && selectedCanvasIds[0]) {
        e.preventDefault();
        const created = spawnLinkedNoteFromCard(selectedCanvasIds[0], e.shiftKey);
        focusNodeInViewport(created.id);
        toast.success(
          e.shiftKey ? "Linked premise backwards" : "Chained follow-up note"
        );
        return;
      }

      const hk = appSettings.hotkeys;

      if (key === hk.omnibar || lower === hk.omnibar) {
        e.preventDefault();
        setOmnibarOpen(true);
      } else if (lower === hk.toggleCursor) {
        e.preventDefault();
        const cur = useInvestigationStore.getState().canvasCursorMode;
        const next = cur === "pan" ? "select" : "pan";
        setCanvasCursorMode(next);
        toast.info(
          next === "pan"
            ? "Pan cursor — drag to move canvas"
            : "Select cursor — drag to box-select cards"
        );
      } else if (lower === hk.newNote) {
        e.preventDefault();
        spawnNoteAtCenter();
      } else if (lower === hk.newGoal) {
        e.preventDefault();
        spawnGoalAtCenter();
      } else if (lower === hk.newFlashcard) {
        e.preventDefault();
        spawnFlashcardAtCenter();
      } else if (lower === hk.groupCards) {
        e.preventDefault();
        if (e.shiftKey) {
          handleCollapseIntoArchive(selectedCanvasIds);
        } else {
          const grp = createGroupFromSelection(selectedCanvasIds);
          toast.success(
            selectedCanvasIds.length > 0
              ? `Grouped into "${grp.title}"`
              : `Created section "${grp.title}"`
          );
        }
      } else if (lower === hk.extractQuote) {
        const selText = window.getSelection()?.toString().trim() || "";
        const selSource = sources.find((s) =>
          selectedCanvasIds.includes(s.id)
        );
        if (selText.length >= 4 && selSource) {
          e.preventDefault();
          handleExtractQuote(selSource.id, selText.slice(0, 500));
          window.getSelection()?.removeAllRanges();
        } else if (selSource) {
          e.preventDefault();
          handleExtractQuote(selSource.id, selSource.excerpt);
        } else {
          toast.info("Select a Wikipedia/Web card (or highlight text) then press E");
        }
      } else if (lower === hk.cycleColor && selectedCanvasIds[0]) {
        e.preventDefault();
        cycleCardColor(selectedCanvasIds[0]);
      } else if (lower === hk.toggleCollapse && selectedCanvasIds[0]) {
        e.preventDefault();
        handleToggleCollapse(selectedCanvasIds[0]);
      } else if (lower === hk.linkMode && selectedCanvasIds[0]) {
        e.preventDefault();
        if (connectFromCardId === selectedCanvasIds[0]) {
          setConnectFromCardId(null);
        } else {
          setConnectFromCardId(selectedCanvasIds[0]);
          toast.info("Link mode: click target card to connect");
        }
      } else if (lower === hk.fitBoard) {
        e.preventDefault();
        rf.fitView(FIT_BOARD_OPTIONS);
      } else if (lower === hk.zoomCard && selectedCanvasIds[0]) {
        e.preventDefault();
        focusNodeInViewport(selectedCanvasIds[0]);
      } else if (lower === hk.forceLayout) {
        e.preventDefault();
        if (e.shiftKey) {
          autoArrangeCanvas();
          fitCanvasAfterChange();
          toast.success("Tidy-arranged sections");
        } else {
          runForceLayout();
        }
      } else if (lower === hk.toggleSubgoals) {
        e.preventDefault();
        setSubgoalsHudOpen(!subgoalsHudOpen);
      } else if (key === "?") {
        e.preventDefault();
        setShortcutsOpen(!shortcutsOpen);
      } else if (key === "Enter" && selectedCanvasIds[0]) {
        const id = selectedCanvasIds[0];
        if (notes.some((n) => n.id === id)) {
          e.preventDefault();
          handleOpenNoteEditor(id);
        } else if (sources.some((s) => s.id === id)) {
          e.preventDefault();
          handleOpenSourceInspector(id);
        } else if ((images || []).some((img) => img.id === id)) {
          e.preventDefault();
          handleOpenImageInspector(id);
        } else if ((pdfs || []).some((p) => p.id === id)) {
          e.preventDefault();
          handleOpenPdfInspector(id);
        } else if ((symlinks || []).some((sy) => sy.id === id)) {
          e.preventDefault();
          handleJumpToSymlinkTarget(id);
        } else if (archives.some((a) => a.id === id)) {
          e.preventDefault();
          handleOpenArchiveEditor(id);
        }
      } else if (key === "Escape") {
        if (connectFromCardId || selectedEdgeId || shortcutsOpen) {
          setConnectFromCardId(null);
          setSelectedEdgeId(null);
          setShortcutsOpen(false);
        } else if (activeArchiveId) {
          const curArch = archives.find((a) => a.id === activeArchiveId);
          navigateWorkspace({ archiveId: curArch?.parentArchiveId || null, mode: "canvas" });
        }
      } else if (key === "Backspace" || key === "Delete") {
        if (selectedEdgeId) {
          e.preventDefault();
          removeEvidenceEdge(selectedEdgeId);
          setSelectedEdgeId(null);
          toast.info("Deleted link");
        } else if (selectedCanvasIds[0]) {
          const id = selectedCanvasIds[0];
          e.preventDefault();
          if (groups.some((g) => g.id === id)) {
            deleteGroup(id);
            toast.info("Ungrouped section");
          } else if (sources.some((s) => s.id === id)) {
            removeSource(id);
            toast.info("Removed browser card");
          } else if (notes.some((n) => n.id === id)) {
            deleteFieldNote(id);
            toast.info("Deleted note");
          } else if ((goals || []).some((g) => g.id === id)) {
            deleteGoalNode(id);
            toast.info("Deleted goal node");
          } else if ((flashcards || []).some((f) => f.id === id)) {
            deleteFlashcardDeck(id);
            toast.info("Deleted flashcard stack");
          } else if ((images || []).some((img) => img.id === id)) {
            deleteImageNode(id);
            toast.info("Deleted image");
          } else if ((pdfs || []).some((p) => p.id === id)) {
            deletePdfNode(id);
            toast.info("Deleted PDF");
          } else if ((symlinks || []).some((sy) => sy.id === id)) {
            deleteSymlinkNode(id);
            toast.info("Removed symlink (original preserved)");
          }
          setSelectedCanvasIds([]);
        }
      } else if (["1", "2", "3", "4"].includes(key)) {
        const idx = Number(key) - 1;
        const sg = subgoals[idx];
        if (sg) {
          e.preventDefault();
          setOmnibarOpen(true, sg.hintQuery);
        }
      } else if (key === "ArrowLeft") {
        e.preventDefault();
        jumpSpatialFocus("left");
      } else if (key === "ArrowRight") {
        e.preventDefault();
        jumpSpatialFocus("right");
      } else if (key === "ArrowUp") {
        e.preventDefault();
        jumpSpatialFocus("up");
      } else if (key === "ArrowDown") {
        e.preventDefault();
        jumpSpatialFocus("down");
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    active,
    fitCanvasAfterChange,
    selectedCanvasIds,
    selectedEdgeId,
    connectFromCardId,
    subgoalsHudOpen,
    shortcutsOpen,
    sources,
    notes,
    groups,
    goals,
    flashcards,
    images,
    pdfs,
    symlinks,
    archives,
    activeArchiveId,
    activeVaultPath,
    updatePdfNode,
    addPdfHighlight,
    removePdfHighlight,
    handleExtractPdfQuote,
    handleExtractImageFromPdf,
    handleOpenPdfInspector,
    handleDeletePdf,
    handleJumpToSymlinkTarget,
    handleOpenSymlinkTarget,
    handleDeleteSymlink,
    handleCollapseIntoArchive,
    handleOpenArchiveEditor,
    subgoals,
    undo,
    redo,
    setOmnibarOpen,
    spawnNoteAtCenter,
    spawnGoalAtCenter,
    spawnFlashcardAtCenter,
    spawnLinkedNoteFromCard,
    createGroupFromSelection,
    handleExtractQuote,
    cycleCardColor,
    handleToggleCollapse,
    setConnectFromCardId,
    rf,
    focusNodeInViewport,
    autoArrangeCanvas,
    runForceLayout,
    setSubgoalsHudOpen,
    setShortcutsOpen,
    handleOpenNoteEditor,
    handleOpenSourceInspector,
    handleOpenImageInspector,
    removeEvidenceEdge,
    deleteGroup,
    removeSource,
    deleteFieldNote,
    deleteGoalNode,
    deleteFlashcardDeck,
    deleteImageNode,
    setSelectedCanvasIds,
    setCanvasCursorMode,
    appSettings.hotkeys,
    jumpSpatialFocus,
  ]);

  const completedSubgoals = subgoals.filter((s) => s.completed).length;
  const answeredSubgoals = subgoals.filter(
    (s) => s.answer && s.answer.trim().length > 0
  ).length;

  const startMarqueeGuard = useCallback(() => {
    if (marqueeDraggingRef.current) return;
    marqueeDraggingRef.current = true;
    canvasRootRef.current?.setAttribute("data-marquee-dragging", "true");
    window.getSelection()?.removeAllRanges();
  }, []);

  const endMarqueeGuard = useCallback(() => {
    if (!marqueeDraggingRef.current) return;
    marqueeDraggingRef.current = false;
    canvasRootRef.current?.removeAttribute("data-marquee-dragging");
    if (pendingSelection.current) {
      setSelectedCanvasIds(pendingSelection.current);
      pendingSelection.current = null;
    }
  }, [setSelectedCanvasIds]);

  useEffect(() => {
    const root = canvasRootRef.current;
    const suppressGesture = (event: Event) => {
      if (!marqueeDraggingRef.current) return;
      event.preventDefault();
      event.stopPropagation();
    };
    root?.addEventListener("selectstart", suppressGesture);
    root?.addEventListener("wheel", suppressGesture, { capture: true, passive: false });
    window.addEventListener("pointerup", endMarqueeGuard);
    window.addEventListener("pointercancel", endMarqueeGuard);
    window.addEventListener("blur", endMarqueeGuard);
    return () => {
      root?.removeEventListener("selectstart", suppressGesture);
      root?.removeEventListener("wheel", suppressGesture, true);
      window.removeEventListener("pointerup", endMarqueeGuard);
      window.removeEventListener("pointercancel", endMarqueeGuard);
      window.removeEventListener("blur", endMarqueeGuard);
    };
  }, [endMarqueeGuard]);

  const groupCards = () => {
    const group = createGroupFromSelection(selectedCanvasIds);
    toast.success(`Created "${group.title}"`);
  };
  const hotkeys = appSettings.hotkeys;
  const shortcutHints = [
    { id: "browse", key: hotkeys.omnibar, label: "browse", run: () => setOmnibarOpen(true) },
    { id: "note", key: hotkeys.newNote, label: "note", run: spawnNoteAtCenter },
    { id: "goal", key: hotkeys.newGoal, label: "goal", run: spawnGoalAtCenter },
    { id: "deck", key: hotkeys.newFlashcard, label: "deck", run: spawnFlashcardAtCenter },
    { id: "group", key: hotkeys.groupCards, label: "group", run: groupCards },
    { id: "tree", key: hotkeys.forceLayout, label: "tree", run: runForceLayout },
    { id: "cursor", key: hotkeys.toggleCursor, label: "cursor",
      run: () => setCanvasCursorMode(canvasCursorMode === "pan" ? "select" : "pan") },
  ];
  const quickActions = [
    { id: "select", label: "Select cursor", Icon: MousePointer2,
      pressed: canvasCursorMode === "select", run: () => setCanvasCursorMode("select") },
    { id: "pan", label: "Pan cursor", Icon: Hand,
      pressed: canvasCursorMode === "pan", run: () => setCanvasCursorMode("pan") },
    { id: "undo", label: "Undo (⌘Z)", Icon: Undo2, disabled: historyPastLen === 0, run: contextMenuActions.onUndo },
    { id: "browse", label: `Browse (${hotkeys.omnibar.toUpperCase()})`, Icon: Search,
      run: () => setOmnibarOpen(true, "", null, "wikipedia", null) },
    { id: "sentences", label: "In Sentence search", Icon: MessageSquareQuote,
      run: () => setOmnibarOpen(true, "", null, "sentences", null) },
    { id: "note", label: `New note (${hotkeys.newNote.toUpperCase()})`, Icon: Plus, run: spawnNoteAtCenter },
    { id: "goal", label: `New goal (${hotkeys.newGoal.toUpperCase()})`, Icon: Target, run: spawnGoalAtCenter },
    { id: "deck", label: `New flashcard stack (${hotkeys.newFlashcard.toUpperCase()})`,
      Icon: Layers, run: spawnFlashcardAtCenter },
    { id: "image", label: "Add image (or paste ⌘V)", Icon: ImagePlus,
      run: () => { pendingImagePosRef.current = null; imageInputRef.current?.click(); } },
    { id: "pdf", label: "Add PDF node (or drag a .pdf onto canvas)", Icon: FileUp,
      run: spawnPdfAtCenter },
    { id: "group", label: `Group selected cards (${hotkeys.groupCards.toUpperCase()})`, Icon: FolderPlus, run: groupCards },
    { id: "archive", label: `Collapse selection into Archive (⇧${hotkeys.groupCards.toUpperCase()})`,
      Icon: Archive, run: () => handleCollapseIntoArchive(selectedCanvasIds) },
    { id: "organize", label: "Organize canvas with AI", Icon: Sparkles, run: () => setAiOrganizeOpen(true) },
    { id: "tree", label: `Arrange reading tree (${hotkeys.forceLayout.toUpperCase()})`, Icon: Orbit, run: runForceLayout },
    { id: "fit", label: `Fit board (${hotkeys.fitBoard.toUpperCase()})`, Icon: Maximize2, run: contextMenuActions.onFitBoard },
  ].filter(({ id }) => appSettings.canvasButtons.includes(id));

  return (
    <div
      ref={canvasRootRef}
      data-cursor-mode={canvasCursorMode}
      onDragOver={(e) => {
        if (e.dataTransfer?.types?.includes("Files")) {
          e.preventDefault();
          e.dataTransfer.dropEffect = "copy";
        }
      }}
      onDrop={(e) => {
        const pdfFiles = extractPdfFilesFromDataTransfer(e.dataTransfer);
        const imageFiles = extractImageFilesFromDataTransfer(e.dataTransfer);
        if (pdfFiles.length === 0 && imageFiles.length === 0) return;
        e.preventDefault();
        const pos = rf.screenToFlowPosition({ x: e.clientX, y: e.clientY });
        if (pdfFiles.length > 0) {
          void addPdfFilesToCanvas(pdfFiles, {
            x: Math.round(pos.x - 220),
            y: Math.round(pos.y - 260),
          });
        }
        if (imageFiles.length > 0) {
          void addImageFilesToCanvas(imageFiles, {
            x: Math.round(pos.x - 160),
            y: Math.round(pos.y - 120),
          });
        }
      }}
      className={cn(
        "relative h-full w-full bg-[#f6f6f7]",
        canvasCursorMode === "pan"
          ? "[&_.react-flow__pane]:cursor-grab [&_.react-flow__pane:active]:cursor-grabbing"
          : "[&_.react-flow__pane]:cursor-default"
      )}
    >
      <input
        ref={imageInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          const files = e.target.files ? Array.from(e.target.files) : [];
          const pos = pendingImagePosRef.current;
          pendingImagePosRef.current = null;
          void addImageFilesToCanvas(files, pos);
          if (imageInputRef.current) imageInputRef.current.value = "";
        }}
      />
      <input
        ref={pdfInputRef}
        type="file"
        accept="application/pdf,.pdf"
        multiple
        className="hidden"
        onChange={(e) => {
          const files = e.target.files ? Array.from(e.target.files) : [];
          const pos = pendingPdfPosRef.current;
          pendingPdfPosRef.current = null;
          void addPdfFilesToCanvas(files, pos);
          if (pdfInputRef.current) pdfInputRef.current.value = "";
        }}
      />
      {/* Top-Left Collapsible Folder Subgoals HUD (with optional answers) */}
      <div className={cn(
        "absolute left-3.5 z-20 flex flex-col items-start gap-2",
        currentArchiveObj ? "top-14" : "top-3.5"
      )}>
        {!subgoalsHudOpen ? (
          <button
            type="button"
            onClick={() => setSubgoalsHudOpen(true)}
            className="inline-flex items-center gap-2 rounded-lg border border-zinc-200 bg-white/95 px-2.5 py-1.5 text-xs font-medium text-zinc-700 shadow-xs backdrop-blur transition-colors hover:text-zinc-950"
          >
            <Target className="h-3.5 w-3.5 text-zinc-500" />
            <span>
              Subgoals {completedSubgoals}/{subgoals.length}
            </span>
            {answeredSubgoals > 0 && (
              <span className="rounded bg-emerald-50 px-1 py-0.5 font-mono text-[9.5px] text-emerald-700">
                {answeredSubgoals} ans
              </span>
            )}
            <kbd className="rounded bg-zinc-100 px-1 font-mono text-[10px] text-zinc-400">
              s
            </kbd>
          </button>
        ) : (
          <div className="w-[310px] rounded-xl border border-zinc-200/90 bg-white/95 p-3 shadow-sm backdrop-blur">
            <div className="mb-2 flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-800">
                <Target className="h-3.5 w-3.5 text-zinc-500" />
                <span>
                  Subgoals ({completedSubgoals}/{subgoals.length})
                </span>
                {answeredSubgoals > 0 && (
                  <span className="rounded bg-emerald-50 px-1.5 py-0.5 font-mono text-[9.5px] font-medium text-emerald-700">
                    {answeredSubgoals} answered
                  </span>
                )}
              </div>
              <button
                type="button"
                title="Hide subgoals (S)"
                onClick={() => setSubgoalsHudOpen(false)}
                className="rounded p-0.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="max-h-[320px] space-y-1.5 overflow-y-auto pr-0.5">
              {subgoals.length === 0 && (
                <p className="py-2 text-center text-[11px] text-zinc-400">
                  No subgoals on this folder yet.
                </p>
              )}
              {subgoals.map((sg, idx) => {
                const hasAnswer = Boolean(
                  sg.answer && sg.answer.trim().length > 0
                );
                const isAnswerOpen = Boolean(expandedHudAnswerIds[sg.id]);

                return (
                  <ContextMenu key={sg.id}>
                    <ContextMenuTrigger asChild>
                      <div className="group rounded-lg px-1.5 py-1.5 hover:bg-zinc-50">
                        <div className="flex items-start gap-2">
                          <button
                            type="button"
                            aria-label={`Toggle ${sg.code}`}
                            aria-pressed={sg.completed}
                            onClick={() =>
                              toggleSubgoal(sg.id, activeArchiveId)
                            }
                            className={cn(
                              "mt-0.5 flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded border transition-colors",
                              sg.completed
                                ? "border-zinc-900 bg-zinc-900 text-white"
                                : "border-zinc-300 bg-white hover:border-zinc-500"
                            )}
                          >
                            {sg.completed && <Check className="h-2.5 w-2.5" />}
                          </button>

                          <div className="min-w-0 flex-1">
                            <button
                              type="button"
                              onClick={() =>
                                setOmnibarOpen(true, sg.hintQuery || sg.title)
                              }
                              className="w-full text-left"
                              title={`Press ${idx + 1} to search Wikipedia/arXiv for this subgoal`}
                            >
                              <p
                                className={cn(
                                  "text-[11.5px] font-medium leading-snug text-zinc-800",
                                  sg.completed && "text-zinc-400 line-through"
                                )}
                              >
                                {sg.title}
                              </p>
                            </button>

                            <div className="mt-1 flex items-center gap-1.5">
                              <button
                                type="button"
                                aria-label={
                                  hasAnswer
                                    ? `Edit HUD answer for ${sg.code}`
                                    : `Add HUD answer for ${sg.code}`
                                }
                                onClick={() =>
                                  setExpandedHudAnswerIds((prev) => ({
                                    ...prev,
                                    [sg.id]: !prev[sg.id],
                                  }))
                                }
                                className={cn(
                                  "inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium transition-colors",
                                  hasAnswer
                                    ? "bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                                    : "text-zinc-400 hover:bg-zinc-200/70 hover:text-zinc-700"
                                )}
                              >
                                {hasAnswer ? (
                                  <>
                                    <MessageSquareText className="h-2.5 w-2.5" />
                                    {isAnswerOpen ? "Hide answer" : "Answered"}
                                  </>
                                ) : (
                                  <>
                                    <MessageSquarePlus className="h-2.5 w-2.5" />
                                    {isAnswerOpen ? "Close" : "+ Answer"}
                                  </>
                                )}
                              </button>
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() =>
                              setOmnibarOpen(true, sg.hintQuery || sg.title)
                            }
                            title={`Search "${sg.hintQuery || sg.title}" (key ${idx + 1})`}
                            className="inline-flex shrink-0 items-center gap-0.5 rounded px-1 py-0.5 font-mono text-[10px] text-zinc-400 opacity-60 transition-opacity hover:bg-zinc-200/70 hover:text-zinc-900 group-hover:opacity-100"
                          >
                            <Search className="h-2.5 w-2.5" />
                            {idx + 1}
                          </button>
                        </div>

                        {hasAnswer && !isAnswerOpen && (
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedHudAnswerIds((prev) => ({
                                ...prev,
                                [sg.id]: true,
                              }))
                            }
                            className="mt-1.5 ml-5 block w-[calc(100%-1.25rem)] rounded-md bg-emerald-50/70 px-2 py-1 text-left text-[10.5px] leading-snug text-zinc-700 line-clamp-2 hover:bg-emerald-50"
                          >
                            {sg.answer}
                          </button>
                        )}

                        {isAnswerOpen && (
                          <div className="mt-1.5 ml-5 space-y-1">
                            <textarea
                              aria-label={`HUD answer for ${sg.code}`}
                              rows={2}
                              value={sg.answer || ""}
                              onChange={(e) =>
                                updateFolderSubgoal(
                                  sg.id,
                                  { answer: e.target.value },
                                  activeArchiveId
                                )
                              }
                              placeholder="Optional answer (leave blank if just an open question)..."
                              className="w-full resize-none rounded-md border border-zinc-200 bg-white px-2 py-1 text-[11px] leading-relaxed text-zinc-800 placeholder:text-zinc-400 focus:border-emerald-400 focus:outline-none"
                            />
                            {hasAnswer && (
                              <div className="flex justify-end">
                                <button
                                  type="button"
                                  onClick={() => {
                                    updateFolderSubgoal(
                                      sg.id,
                                      { answer: "" },
                                      activeArchiveId
                                    );
                                    setExpandedHudAnswerIds((prev) => ({
                                      ...prev,
                                      [sg.id]: false,
                                    }));
                                  }}
                                  className="text-[10px] text-zinc-400 hover:text-red-600"
                                >
                                  Clear answer
                                </button>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    </ContextMenuTrigger>
                    <ContextMenuContent>
                      <ContextMenuItem
                        onSelect={() =>
                          setOmnibarOpen(true, sg.hintQuery || sg.title)
                        }
                      >
                        <Search className="h-3.5 w-3.5 text-blue-600" />
                        Search &ldquo;{sg.hintQuery || sg.title}&rdquo;
                      </ContextMenuItem>
                      <ContextMenuItem
                        onSelect={() => toggleSubgoal(sg.id, activeArchiveId)}
                      >
                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                        {sg.completed ? "Mark incomplete" : "Mark completed"}
                      </ContextMenuItem>
                      <ContextMenuItem
                        onSelect={() =>
                          setExpandedHudAnswerIds((prev) => ({
                            ...prev,
                            [sg.id]: true,
                          }))
                        }
                      >
                        <MessageSquarePlus className="h-3.5 w-3.5 text-emerald-600" />
                        {hasAnswer ? "Edit answer" : "Add optional answer"}
                      </ContextMenuItem>
                      <ContextMenuItem
                        onSelect={() => {
                          const created = createGoalNode(sg.title, [
                            sg.description || sg.title,
                            `Key evidence for ${sg.code}`,
                          ]);
                          toast.success(`Created goal "${created.title}"`);
                          focusNodeInViewport(created.id);
                        }}
                      >
                        <Target className="h-3.5 w-3.5 text-amber-600" />
                        Spawn Goal card on canvas
                      </ContextMenuItem>
                    </ContextMenuContent>
                  </ContextMenu>
                );
              })}
            </div>

            {/* Quick inline add subgoal */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!hudNewSubgoal.trim()) return;
                addFolderSubgoal(hudNewSubgoal.trim(), undefined, activeArchiveId);
                setHudNewSubgoal("");
              }}
              className="mt-2 flex items-center gap-1 rounded-lg border border-dashed border-zinc-200 bg-zinc-50/60 px-2 py-1"
            >
              <Plus className="h-3 w-3 shrink-0 text-zinc-400" />
              <input
                aria-label="Add subgoal in HUD"
                value={hudNewSubgoal}
                onChange={(e) => setHudNewSubgoal(e.target.value)}
                placeholder="Add subgoal..."
                className="min-w-0 flex-1 bg-transparent text-[11px] text-zinc-800 placeholder:text-zinc-400 focus:outline-none"
              />
            </form>

            <div className="mt-2.5 flex items-center justify-between border-t border-zinc-100 pt-2">
              <button
                type="button"
                onClick={() => setOmnibarOpen(true)}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-zinc-600 hover:text-zinc-950"
              >
                <Search className="h-3 w-3" />
                Browse page
                <kbd className="ml-0.5 rounded bg-zinc-100 px-1 font-mono text-[9px] text-zinc-400">
                  /
                </kbd>
              </button>

              <button
                type="button"
                onClick={() => {
                  if (activeArchiveId) {
                    setSelectedItem({ type: "archive", id: activeArchiveId });
                  } else {
                    setSelectedItem({ type: "folder", id: activeCaseId });
                  }
                  setRightPanelOpen(true);
                }}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-zinc-800 hover:text-zinc-950"
              >
                <SlidersHorizontal className="h-3 w-3" />
                Metadata
              </button>
            </div>
          </div>
        )}

        {connectFromCardId && (
          <div className="inline-flex items-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-800 shadow-xs">
            <Link2 className="h-3.5 w-3.5" />
            Click target card to link · Esc to cancel
          </div>
        )}
      </div>

      {/* Top-Center Archive Breadcrumb Bar when zoomed inside an Archive folder */}
      {currentArchiveObj && (
        <div
          data-testid="archive-breadcrumb-bar"
          className="absolute left-1/2 top-3.5 z-20 flex max-w-[calc(100%-1.75rem)] -translate-x-1/2 items-center gap-1.5 whitespace-nowrap rounded-full border border-[#d6c6a8] bg-[#fcfaf4]/95 px-3 py-1.5 text-xs shadow-sm backdrop-blur"
        >
          <button
            type="button"
            aria-label="Zoom out to parent canvas"
            onClick={() =>
              navigateWorkspace({ archiveId: currentArchiveObj.parentArchiveId || null, mode: "canvas" })
            }
            className="inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium text-zinc-700 transition-colors hover:bg-amber-900/10 hover:text-zinc-950"
          >
            <ArrowLeft className="h-3 w-3" />
            Back
          </button>

          <span className="h-3.5 w-px bg-[#dfd3bc]" />

          <button
            type="button"
            onClick={() => navigateWorkspace({ archiveId: null, mode: "canvas" })}
            className="shrink-0 rounded px-1.5 py-0.5 text-[11px] font-medium text-zinc-500 hover:bg-black/5 hover:text-zinc-900"
          >
            Root Canvas
          </button>

          <div className="flex min-w-0 items-center gap-1 overflow-x-auto [scrollbar-width:none]">
          {archiveBreadcrumbs.map((crumb, idx) => {
            const isCurrent = idx === archiveBreadcrumbs.length - 1;
            return (
              <div key={crumb.id} className="flex min-w-0 items-center gap-1">
                <ChevronRight className="h-3 w-3 text-zinc-400" />
                <button
                  type="button"
                  disabled={isCurrent}
                  onClick={() => navigateWorkspace({ archiveId: crumb.id, mode: "canvas" })}
                  className={cn(
                    "inline-flex min-w-0 items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium",
                    isCurrent
                      ? "bg-[#efe5d1] font-semibold text-[#5f4927]"
                      : "text-zinc-600 hover:bg-black/5 hover:text-zinc-950"
                  )}
                >
                  <Archive className="h-3 w-3 shrink-0" />
                  <span className="max-w-[140px] truncate" title={crumb.title}>{crumb.title}</span>
                </button>
              </div>
            );
          })}
          </div>

          <span className="h-3.5 w-px bg-[#dfd3bc]" />

          <button
            type="button"
            onClick={() => handleOpenArchiveEditor(currentArchiveObj.id)}
            className="shrink-0 rounded-full bg-zinc-900 px-2.5 py-0.5 text-[10.5px] font-medium text-white hover:bg-zinc-800"
          >
            Edit summary
          </button>
        </div>
      )}

      <div data-archive-scope={activeArchiveId || "root"} className="h-full w-full">
      <CanvasFlowLayer
        scope={scope}
        storeNodes={storeNodes}
        getEdges={getEdges}
        isDraggingRef={isDraggingRef}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        connectionMode={ConnectionMode.Loose}
        onNodesChange={onNodesChange}
        onNodeDragStart={onNodeDragStart}
        onNodeDragStop={onNodeDragStop}
        onConnect={onConnect}
        onNodeClick={onNodeClick}
        onPaneContextMenu={onPaneContextMenu}
        onNodeContextMenu={onNodeContextMenu}
        onSelectionContextMenu={onSelectionContextMenu}
        onEdgeContextMenu={onEdgeContextMenu}
        onEdgeClick={(_, edge) => {
          setContextMenu(null);
          setSelectedEdgeId(edge.id);
        }}
        onPaneClick={() => {
          setContextMenu(null);
          setSelectedEdgeId(null);
          setConnectFromCardId(null);
        }}
        panOnDrag={
          canvasCursorMode === "pan" ? true : SELECT_MODE_PAN_BUTTONS
        }
        selectionOnDrag={canvasCursorMode === "select"}
        onSelectionStart={startMarqueeGuard}
        onSelectionEnd={endMarqueeGuard}
        autoPanOnSelection={false}
        onInit={() => setViewportReady(true)}
        deleteKeyCode={null}
        selectionKeyCode={null}
        multiSelectionKeyCode={active ? MULTI_SELECTION_KEYS : null}
        selectionMode={SelectionMode.Partial}
        panOnScroll
        panOnScrollSpeed={appSettings.panScrollSpeed}
        zoomOnPinch
        minZoom={0.2}
        maxZoom={1.75}
        proOptions={PRO_OPTIONS}
      >
        {appSettings.canvasGridVariant !== "none" && (
          <Background
            variant={
              appSettings.canvasGridVariant === "lines"
                ? BackgroundVariant.Lines
                : appSettings.canvasGridVariant === "cross"
                ? BackgroundVariant.Cross
                : BackgroundVariant.Dots
            }
            gap={appSettings.canvasGridGap}
            size={1}
            color="#d4d4d8"
          />
        )}
        <Controls position="bottom-left" showInteractive={false} fitViewOptions={FIT_BOARD_OPTIONS} />
      </CanvasFlowLayer>
      </div>

      <Popover open={active && shortcutsOpen} onOpenChange={setShortcutsOpen}>
        <PopoverAnchor asChild>
          <div className="pointer-events-none absolute inset-x-9 bottom-3.5 z-20 flex flex-col items-center gap-2 sm:inset-x-14">
            {appSettings.showBottomHints && appSettings.canvasHints.length > 0 && (
              <div
                data-testid="canvas-shortcut-bar"
                className="pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-x-3 gap-y-1 rounded-2xl border border-zinc-200 bg-white/95 px-3 py-1.5 font-mono text-[11px] text-zinc-500 shadow-xs"
              >
                {shortcutHints.filter(({ id }) => appSettings.canvasHints.includes(id)).map(
                  ({ id, key, label, run }) => (
                    <KeyHint key={id} k={key} label={label} onClick={run} />
                  )
                )}
                {appSettings.canvasHints.includes("keys") && (
                  <PopoverTrigger asChild>
                    <button type="button" className="inline-flex items-center gap-1 hover:text-zinc-950">
                      <kbd className="rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] text-zinc-700">?</kbd>
                      keys
                    </button>
                  </PopoverTrigger>
                )}
              </div>
            )}
            {quickActions.length > 0 && (
              <div
                data-testid="canvas-action-bar"
                className="pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-0.5 rounded-lg border border-zinc-200 bg-white/95 p-1 shadow-xs"
              >
                {quickActions.map(({ id, label, Icon, run, pressed, disabled }) => (
                  <Tooltip key={id}>
                    <TooltipTrigger asChild>
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label={label}
                        aria-pressed={pressed}
                        disabled={disabled}
                        onClick={run}
                        className={cn(
                          "h-7 w-7",
                          pressed && "bg-zinc-900 text-white hover:bg-zinc-800 hover:text-white"
                        )}
                      >
                        <Icon className="h-3.5 w-3.5" />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>{label}</TooltipContent>
                  </Tooltip>
                ))}
              </div>
            )}
          </div>
        </PopoverAnchor>
            <PopoverContent align="center" sideOffset={12} className="max-h-[70vh] w-80 max-w-[calc(100vw-1rem)] overflow-y-auto p-3">
              <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-zinc-900">
                <Keyboard className="h-3.5 w-3.5" />
                Keyboard Research Machine
              </div>
              <div className="space-y-1.5 text-[11px]">
                <ShortcutRow k="/ or ⌘L" desc="Append Wikipedia / arXiv / URL" />
                <ShortcutRow k="n" desc="New personal note card" />
                <ShortcutRow k="t" desc="New Goal / TODO checklist node" />
                <ShortcutRow k="d" desc="New 3D Flashcard stack node" />
                <ShortcutRow k="Tab / ⇧Tab" desc="Chain next / backwards premise note" />
                <ShortcutRow k="g" desc="Group selected cards into section" />
                <ShortcutRow k="⇧G" desc="Collapse selection into Archive note" />
                <ShortcutRow k="e" desc="Extract highlight / excerpt to note" />
                <ShortcutRow k="c" desc="Cycle pastel card color" />
                <ShortcutRow k="l" desc="Link selected card to target" />
                <ShortcutRow k="Enter" desc="Open selected card in side sheet" />
                <ShortcutRow k="m" desc="Collapse / expand selected card" />
                <ShortcutRow k="a / ⇧A" desc="Sequential L→R tree / tidy grid" />
                <ShortcutRow k="⌘Z / ⌘⇧Z" desc="Undo / Redo any canvas action" />
                <ShortcutRow k="1 – 4" desc="Search subgoal 1–4 directly" />
                <ShortcutRow k="← ↑ ↓ → / ⇧Arrows" desc="Jump focus / fast pan canvas" />
                <ShortcutRow k="f / z" desc="Fit board / zoom to card" />
                <ShortcutRow
                  k={appSettings.hotkeys.toggleCursor.toUpperCase()}
                  desc="Cursor"
                />
                <ShortcutRow k="⌘," desc="Open Settings panel" />
                <ShortcutRow k="Right-click" desc="Context menu on board, cards, links" />
              </div>
            </PopoverContent>
      </Popover>

      {active && (
        <>
          {/* Spotlight Browser Omnibar */}
          <ResearchOmnibar
            onCardSpawned={focusNodeInViewport}
            getDefaultSpawnPos={() => getViewportCenterPos(430, 410)}
          />

          {/* AI Canvas Organizer Dialog */}
          <AiOrganizeDialog
            onApplied={() =>
              fitCanvasAfterChange()
            }
          />

          {/* Complete Cursor Right-Click Context Menu */}
          <CanvasContextMenu
            target={contextMenu}
            onClose={() => setContextMenu(null)}
            actions={contextMenuActions}
          />

          {/* Symlink Destination Picker Modal */}
          {symlinkPickerTarget && (
            <SymlinkDestinationModal
              targetTitle={symlinkPickerTarget.title}
              onClose={() => setSymlinkPickerTarget(null)}
              onPick={(destCaseId, destArchiveId, destLabel) => {
                const created = createSymlinkNode(
                  symlinkPickerTarget.kind,
                  symlinkPickerTarget.nodeId,
                  {
                    targetCaseId: activeCaseId,
                    destCaseId,
                    destArchiveId,
                  }
                );
                setSymlinkPickerTarget(null);
                if (created) {
                  toast.success(`Symlinked "${symlinkPickerTarget.title}" into ${destLabel}`);
                }
              }}
            />
          )}
        </>
      )}
    </div>
  );
}

function SymlinkDestinationModal({
  targetTitle,
  onClose,
  onPick,
}: {
  targetTitle: string;
  onClose: () => void;
  onPick: (destCaseId: string, destArchiveId: string | null, destLabel: string) => void;
}) {
  const cases = useInvestigationStore((s) => s.cases);
  const sessions = useInvestigationStore((s) => s.sessions);
  const activeCaseId = useInvestigationStore((s) => s.activeCaseId);
  const activeArchiveId = useInvestigationStore((s) => s.activeArchiveId);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4 backdrop-blur-xs"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-zinc-200 px-4 py-3">
          <div className="flex min-w-0 items-center gap-2">
            <Link2 className="h-4 w-4 shrink-0 text-indigo-600" />
            <div className="min-w-0">
              <h3 className="truncate text-sm font-semibold text-zinc-900">
                Symlink to Folder or Archive
              </h3>
              <p className="truncate text-[11px] text-zinc-500">
                Create a live pointer to &ldquo;{targetTitle}&rdquo;
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="max-h-80 space-y-1 overflow-y-auto p-3">
          {cases.map((c) => {
            const sess = sessions[c.id];
            const archs = sess?.archives || [];
            const isCurRoot = c.id === activeCaseId && activeArchiveId === null;
            return (
              <div key={c.id} className="space-y-0.5">
                <button
                  type="button"
                  onClick={() => onPick(c.id, null, c.title)}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs font-medium text-zinc-800 transition-colors hover:bg-indigo-50 hover:text-indigo-900"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <FolderPlus className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
                    <span className="truncate">{c.title}</span>
                  </span>
                  {isCurRoot && (
                    <span className="rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] text-zinc-500">
                      Current
                    </span>
                  )}
                </button>
                {archs.map((a) => {
                  const isCurArch = c.id === activeCaseId && activeArchiveId === a.id;
                  return (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => onPick(c.id, a.id, `${c.title} / ${a.title}`)}
                      className="flex w-full items-center justify-between rounded-lg py-1.5 pr-2.5 pl-7 text-left text-xs text-zinc-700 transition-colors hover:bg-indigo-50 hover:text-indigo-900"
                    >
                      <span className="flex min-w-0 items-center gap-1.5">
                        <Archive className="h-3 w-3 shrink-0 text-amber-600" />
                        <span className="truncate">{a.title}</span>
                      </span>
                      {isCurArch && (
                        <span className="rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] text-zinc-500">
                          Current
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// Cards with fixed side handles can enter React Flow's viewport culling before
// their first DOM measurement. Goal and archive ports still need measuring.
function seedCardBounds(node: Node): Node {
  if (
    node.type !== "browserCard" &&
    node.type !== "noteCard" &&
    node.type !== "flashcardCard" &&
    node.type !== "imageCard" &&
    node.type !== "pdfCard" &&
    node.type !== "symlinkCard"
  ) {
    return node;
  }
  const width = Number(node.style?.width);
  const height = Number(node.style?.height);
  if (!(width > 0 && height > 0)) return node;
  return {
    ...node,
    initialWidth: width,
    initialHeight: height,
    handles: [
      { id: "left", type: "source", position: Position.Left, x: 0, y: height / 2 - 0.5 },
      { id: "right", type: "source", position: Position.Right, x: width - 1, y: height / 2 - 0.5 },
      { id: "top", type: "source", position: Position.Top, x: width / 2 - 0.5, y: 0 },
      { id: "bottom", type: "source", position: Position.Bottom, x: width / 2 - 0.5, y: height - 1 },
    ],
  };
}

function CanvasFlowLayer({
  scope,
  storeNodes,
  getEdges,
  isDraggingRef,
  onNodesChange,
  ...flowProps
}: Omit<ReactFlowProps, "nodes" | "edges"> & {
  scope: string;
  storeNodes: Node[];
  getEdges: (nodes: Node[]) => Edge[];
  isDraggingRef: { current: boolean };
}) {
  const largeCanvas = storeNodes.length > LARGE_CANVAS_SIZE;
  const initialNodes = useMemo(() => largeCanvas ? storeNodes.map(seedCardBounds) : storeNodes,
    [largeCanvas, storeNodes]);
  const [flow, setFlow] = useState(() => ({ scope, nodes: initialNodes }));
  const liveNodes = flow.scope === scope ? flow.nodes : initialNodes;

  useLayoutEffect(() => {
    setFlow((previous) => {
      if (previous.scope !== scope) return { scope, nodes: initialNodes };
      if (isDraggingRef.current) return previous;
      const previousById = new Map(previous.nodes.map((node) => [node.id, node]));
      const nodes = initialNodes.map((node) => {
        const old = previousById.get(node.id);
        if (!old) return node;
        const sameStyle = shallow(old.style, node.style);
        const sameData = shallow(old.data, node.data);
        const samePosition = shallow(old.position, node.position);
        if (sameStyle && sameData && samePosition && old.selected === node.selected &&
            old.type === node.type && old.parentId === node.parentId && !old.dragging) {
          return old;
        }
        const sameSize = old.style?.width === node.style?.width &&
          old.style?.height === node.style?.height;
        const measured = sameSize ? old.measured : undefined;
        return {
          ...node,
          data: sameData ? old.data : node.data,
          style: sameStyle ? old.style : node.style,
          handles: measured ? undefined : node.handles,
          measured,
        };
      });
      return { scope, nodes };
    });
  }, [initialNodes, isDraggingRef, scope]);

  const onLiveChange = useCallback((changes: NodeChange[]) => {
    setFlow((previous) => {
      const nodes = applyNodeChanges(changes, previous.scope === scope ? previous.nodes : initialNodes);
      if (!largeCanvas || !changes.some((change) => change.type === "dimensions")) {
        return { scope, nodes };
      }
      return {
        scope,
        nodes: nodes.map((node) => {
          // React Flow has replaced the estimated handle locations with DOM measurements.
          if (!node.handles || !node.measured?.width || !node.measured.height) return node;
          return { ...node, handles: undefined };
        }),
      };
    });
    onNodesChange?.(changes);
  }, [initialNodes, largeCanvas, onNodesChange, scope]);
  const edges = useMemo(() => getEdges(liveNodes), [getEdges, liveNodes]);
  const overview = useStore((state) => largeCanvas && state.transform[2] < READER_DETAIL_ZOOM);

  return (
    <CanvasReaderDetail.Provider value={overview ? "overview" : largeCanvas ? "visible" : "full"}>
      <ReactFlow
        {...flowProps}
        nodes={liveNodes}
        edges={edges}
        onNodesChange={onLiveChange}
        onlyRenderVisibleElements={largeCanvas}
      />
    </CanvasReaderDetail.Provider>
  );
}

function KeyHint({
  k,
  label,
  onClick,
}: {
  k: string;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex items-center gap-1 transition-colors hover:text-zinc-950"
    >
      <kbd className="rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] text-zinc-700">
        {k}
      </kbd>
      <span>{label}</span>
    </button>
  );
}

function ShortcutRow({ k, desc }: { k: string; desc: string }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-zinc-500">{desc}</span>
      <kbd className="shrink-0 rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-[10px] text-zinc-700">
        {k}
      </kbd>
    </div>
  );
}

export const SpatialResearchCanvas = memo(function SpatialResearchCanvas({
  active = true,
}: { active?: boolean }) {
  return (
    <ReactFlowProvider>
      <SpatialCanvasInner active={active} />
    </ReactFlowProvider>
  );
});
