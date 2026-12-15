import { kernel } from "@/kernel";
import type {
  ArchiveNodeModel,
  CaseDefinition,
  CaseSessionState,
  FieldNote,
  NoteAggregatorAttachment,
} from "@/types/investigation";

export const SUBGOALS_AGGREGATOR_KIND = "subgoals";

export interface VaultCanvasEntry {
  /** Stable UID: `caseDef.id` for root folder canvases, `archive.id` for nested archive canvases. */
  canvasUid: string;
  caseId: string;
  caseTitle: string;
  archiveId: string | null;
  title: string;
  /** Full hierarchical path across the vault, e.g. "Psychology › Anxiety" */
  pathLabel: string;
  isRoot: boolean;
}

export type ResolvedAggregatorTarget =
  | {
      status: "valid";
      isCurrentCanvas: boolean;
      destination: VaultCanvasEntry;
    }
  | {
      status: "broken";
      missingCanvasUid: string;
      lastKnownTitle: string;
    };

export interface BrokenAggregatorInfo {
  noteId: string;
  noteTitle: string;
  sourceCaseId: string;
  sourceCaseTitle: string;
  sourceArchiveId: string | null;
  kind: string;
  extensionLabel: string;
  missingCanvasUid: string;
  lastKnownTitle: string;
}

export interface CanvasDestinationOption {
  canvasUid: string;
  label: string;
  group: "nearby" | "vault";
  caseId: string;
  caseTitle: string;
  archiveId: string | null;
  title: string;
}

export interface OutgoingAggregatorDeleteImpact {
  noteId: string;
  noteTitle: string;
  kind: string;
  extensionLabel: string;
  itemCount: number;
  itemPreview: string[];
  destination: VaultCanvasEntry | null;
  destinationMissingTitle?: string;
  destinationSurvives: boolean;
}

export interface IncomingAggregatorBreakImpact {
  noteId: string;
  noteTitle: string;
  sourceCaseId: string;
  sourceCaseTitle: string;
  sourceArchiveId: string | null;
  kind: string;
  extensionLabel: string;
  itemCount: number;
  targetCanvasTitle: string;
  targetCanvasUid: string;
}

export interface CanvasDeletionImpact {
  targetTitle: string;
  isRootFolder: boolean;
  removedCanvases: VaultCanvasEntry[];
  outgoingAggregators: OutgoingAggregatorDeleteImpact[];
  brokenIncomingAggregators: IncomingAggregatorBreakImpact[];
  counts: {
    notes: number;
    sources: number;
    pdfs: number;
    goals: number;
    flashcards: number;
    images: number;
    subfolders: number;
  };
}

/**
 * Unifies the extensible `note.aggregators` array with legacy `note.subgoalAggregator`.
 */
export function getNoteAggregators(note: FieldNote): NoteAggregatorAttachment[] {
  const list: NoteAggregatorAttachment[] = [];
  const seenKinds = new Set<string>();

  if (Array.isArray(note.aggregators)) {
    for (const att of note.aggregators) {
      if (!att || typeof att.kind !== "string" || seenKinds.has(att.kind)) continue;
      seenKinds.add(att.kind);
      list.push(att);
    }
  }

  if (note.subgoalAggregator && !seenKinds.has(SUBGOALS_AGGREGATOR_KIND)) {
    const legacy = note.subgoalAggregator;
    const targetCanvasUid =
      typeof legacy.targetCanvasUid === "string" && legacy.targetCanvasUid
        ? legacy.targetCanvasUid
        : typeof legacy.targetArchiveId === "string" && legacy.targetArchiveId
        ? legacy.targetArchiveId
        : undefined;
    list.push({
      kind: SUBGOALS_AGGREGATOR_KIND,
      targetCanvasUid,
      targetLastKnownTitle: legacy.targetLastKnownTitle,
      options: {
        collapsible: legacy.collapsible !== false,
        ...(legacy.targetArchiveId === null ? { legacyRootTarget: true } : {}),
      },
    });
  }

  return list;
}

export function getNoteAggregator(
  note: FieldNote,
  kind: string
): NoteAggregatorAttachment | undefined {
  return getNoteAggregators(note).find((a) => a.kind === kind);
}

/**
 * Builds the flat list of EVERY addressable canvas (root folder canvases and non-stack
 * nested archive canvases) across the entire vault, each keyed by its stable UID.
 */
export function listAllVaultCanvases(
  cases: CaseDefinition[],
  sessions: Record<string, CaseSessionState>
): VaultCanvasEntry[] {
  const out: VaultCanvasEntry[] = [];

  for (const c of cases) {
    out.push({
      canvasUid: c.id,
      caseId: c.id,
      caseTitle: c.title,
      archiveId: null,
      title: c.title,
      pathLabel: c.title,
      isRoot: true,
    });

    const sess = sessions[c.id];
    const archives = (sess?.archives || []).filter((a) => !a.stack);
    if (archives.length === 0) continue;

    const byId = new Map<string, ArchiveNodeModel>(archives.map((a) => [a.id, a]));
    const childrenByParent = new Map<string | null, ArchiveNodeModel[]>();
    for (const arch of archives) {
      const parentKey =
        arch.parentArchiveId && byId.has(arch.parentArchiveId)
          ? arch.parentArchiveId
          : null;
      const bucket = childrenByParent.get(parentKey) ?? [];
      bucket.push(arch);
      childrenByParent.set(parentKey, bucket);
    }

    const visited = new Set<string>();
    const walk = (parentId: string | null, prefix: string) => {
      for (const arch of childrenByParent.get(parentId) ?? []) {
        if (visited.has(arch.id)) continue;
        visited.add(arch.id);
        const pathLabel = `${prefix} › ${arch.title}`;
        out.push({
          canvasUid: arch.id,
          caseId: c.id,
          caseTitle: c.title,
          archiveId: arch.id,
          title: arch.title,
          pathLabel,
          isRoot: false,
        });
        walk(arch.id, pathLabel);
      }
    };
    walk(null, c.title);

    // Fallback for any disconnected/cyclic non-stack archives
    for (const arch of archives) {
      if (visited.has(arch.id)) continue;
      visited.add(arch.id);
      out.push({
        canvasUid: arch.id,
        caseId: c.id,
        caseTitle: c.title,
        archiveId: arch.id,
        title: arch.title,
        pathLabel: `${c.title} › ${arch.title}`,
        isRoot: false,
      });
    }
  }

  return out;
}

/**
 * Resolves ANY canvas in the vault by its stable UID (`caseDef.id` or `archive.id`).
 * Because lookup is strictly by UID across all cases & archives, renaming a folder/archive
 * OR moving an archive to a different folder still resolves accurately.
 */
export function resolveCanvasByUid(
  canvasUid: string,
  cases: CaseDefinition[],
  sessions: Record<string, CaseSessionState>
): VaultCanvasEntry | null {
  if (!canvasUid) return null;
  const all = listAllVaultCanvases(cases, sessions);
  return all.find((entry) => entry.canvasUid === canvasUid) ?? null;
}

/**
 * Returns the stable UID of the canvas that directly contains `noteId` (skipping stack wrappers).
 */
export function resolveNoteOwnCanvasUid(
  noteId: string,
  sourceCaseId: string,
  sessions: Record<string, CaseSessionState>
): { canvasUid: string; archiveId: string | null } {
  const sess = sessions[sourceCaseId];
  const archives = sess?.archives || [];
  let current = archives.find((a) => a.memberIds.includes(noteId));
  const visited = new Set<string>();
  while (current?.stack && !visited.has(current.id)) {
    visited.add(current.id);
    current = archives.find((a) => a.id === current?.parentArchiveId);
  }
  if (current) {
    return { canvasUid: current.id, archiveId: current.id };
  }
  return { canvasUid: sourceCaseId, archiveId: null };
}

/**
 * Resolves the live destination canvas of an aggregator attachment across the entire vault.
 * Detects broken targets when an explicit destination UID no longer exists.
 */
export function resolveAggregatorDestination(
  attachment: NoteAggregatorAttachment,
  noteId: string,
  sourceCaseId: string,
  cases: CaseDefinition[],
  sessions: Record<string, CaseSessionState>,
  allCanvases?: VaultCanvasEntry[]
): ResolvedAggregatorTarget {
  const canvases = allCanvases ?? listAllVaultCanvases(cases, sessions);
  const byUid = new Map(canvases.map((c) => [c.canvasUid, c]));

  // Handle legacy root target (`targetArchiveId === null`)
  const explicitUid =
    attachment.targetCanvasUid ||
    (attachment.options?.legacyRootTarget ? sourceCaseId : undefined);

  if (!explicitUid) {
    const own = resolveNoteOwnCanvasUid(noteId, sourceCaseId, sessions);
    const dest = byUid.get(own.canvasUid);
    if (dest) {
      return { status: "valid", isCurrentCanvas: true, destination: dest };
    }
    return {
      status: "broken",
      missingCanvasUid: own.canvasUid,
      lastKnownTitle: attachment.targetLastKnownTitle || "Unknown canvas",
    };
  }

  const resolved = byUid.get(explicitUid);
  if (resolved) {
    return { status: "valid", isCurrentCanvas: false, destination: resolved };
  }

  return {
    status: "broken",
    missingCanvasUid: explicitUid,
    lastKnownTitle: attachment.targetLastKnownTitle || "Deleted canvas",
  };
}

/**
 * Builds destination options for a note's aggregator picker:
 * nearby relative canvases (Current / Parent / Child / Sibling) PLUS every other canvas
 * anywhere in the vault, all keyed by stable `canvasUid`.
 */
export function getVaultCanvasDestinationOptions(
  noteId: string,
  sourceCaseId: string,
  cases: CaseDefinition[],
  sessions: Record<string, CaseSessionState>
): CanvasDestinationOption[] {
  const allCanvases = listAllVaultCanvases(cases, sessions);
  const byUid = new Map(allCanvases.map((c) => [c.canvasUid, c]));
  const own = resolveNoteOwnCanvasUid(noteId, sourceCaseId, sessions);
  const sess = sessions[sourceCaseId];
  const archives = sess?.archives || [];
  const ownArchive = own.archiveId
    ? archives.find((a) => a.id === own.archiveId)
    : undefined;
  const parentUid = ownArchive
    ? ownArchive.parentArchiveId ?? sourceCaseId
    : null;

  const addedUids = new Set<string>();
  const nearby: CanvasDestinationOption[] = [];

  const pushOption = (
    entry: VaultCanvasEntry | undefined,
    label: string,
    group: "nearby" | "vault"
  ) => {
    if (!entry || addedUids.has(entry.canvasUid)) return;
    addedUids.add(entry.canvasUid);
    nearby.push({
      canvasUid: entry.canvasUid,
      label,
      group,
      caseId: entry.caseId,
      caseTitle: entry.caseTitle,
      archiveId: entry.archiveId,
      title: entry.title,
    });
  };

  // 1. Own canvas (explicit pin)
  const ownEntry = byUid.get(own.canvasUid);
  if (ownEntry) {
    pushOption(ownEntry, ownEntry.title, "nearby");
  }

  // 2. Parent canvas (if inside a subfolder/archive)
  if (parentUid) {
    const parentEntry = byUid.get(parentUid);
    if (parentEntry) {
      pushOption(parentEntry, `Parent · ${parentEntry.title}`, "nearby");
    }
  }

  // 3. Direct children and siblings in the same case
  for (const arch of archives.filter((a) => !a.stack && a.id !== own.archiveId)) {
    const archParentUid = arch.parentArchiveId ?? sourceCaseId;
    const entry = byUid.get(arch.id);
    if (!entry) continue;
    if (archParentUid === own.canvasUid) {
      pushOption(entry, `Child · ${entry.title}`, "nearby");
    } else if (ownArchive && archParentUid === parentUid) {
      pushOption(entry, `Sibling · ${entry.title}`, "nearby");
    }
  }

  // 4. Every remaining canvas anywhere in the vault
  const vaultRest: CanvasDestinationOption[] = [];
  for (const entry of allCanvases) {
    if (addedUids.has(entry.canvasUid)) continue;
    addedUids.add(entry.canvasUid);
    vaultRest.push({
      canvasUid: entry.canvasUid,
      label: entry.pathLabel,
      group: "vault",
      caseId: entry.caseId,
      caseTitle: entry.caseTitle,
      archiveId: entry.archiveId,
      title: entry.title,
    });
  }

  return [...nearby, ...vaultRest];
}

/**
 * Finds all broken aggregators across the entire vault (or filtered to a specific canvas).
 */
export function findBrokenAggregators(
  cases: CaseDefinition[],
  sessions: Record<string, CaseSessionState>,
  filter?: { caseId?: string; archiveId?: string | null }
): BrokenAggregatorInfo[] {
  const allCanvases = listAllVaultCanvases(cases, sessions);
  const broken: BrokenAggregatorInfo[] = [];

  for (const c of cases) {
    if (filter?.caseId && c.id !== filter.caseId) continue;
    const sess = sessions[c.id];
    if (!sess) continue;

    for (const note of sess.notes) {
      const attachments = getNoteAggregators(note);
      if (attachments.length === 0) continue;
      const own = resolveNoteOwnCanvasUid(note.id, c.id, sessions);
      if (
        filter &&
        filter.archiveId !== undefined &&
        own.archiveId !== filter.archiveId
      ) {
        continue;
      }

      for (const att of attachments) {
        const resolved = resolveAggregatorDestination(
          att,
          note.id,
          c.id,
          cases,
          sessions,
          allCanvases
        );
        if (resolved.status === "broken") {
          const ext = kernel.aggregators.get(att.kind);
          broken.push({
            noteId: note.id,
            noteTitle: note.title || "Untitled note",
            sourceCaseId: c.id,
            sourceCaseTitle: c.title,
            sourceArchiveId: own.archiveId,
            kind: att.kind,
            extensionLabel: ext?.shortLabel || att.kind,
            missingCanvasUid: resolved.missingCanvasUid,
            lastKnownTitle: resolved.lastKnownTitle,
          });
        }
      }
    }
  }

  return broken;
}

/**
 * Checks whether a single note currently has any broken aggregator destinations.
 */
export function getNoteBrokenAggregators(
  note: FieldNote,
  sourceCaseId: string,
  cases: CaseDefinition[],
  sessions: Record<string, CaseSessionState>
): Array<{
  kind: string;
  extensionLabel: string;
  missingCanvasUid: string;
  lastKnownTitle: string;
}> {
  const attachments = getNoteAggregators(note);
  if (attachments.length === 0) return [];
  const allCanvases = listAllVaultCanvases(cases, sessions);
  const broken: Array<{
    kind: string;
    extensionLabel: string;
    missingCanvasUid: string;
    lastKnownTitle: string;
  }> = [];

  for (const att of attachments) {
    const resolved = resolveAggregatorDestination(
      att,
      note.id,
      sourceCaseId,
      cases,
      sessions,
      allCanvases
    );
    if (resolved.status === "broken") {
      const ext = kernel.aggregators.get(att.kind);
      broken.push({
        kind: att.kind,
        extensionLabel: ext?.shortLabel || att.kind,
        missingCanvasUid: resolved.missingCanvasUid,
        lastKnownTitle: resolved.lastKnownTitle,
      });
    }
  }
  return broken;
}

/**
 * Computes the complete impact of deleting a root folder canvas (`targetArchiveId === null`)
 * or removing/unarchiving a subfolder canvas (`targetArchiveId !== null`), including:
 * - What aggregated items from inside this canvas will be removed from other destination canvases
 * - Which aggregators elsewhere in the vault will have their destination canvas broken
 */
export function analyzeCanvasDeletionImpact(
  targetCaseId: string,
  targetArchiveId: string | null,
  cases: CaseDefinition[],
  sessions: Record<string, CaseSessionState>
): CanvasDeletionImpact {
  const allCanvases = listAllVaultCanvases(cases, sessions);
  const byUid = new Map(allCanvases.map((c) => [c.canvasUid, c]));
  const targetCase = cases.find((c) => c.id === targetCaseId);
  const targetSession = sessions[targetCaseId];

  const removedUidSet = new Set<string>();
  const removedNoteIds = new Set<string>();

  if (targetArchiveId === null) {
    // Deleting entire root folder canvas -> removes root + all nested archives & all items inside it
    removedUidSet.add(targetCaseId);
    for (const arch of targetSession?.archives || []) {
      if (!arch.stack) removedUidSet.add(arch.id);
    }
    for (const note of targetSession?.notes || []) {
      removedNoteIds.add(note.id);
    }
  } else {
    // Removing/unarchiving a single archive canvas (note: unarchive restores items to parent,
    // so only that archive canvas UID disappears, breaking any aggregator targeting it)
    removedUidSet.add(targetArchiveId);
  }

  const removedCanvases = allCanvases.filter((c) => removedUidSet.has(c.canvasUid));
  const targetEntry = byUid.get(targetArchiveId ?? targetCaseId);

  const outgoingAggregators: OutgoingAggregatorDeleteImpact[] = [];
  const brokenIncomingAggregators: IncomingAggregatorBreakImpact[] = [];

  for (const c of cases) {
    const sess = sessions[c.id];
    if (!sess) continue;

    for (const note of sess.notes) {
      const attachments = getNoteAggregators(note);
      if (attachments.length === 0) continue;
      const own = resolveNoteOwnCanvasUid(note.id, c.id, sessions);
      const isDeletedNote = c.id === targetCaseId && removedNoteIds.has(note.id);

      for (const att of attachments) {
        const ext = kernel.aggregators.get(att.kind);
        const extensionLabel = ext?.shortLabel || att.kind;
        const itemCount = ext ? ext.countItems(note, att) : 0;
        const itemPreview = ext?.previewItemTitles
          ? ext.previewItemTitles(note, att, 4)
          : [];
        const resolved = resolveAggregatorDestination(
          att,
          note.id,
          c.id,
          cases,
          sessions,
          allCanvases
        );

        if (isDeletedNote) {
          const dest = resolved.status === "valid" ? resolved.destination : null;
          const destinationSurvives = dest ? !removedUidSet.has(dest.canvasUid) : false;
          outgoingAggregators.push({
            noteId: note.id,
            noteTitle: note.title || "Untitled note",
            kind: att.kind,
            extensionLabel,
            itemCount,
            itemPreview,
            destination: dest,
            destinationMissingTitle:
              resolved.status === "broken" ? resolved.lastKnownTitle : undefined,
            destinationSurvives,
          });
        } else if (
          resolved.status === "valid" &&
          !resolved.isCurrentCanvas &&
          removedUidSet.has(resolved.destination.canvasUid)
        ) {
          brokenIncomingAggregators.push({
            noteId: note.id,
            noteTitle: note.title || "Untitled note",
            sourceCaseId: c.id,
            sourceCaseTitle: c.title,
            sourceArchiveId: own.archiveId,
            kind: att.kind,
            extensionLabel,
            itemCount,
            targetCanvasTitle: resolved.destination.pathLabel,
            targetCanvasUid: resolved.destination.canvasUid,
          });
        }
      }
    }
  }

  return {
    targetTitle: targetEntry?.title || targetCase?.title || "Canvas",
    isRootFolder: targetArchiveId === null,
    removedCanvases,
    outgoingAggregators,
    brokenIncomingAggregators,
    counts: {
      notes: targetArchiveId === null ? targetSession?.notes.length ?? 0 : 0,
      sources: targetArchiveId === null ? targetSession?.sources.length ?? 0 : 0,
      pdfs: targetArchiveId === null ? targetSession?.pdfs.length ?? 0 : 0,
      goals: targetArchiveId === null ? targetSession?.goals.length ?? 0 : 0,
      flashcards: targetArchiveId === null ? targetSession?.flashcards.length ?? 0 : 0,
      images: targetArchiveId === null ? targetSession?.images.length ?? 0 : 0,
      subfolders:
        targetArchiveId === null
          ? (targetSession?.archives || []).filter((a) => !a.stack).length
          : 0,
    },
  };
}
