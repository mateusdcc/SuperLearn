import type { Editor } from "@tiptap/react";
import { toast } from "sonner";
import type {
  ArchiveNodeModel,
  CaseDefinition,
  CaseSessionState,
} from "@/types/investigation";
import { getArchiveBreadcrumbPath, getCardOwnerArchiveId } from "@/lib/archiveUtils";
import { navigateWorkspace } from "@/lib/workspaceNavigation";
import { useInvestigationStore } from "@/store/useInvestigationStore";

export type VaultMentionKind =
  | "canvas"
  | "archive"
  | "note"
  | "source"
  | "pdf"
  | "goal"
  | "flashcard"
  | "image"
  | "symlink";

export interface VaultMentionCandidate {
  id: string;
  title: string;
  kind: VaultMentionKind;
  caseId: string;
  caseTitle: string;
  archiveId: string | null;
  locationLabel: string;
  searchBlob: string;
  isCurrentCanvas: boolean;
  isCurrentCase: boolean;
}

export interface MentionTriggerMatch {
  query: string;
  from: number;
  to: number;
}

function archivePathFor(
  archiveId: string | null,
  archives: ArchiveNodeModel[],
  caseTitle: string
): string {
  if (!archiveId) return caseTitle;
  const chain = getArchiveBreadcrumbPath(archiveId, archives);
  if (chain.length === 0) return caseTitle;
  return `${caseTitle} › ${chain.map((a) => a.title).join(" › ")}`;
}

/**
 * Collects every mentionable entity across the ENTIRE vault:
 * root canvases (folders), nested subfolder archives, notes, web/Wikipedia/arXiv/chat sources,
 * PDFs, goal checklists, flashcard decks, images, and symlinks.
 */
export function collectVaultMentionCandidates(
  cases: CaseDefinition[],
  sessions: Record<string, CaseSessionState>,
  activeCaseId: string,
  activeArchiveId: string | null,
  excludeId?: string
): VaultMentionCandidate[] {
  const out: VaultMentionCandidate[] = [];

  for (const c of cases) {
    const sess = sessions[c.id];
    const isCurrentCase = c.id === activeCaseId;

    // 1. Root canvas folder itself
    if (c.id !== excludeId) {
      out.push({
        id: c.id,
        title: c.title,
        kind: "canvas",
        caseId: c.id,
        caseTitle: c.title,
        archiveId: null,
        locationLabel: "Vault canvas",
        searchBlob: `${c.title} canvas folder ${c.subtitle || ""} ${c.discipline || ""}`.toLowerCase(),
        isCurrentCanvas: isCurrentCase && activeArchiveId === null,
        isCurrentCase,
      });
    }

    if (!sess) continue;
    const archives = sess.archives || [];
    const ownerFor = (cardId: string) => getCardOwnerArchiveId(cardId, archives);

    // 2. Subfolder archives (skip internal stack wrappers)
    for (const arch of archives) {
      if (arch.stack || arch.id === excludeId) continue;
      const parentArch = arch.parentArchiveId ?? null;
      const loc = archivePathFor(parentArch, archives, c.title);
      out.push({
        id: arch.id,
        title: arch.title,
        kind: "archive",
        caseId: c.id,
        caseTitle: c.title,
        archiveId: arch.id,
        locationLabel: loc,
        searchBlob: `${arch.title} archive folder ${loc} ${arch.plainText || ""}`.toLowerCase(),
        isCurrentCanvas: isCurrentCase && parentArch === activeArchiveId,
        isCurrentCase,
      });
    }

    // 3. Notes
    for (const note of sess.notes || []) {
      if (note.id === excludeId) continue;
      const owner = ownerFor(note.id);
      const loc = archivePathFor(owner, archives, c.title);
      out.push({
        id: note.id,
        title: note.title || "Untitled note",
        kind: "note",
        caseId: c.id,
        caseTitle: c.title,
        archiveId: owner,
        locationLabel: loc,
        searchBlob: `${note.title} note ${loc} ${note.tags.join(" ")}`.toLowerCase(),
        isCurrentCanvas: isCurrentCase && owner === activeArchiveId,
        isCurrentCase,
      });
    }

    // 4. Sources (Wikipedia, arXiv, web, chat)
    for (const src of sess.sources || []) {
      if (src.id === excludeId) continue;
      const owner = ownerFor(src.id);
      const loc = archivePathFor(owner, archives, c.title);
      out.push({
        id: src.id,
        title: src.title || src.domain || "Source",
        kind: "source",
        caseId: c.id,
        caseTitle: c.title,
        archiveId: owner,
        locationLabel: loc,
        searchBlob: `${src.title} ${src.domain} ${src.sourceKind} source ${loc}`.toLowerCase(),
        isCurrentCanvas: isCurrentCase && owner === activeArchiveId,
        isCurrentCase,
      });
    }

    // 5. PDFs
    for (const pdf of sess.pdfs || []) {
      if (pdf.id === excludeId) continue;
      const owner = ownerFor(pdf.id);
      const loc = archivePathFor(owner, archives, c.title);
      out.push({
        id: pdf.id,
        title: pdf.title || pdf.fileName || "PDF",
        kind: "pdf",
        caseId: c.id,
        caseTitle: c.title,
        archiveId: owner,
        locationLabel: loc,
        searchBlob: `${pdf.title} ${pdf.fileName} pdf ${loc}`.toLowerCase(),
        isCurrentCanvas: isCurrentCase && owner === activeArchiveId,
        isCurrentCase,
      });
    }

    // 6. Goals
    for (const goal of sess.goals || []) {
      if (goal.id === excludeId) continue;
      const owner = ownerFor(goal.id);
      const loc = archivePathFor(owner, archives, c.title);
      out.push({
        id: goal.id,
        title: goal.title || "Goal",
        kind: "goal",
        caseId: c.id,
        caseTitle: c.title,
        archiveId: owner,
        locationLabel: loc,
        searchBlob: `${goal.title} goal todo ${loc}`.toLowerCase(),
        isCurrentCanvas: isCurrentCase && owner === activeArchiveId,
        isCurrentCase,
      });
    }

    // 7. Flashcards
    for (const deck of sess.flashcards || []) {
      if (deck.id === excludeId) continue;
      const owner = ownerFor(deck.id);
      const loc = archivePathFor(owner, archives, c.title);
      out.push({
        id: deck.id,
        title: deck.title || "Flashcards",
        kind: "flashcard",
        caseId: c.id,
        caseTitle: c.title,
        archiveId: owner,
        locationLabel: loc,
        searchBlob: `${deck.title} ${deck.category} flashcard deck ${loc}`.toLowerCase(),
        isCurrentCanvas: isCurrentCase && owner === activeArchiveId,
        isCurrentCase,
      });
    }

    // 8. Images
    for (const img of sess.images || []) {
      if (img.id === excludeId) continue;
      const owner = ownerFor(img.id);
      const loc = archivePathFor(owner, archives, c.title);
      out.push({
        id: img.id,
        title: img.title || "Image",
        kind: "image",
        caseId: c.id,
        caseTitle: c.title,
        archiveId: owner,
        locationLabel: loc,
        searchBlob: `${img.title} ${img.caption || ""} image ${loc}`.toLowerCase(),
        isCurrentCanvas: isCurrentCase && owner === activeArchiveId,
        isCurrentCase,
      });
    }

    // 9. Symlinks
    for (const sym of sess.symlinks || []) {
      if (sym.id === excludeId) continue;
      const owner = ownerFor(sym.id);
      const loc = archivePathFor(owner, archives, c.title);
      const targetSess = sessions[sym.targetCaseId];
      const title =
        sym.alias ||
        targetSess?.notes.find((n) => n.id === sym.targetId)?.title ||
        targetSess?.sources.find((s) => s.id === sym.targetId)?.title ||
        targetSess?.pdfs.find((p) => p.id === sym.targetId)?.title ||
        targetSess?.archives.find((a) => a.id === sym.targetId)?.title ||
        "Symlink";
      out.push({
        id: sym.id,
        title,
        kind: "symlink",
        caseId: c.id,
        caseTitle: c.title,
        archiveId: owner,
        locationLabel: loc,
        searchBlob: `${title} symlink ${loc}`.toLowerCase(),
        isCurrentCanvas: isCurrentCase && owner === activeArchiveId,
        isCurrentCase,
      });
    }
  }

  return out;
}

export function filterVaultMentionCandidates(
  candidates: VaultMentionCandidate[],
  query: string,
  limit = 12
): VaultMentionCandidate[] {
  const q = query.trim().toLowerCase();
  if (!q) {
    return [...candidates]
      .sort((a, b) => {
        const scoreA = (a.isCurrentCanvas ? 4 : 0) + (a.isCurrentCase ? 2 : 0) + (a.kind === "canvas" ? 1 : 0);
        const scoreB = (b.isCurrentCanvas ? 4 : 0) + (b.isCurrentCase ? 2 : 0) + (b.kind === "canvas" ? 1 : 0);
        return scoreB - scoreA;
      })
      .slice(0, limit);
  }

  const terms = q.split(/\s+/).filter(Boolean);
  const scored: Array<{ cand: VaultMentionCandidate; score: number }> = [];
  for (const cand of candidates) {
    if (!terms.every((t) => cand.searchBlob.includes(t))) continue;
    let score = 0;
    const titleLower = cand.title.toLowerCase();
    if (titleLower === q) score += 200;
    else if (titleLower.startsWith(q)) score += 120;
    else if (titleLower.includes(q)) score += 80;
    else score += 25;
    if (cand.isCurrentCanvas) score += 16;
    else if (cand.isCurrentCase) score += 8;
    if (cand.kind === "canvas" || cand.kind === "archive") score += 4;
    scored.push({ cand, score });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((entry) => entry.cand);
}

/**
 * Detects an active `@query` mention trigger directly before the TipTap caret.
 */
export function detectMentionTriggerInEditor(
  editor: Editor
): MentionTriggerMatch | null {
  const { from, empty } = editor.state.selection;
  if (!empty) return null;
  const lookbackStart = Math.max(0, from - 64);
  const textBefore = editor.state.doc.textBetween(lookbackStart, from, "\n", "\0");
  // Match `@` at start of text/line or after whitespace/opening punctuation; allow up to 36 chars
  const match = textBefore.match(/(?:^|[\s([{"'])@([^@\n\0]{0,36})$/);
  if (!match) return null;
  const query = match[1];
  // Avoid triggering if the user clearly moved on past a space with trailing punctuation
  if (/\s{2,}/.test(query)) return null;
  const triggerFrom = from - query.length - 1;
  return { query, from: triggerFrom, to: from };
}

/**
 * Navigates to a clicked `@mention` pill anywhere in the vault, resolving by UID
 * so it still lands on the right target even after renames or cross-folder moves.
 */
export function navigateToVaultMention(attrs: {
  id: string;
  kind?: string | null;
  caseId?: string | null;
  label?: string | null;
}): void {
  const { id, kind, caseId } = attrs;
  if (!id) return;

  const state = useInvestigationStore.getState();

  // 1. Direct root canvas UID match
  const rootCase = state.cases.find((c) => c.id === id);
  if (rootCase || kind === "canvas") {
    const targetCase = rootCase || state.cases.find((c) => c.id === caseId);
    if (!targetCase) {
      toast.warning(`Mentioned canvas "${attrs.label || id}" no longer exists`);
      return;
    }
    navigateWorkspace({ caseId: targetCase.id, archiveId: null, mode: "canvas" }, () => {
      toast.success(`Opened canvas "${targetCase.title}"`);
    });
    return;
  }

  // 2. Search across ALL cases/sessions by item UID (survives cross-folder moves & renames!)
  for (const c of state.cases) {
    const sess = state.sessions[c.id];
    if (!sess) continue;

    const arch = (sess.archives || []).find((a) => a.id === id);
    if (arch) {
      navigateWorkspace({ caseId: c.id, archiveId: arch.id, mode: "canvas" }, () => {
        const fresh = useInvestigationStore.getState();
        fresh.setSelectedItem({ type: "archive", id: arch.id });
        fresh.setRightPanelOpen(true);
        toast.success(`Opened "${arch.title}"`);
      });
      return;
    }

    const owner = getCardOwnerArchiveId(id, sess.archives || []);
    const note = sess.notes.find((n) => n.id === id);
    const src = sess.sources.find((s) => s.id === id);
    const pdf = (sess.pdfs || []).find((p) => p.id === id);
    const img = (sess.images || []).find((i) => i.id === id);
    const goal = (sess.goals || []).find((g) => g.id === id);
    const fc = (sess.flashcards || []).find((f) => f.id === id);
    const sym = (sess.symlinks || []).find((sy) => sy.id === id);

    const found = note || src || pdf || img || goal || fc || sym;
    if (!found) continue;

    navigateWorkspace({ caseId: c.id, archiveId: owner, mode: "canvas" }, () => {
      const fresh = useInvestigationStore.getState();
      fresh.setSelectedCanvasIds([id]);
      if (note) {
        fresh.setSelectedItem({ type: "note", id });
        fresh.setRightPanelOpen(true);
      } else if (src) {
        fresh.setSelectedItem({ type: "source", id });
        fresh.setRightPanelOpen(true);
      } else if (pdf) {
        fresh.setSelectedItem({ type: "pdf", id });
        fresh.setRightPanelOpen(true);
      } else if (img) {
        fresh.setSelectedItem({ type: "image", id });
        fresh.setRightPanelOpen(true);
      }
      window.dispatchEvent(
        new CustomEvent("superlearn:focus-node", { detail: { nodeId: id } })
      );
    });
    return;
  }

  toast.warning(`Mentioned item "${attrs.label || id}" could not be found in this vault`);
}
