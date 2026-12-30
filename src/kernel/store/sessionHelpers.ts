import { ensurePassageAnchors } from "@/lib/passageAnchors";
import { GRAPH_HEIGHT, GRAPH_WIDTH } from "@/plugins/charts/chartActions";
import { computeShortestHandles } from "@/lib/shortestHandles";
import type {
  CanvasCardLayout,
  CanvasGroup,
  CardColor,
  CaseDefinition,
  CaseSessionState,
  EvidenceEdge,
  FolderMetadata,
} from "@/types/investigation";
import type { HistorySnapshot } from "./types";

export const fallbackSessionCache = new WeakMap<CaseDefinition, CaseSessionState>();

export function captureSnapshot(
  session: CaseSessionState,
  label: string
): HistorySnapshot {
  return {
    label,
    sources: session.sources,
    notes: session.notes,
    goals: session.goals || [],
    graphs: session.graphs || [],
    functions: session.functions || [],
    flashcards: session.flashcards || [],
    images: session.images || [],
    pdfs: session.pdfs || [],
    symlinks: session.symlinks || [],
    archives: session.archives || [],
    edges: session.edges,
    groups: session.groups || [],
    cardLayouts: session.cardLayouts || {},
    subgoals: session.subgoals,
  };
}

export function buildDefaultLayouts(
  caseDef: CaseDefinition
): Record<string, CanvasCardLayout> {
  if (caseDef.starterLayouts && Object.keys(caseDef.starterLayouts).length > 0) {
    return JSON.parse(JSON.stringify(caseDef.starterLayouts));
  }
  const layouts: Record<string, CanvasCardLayout> = {};
  caseDef.starterSources.forEach((s, idx) => {
    layouts[s.id] = {
      x: 60 + idx * 460,
      y: 60,
      width: 420,
      height: 390,
      color: "white",
    };
  });
  caseDef.starterNotes.forEach((n, idx) => {
    layouts[n.id] = {
      x: 60 + idx * 340,
      y: 490,
      width: 310,
      height: 300,
      color: "sage",
    };
  });
  (caseDef.starterGoals || []).forEach((g, idx) => {
    layouts[g.id] = {
      x: 60 + idx * 380,
      y: 830,
      width: 350,
      height: 245,
      color: "yellow",
    };
  });
  (caseDef.starterFlashcards || []).forEach((fc, idx) => {
    layouts[fc.id] = {
      x: 450 + idx * 360,
      y: 830,
      width: 320,
      height: 256,
      color: "lavender",
    };
  });
  (caseDef.starterGraphs || []).forEach((graph, idx) => {
    layouts[graph.id] = {
      x: 60 + idx * (GRAPH_WIDTH + 40), y: 1120,
      width: GRAPH_WIDTH, height: GRAPH_HEIGHT, color: "white",
    };
  });
  return layouts;
}

export function createDefaultFolderMetadata(
  caseDef?: CaseDefinition
): FolderMetadata {
  const tags: string[] = [];
  if (caseDef?.discipline) {
    const cleanTag = caseDef.discipline
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    if (cleanTag) tags.push(cleanTag);
  }
  return {
    description: caseDef?.thesisQuestion || "",
    tags,
    properties: caseDef?.discipline
      ? [{ id: "prop-domain", key: "domain", value: caseDef.discipline }]
      : [],
  };
}

export function createInitialSession(caseDef: CaseDefinition): CaseSessionState {
  const cardLayouts = buildDefaultLayouts(caseDef);
  return {
    caseId: caseDef.id,
    workspaceMode: "canvas",
    subgoals: caseDef.subgoals.map((sg) => ({ ...sg })),
    folderMetadata: createDefaultFolderMetadata(caseDef),
    sources: caseDef.starterSources.map((s) => ({ ...s })),
    notes: caseDef.starterNotes.map((n) => ({
      ...n,
      html: ensurePassageAnchors(n.html),
      color: n.color || cardLayouts[n.id]?.color || "sage",
    })),
    goals: JSON.parse(JSON.stringify(caseDef.starterGoals || [])),
    graphs: JSON.parse(JSON.stringify(caseDef.starterGraphs || [])),
    functions: [],
    flashcards: JSON.parse(JSON.stringify(caseDef.starterFlashcards || [])),
    images: JSON.parse(JSON.stringify(caseDef.starterImages || [])),
    pdfs: JSON.parse(JSON.stringify(caseDef.starterPdfs || [])),
    symlinks: JSON.parse(JSON.stringify(caseDef.starterSymlinks || [])),
    bookmarks: [],
    archives: [],
    edges: caseDef.starterEdges.map((e) => ({ ...e })),
    groups: JSON.parse(JSON.stringify(caseDef.starterGroups || [])),
    cardLayouts,
    lastUpdated: new Date().toISOString(),
  };
}

export function normalizeSession(
  raw: Partial<CaseSessionState> | undefined,
  caseDef: CaseDefinition
): CaseSessionState {
  const base = createInitialSession(caseDef);
  if (!raw || typeof raw !== "object") return base;
  const rawMeta = raw.folderMetadata;
  const folderMetadata: FolderMetadata = rawMeta
    ? {
        description:
          typeof rawMeta.description === "string"
            ? rawMeta.description
            : base.folderMetadata?.description || "",
        tags: Array.isArray(rawMeta.tags) ? rawMeta.tags : [],
        properties: Array.isArray(rawMeta.properties) ? rawMeta.properties : [],
      }
    : base.folderMetadata || createDefaultFolderMetadata(caseDef);

  const cardLayouts =
    raw.cardLayouts && typeof raw.cardLayouts === "object"
      ? raw.cardLayouts
      : base.cardLayouts;
  const rawNotes = Array.isArray(raw.notes) ? raw.notes : base.notes;
  const notes = rawNotes.map((n) => ({
    ...n,
    html: ensurePassageAnchors(n.html),
    color: n.color || cardLayouts[n.id]?.color || "sage",
  }));

  return {
    ...base,
    ...raw,
    caseId: typeof raw.caseId === "string" ? raw.caseId : caseDef.id,
    workspaceMode:
      raw.workspaceMode === "canvas" || raw.workspaceMode === "flashcards"
        ? raw.workspaceMode
        : "canvas",
    subgoals: Array.isArray(raw.subgoals) ? raw.subgoals : base.subgoals,
    folderMetadata,
    sources: Array.isArray(raw.sources) ? raw.sources : base.sources,
    notes,
    goals: Array.isArray(raw.goals) ? raw.goals : base.goals,
    graphs: Array.isArray(raw.graphs) ? raw.graphs : base.graphs,
    functions: Array.isArray(raw.functions) ? raw.functions.filter((node) => node && typeof node.id === "string" && (node.kind === "split" || node.kind === "select")) : [],
    flashcards: Array.isArray(raw.flashcards) ? raw.flashcards : base.flashcards,
    images: Array.isArray(raw.images) ? raw.images : base.images,
    pdfs: Array.isArray(raw.pdfs) ? raw.pdfs : base.pdfs,
    symlinks: Array.isArray(raw.symlinks) ? raw.symlinks : base.symlinks,
    bookmarks: Array.isArray(raw.bookmarks) ? [...new Set(raw.bookmarks.filter((id) => typeof id === "string"))] : [],
    archives: Array.isArray(raw.archives) ? raw.archives.map(a => ({ ...a, html: ensurePassageAnchors(a.html) })) : [],
    edges: Array.isArray(raw.edges) ? raw.edges : base.edges,
    groups: Array.isArray(raw.groups) ? raw.groups : base.groups,
    cardLayouts,
  };
}

export function getAbsolutePos(
  cardId: string,
  layouts: Record<string, CanvasCardLayout>,
  groups: CanvasGroup[]
): { x: number; y: number; width: number; height: number } {
  const layout = layouts[cardId] || {
    x: 120,
    y: 120,
    width: 380,
    height: 340,
    color: "white" as CardColor,
  };
  if (layout.groupId) {
    const grp = groups.find((g) => g.id === layout.groupId);
    if (grp) {
      return {
        x: grp.x + layout.x,
        y: grp.y + layout.y,
        width: layout.width,
        height: layout.collapsed ? 86 : layout.height,
      };
    }
  }
  return {
    x: layout.x,
    y: layout.y,
    width: layout.width,
    height: layout.collapsed ? 86 : layout.height,
  };
}

export function stackSpawnedSiblings(
  parentCardId: string,
  layouts: Record<string, CanvasCardLayout>,
  groups: CanvasGroup[],
  side?: "left"
): Record<string, CanvasCardLayout> {
  const parentRect = getAbsolutePos(parentCardId, layouts, groups);
  const autoSiblings = Object.entries(layouts)
    .filter(
      ([, l]) =>
        l.spawnedFromId === parentCardId &&
        l.spawnedSide === side &&
        !l.manuallyMoved &&
        !l.groupId
    )
    .sort(([, a], [, b]) => a.y - b.y);

  if (autoSiblings.length === 0) return layouts;

  const gapY = 26;
  const totalHeight = autoSiblings.reduce(
    (sum, [, l], idx) =>
      sum + (l.collapsed ? 86 : l.height) + (idx > 0 ? gapY : 0),
    0
  );

  const parentMidY = parentRect.y + parentRect.height / 2;
  let cursorY = Math.round(parentMidY - totalHeight / 2);
  const targetX = Math.round(parentRect.x + parentRect.width + 78);

  const next = { ...layouts };
  for (const [id, l] of autoSiblings) {
    next[id] = {
      ...l,
      x: side === "left" ? Math.round(parentRect.x - l.width - 78) : targetX,
      y: cursorY,
    };
    cursorY += (l.collapsed ? 86 : l.height) + gapY;
  }
  return next;
}

export function optimizeEdgesForShortestPaths(
  edges: EvidenceEdge[],
  layouts: Record<string, CanvasCardLayout>,
  groups: CanvasGroup[]
): EvidenceEdge[] {
  return edges.map((edge) => {
    if (edge.manualHandles) return edge;
    const sRect = getAbsolutePos(edge.source, layouts, groups);
    const tRect = getAbsolutePos(edge.target, layouts, groups);
    const { sourceHandle, targetHandle } = computeShortestHandles(
      sRect,
      tRect,
      edge.sourceHandle,
      edge.targetHandle
    );
    return {
      ...edge,
      sourceHandle,
      targetHandle,
    };
  });
}
