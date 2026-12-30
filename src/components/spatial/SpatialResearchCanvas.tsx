import { readSourceSelection } from "@/plugins/passages/sourceSelection";
import { availableSplitRules, getSplitInput, SPLIT_HEIGHT, SPLIT_RULES, SPLIT_WIDTH } from "@/plugins/functions/splitRules";
import type { SplitNodeData } from "@/plugins/functions/SplitSpatialNode";
import { BookmarkTray } from "./BookmarkTray";
import { BOOKMARK_WIDTH, BOOKMARK_HEIGHT, listBookmarks, resolveBookmarkTarget, resolveSymlinkTarget } from "@/lib/bookmarks";
import { GRAPH_CHART_TYPES, GRAPH_DISPLAY_TOGGLES, graphDisplayEnabled, GRAPH_HEIGHT, GRAPH_WIDTH } from "@/plugins/charts/chartActions";
import type { GraphNodeData } from "@/plugins/charts/GraphSpatialNode";
import { CHAT_SKILLS } from "@/lib/chatSkills";
import { ChatSpatialNode, type ChatNodeData } from "./ChatSpatialNode";
import { getChatResults } from "@/lib/chatContext";
import { generateChatResponse } from "@/services/chatGeneration";
import { canScrollHorizontally, getHorizontalWheelDelta } from "@/lib/stackScroll";
import { dispatchResearchCanvasAction, runCommandAction, type ResearchCanvasAction } from "@/lib/commandActions";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { StackNoteNode, StackRingContext, type StackMember, type StackNoteData } from "./StackNoteNode";
import { AggregatedSubgoals, countAggregatedSubgoals } from "./AggregatedSubgoals";
import { collectVaultSubgoalGroups } from "@/lib/noteSubgoals";
import {
  analyzeCanvasDeletionImpact,
  findBrokenAggregators,
  type CanvasDeletionImpact,
} from "@/lib/aggregators";
import { CanvasDeleteWarningDialog } from "@/components/research/CanvasDeleteWarningDialog";
import { getPdfBounds, getWikipediaChapters, parsePdfRanges } from "@/lib/sourceViews";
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
  ChartColumn,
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
import { fetchUrlArticle, isTauriRuntime, readDroppedPdf } from "@/services/tauriBridge";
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
import { PaperCitationsDialog } from "./PaperCitationsDialog";
import { AiOrganizeDialog } from "./AiOrganizeDialog";
import { AiCanvasCommandModal } from "./AiCanvasCommandModal";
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

import { kernel } from "@/kernel";
import { bootstrapSuperLearnKernel } from "@/plugins";
import {
  EDGE_COLORS,
  EMPTY_ARCHIVES,
  EMPTY_FLASHCARDS,
  EMPTY_GOALS,
  EMPTY_IMAGES,
  EMPTY_PDFS,
  EMPTY_SUBGOALS,
  EMPTY_SYMLINKS,
  FIT_BOARD_OPTIONS,
  KeyHint,
  LARGE_CANVAS_SIZE,
  MULTI_SELECTION_KEYS,
  PRO_OPTIONS,
  READER_DETAIL_ZOOM,
  SELECT_MODE_PAN_BUTTONS,
  ShortcutRow,
  edgeTypes,
  isTypingTarget,
} from "./canvas/constants";
import { CanvasFlowLayer } from "./canvas/CanvasFlowLayer";
import { SymlinkDestinationModal } from "./canvas/SymlinkDestinationModal";
import { SubgoalsHudOverlay } from "./canvas/SubgoalsHudOverlay";
import { ArchiveBreadcrumbBar } from "./canvas/ArchiveBreadcrumbBar";

bootstrapSuperLearnKernel();
const nodeTypes = kernel.nodes.getFlowNodeTypes();
const STACK_WHEEL_IDLE_MS = 280;

const EMPTY_FUNCTIONS: NonNullable<import("@/types/investigation").CaseSessionState["functions"]> = [];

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
  const graphs = useInvestigationStore((s) => s.getActiveSession().graphs);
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
  const session = useInvestigationStore((s) => s.getActiveSession());
  const functions = session.functions || EMPTY_FUNCTIONS;
  const createStack = useInvestigationStore((s) => s.createStack);
  const setStackMember = useInvestigationStore((s) => s.setStackMember);
  const releaseStackMember = useInvestigationStore((s) => s.removeCardFromStack);
  const [stackRing, setStackRing] = useState<{ id: string; unlocked: boolean } | null>(null);
  const stackRingRef = useRef<typeof stackRing>(null);
  const hoveredStackRef = useRef<string | null>(null);
  const ringTimerRef = useRef<ReturnType<typeof setTimeout>>();
  const updateStackRing = useCallback((next: { id: string; unlocked: boolean } | null) => {
    stackRingRef.current = next;
    setStackRing(next);
  }, []);
  const setRingManually = useCallback((id: string, unlocked: boolean) => {
    clearTimeout(ringTimerRef.current);
    updateStackRing({ id, unlocked });
  }, [updateStackRing]);
  const [rangePdfId, setRangePdfId] = useState<string | null>(null);
  const [rangeInput, setRangeInput] = useState("");
  const [rangeError, setRangeError] = useState(false);
  const storeEdges = useInvestigationStore((s) => s.getActiveSession().edges);
  const cardLayouts = useInvestigationStore(
    (s) => s.getActiveSession().cardLayouts
  );
  const [unarchiveWarning, setUnarchiveWarning] = useState<{
    impact: CanvasDeletionImpact;
    archiveId: string;
  } | null>(null);
  const [peekingHidden, setPeekingHidden] = useState(false);
  const cases = useInvestigationStore((s) => s.cases);
  const sessions = useInvestigationStore((s) => s.sessions);
  const rootSubgoals = useInvestigationStore(
    (s) => s.getActiveSession().subgoals ?? EMPTY_SUBGOALS
  );
  const archiveBreadcrumbs = useMemo(
    () => getArchiveBreadcrumbPath(activeArchiveId, archives),
    [activeArchiveId, archives]
  );
  const currentArchiveObj =
    archiveBreadcrumbs[archiveBreadcrumbs.length - 1] || null;
  const aggregatedSubgoals = useMemo(
    () => collectVaultSubgoalGroups(cases, sessions, activeCaseId, activeArchiveId),
    [cases, sessions, activeCaseId, activeArchiveId]
  );
  const brokenAggregators = useMemo(
    () => findBrokenAggregators(cases, sessions),
    [cases, sessions]
  );
  const [aggregatedCount, aggregatedCompleted] = useMemo(
    () => countAggregatedSubgoals(aggregatedSubgoals), [aggregatedSubgoals]
  );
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
  const setAiCanvasCommandOpen = useInvestigationStore(
    (s) => s.setAiCanvasCommandOpen
  );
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
  const cycleChatResult = useInvestigationStore((s) => s.cycleChatResult);
  const deleteChatResult = useInvestigationStore((s) => s.deleteChatResult);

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
  const setNodesHidden = useInvestigationStore((s) => s.setNodesHidden);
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
        const { x: absX, y: absY } = rf.getInternalNode(nodeId)?.internals.positionAbsolute ?? node.position;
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
      const liveTarget = resolveSymlinkTarget(sym, state.sessions);
      const targetCaseId = liveTarget?.caseId ?? sym.targetCaseId;
      const targetSession = state.sessions[targetCaseId];
      if (!targetSession || !liveTarget) {
        toast.error("Original folder not found");
        return;
      }
      const ownerArchiveId = liveTarget.kind === "group"
        ? targetSession.groups.find((group) => group.id === sym.targetId)?.archiveId ?? null
        : getCardOwnerArchiveId(sym.targetId, targetSession.archives || []);
      const scopeChanged =
        state.activeCaseId !== targetCaseId ||
        state.activeArchiveId !== ownerArchiveId;

      const focusOriginal = () => {
        setSelectedCanvasIds([sym.targetId]);
        window.setTimeout(() => focusNodeInViewport(sym.targetId), scopeChanged ? 90 : 0);
      };
      navigateWorkspace({ caseId: targetCaseId, archiveId: ownerArchiveId, mode: "canvas" }, focusOriginal);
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
      if (sym.bookmark) return handleJumpToSymlinkTarget(symlinkId);
      const liveTarget = resolveSymlinkTarget(sym, state.sessions);
      if (!liveTarget) return;
      const targetSession = state.sessions[liveTarget.caseId];
      if (!targetSession) return;
      const ownerArchiveId = getCardOwnerArchiveId(
        sym.targetId,
        targetSession.archives || []
      );
      if (
        state.activeCaseId !== liveTarget.caseId ||
        state.activeArchiveId !== ownerArchiveId
      ) {
        navigateWorkspace({
          caseId: liveTarget.caseId,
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
    (pdfId: string, page: number, text: string, anchor?: Parameters<typeof extractPdfQuoteToNote>[3]) => {
      const created = extractPdfQuoteToNote(pdfId, page, text, anchor);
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
      const state = useInvestigationStore.getState();
      const session = state.getActiveSession();
      const stack = session.archives.find((item) => item.stack && item.memberIds.includes(parentCardId));
      const existing = stack && session.sources.find((item) => stack.memberIds.includes(item.id) && item.url === url);
      if (existing && stack) {
        state.setStackMember(stack.id, existing.id);
        return;
      }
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
    (sourceId: string, quoteText: string, seeLater?: boolean, anchor?: { highlightId?: string; occurrence?: number; stackEntryId?: string }) => {
      const created = extractQuoteToNote(sourceId, quoteText, seeLater, anchor);
      if (seeLater) toast.success("Saved for later in Subgoals");
      else {
        toast.success(`Extracted note "${created.title}"`);
        focusNodeInViewport(created.id);
      }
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
    (sourceId: string, text: string, color: HighlightColor = "yellow", occurrence?: number, stackEntryId?: string) => {
      const created = addSourceHighlight(sourceId, text, color, occurrence, stackEntryId);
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
      const isChat = Boolean(
        useInvestigationStore
          .getState()
          .getActiveSession()
          .sources.find((s) => s.id === id)?.chat
      );
      removeSource(id);
      toast.info(isChat ? "Removed Chat node" : "Removed browser card");
    },
    [removeSource]
  );

  const handleCycleChatResult = useCallback(
    (sourceId: string, deltaOrIndex: number, absolute = false) => {
      cycleChatResult(sourceId, deltaOrIndex, absolute);
    },
    [cycleChatResult]
  );

  const handleDeleteChatResult = useCallback(
    (sourceId: string, resultId?: string) => {
      deleteChatResult(sourceId, resultId);
      toast.info("Deleted AI result");
    },
    [deleteChatResult]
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
      const state = useInvestigationStore.getState();
      const impact = analyzeCanvasDeletionImpact(
        state.activeCaseId,
        archiveId,
        state.cases,
        state.sessions
      );
      if (impact.brokenIncomingAggregators.length > 0) {
        setUnarchiveWarning({ impact, archiveId });
        return;
      }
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
  const stackItems = useMemo(() => {
    const titles = new Map<string, string>();
    for (const item of [...sources, ...notes, ...goals, ...graphs, ...flashcards, ...images, ...pdfs, ...archives]) {
      titles.set(item.id, item.title);
    }
    for (const link of symlinks) titles.set(link.id, link.alias || resolveSymlinkTarget(link, sessions)?.title || "Linked card");
    return new Map(archives.filter((archive) => archive.stack).map((archive) => [
      archive.id,
      archive.memberIds.flatMap((id): StackMember[] => id !== archive.stack?.originalId && titles.has(id)
        ? [{ id, title: titles.get(id)!, hidden: Boolean(cardLayouts[id]?.hideStackOutput) }] : []),
    ]));
  }, [sources, notes, goals, graphs, flashcards, images, pdfs, archives, symlinks, cardLayouts, sessions]);

  const lastStackWheel = useRef({ id: "", time: 0 });
  const lastVerticalStackWheel = useRef({ id: "", time: 0 });
  useEffect(() => {
    const root = canvasRootRef.current;
    if (!root || !active) return;

    const flip = (stackId: string, delta: number, vertical = false) => {
      const members = stackItems.get(stackId);
      if (!members || members.length < 2) return false;
      const { archives, sources } = useInvestigationStore.getState().getActiveSession();
      const stack = archives.find(({ id }) => id === stackId)?.stack;
      if (vertical && sources.some(({ id, sourceKind }) => id === stack?.originalId && sourceKind === "wikipedia")) {
        return false;
      }
      const now = performance.now();
      if (lastStackWheel.current.id !== stackId || now - lastStackWheel.current.time > STACK_WHEEL_IDLE_MS) {
        const index = Math.max(0, members.findIndex(({ id }) => id === stack?.activeMemberId));
        setStackMember(stackId, members[(index + Math.sign(delta) + members.length) % members.length].id);
      }
      lastStackWheel.current = { id: stackId, time: now };
      return true;
    };

    const onWheel = (event: WheelEvent) => {
      if (!(event.target instanceof Element) || isDraggingRef.current ||
          marqueeDraggingRef.current || event.ctrlKey || event.metaKey) return;
      const card = event.target.closest<HTMLElement>("[data-stack-parent]");
      const stackId = event.target.closest<HTMLElement>("[data-stack-id]")?.dataset.stackId ?? card?.dataset.stackParent;
      if (!stackId) return;

      const horizontal = getHorizontalWheelDelta(event);
      const vertical = !horizontal && Boolean(event.target.closest("[data-stack-header]"));
      const delta = horizontal || (vertical ? event.deltaY : 0);
      const now = performance.now();
      if (!horizontal && event.deltaY) lastVerticalStackWheel.current = { id: stackId, time: now };
      if (!delta) return;

      // The tail of a vertical trackpad gesture can have only a horizontal delta.
      const lastVertical = lastVerticalStackWheel.current;
      if (horizontal && !event.shiftKey && lastVertical.id === stackId && now - lastVertical.time <= STACK_WHEEL_IDLE_MS) {
        lastVerticalStackWheel.current = { id: stackId, time: now };
        event.stopPropagation();
        return;
      }
      if (horizontal && canScrollHorizontally(event.target, card, horizontal)) {
        event.stopPropagation();
        return;
      }
      if (flip(stackId, delta, vertical)) {
        event.preventDefault();
        event.stopPropagation();
      }
    };

    const onFrameEdge = (event: Event) => {
      if (!(event.target instanceof HTMLIFrameElement)) return;
      const stackId = event.target.closest<HTMLElement>("[data-stack-parent]")?.dataset.stackParent;
      const direction = (event as CustomEvent<number>).detail;
      if (stackId && (direction === -1 || direction === 1)) flip(stackId, direction);
    };

    root.addEventListener("wheel", onWheel, { passive: false, capture: true });
    root.addEventListener("superlearn:frame-scroll-edge", onFrameEdge);
    return () => {
      root.removeEventListener("wheel", onWheel, true);
      root.removeEventListener("superlearn:frame-scroll-edge", onFrameEdge);
    };
  }, [active, setStackMember, stackItems]);

  const jumpToSubgoalNote = useCallback(
    (id: string, sourceCaseId?: string, openInfo?: boolean) => {
      const state = useInvestigationStore.getState();
      const targetCaseId = sourceCaseId || state.activeCaseId;
      const targetSession =
        state.sessions[targetCaseId] || state.getActiveSession();
      const targetArchives = targetSession?.archives || [];
      const targetStackIds = new Set(
        targetArchives.filter((a) => a.stack).map((a) => a.id)
      );
      let focusId = id;
      let owner = getCardOwnerArchiveId(id, targetArchives);
      const seen = new Set<string>();
      const stackMembersToActivate: Array<{ stackId: string; memberId: string }> =
        [];
      while (owner && !seen.has(owner) && targetStackIds.has(owner)) {
        seen.add(owner);
        stackMembersToActivate.push({ stackId: owner, memberId: focusId });
        focusId = owner;
        owner = getCardOwnerArchiveId(owner, targetArchives);
      }
      navigateWorkspace(
        { caseId: targetCaseId, archiveId: owner, mode: "canvas" },
        () => {
          const fresh = useInvestigationStore.getState();
          for (const entry of stackMembersToActivate) {
            fresh.setStackMember(entry.stackId, entry.memberId);
          }
          fresh.setSelectedCanvasIds([focusId]);
          if (openInfo) {
            fresh.setSelectedItem({ type: "note", id });
            fresh.setRightPanelOpen(true);
            requestAnimationFrame(() =>
              window.dispatchEvent(
                new CustomEvent("superlearn:note-info", { detail: id })
              )
            );
          }
          focusNodeInViewport(focusId);
        }
      );
    },
    [focusNodeInViewport]
  );

  const stackAtPointer = (x: number, y: number, draggedId: string) =>
    document.elementsFromPoint(x, y).map((element) =>
      element.closest<HTMLElement>("[data-stack-id]")?.dataset.stackId).find((id) => id && id !== draggedId);

  useEffect(() => {
    if (!active) {
      setPeekingHidden(false);
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Meta" && !isTypingTarget(e.target)) {
        setPeekingHidden(true);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === "Meta" || !e.metaKey) {
        setPeekingHidden(false);
      }
    };
    const onBlur = () => setPeekingHidden(false);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    };
  }, [active]);

  const contextMenuPinnedNodeId =
    contextMenu && "nodeId" in contextMenu ? contextMenu.nodeId : null;

  const hiddenCountOnCanvas = useMemo(() => {
    const visibleIds = getVisibleCardIdSet(
      {
        sources,
        notes,
        goals,
        graphs,
        functions,
        flashcards,
        images,
        pdfs,
        symlinks,
        archives,
      } as Parameters<typeof getVisibleCardIdSet>[0],
      activeArchiveId
    );
    let count = 0;
    for (const id of visibleIds) {
      if (cardLayouts?.[id]?.hidden) count++;
    }
    return count;
  }, [sources, notes, goals, graphs, functions, flashcards, images, pdfs, symlinks, archives, activeArchiveId, cardLayouts]);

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
        graphs,
        functions,
        flashcards,
        images,
        pdfs,
        symlinks,
        archives,
      } as Parameters<typeof getVisibleCardIdSet>[0],
      activeArchiveId
    );
    const archiveIdSet = new Set(archives.map((a) => a.id));
    const archiveById = new Map(archives.map((archive) => [archive.id, archive]));
    const activeMembers = new Map<string, string>();
    // Set iteration visits newly added children, including nested stacks.
    for (const id of visibleIds) {
      const items = stackItems.get(id);
      if (!items?.length) continue;
      const active = items.find((member) => member.id === archiveById.get(id)?.stack?.activeMemberId) ?? items[0];
      if (!visibleIds.has(active.id)) {
        visibleIds.add(active.id);
        activeMembers.set(active.id, id);
      }
    }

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
      const sharedSourceData: BrowserNodeData = {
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
      };
      if (src.chat) {
        out.push({
          id: src.id,
          type: "chatCard",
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
            ...sharedSourceData,
            onCycleChatResult: handleCycleChatResult,
            onDeleteChatResult: handleDeleteChatResult,
          } as ChatNodeData,
        });
        continue;
      }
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
        data: sharedSourceData,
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

    for (const graph of graphs) {
      if (!visibleIds.has(graph.id)) continue;
      const l = layouts[graph.id] || { x: 100, y: 100, width: GRAPH_WIDTH, height: GRAPH_HEIGHT, color: "white" as const };
      out.push({
        id: graph.id,
        type: "graphCard",
        parentId: l.groupId && groupIds.has(l.groupId) ? l.groupId : undefined,
        position: { x: l.x, y: l.y },
        selected: selectedIds.has(graph.id),
        style: { width: l.width, height: l.height, zIndex: selectedIds.has(graph.id) ? 20 : 10 },
        data: { graph, color: l.color, isConnectSource: connectFromCardId === graph.id } as GraphNodeData,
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

    // Transformative function cards (persist until run or removed).
    for (const fn of functions) {
      if (!visibleIds.has(fn.id)) continue;
      const layout = layouts[fn.id] || { x: 200, y: 180, width: SPLIT_WIDTH, height: SPLIT_HEIGHT, color: "white" as const };
      out.push({
        id: fn.id, type: "splitFunctionCard",
        parentId: layout.groupId && groupIds.has(layout.groupId) ? layout.groupId : undefined,
        position: { x: layout.x, y: layout.y }, selected: selectedIds.has(fn.id),
        style: { width: layout.width, height: layout.height, zIndex: selectedIds.has(fn.id) ? 21 : 11 },
        data: { model: fn, color: layout.color, isConnectSource: connectFromCardId === fn.id } as SplitNodeData,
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
      if (arch.stack) {
        const members = stackItems.get(arch.id) ?? [];
        const activeId = members.find(({ id }) => id === arch.stack?.activeMemberId)?.id ?? members[0]?.id;
        const selected = selectedIds.has(arch.id);
        out.push({
          id: arch.id, type: "stackCard", parentId: validParent, position: { x: l.x, y: l.y }, selected,
          style: { width: l.width, height: l.height, zIndex: selected ? 22 : 12 },
          data: { stack: arch, members, activeId,
            onLock: setRingManually, onSelect: setStackMember, onRelease: releaseStackMember } as StackNoteData,
        });
        continue;
      }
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

    const byId = new Map(out.map((node) => [node.id, node]));
    const isNodeHidden = (nodeId: string) => Boolean(layouts[nodeId]?.hidden);
    const shouldRenderNode = (nodeId: string): boolean => {
      if (isNodeHidden(nodeId) && !peekingHidden && nodeId !== contextMenuPinnedNodeId) {
        return false;
      }
      const stackId = activeMembers.get(nodeId);
      if (stackId && !shouldRenderNode(stackId)) return false;
      return true;
    };
    const sorted: Node[] = [];
    const added = new Set<string>();
    const add = (node: Node) => {
      if (added.has(node.id)) return;
      if (!shouldRenderNode(node.id)) return;
      added.add(node.id);
      const stackId = activeMembers.get(node.id);
      const parent = stackId ? byId.get(stackId) : undefined;
      if (parent) {
        add(parent);
        node.parentId = parent.id;
        node.position = { x: 12, y: 56 };
        node.domAttributes = { ...node.domAttributes, "data-stack-parent": parent.id } as typeof node.domAttributes;
        node.draggable = false;
        node.className = node.type === "stackCard" ? "nested-stack-member" : "stack-member";
        node.style = {
          width: Math.max(200, Number(parent.style?.width) - 32),
          height: Math.max(170, Number(parent.style?.height) - 105),
          zIndex: Number(parent.style?.zIndex ?? 12) + 1,
        };
      }
      if (isNodeHidden(node.id)) {
        node.domAttributes = {
          ...node.domAttributes,
          "data-hidden-node": "true",
        } as typeof node.domAttributes;
      }
      sorted.push(node);
    };
    out.forEach(add);
    return sorted;
  }, [
    peekingHidden,
    contextMenuPinnedNodeId,
    stackItems, setStackMember, setRingManually, releaseStackMember,
    groups,
    sources,
    notes,
    goals,
    graphs,
    functions,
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
    handleCycleChatResult,
    handleDeleteChatResult,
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
    setRangePdfId(null);
    clearTimeout(ringTimerRef.current);
    hoveredStackRef.current = null;
    updateStackRing(null);
    return () => clearTimeout(ringTimerRef.current);
  }, [scope, active, updateStackRing]);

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

  const stackParentByCard = useMemo(() => {
    const parents = new Map<string, string>();
    for (const archive of archives) {
      if (archive.stack) for (const id of archive.memberIds) parents.set(id, archive.id);
    }
    return parents;
  }, [archives]);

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
      function resolveEndpoint(id: string) {
        let root = id;
        let member: string | undefined;
        const seen = new Set<string>();
        while (stackParentByCard.has(root) && !seen.has(root)) {
          seen.add(root);
          member = root;
          root = stackParentByCard.get(root)!;
        }
        const stack = member ? nodeMap.get(root) : undefined;
        return stack ? { node: stack, member } : { node: nodeMap.get(id) };
      }
      return storeEdges.flatMap((e) => {
        const { node: source, member: sourceMember } = resolveEndpoint(e.source);
        const { node: target, member: targetMember } = resolveEndpoint(e.target);
        if (!source || !target || (source.id === target.id && (sourceMember || targetMember))) return [];
        const sourceParent = source.parentId ? nodeMap.get(source.parentId) : undefined;
        const targetParent = target.parentId ? nodeMap.get(target.parentId) : undefined;
        const nodes = [source, target, sourceParent, targetParent];
        const previous = cache.get(e.id);
        if (previous && nodes.every((node, index) => node === previous.nodes[index])) {
          return [previous.edge];
        }

        const sRect = resolveRect(source, sourceParent);
        const tRect = resolveRect(target, targetParent);
        const handles =
          !e.manualHandles && appSettings.shortestSideArrows && sRect && tRect
            ? computeShortestHandles(sRect, tRect, e.sourceHandle, e.targetHandle)
            : {
                sourceHandle: e.sourceHandle || "right",
                targetHandle: e.targetHandle || "left",
              };

        const sourceOutputs = source.type === "stackCard" ? (source.data as StackNoteData).members : [];
        const outputId = sourceMember ?? (e.sourceHandle?.startsWith("stack-") ? e.sourceHandle.slice(6) : undefined);
        const best = {
          sourceHandle: outputId
            ? sourceOutputs.some(({ id, hidden }) => id === outputId && !hidden) ? `stack-${outputId}` : "right"
            : source.type === "stackCard" || source.type === "splitFunctionCard" ? "right" : handles.sourceHandle,
          targetHandle: target.type === "stackCard" || target.type === "splitFunctionCard" ? "left" : handles.targetHandle,
        };

        const color = EDGE_COLORS[e.kind] || "#71717a";
        const isSelected = selectedEdgeId === e.id;
        const edge: Edge = {
          id: e.id,
          type: "semantic",
          source: source.id,
          target: target.id,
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
    stackParentByCard,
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

  const onNodeDrag = useCallback<OnNodeDrag>((event, node, nodes) => {
    if (node.type === "sectionGroup" || nodes.length > 1) return;
    const pointer = "touches" in event ? event.touches[0] : event;
    if (!pointer) return;
    const id = stackAtPointer(pointer.clientX, pointer.clientY, node.id) ?? null;
    if (id === hoveredStackRef.current) return;
    if (hoveredStackRef.current === stackRingRef.current?.id) updateStackRing(null);
    hoveredStackRef.current = id;
    clearTimeout(ringTimerRef.current);
    if (id) ringTimerRef.current = setTimeout(() => updateStackRing({ id, unlocked: true }), 500);
  }, [updateStackRing]);

  const onNodeDragStop = useCallback<OnNodeDrag>((event, node, nodes) => {
    isDraggingRef.current = false;
    const dragged = nodes.length ? nodes : [node];
    const moves = dragged.flatMap(({ id, position }) => {
      const start = dragStartPosRef.current.get(id);
      return start && (position.x !== start.x || position.y !== start.y)
        ? [{ id, x: position.x, y: position.y }]
        : [];
    });
    dragStartPosRef.current.clear();
    clearTimeout(ringTimerRef.current);
    const hoveredId = hoveredStackRef.current;
    hoveredStackRef.current = null;
    const pointer = "changedTouches" in event ? event.changedTouches[0] : event;
    const stackId = pointer ? stackAtPointer(pointer.clientX, pointer.clientY, node.id) : hoveredId;
    const ring = stackRingRef.current;
    const state = useInvestigationStore.getState();
    const unlocked = stackId && (ring?.id === stackId ? ring.unlocked : state.selectedCanvasIds.includes(stackId));
    if (unlocked && dragged.length === 1 && node.type !== "sectionGroup" && state.addCardToStack(stackId, node.id)) {
      updateStackRing({ id: stackId, unlocked: true });
      ringTimerRef.current = setTimeout(() => updateStackRing(null), 1000);
      return;
    }
    if (hoveredId) updateStackRing(null);

    if (moves.length !== 1 || dragged.length !== 1 || node.type === "sectionGroup") {
      moveCanvasItems(moves);
      return;
    }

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
  }, [moveCanvasItems, updateStackRing]);

  const onConnect = useCallback(
    (connection: Connection) => {
      if (!connection.source || !connection.target) return;
      const functions = useInvestigationStore.getState().getActiveSession().functions || [];
      const sourceFunction = functions.some((fn) => fn.id === connection.source);
      const targetFunction = functions.some((fn) => fn.id === connection.target);
      const reverse = (sourceFunction && connection.sourceHandle === "left") || (targetFunction && connection.targetHandle === "right");
      if (sourceFunction && targetFunction && connection.sourceHandle === connection.targetHandle) {
        toast.info("Connect a function's output to another function's input");
        return;
      }
      addEvidenceEdge(
        reverse ? connection.target : connection.source,
        reverse ? connection.source : connection.target,
        "SUPPORTS",
        undefined,
        (reverse ? connection.targetHandle : connection.sourceHandle) || undefined,
        (reverse ? connection.sourceHandle : connection.targetHandle) || undefined,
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
      updateStackRing(null);
      if (connectFromCardId && connectFromCardId !== node.id) {
        addEvidenceEdge(connectFromCardId, node.id, "SUPPORTS", "links");
        setConnectFromCardId(null);
        toast.success("Linked cards");
      }
    },
    [connectFromCardId, addEvidenceEdge, setConnectFromCardId, updateStackRing]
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
      } else if (node.type === "browserCard" || node.type === "chatCard") {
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
      } else if (node.type === "splitFunctionCard") {
        setContextMenu({ kind: "function", x: e.clientX, y: e.clientY, nodeId: node.id });
      } else if (node.type === "graphCard") {
        setContextMenu({ kind: "graph", x: e.clientX, y: e.clientY, nodeId: node.id });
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
      } else if (node.type === "archiveCard" || node.type === "stackCard") {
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
      onOpenAiCanvasCommand: () => setAiCanvasCommandOpen(true),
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
        const selection = readSourceSelection();
        if (selection.text.length < 3) {
          toast.info("Select a passage inside the article to highlight");
          return;
        }
        handleAddHighlight(sourceId, selection.text, "yellow", selection.occurrence, selection.stackEntryId);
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
        const selection = readSourceSelection();
        handleExtractQuote(sourceId, selection.text.length >= 4 ? selection.text : src.excerpt, false, selection);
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
      onSetNodesHidden: (ids, hidden) => {
        setNodesHidden(ids, hidden);
        toast.info(
          hidden
            ? `Hid ${ids.length === 1 ? "node" : `${ids.length} nodes`} — hold ⌘ to peek`
            : `Unhid ${ids.length === 1 ? "node" : `${ids.length} nodes`}`
        );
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
        const pdf = s.pdfs.find((item) => item.id === nodeId);
        return {
          aggregator: Boolean(s.notes.find((item) => item.id === nodeId)?.subgoalAggregator),
          isChat: Boolean(src?.chat),
          chatResultCount: src?.chat ? getChatResults(src).length : undefined,
          hasOriginalUrl: Boolean(src?.url),
          hasWebFrame: Boolean(src?.url && !src.aiDescription && (!src.sectionView || src.sectionView.showFull)),
          canSplitWikipedia: src?.sourceKind === "wikipedia" && !src.sectionView,
          isWikiSection: Boolean(src?.sectionView),
          wikiFull: src?.sectionView?.showFull,
          hasPdf: Boolean(pdf?.src),
          isPdfRange: Boolean(pdf?.pageRange),
          pdfFull: pdf?.showFullDocument,
          hideStackOutput: l?.hideStackOutput,
          hidden: Boolean(l?.hidden),
          isStack: s.archives.some((item) => item.id === nodeId && item.stack),
          stackMember: s.archives.some((item) => item.stack && item.memberIds.includes(nodeId)),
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
      setAiCanvasCommandOpen,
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

  useEffect(() => {
    if (!active || !isTauriRuntime()) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void import("@tauri-apps/api/webview").then(({ getCurrentWebview }) =>
      getCurrentWebview().onDragDropEvent(({ payload }) => {
      if (disposed || payload.type !== "drop") return;
      const x = payload.position.x / window.devicePixelRatio;
      const y = payload.position.y / window.devicePixelRatio;
      const rect = canvasRootRef.current?.getBoundingClientRect();
      if (!rect || x < rect.left || x >= rect.right || y < rect.top || y >= rect.bottom) return;
      const paths = payload.paths.filter((path) => /\.pdf$/i.test(path));
      if (!paths.length) return;
      const dropScope = activeViewportScope.current;
      const pos = rf.screenToFlowPosition({ x, y });
      void Promise.allSettled(paths.map(readDroppedPdf)).then((results) => {
        if (disposed || activeViewportScope.current !== dropScope) return;
        const files = results.flatMap((result) => result.status === "fulfilled" ? [result.value] : []);
        if (files.length < paths.length) toast.error("Could not read one or more dropped PDFs");
        if (files.length) void addPdfFilesToCanvas(files, { x: Math.round(pos.x - 220), y: Math.round(pos.y - 260) });
      });
    })).then((cleanup) => {
      if (disposed) cleanup();
      else unlisten = cleanup;
    }).catch(() => toast.error("Could not enable Finder PDF drops"));
    return () => { disposed = true; unlisten?.(); };
  }, [active, addPdfFilesToCanvas, rf]);

  const finishStackCreation = useCallback((id: string) => {
    setRightPanelOpen(false);
    focusNodeInViewport(id);
  }, [focusNodeInViewport, setRightPanelOpen]);

  useEffect(() => {
    if (!active) return;
    function onAction(event: Event) {
      const { action, nodeId, position, prompt } = (event as CustomEvent<{
        action: ResearchCanvasAction; nodeId?: string; position?: { x: number; y: number }; prompt?: string;
      }>).detail;
      const state = useInvestigationStore.getState();
      const id = nodeId ?? state.selectedCanvasIds[0] ?? state.selectedItem?.id;
      const current = state.getActiveSession();

      if (action === "bookmarkToggleTray") {
        const tray = state.appSettings.bookmarkTray;
        state.updateAppSettings({ bookmarkTray: { ...tray, collapsed: !(tray?.collapsed ?? listBookmarks(state.sessions).length === 0) } });
        return;
      }
      if (action === "bookmarkToggle" || action === "bookmarkRemove") {
        const scope = prompt ? state.sessions[prompt] : current;
        const target = id && scope ? resolveBookmarkTarget(scope, id, state.sessions) : undefined;
        if (!target) return void toast.info("Select a node to bookmark first");
        const saved = state.sessions[target.caseId]?.bookmarks?.includes(target.id) ?? false;
        const next = action === "bookmarkToggle" && !saved;
        if (state.setNodeBookmarked(target.caseId, target.id, next)) {
          if (next) state.updateAppSettings({ bookmarkTray: { ...state.appSettings.bookmarkTray, collapsed: false } });
          toast.success(next ? "Saved to bookmarks" : "Removed from bookmarks");
        }
        return;
      }
      if (action === "bookmarkPlace") {
        const scope = prompt ? state.sessions[prompt] : current;
        const selected = id && scope ? resolveBookmarkTarget(scope, id, state.sessions) : undefined;
        const target = selected && state.sessions[selected.caseId]?.bookmarks?.includes(selected.id)
          ? selected : !nodeId ? listBookmarks(state.sessions)[0] : undefined;
        if (!target) return void toast.info("Bookmark a node first");
        const pos = position ?? getViewportCenterPos(BOOKMARK_WIDTH, BOOKMARK_HEIGHT);
        const created = state.createSymlinkNode(target.kind, target.id, { targetCaseId: target.caseId, bookmark: true, ...pos });
        if (created) state.setSelectedCanvasIds([created.id]);
        return;
      }
      if (action === "bookmarkJump" || action === "bookmarkDeleteReference") {
        if (!id || !current.symlinks.some((link) => link.id === id && link.bookmark)) return void toast.info("Select a bookmark reference first");
        if (action === "bookmarkJump") handleJumpToSymlinkTarget(id);
        else handleDeleteSymlink(id);
        return;
      }

      if (action === "openNodesMenu") {
        const rect = canvasRootRef.current?.getBoundingClientRect();
        const point = { x: rect ? rect.left + rect.width / 2 : window.innerWidth / 2, y: rect ? rect.top + rect.height / 2 : window.innerHeight / 2 };
        setContextMenu({ kind: "pane", ...point, flowPos: rf.screenToFlowPosition(point), nodesOpen: true });
        return;
      }
      if (action === "newSplitFunction" || action === "newSelectFunction") {
        const fn = state.createSplitFunction(position ?? getViewportCenterPos(SPLIT_WIDTH, SPLIT_HEIGHT), action === "newSelectFunction" ? "select" : "split");
        state.setRightPanelOpen(false);
        focusNodeInViewport(fn.id);
        return;
      }
      const splitRule = SPLIT_RULES.find((item) => item.action === action);
      if (action === "runSplitFunction" || action === "runSelectFunction" || action === "selectMetaPart" || action === "deleteSelectFunction" || action === "deleteSplitFunction" || action === "detectSplitHeadings" || action === "cancelSplitScan" || splitRule) {
        const fn = current.functions?.find((item) => item.id === id);
        if (!fn) return void toast.info("Select a meta node first");
        if (action === "deleteSplitFunction" || action === "deleteSelectFunction") state.deleteCanvasItems([fn.id]);
        else if (action === "detectSplitHeadings") window.dispatchEvent(new CustomEvent("superlearn:detect-split-headings", { detail: fn.id }));
        else if (action === "cancelSplitScan") window.dispatchEvent(new CustomEvent("superlearn:cancel-split-scan", { detail: fn.id }));
        else if (action === "runSplitFunction" || action === "runSelectFunction") kernel.events.emit("meta:run", { nodeId: fn.id });
        else if (action === "selectMetaPart") kernel.events.emit("meta:select-part", { nodeId: fn.id, key: prompt });
        else if (splitRule) {
          const input = getSplitInput(current, state.sessions, fn.id).input;
          if (!availableSplitRules(input).includes(splitRule.id)) return void toast.info("This split rule is not available for the input");
          state.updateSplitFunction(fn.id, { rule: splitRule.id });
        }
        return;
      }

      if (action === "newGraph") {
        const graph = state.createGraphNode(position ?? getViewportCenterPos(GRAPH_WIDTH, GRAPH_HEIGHT));
        state.setSelectedItem({ type: "graph", id: graph.id });
        state.setRightPanelOpen(true);
        focusNodeInViewport(graph.id);
        return;
      }
      if (action.startsWith("graph")) {
        const graph = current.graphs.find((item) => item.id === id);
        if (!graph) return void toast.info("Select a Stats node first");
        const chart = GRAPH_CHART_TYPES.find((choice) => choice.id === action);
        const toggle = GRAPH_DISPLAY_TOGGLES.find((choice) => choice.id === action);
        if (chart && chart.type !== graph.chartType) state.updateGraphNode(graph.id, { chartType: chart.type }, true);
        else if (toggle) state.updateGraphNode(graph.id, { presentation: { ...graph.presentation, [toggle.field]: !graphDisplayEnabled(graph, toggle.field) } }, true);
        else if (action === "graphAddRow") state.addGraphRow(graph.id);
        else if (action === "graphRemoveRow") {
          const row = prompt ? graph.rows.find((item) => item.id === prompt) : graph.rows[graph.rows.length - 1];
          if (row) state.removeGraphRow(graph.id, row.id);
        } else if (action === "graphToggleData") { state.setSelectedCanvasIds([graph.id]); state.setSelectedItem({ type: "graph", id: graph.id }); state.setRightPanelOpen(true); }
        else if (action === "graphDelete") state.deleteCanvasItems([graph.id]);
        return;
      }
      if (action === "newChat") {
        const chat = state.createChatNode(position ?? getViewportCenterPos(430, 180));
        state.setRightPanelOpen(false);
        state.setSelectedCanvasIds([chat.id]);
        focusNodeInViewport(chat.id);
        return;
      }
      if (action === "newStack") {
        const stack = createStack(position ?? getViewportCenterPos(480, 440));
        if (stack) finishStackCreation(stack.id);
        return;
      }
      if (!id) {
        toast.info("Select a canvas card first");
        return;
      }
      if (action === "deleteStack") {
        if (!current.archives.some((item) => item.id === id && item.stack)) {
          return void toast.info("Select a stack first");
        }
        state.deleteCanvasItems([id]);
        toast.info("Deleted stack and its contents");
        return;
      }
      const skill = CHAT_SKILLS.find((item) => item.id === action);
      if (skill) {
        const activeMember = current.archives.find((item) => item.id === id)?.stack?.activeMemberId;
        const chat = current.sources.find((item) => item.id === (activeMember ?? id) && item.chat);
        if (!chat) return void toast.info("Select a Chat node first");
        window.dispatchEvent(new CustomEvent("superlearn:chat-skill", { detail: { id: chat.id, command: skill.command } }));
        return;
      }
      const source = current.sources.find((item) => item.id === id);
      const note = current.notes.find((item) => item.id === id);
      const pdf = current.pdfs.find((item) => item.id === id);
      const owner = current.archives.find((item) => item.stack && item.memberIds.includes(id));
      const stackId = stackItems.has(id) ? id : owner?.id;
      const stack = stackId ? current.archives.find((item) => item.id === stackId) : undefined;
      const memberIds = stackId ? (stackItems.get(stackId) ?? []).map((item) => item.id) : [];
      const activeIndex = Math.max(0, memberIds.indexOf(stack?.stack?.activeMemberId ?? ""));
      switch (action) {
        case "sendChatPrompt": {
          if (!source?.chat) return void toast.info("Select a Chat node first");
          const currentInput = document.querySelector<HTMLTextAreaElement>(`[data-testid="chat-node-${id}"] textarea`);
          const text = prompt ?? currentInput?.value ?? source.chat.prompt;
          if (text.trim()) {
            const layout = current.cardLayouts[id];
            if (!source.chat.prompt && layout && layout.height < 315) state.updateCardLayout(id, { height: 380 });
            void generateChatResponse(id, text);
          } else {
            currentInput?.focus();
          }
          break;
        }
        case "editChatPrompt":
          if (source?.chat) window.dispatchEvent(new CustomEvent("superlearn:edit-chat", { detail: id }));
          break;
        case "previousChatResult":
          if (!source?.chat) return void toast.info("Select a Chat node first");
          if (getChatResults(source).length > 1) state.cycleChatResult(id, -1);
          break;
        case "nextChatResult":
          if (!source?.chat) return void toast.info("Select a Chat node first");
          if (getChatResults(source).length > 1) state.cycleChatResult(id, 1);
          break;
        case "deleteChatResult":
          if (!source?.chat) return void toast.info("Select a Chat node first");
          if (getChatResults(source).length <= 1) {
            return void toast.info("A Chat node needs more than one result to delete one");
          }
          state.deleteChatResult(id);
          toast.info("Deleted AI result");
          break;
        case "cropWebFrame":
          if (!source?.url || source.aiDescription || (source.sectionView && !source.sectionView.showFull)) {
            return void toast.info("Open a live web page to crop it");
          }
          if (current.cardLayouts[id]?.viewMode !== "live" || current.cardLayouts[id]?.collapsed) {
            state.updateCardLayout(id, { viewMode: "live", collapsed: false });
          }
          requestAnimationFrame(() => window.dispatchEvent(new CustomEvent("superlearn:crop-web", { detail: id })));
          break;

        case "toggleSubgoalAggregator":
          if (!note) return void toast.info("Select a note first");
          state.configureSubgoalAggregator(id, note.subgoalAggregator ? undefined : {});
          if (!note.subgoalAggregator) state.setSubgoalsHudOpen(true);
          break;
        case "subgoalNoteMetadata":
          if (!note) return void toast.info("Select a note first");
          state.setSelectedItem({ type: "note", id });
          state.setRightPanelOpen(true);
          requestAnimationFrame(() => window.dispatchEvent(new CustomEvent("superlearn:note-info", { detail: id })));
          break;
        case "saveQuoteForLater":
          if (!source) return void toast.info("Select a web source first");
          { const selection = readSourceSelection(); handleExtractQuote(id, selection.text || source.excerpt, true, selection); }
          break;
        case "splitWikipedia": {
          if (source?.sourceKind !== "wikipedia" || source.sectionView) return;
          const savedChapters = getWikipediaChapters(source);
          const pos = getViewportCenterPos();
          if (source.wikiComplete || (source.markdown.length < 13_000 && savedChapters.length > 0)) {
            const created = createStack(pos, { kind: "wikipedia", id });
            if (created) finishStackCreation(created.id);
            else toast.info("This article has no chapters to split");
            break;
          }
          const toastId = toast.loading("Checking the original Wikipedia article for chapters…");
          const startScope = activeViewportScope.current;
          void fetchUrlArticle(source.url).catch(() => undefined).then((refreshed) => {
            toast.dismiss(toastId);
            if (activeViewportScope.current !== startScope) return;
            const created = createStack(pos, { kind: "wikipedia", id, refreshed })
              ?? createStack(pos, { kind: "wikipedia", id });
            if (created) finishStackCreation(created.id);
            else toast.info("No chapter headings are available for this Wikipedia note");
          });
          break;
        }
        case "toggleArticleSection":
          state.toggleSourceSection(id);
          break;
        case "splitPdf": {
          if (!pdf?.src) return void toast.info("Select a loaded PDF first");
          const { start, end } = getPdfBounds(pdf);
          const page = Math.max(start, Math.min(end, pdf.currentPage));
          if (start === end) {
            setRangePdfId(id);
            setRangeInput(`${start}-${end}`);
            setRangeError(false);
            return;
          }
          const splitAt = Math.max(start + 1, page);
          const created = createStack(getViewportCenterPos(), { kind: "pdf", id, ranges: [
            { start, end: splitAt - 1 }, { start: splitAt, end },
          ] });
          if (created) finishStackCreation(created.id);
          break;
        }
        case "splitPdfRanges":
          if (!pdf?.src) return void toast.info("Select a loaded PDF first");
          setRangePdfId(id);
          setRangeInput("");
          setRangeError(false);
          break;
        case "toggleFullPdf":
          if (pdf?.pageRange) state.updatePdfNode(id, {
            showFullDocument: !pdf.showFullDocument,
            currentPage: pdf.showFullDocument
              ? Math.max(pdf.pageRange.start, Math.min(pdf.pageRange.end, pdf.currentPage)) : pdf.currentPage,
            viewSettings: pdf.viewSettings && { ...pdf.viewSettings, lastScrollRatio: undefined },
          });
          break;
        case "toggleStackOutput":
          state.setStackOutputHidden(id, !current.cardLayouts[id]?.hideStackOutput);
          break;
        case "toggleHideNode": {
          const targetIds =
            state.selectedCanvasIds.length > 1 && state.selectedCanvasIds.includes(id)
              ? state.selectedCanvasIds
              : [id];
          const allHidden = targetIds.every((nid) => Boolean(current.cardLayouts[nid]?.hidden));
          state.setNodesHidden(targetIds, !allHidden);
          toast.info(
            !allHidden
              ? `Hid ${targetIds.length === 1 ? "node" : `${targetIds.length} nodes`} — hold ⌘ to peek`
              : `Unhid ${targetIds.length === 1 ? "node" : `${targetIds.length} nodes`}`
          );
          break;
        }
        case "previousStackCard":
        case "nextStackCard":
          if (stackId && memberIds.length) {
            const delta = action === "nextStackCard" ? 1 : -1;
            setStackMember(stackId, memberIds[(activeIndex + delta + memberIds.length) % memberIds.length]);
          }
          break;
        case "toggleStackRing":
          if (stackId) {
            const ring = stackRingRef.current;
            setRingManually(stackId, !(ring?.id === stackId ? ring.unlocked : state.selectedCanvasIds.includes(stackId)));
          }
          break;
        case "removeStackCard":
          if (stackId && memberIds[activeIndex]) releaseStackMember(stackId, memberIds[activeIndex]);
          break;
      }
    }
    window.addEventListener("superlearn:research-canvas-action", onAction);
    return () => window.removeEventListener("superlearn:research-canvas-action", onAction);
  }, [active, createStack, finishStackCreation, focusNodeInViewport, getViewportCenterPos, handleExtractQuote,
    releaseStackMember, setRingManually, setStackMember, stackItems, handleJumpToSymlinkTarget, handleDeleteSymlink, rf]);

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
    const focusCard = (nodeId: string) => {
      setSelectedCanvasIds([nodeId]);
      setTimeout(() => focusNodeInViewport(nodeId), 60);
      setTimeout(() => focusNodeInViewport(nodeId), 220);
    };
    const onFocusNodeEvent = (e: Event) => {
      const nodeId = (e as CustomEvent<{ nodeId?: string }>).detail?.nodeId;
      if (nodeId) focusCard(nodeId);
    };
    const stopFocusCard = kernel.events.on("canvas:focus-card", ({ cardId }) => focusCard(cardId));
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
      stopFocusCard();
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
      if (!e.defaultPrevented && mod && !isTypingTarget(e.target)) {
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
          e.shiftKey ? "Chained follow-up to the left" : "Chained follow-up note"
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
        const selection = readSourceSelection();
        const selText = selection.text;
        const selSource = sources.find((s) =>
          selectedCanvasIds.includes(s.id)
        );
        if (selText.length >= 4 && selSource) {
          e.preventDefault();
          handleExtractQuote(selSource.id, selText, false, selection);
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
        } else if (graphs.some(g => g.id === id)) {
          e.preventDefault();
          useInvestigationStore.getState().setSelectedItem({ type: "graph", id });
          setRightPanelOpen(true);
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
          } else if (archives.some((archive) => archive.id === id && archive.stack)) {
            dispatchResearchCanvasAction("deleteStack", id);
          } else if (functions.some((fn) => fn.id === id)) {
            deleteCanvasItems([id]);
            toast.info("Deleted meta node");
          } else if (graphs.some((g) => g.id === id)) {
            deleteCanvasItems([id]);
            toast.info("Deleted Stats node");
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
    graphs,
    functions,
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
    deleteCanvasItems,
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

  const completedSubgoals = subgoals.filter((s) => s.completed).length + aggregatedCompleted;
  const totalSubgoals = subgoals.length + aggregatedCount;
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
    { id: "graph", label: "New Stats node", Icon: ChartColumn, run: () => runCommandAction("newGraph") },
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
      <Dialog open={Boolean(rangePdfId)} onOpenChange={(open) => { if (!open) setRangePdfId(null); }}>
        <DialogContent className="max-w-md">
          <DialogTitle>Split PDF by page range</DialogTitle>
          <DialogDescription>Enter page numbers or ranges separated by commas, such as 1–4, 6, 10–12.</DialogDescription>
          <form className="space-y-3" onSubmit={(event) => {
            event.preventDefault();
            const pdf = pdfs.find(({ id }) => id === rangePdfId);
            if (!pdf) return;
            const ranges = parsePdfRanges(rangeInput, getPdfBounds(pdf));
            if (!ranges) {
              setRangeError(true);
              return;
            }
            const stack = createStack(getViewportCenterPos(), { kind: "pdf", id: pdf.id, ranges });
            if (stack) {
              setRangePdfId(null);
              finishStackCreation(stack.id);
            }
          }}>
            <input autoFocus aria-label="PDF page ranges" value={rangeInput}
              onChange={(event) => { setRangeInput(event.target.value); setRangeError(false); }}
              className="w-full rounded-md border px-2 py-1.5 text-sm" />
            {rangeError && <p role="alert" className="text-xs text-red-700">Enter valid ranges within the visible PDF pages.</p>}
            <Button size="sm" type="submit">Create PDF stack</Button>
          </form>
        </DialogContent>
      </Dialog>
      {/* Top-Left Collapsible Folder Subgoals HUD (with optional answers) */}
      <SubgoalsHudOverlay
        currentArchiveObj={currentArchiveObj}
        subgoals={subgoals}
        completedSubgoals={completedSubgoals}
        totalSubgoals={totalSubgoals}
        answeredSubgoals={answeredSubgoals}
        aggregatedSubgoals={aggregatedSubgoals}
        brokenAggregators={brokenAggregators}
        onFocusNode={focusNodeInViewport}
        onJumpToSubgoalNote={jumpToSubgoalNote}
        onZoomIntoArchive={handleZoomIntoArchive}
      />

      {/* Top-Center Archive Breadcrumb Bar when zoomed inside an Archive folder */}
      {currentArchiveObj && (
        <ArchiveBreadcrumbBar
          currentArchiveObj={currentArchiveObj}
          archiveBreadcrumbs={archiveBreadcrumbs}
          onOpenArchiveEditor={handleOpenArchiveEditor}
        />
      )}

      {/* Command-Peek Banner when holding ⌘ over a canvas with hidden nodes */}
      {peekingHidden && hiddenCountOnCanvas > 0 && (
        <div
          data-testid="hidden-peek-banner"
          className={cn(
            "pointer-events-none absolute left-1/2 z-30 -translate-x-1/2 rounded-full border border-zinc-300 bg-zinc-900/95 px-3 py-1 text-[11px] font-medium text-white shadow-lg backdrop-blur",
            currentArchiveObj ? "top-14" : "top-3.5"
          )}
        >
          Viewing {hiddenCountOnCanvas} hidden node
          {hiddenCountOnCanvas === 1 ? "" : "s"} · Right-click to unhide · Release ⌘ to hide
        </div>
      )}

      <div data-archive-scope={activeArchiveId || "root"} className="h-full w-full">
      <StackRingContext.Provider value={stackRing}>
      <CanvasFlowLayer
        scope={scope}
        storeNodes={storeNodes}
        getEdges={getEdges}
        isDraggingRef={isDraggingRef}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        connectionMode={ConnectionMode.Loose}
        onNodesChange={onNodesChange}
        onNodeDrag={onNodeDrag}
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
          updateStackRing(null);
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
      </StackRingContext.Provider>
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
                <ShortcutRow k="Tab / ⇧Tab" desc="Chain follow-up right / left" />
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
          <BookmarkTray onPlace={(target, screenPosition) => {
            const point = screenPosition ? rf.screenToFlowPosition(screenPosition) : undefined;
            dispatchResearchCanvasAction("bookmarkPlace", target.id, point ? {
              x: Math.round(point.x - BOOKMARK_WIDTH / 2),
              y: Math.round(point.y - BOOKMARK_HEIGHT / 2),
            } : undefined, target.caseId);
          }} />
          {/* Spotlight Browser Omnibar */}
          <ResearchOmnibar
            onCardSpawned={focusNodeInViewport}
            getDefaultSpawnPos={() => getViewportCenterPos(430, 410)}
          />

          {/* Paper Citations & References Graph Dialog */}
          <PaperCitationsDialog onCardSpawned={focusNodeInViewport} />

          {/* AI Canvas Organizer Dialog */}
          <AiOrganizeDialog
            onApplied={() =>
              fitCanvasAfterChange()
            }
          />

          {/* Canvas-Aware AI Command Modal (⌘J) */}
          <AiCanvasCommandModal
            getSpawnPos={() => getViewportCenterPos(340, 260)}
            onFocusNode={focusNodeInViewport}
          />

          {/* Complete Cursor Right-Click Context Menu */}
          <CanvasContextMenu
            target={contextMenu}
            onClose={() => setContextMenu(null)}
            actions={contextMenuActions}
          />

          {/* Unarchive Warning Dialog when external aggregators would break */}
          <CanvasDeleteWarningDialog
            open={Boolean(unarchiveWarning)}
            impact={unarchiveWarning?.impact ?? null}
            confirmLabel="Unarchive anyway"
            onCancel={() => setUnarchiveWarning(null)}
            onConfirm={() => {
              if (!unarchiveWarning) return;
              const id = unarchiveWarning.archiveId;
              setUnarchiveWarning(null);
              unarchiveNode(id);
              toast.info("Unarchived folder — restored items to canvas");
            }}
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

export const SpatialResearchCanvas = memo(function SpatialResearchCanvas({
  active = true,
}: { active?: boolean }) {
  return (
    <ReactFlowProvider>
      <SpatialCanvasInner active={active} />
    </ReactFlowProvider>
  );
});
