import type {
  ArchiveNodeModel,
  CaseSessionState,
  ResolvedArchiveOutput,
} from "@/types/investigation";

export interface ArchiveMentionCandidate {
  id: string;
  title: string;
  kind: "source" | "note" | "goal" | "flashcard" | "image" | "pdf" | "archive" | "symlink";
  viaArchiveTitle?: string;
}

/**
 * Recursively resolves an archive's own output ports plus all outputs inherited
 * from descendant archives nested inside it (cycle-safe).
 */
export function resolveArchiveOutputs(
  archiveId: string,
  archives: ArchiveNodeModel[],
  includeInherited = true
): {
  own: ResolvedArchiveOutput[];
  inherited: ResolvedArchiveOutput[];
  visible: ResolvedArchiveOutput[];
} {
  const byId = new Map(archives.map((a) => [a.id, a]));
  const root = byId.get(archiveId);
  if (!root) return { own: [], inherited: [], visible: [] };

  const own: ResolvedArchiveOutput[] = root.outputs.map((o) => ({
    id: o.id,
    label: o.label,
    inherited: false,
    fromArchiveId: root.id,
    fromArchiveTitle: root.title,
  }));

  const inherited: ResolvedArchiveOutput[] = [];
  const visited = new Set<string>([root.id]);

  const walkChildren = (parent: ArchiveNodeModel) => {
    for (const memberId of parent.memberIds) {
      const child = byId.get(memberId);
      if (!child || visited.has(child.id)) continue;
      visited.add(child.id);
      for (const out of child.outputs) {
        inherited.push({
          id: out.id,
          label: out.label,
          inherited: true,
          fromArchiveId: child.id,
          fromArchiveTitle: child.title,
        });
      }
      walkChildren(child);
    }
  };

  walkChildren(root);

  const visible =
    includeInherited && root.showInheritedOutputs
      ? [...own, ...inherited]
      : own;

  return { own, inherited, visible };
}

/**
 * Collects every card inside an archive (and recursively inside nested child archives)
 * so the `@` mention auto-complete inside an Archive Summary Note can reference anything inside it.
 */
export function collectArchiveMentionCandidates(
  archiveId: string,
  session: CaseSessionState
): ArchiveMentionCandidate[] {
  const archives = session.archives || [];
  const archiveById = new Map(archives.map((a) => [a.id, a]));
  const root = archiveById.get(archiveId);
  if (!root) return [];

  const sourceById = new Map(session.sources.map((s) => [s.id, s]));
  const noteById = new Map(session.notes.map((n) => [n.id, n]));
  const goalById = new Map((session.goals || []).map((g) => [g.id, g]));
  const fcById = new Map((session.flashcards || []).map((f) => [f.id, f]));
  const imgById = new Map((session.images || []).map((img) => [img.id, img]));
  const pdfById = new Map((session.pdfs || []).map((p) => [p.id, p]));
  const symById = new Map((session.symlinks || []).map((sym) => [sym.id, sym]));

  const out: ArchiveMentionCandidate[] = [];
  const seenIds = new Set<string>([root.id]);

  const walk = (arch: ArchiveNodeModel, viaTitle?: string) => {
    for (const mid of arch.memberIds) {
      if (seenIds.has(mid)) continue;
      seenIds.add(mid);

      const src = sourceById.get(mid);
      if (src) {
        out.push({
          id: src.id,
          title: src.title,
          kind: "source",
          viaArchiveTitle: viaTitle,
        });
        continue;
      }
      const note = noteById.get(mid);
      if (note) {
        out.push({
          id: note.id,
          title: note.title,
          kind: "note",
          viaArchiveTitle: viaTitle,
        });
        continue;
      }
      const goal = goalById.get(mid);
      if (goal) {
        out.push({
          id: goal.id,
          title: goal.title,
          kind: "goal",
          viaArchiveTitle: viaTitle,
        });
        continue;
      }
      const fc = fcById.get(mid);
      if (fc) {
        out.push({
          id: fc.id,
          title: fc.title,
          kind: "flashcard",
          viaArchiveTitle: viaTitle,
        });
        continue;
      }
      const img = imgById.get(mid);
      if (img) {
        out.push({
          id: img.id,
          title: img.title,
          kind: "image",
          viaArchiveTitle: viaTitle,
        });
        continue;
      }
      const pdf = pdfById.get(mid);
      if (pdf) {
        out.push({
          id: pdf.id,
          title: pdf.title,
          kind: "pdf",
          viaArchiveTitle: viaTitle,
        });
        continue;
      }
      const sym = symById.get(mid);
      if (sym) {
        const resolvedTitle =
          sym.alias ||
          sourceById.get(sym.targetId)?.title ||
          noteById.get(sym.targetId)?.title ||
          goalById.get(sym.targetId)?.title ||
          fcById.get(sym.targetId)?.title ||
          imgById.get(sym.targetId)?.title ||
          pdfById.get(sym.targetId)?.title ||
          archiveById.get(sym.targetId)?.title ||
          "Symlink";
        out.push({
          id: sym.id,
          title: resolvedTitle,
          kind: "symlink",
          viaArchiveTitle: viaTitle,
        });
        continue;
      }
      const childArch = archiveById.get(mid);
      if (childArch) {
        out.push({
          id: childArch.id,
          title: childArch.title,
          kind: "archive",
          viaArchiveTitle: viaTitle,
        });
        walk(childArch, childArch.title);
      }
    }
  };

  walk(root, undefined);
  return out;
}

/**
 * Returns the archive ID that directly owns `cardId`, or `null` if it lives on the root canvas.
 */
export function getCardOwnerArchiveId(
  cardId: string,
  archives: ArchiveNodeModel[]
): string | null {
  for (const a of archives) {
    if (a.memberIds.includes(cardId)) return a.id;
  }
  return null;
}

/**
 * Builds the breadcrumb trail from outermost ancestor archive down to `activeArchiveId`.
 */
export function getArchiveBreadcrumbPath(
  activeArchiveId: string | null,
  archives: ArchiveNodeModel[]
): ArchiveNodeModel[] {
  if (!activeArchiveId) return [];
  const byId = new Map(archives.map((a) => [a.id, a]));
  const chain: ArchiveNodeModel[] = [];
  const visited = new Set<string>();
  let cur: ArchiveNodeModel | undefined = byId.get(activeArchiveId);
  while (cur && !visited.has(cur.id)) {
    visited.add(cur.id);
    chain.unshift(cur);
    cur = cur.parentArchiveId ? byId.get(cur.parentArchiveId) : undefined;
  }
  return chain;
}

/**
 * Counts all total items (including nested descendants) inside an archive.
 */
export function countArchiveTotalItems(
  archiveId: string,
  archives: ArchiveNodeModel[]
): number {
  const byId = new Map(archives.map((a) => [a.id, a]));
  const root = byId.get(archiveId);
  if (!root) return 0;
  const visited = new Set<string>([root.id]);
  let count = 0;

  const walk = (arch: ArchiveNodeModel) => {
    for (const mid of arch.memberIds) {
      if (visited.has(mid)) continue;
      visited.add(mid);
      count++;
      const child = byId.get(mid);
      if (child) walk(child);
    }
  };
  walk(root);
  return count;
}

/**
 * Returns the set of all card IDs visible directly inside `activeArchiveId`
 * (`null` = root canvas; otherwise the direct members of that archive).
 */
export function getVisibleCardIdSet(
  session: CaseSessionState,
  activeArchiveId: string | null
): Set<string> {
  const archives = session.archives || [];
  if (activeArchiveId) {
    const active = archives.find((a) => a.id === activeArchiveId);
    return new Set(active ? active.memberIds : []);
  }
  const hiddenInsideArchive = new Set<string>();
  for (const a of archives) {
    for (const mid of a.memberIds) hiddenInsideArchive.add(mid);
  }
  const rootIds = new Set<string>();
  for (const s of session.sources) if (!hiddenInsideArchive.has(s.id)) rootIds.add(s.id);
  for (const n of session.notes) if (!hiddenInsideArchive.has(n.id)) rootIds.add(n.id);
  for (const g of session.goals || []) if (!hiddenInsideArchive.has(g.id)) rootIds.add(g.id);
  for (const g of session.graphs || []) if (!hiddenInsideArchive.has(g.id)) rootIds.add(g.id);
  for (const fn of session.functions || []) if (!hiddenInsideArchive.has(fn.id)) rootIds.add(fn.id);
  for (const f of session.flashcards || []) if (!hiddenInsideArchive.has(f.id)) rootIds.add(f.id);
  for (const img of session.images || []) if (!hiddenInsideArchive.has(img.id)) rootIds.add(img.id);
  for (const pdf of session.pdfs || []) if (!hiddenInsideArchive.has(pdf.id)) rootIds.add(pdf.id);
  for (const sym of session.symlinks || []) if (!hiddenInsideArchive.has(sym.id)) rootIds.add(sym.id);
  for (const a of archives) if (!hiddenInsideArchive.has(a.id)) rootIds.add(a.id);
  return rootIds;
}
