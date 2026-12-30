import type React from "react";
import type {
  ArchiveNodeModel,
  CardColor,
  CaseDefinition,
  CaseSessionState,
} from "@/types/investigation";

export const CLUSTER_TONES: Record<CardColor, string> = {
  white: "text-zinc-500",
  sage: "text-emerald-700",
  lavender: "text-violet-700",
  sky: "text-sky-700",
  yellow: "text-amber-700",
  rose: "text-rose-700",
};
export const CONNECTION_TONES: CardColor[] = ["sky", "sage", "lavender", "yellow", "rose"];

export type MovableKind = "note" | "source" | "goal" | "graph" | "flashcard" | "image" | "pdf" | "archive" | "symlink";

export interface DragMovePayload {
  kind: MovableKind;
  itemId: string;
  sourceCaseId: string;
  title: string;
  action?: "move" | "symlink";
}

export type SidebarMenuTarget =
  | { kind: "empty"; x: number; y: number }
  | { kind: "rootFolder"; x: number; y: number; folderDef: CaseDefinition }
  | {
      kind: "archive";
      x: number;
      y: number;
      rootDef: CaseDefinition;
      archive: ArchiveNodeModel;
    }
  | {
      kind: "file";
      x: number;
      y: number;
      fileKind: Exclude<MovableKind, "archive">;
      itemId: string;
      title: string;
      rootDef: CaseDefinition;
      scopeArchiveId: string | null;
    };

export type FileCluster = { id: string; title: string; tone: CardColor; ids: string[] };
export type ExplorerFile = { id: string; cluster: FileCluster; render?: () => React.ReactNode };
export const FILE_ROW_HEIGHT = 26;
export const CLUSTER_ROW_HEIGHT = 19;
export const FILE_PAGE_SIZE = 24;
export const DRAG_MIME = "application/x-superlearn-move";


export type ExplorerScope = {
  archives: ArchiveNodeModel[];
  clusters: FileCluster[];
  notes: CaseSessionState["notes"];
  sources: CaseSessionState["sources"];
  goals: CaseSessionState["goals"];
  graphs: CaseSessionState["graphs"];
  flashcards: CaseSessionState["flashcards"];
  images: CaseSessionState["images"];
  pdfs: NonNullable<CaseSessionState["pdfs"]>;
  symlinks: NonNullable<CaseSessionState["symlinks"]>;
};

const folderIndexCache = new WeakMap<
  CaseDefinition,
  {
    inputs: unknown[];
    scopes: Map<string | null, ExplorerScope>;
  }
>();

export function indexFolder(root: CaseDefinition, session: CaseSessionState | undefined) {
  const inputs = [
    session?.archives,
    session?.groups,
    session?.cardLayouts,
    session?.edges,
    session?.notes,
    session?.sources,
    session?.goals,
    session?.graphs,
    session?.flashcards,
    session?.images,
    session?.pdfs,
    session?.symlinks,
  ];
  const cached = folderIndexCache.get(root);
  if (cached && inputs.every((value, index) => value === cached.inputs[index])) {
    return cached.scopes;
  }

  const archives = session?.archives ?? [];
  const groups = session?.groups ?? root.starterGroups ?? [];
  const layouts = session?.cardLayouts ?? root.starterLayouts ?? {};
  const notes = session?.notes ?? root.starterNotes;
  const sources = session?.sources ?? root.starterSources;
  const graphs = session?.graphs ?? root.starterGraphs ?? [];
  const goals = session?.goals ?? root.starterGoals ?? [];
  const flashcards = session?.flashcards ?? root.starterFlashcards ?? [];
  const images = session?.images ?? root.starterImages ?? [];
  const pdfs = session?.pdfs ?? root.starterPdfs ?? [];
  const symlinks = session?.symlinks ?? root.starterSymlinks ?? [];
  const allFiles = [
    ...notes,
    ...sources,
    ...goals,
    ...graphs,
    ...flashcards,
    ...images,
    ...pdfs,
    ...symlinks.map((sy) => ({ id: sy.id, title: sy.alias || "Symlink" })),
  ];
  const children = new Map<string | null, ExplorerScope>();
  const getScope = (id: string | null) => {
    let scope = children.get(id);
    if (!scope) {
      scope = {
        archives: [],
        clusters: [],
        notes: [],
        sources: [],
        goals: [],
        graphs: [],
        flashcards: [],
        images: [],
        pdfs: [],
        symlinks: [],
      };
      children.set(id, scope);
    }
    return scope;
  };
  const owner = new Map<string, string>();
  for (const archive of archives) {
    getScope(archive.parentArchiveId ?? null).archives.push(archive);
    for (const id of archive.memberIds) owner.set(id, archive.id);
  }

  for (const note of notes) getScope(owner.get(note.id) ?? null).notes.push(note);
  for (const source of sources) getScope(owner.get(source.id) ?? null).sources.push(source);
  for (const graph of graphs) getScope(owner.get(graph.id) ?? null).graphs.push(graph);
  for (const goal of goals) getScope(owner.get(goal.id) ?? null).goals.push(goal);
  for (const deck of flashcards) getScope(owner.get(deck.id) ?? null).flashcards.push(deck);
  for (const img of images) getScope(owner.get(img.id) ?? null).images.push(img);
  for (const pdf of pdfs) getScope(owner.get(pdf.id) ?? null).pdfs.push(pdf);
  for (const sym of symlinks) getScope(owner.get(sym.id) ?? null).symlinks.push(sym);

  const adjacency = new Map<string, string[]>();
  const titles = new Map(allFiles.map(({ id, title }) => [id, title]));
  const archiveTitles = new Map(archives.map(({ id, title }) => [id, title]));
  const addNeighbor = (source: string, target: string) => {
    const neighbors = adjacency.get(source);
    if (neighbors) neighbors.push(target);
    else adjacency.set(source, [target]);
  };
  for (const { source, target } of session?.edges ?? root.starterEdges) {
    if (owner.get(source) !== owner.get(target)) continue;
    if (
      !(titles.has(source) || archiveTitles.has(source)) ||
      !(titles.has(target) || archiveTitles.has(target))
    ) {
      continue;
    }
    addNeighbor(source, target);
    addNeighbor(target, source);
  }

  const groupById = new Map(groups.map((group) => [group.id, group]));
  const clusters = new Map<string, FileCluster>();
  const sectionMembers = new Set<string>();
  const ordered = [...allFiles].sort((first, second) => {
    const a = layouts[first.id];
    const b = layouts[second.id];
    return (
      (a?.y ?? 0) - (b?.y ?? 0) ||
      (a?.x ?? 0) - (b?.x ?? 0) ||
      first.title.localeCompare(second.title)
    );
  });
  for (const file of ordered) {
    const id = layouts[file.id]?.groupId;
    const group = id && groupById.get(id);
    if (!group || (group.archiveId ?? null) !== (owner.get(file.id) ?? null)) continue;
    sectionMembers.add(file.id);
    let cluster = clusters.get(group.id);
    if (!cluster) {
      cluster = { id: group.id, title: group.title, tone: group.color, ids: [] };
      clusters.set(group.id, cluster);
      getScope(owner.get(file.id) ?? null).clusters.push(cluster);
    }
    cluster.ids.push(file.id);
  }

  const visited = new Set(sectionMembers);
  const looseByScope = new Map<string | null, string[]>();
  const order = new Map(ordered.map(({ id }, index) => [id, index]));
  let connectionIndex = 0;
  for (const file of ordered) {
    if (visited.has(file.id)) continue;
    const component = [file.id];
    const linkedSections = new Set<string>();
    visited.add(file.id);
    for (const id of component) {
      for (const neighbor of adjacency.get(id) ?? []) {
        const sectionId = layouts[neighbor]?.groupId;
        if (sectionId && sectionMembers.has(neighbor)) linkedSections.add(sectionId);
        if (visited.has(neighbor)) continue;
        visited.add(neighbor);
        component.push(neighbor);
      }
    }
    const scopeId = owner.get(file.id) ?? null;
    const scope = getScope(scopeId);
    if (component.length === 1 && linkedSections.size === 0) {
      const loose = looseByScope.get(scopeId) ?? [];
      loose.push(file.id);
      looseByScope.set(scopeId, loose);
      continue;
    }
    const archive = component.find((id) => archiveTitles.has(id));
    const sectionId = linkedSections.size === 1 ? [...linkedSections][0] : undefined;
    const section = sectionId ? groupById.get(sectionId) : undefined;
    const connectedTitle = section?.title ?? (archive ? archiveTitles.get(archive) : undefined);
    const ids = component
      .filter((id) => order.has(id))
      .sort((first, second) => order.get(first)! - order.get(second)!);
    scope.clusters.push({
      id: file.id,
      title: connectedTitle ? `Linked to ${connectedTitle}` : `Connected to ${file.title}`,
      tone: section?.color ?? CONNECTION_TONES[connectionIndex++ % CONNECTION_TONES.length],
      ids,
    });
  }
  for (const [scopeId, ids] of looseByScope) {
    getScope(scopeId).clusters.push({ id: "unlinked", title: "Unlinked", tone: "white", ids });
  }
  folderIndexCache.set(root, { inputs, scopes: children });
  return children;
}

