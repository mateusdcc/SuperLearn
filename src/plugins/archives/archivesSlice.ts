import { ensurePassageAnchors } from "@/lib/passageAnchors";
import {
  getCardOwnerArchiveId,
  getVisibleCardIdSet,
  resolveArchiveOutputs,
} from "@/lib/archiveUtils";
import { getPdfBounds, getWikipediaChapters, readSourceView } from "@/lib/sourceViews";
import { escapeHtml, stripHtml, uid } from "@/lib/utils";
import type {
  ArchiveNodeModel,
  ArchiveOutputPort,
  CanvasCardLayout,
  CanvasGroup,
  EvidenceEdge,
  EvidenceSource,
  FieldNote,
  PdfNodeModel,
} from "@/types/investigation";
import {
  getAbsolutePos,
  optimizeEdgesForShortestPaths,
  stackSpawnedSiblings,
} from "@/kernel/store/sessionHelpers";
import type { ArchivesSlice, StoreSliceCreator } from "@/kernel/store/types";

export const createArchivesSlice: StoreSliceCreator<ArchivesSlice> = (
  set,
  get,
  { pushCheckpointInternal, triggerVaultSync, updateActiveSession }
) => {
  return {
  createStack: (pos, split) => {
    const session = get().getActiveSession();
    const source = split?.kind === "wikipedia" ? session.sources.find(({ id }) => id === split.id) : undefined;
    const pdf = split?.kind === "pdf" ? session.pdfs.find(({ id }) => id === split.id) : undefined;
    const original = source ?? pdf;
    if (split && (!original || session.archives.some((archive) => archive.stack?.originalId === original.id))) {
      return null;
    }
    const now = new Date().toISOString();
    const refreshed = split?.kind === "wikipedia" ? split.refreshed : undefined;
    const fullSource = source && refreshed?.wiki_complete
      ? { ...source, markdown: refreshed.markdown, excerpt: refreshed.excerpt, wordCount: refreshed.word_count,
          outboundLinks: refreshed.outbound_links, wikiComplete: true }
      : source;
    const wikiViews: EvidenceSource[] = fullSource?.sourceKind === "wikipedia" && !fullSource.sectionView
      ? getWikipediaChapters(fullSource).map((chapter) => ({
          ...fullSource, ...chapter, id: uid("src"),
          highlights: fullSource.highlights?.filter(({ text }) => chapter.markdown.includes(text)),
          sectionView: { originalId: fullSource.id },
        }))
      : [];
    const bounds = pdf ? getPdfBounds(pdf) : null;
    const pdfViews: PdfNodeModel[] = split?.kind === "pdf" && pdf?.src && bounds
      ? split.ranges.filter(({ start, end }) => Number.isInteger(start) && Number.isInteger(end) &&
          start >= bounds.start && end <= bounds.end && start <= end)
        .map((pageRange) => ({
          ...pdf, id: uid("pdf"),
          title: `${pdf.title} · ${pageRange.start === pageRange.end ? `p. ${pageRange.start}` : `pp. ${pageRange.start}–${pageRange.end}`}`,
          pageRange, currentPage: pageRange.start, showFullDocument: false,
          extractedText: undefined,
          viewSettings: pdf.viewSettings && { ...pdf.viewSettings, lastScrollRatio: undefined },
          createdAt: now,
        }))
      : [];
    const copies = [...wikiViews, ...pdfViews];
    if (split && copies.length === 0) return null;
    const owner = original
      ? getCardOwnerArchiveId(original.id, session.archives)
      : get().activeArchiveId;
    const stack: ArchiveNodeModel = {
      id: uid("arch"), title: original?.title ?? "Stack Note", html: "", plainText: "",
      outputs: [], showInheritedOutputs: false,
      memberIds: [...copies.map(({ id }) => id), ...(original ? [original.id] : [])],
      parentArchiveId: owner,
      stack: { activeMemberId: copies[0]?.id, originalId: original?.id },
      createdAt: now, updatedAt: now,
    };
    pushCheckpointInternal(split ? "split into stack views" : "new stack note");
    updateActiveSession((cur) => {
      const originalLayout = original ? cur.cardLayouts[original.id] : undefined;
      const stackLayout: CanvasCardLayout = {
        ...pos, width: Math.max(480, originalLayout?.width ?? 0),
        height: Math.max(440, (originalLayout?.height ?? 0) + (originalLayout ? 80 : 0)),
        color: originalLayout?.color ?? "white",
        ...(originalLayout ? { x: originalLayout.x, y: originalLayout.y, groupId: originalLayout.groupId } : {}),
      };
      const cardLayouts = { ...cur.cardLayouts, [stack.id]: stackLayout };
      if (original && originalLayout) cardLayouts[original.id] = { ...originalLayout, groupId: undefined };
      copies.forEach((copy, index) => {
        cardLayouts[copy.id] = {
          ...(originalLayout ?? stackLayout), groupId: undefined,
          x: 32 + (index % 3) * (stackLayout.width + 35),
          y: 40 + Math.floor(index / 3) * (stackLayout.height + 35),
          collapsed: false, viewMode: "reader", spawnedFromId: undefined,
        };
      });
      return {
        ...cur, cardLayouts,
        sources: [...cur.sources.map((item) => item.id === fullSource?.id ? fullSource : item), ...wikiViews],
        pdfs: [...cur.pdfs, ...pdfViews],
        archives: [...cur.archives.map((archive) => archive.id === owner ? {
          ...archive, memberIds: [...archive.memberIds.filter((id) => id !== original?.id), stack.id],
          stack: archive.stack && { ...archive.stack, activeMemberId: stack.id },
        } : archive), stack],
      };
    });
    set({ selectedCanvasIds: [stack.id] });
    return stack;
  },

  setStackMember: (stackId, memberId) =>
    updateActiveSession((session) => ({
      ...session,
      archives: session.archives.map((archive) => archive.id === stackId &&
        archive.stack && archive.memberIds.includes(memberId) &&
        archive.stack.activeMemberId !== memberId
        ? { ...archive, stack: { ...archive.stack, activeMemberId: memberId } } : archive),
    })),

  addCardToStack: (stackId, cardId) => {
    const { activeCaseId } = get();
    const session = get().getActiveSession();
    const target = session.archives.find(({ id }) => id === stackId);
    if (!target?.stack || target.memberIds.includes(cardId) || stackId === cardId) return false;
    const sourceArchive = session.archives.find(({ id }) => id === cardId);
    for (let parent = target.parentArchiveId, seen = new Set<string>(); parent && !seen.has(parent);) {
      if (parent === cardId) return false;
      seen.add(parent);
      parent = session.archives.find(({ id }) => id === parent)?.parentArchiveId;
    }
    const kind = sourceArchive ? "archive"
      : session.notes.some(({ id }) => id === cardId) ? "note"
      : session.sources.some(({ id }) => id === cardId) ? "source"
      : session.pdfs.some(({ id }) => id === cardId) ? "pdf"
      : session.images.some(({ id }) => id === cardId) ? "image"
      : session.graphs.some(({ id }) => id === cardId) ? "graph"
      : session.goals.some(({ id }) => id === cardId) ? "goal"
      : session.flashcards.some(({ id }) => id === cardId) ? "flashcard"
      : session.symlinks.some(({ id }) => id === cardId) ? "symlink" : null;
    if (!kind) return false;
    pushCheckpointInternal("add card to stack");
    const moved = get().moveItemToFolder(kind, cardId, activeCaseId, activeCaseId, stackId);
    if (moved) {
      get().setStackMember(stackId, cardId);
      set({ selectedCanvasIds: [] });
    }
    return moved;
  },

  removeCardFromStack: (stackId, cardId) => {
    const stack = get().getActiveSession().archives.find(({ id }) => id === stackId);
    if (!stack?.stack || !stack.memberIds.includes(cardId) || cardId === stack.stack.originalId) return;
    pushCheckpointInternal("remove card from stack");
    updateActiveSession((session) => {
      const layout = session.cardLayouts[cardId];
      const position = getAbsolutePos(stackId, session.cardLayouts, session.groups);
      return {
        ...session,
        archives: session.archives.map((archive) => {
          if (archive.id === stackId) return { ...archive, memberIds: archive.memberIds.filter((id) => id !== cardId) };
          if (archive.id === cardId) return { ...archive, parentArchiveId: stack.parentArchiveId };
          if (archive.id === stack.parentArchiveId) return { ...archive, memberIds: [...archive.memberIds, cardId] };
          return archive;
        }),
        cardLayouts: layout ? { ...session.cardLayouts, [cardId]: {
          ...layout, x: position.x + position.width + 40, y: position.y, groupId: undefined,
        } } : session.cardLayouts,
      };
    });
  },

  setStackOutputHidden: (cardId, hidden) => {
    pushCheckpointInternal("change stack output visibility");
    get().updateCardLayout(cardId, { hideStackOutput: hidden });
  },

  toggleSourceSection: (sourceId, recordHistory = true) => {
    const source = get().getActiveSession().sources.find(({ id }) => id === sourceId);
    if (!source?.sectionView) return;
    if (recordHistory) pushCheckpointInternal("change article section view");
    const sectionView = { ...source.sectionView, showFull: !source.sectionView.showFull };
    updateActiveSession((session) => ({
      ...session, sources: session.sources.map((item) => item.id === sourceId ? { ...item, sectionView } : item),
    }));
  },

  collapseSelectionIntoArchive: (cardIds, title) => {
    const session = get().getActiveSession();
    const activeArchId = get().activeArchiveId;
    const existingArchives = session.archives || [];

    const visibleIds = getVisibleCardIdSet(session, activeArchId);
    const visibleGroups = new Map(session.groups
      .filter((group) => (group.archiveId ?? null) === activeArchId)
      .map((group) => [group.id, group]));
    const groupedCards = new Map<string, string[]>();
    for (const id of visibleIds) {
      const groupId = session.cardLayouts[id]?.groupId;
      if (!groupId) continue;
      const ids = groupedCards.get(groupId);
      if (ids) ids.push(id);
      else groupedCards.set(groupId, [id]);
    }

    const expandedIds = new Set<string>();
    const consumedGroupIds = new Set<string>();
    let inheritedGroupTitle: string | undefined;

    for (const rawId of cardIds) {
      const grp = visibleGroups.get(rawId);
      if (grp) {
        consumedGroupIds.add(grp.id);
        if (!inheritedGroupTitle) inheritedGroupTitle = grp.title;
        for (const id of groupedCards.get(grp.id) ?? []) expandedIds.add(id);
      } else if (visibleIds.has(rawId)) {
        expandedIds.add(rawId);
      }
    }

    const memberIds = Array.from(expandedIds);
    if (memberIds.length === 0 && !consumedGroupIds.size) return null;

    const memberSet = new Set(memberIds);
    for (const [groupId, ids] of groupedCards) {
      if (ids.every((id) => memberSet.has(id))) consumedGroupIds.add(groupId);
    }

    // Compute bounding box of the collapsed cluster to position the new Archive card right there
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    const absPositions: Record<
      string,
      { x: number; y: number; width: number; height: number }
    > = {};
    for (const mid of memberIds) {
      const abs = getAbsolutePos(mid, session.cardLayouts, session.groups);
      absPositions[mid] = abs;
      minX = Math.min(minX, abs.x);
      minY = Math.min(minY, abs.y);
      maxX = Math.max(maxX, abs.x + abs.width);
      maxY = Math.max(maxY, abs.y + abs.height);
    }

    for (const groupId of consumedGroupIds) {
      const group = visibleGroups.get(groupId);
      if (!group) continue;
      minX = Math.min(minX, group.x);
      minY = Math.min(minY, group.y);
      maxX = Math.max(maxX, group.x + group.width);
      maxY = Math.max(maxY, group.y + group.height);
    }

    const archX = Number.isFinite(minX)
      ? Math.round((minX + maxX) / 2 - 190)
      : 180;
    const archY = Number.isFinite(minY)
      ? Math.round((minY + maxY) / 2 - 165)
      : 140;

    // Resolve friendly titles for starter summary HTML
    const titleMap = new Map<string, string>();
    for (const s of session.sources) titleMap.set(s.id, s.title);
    for (const n of session.notes) titleMap.set(n.id, n.title);
    for (const g of session.goals || []) titleMap.set(g.id, g.title);
    for (const g of session.graphs || []) titleMap.set(g.id, g.title);
    for (const fn of session.functions || []) titleMap.set(fn.id, "Split function");
    for (const f of session.flashcards || []) titleMap.set(f.id, f.title);
    for (const a of existingArchives) titleMap.set(a.id, a.title);

    const archiveNum = existingArchives.length + 1;
    const archiveTitle =
      title?.trim() ||
      inheritedGroupTitle?.trim() ||
      `Research Archive ${archiveNum}`;

    const firstMemberTitle = titleMap.get(memberIds[0]) || "Synthesis";
    const now = new Date().toISOString();
    const newArchive: ArchiveNodeModel = {
      id: uid("arch"),
      title: archiveTitle,
      html: "<p></p>",
      plainText: "",
      outputs: [
        {
          id: uid("out"),
          label:
            firstMemberTitle.length <= 36
              ? firstMemberTitle
              : "Core finding",
        },
      ],
      showInheritedOutputs: true,
      memberIds,
      parentArchiveId: activeArchId || null,
      originalLayout: {
        cards: Object.fromEntries(memberIds.flatMap((id) => {
          const layout = session.cardLayouts[id];
          return layout ? [[id, layout]] : [];
        })),
        positions: Object.fromEntries(memberIds.flatMap((id) => {
          if (!session.cardLayouts[id]?.groupId) return [];
          const { x, y } = absPositions[id];
          return [[id, { x, y }]];
        })),
        groups: session.groups.filter((group) => consumedGroupIds.has(group.id)),
        connections: session.edges.filter(
          (edge) => memberSet.has(edge.source) !== memberSet.has(edge.target)
        ),
      },
      createdAt: now,
      updatedAt: now,
    };

    pushCheckpointInternal(`collapse into archive "${archiveTitle}"`);

    updateActiveSession((cur) => {
      // Keep grouped coordinates with their frame and lift partial group members into canvas coordinates.
      const nextLayouts: Record<string, CanvasCardLayout> = {
        ...cur.cardLayouts,
        [newArchive.id]: {
          x: archX,
          y: archY,
          width: 380,
          height: 320,
          color: "white",
          manuallyMoved: false,
        },
      };

      for (const mid of memberIds) {
        const prev = cur.cardLayouts[mid];
        const abs = absPositions[mid];
        if (prev?.groupId && abs && !consumedGroupIds.has(prev.groupId)) {
          nextLayouts[mid] = {
            ...prev,
            groupId: undefined,
            x: abs.x,
            y: abs.y,
          };
        }
      }

      // Update child archives' parentArchiveId and parent archive's memberIds (when nesting!)
      const nextArchives = [
        ...(cur.archives || []).map((a) => {
          if (memberSet.has(a.id)) {
            return { ...a, parentArchiveId: newArchive.id };
          }
          if (activeArchId && a.id === activeArchId) {
            return {
              ...a,
              memberIds: [
                ...a.memberIds.filter((id) => !memberSet.has(id)),
                newArchive.id,
              ],
            };
          }
          return a;
        }),
        newArchive,
      ];

      // Rewire cross-boundary arrows cleanly onto the new Archive node so zero connections are lost!
      const seenCross = new Set<string>();
      const nextEdges: EvidenceEdge[] = [];
      for (const edge of cur.edges) {
        const srcIn = memberSet.has(edge.source);
        const tgtIn = memberSet.has(edge.target);
        if (srcIn === tgtIn) {
          // Both inside or both outside -> keep untouched
          nextEdges.push(edge);
        } else if (srcIn && !tgtIn) {
          const key = `${newArchive.id}->${edge.target}:${edge.label || ""}`;
          if (!seenCross.has(key)) {
            seenCross.add(key);
            nextEdges.push({
              ...edge,
              source: newArchive.id,
              sourceHandle: "right",
              manualHandles: undefined,
            });
          }
        } else {
          const key = `${edge.source}->${newArchive.id}:${edge.label || ""}`;
          if (!seenCross.has(key)) {
            seenCross.add(key);
            nextEdges.push({
              ...edge,
              target: newArchive.id,
              targetHandle: "left",
              manualHandles: undefined,
            });
          }
        }
      }

      const nextGroups = cur.groups.map((group) =>
        consumedGroupIds.has(group.id) ? { ...group, archiveId: newArchive.id } : group
      );

      return {
        ...cur,
        archives: nextArchives,
        cardLayouts: nextLayouts,
        edges: nextEdges,
        groups: nextGroups,
      };
    });

    set({
      selectedCanvasIds: [newArchive.id],
      selectedItem: { type: "archive", id: newArchive.id },
    });
    return newArchive;
  },

  unarchiveNode: (archiveId) => {
    const session = get().getActiveSession();
    const arch = (session.archives || []).find((a) => a.id === archiveId);
    if (!arch) return;

    pushCheckpointInternal(`unarchive "${arch.title}"`);
    const parentId = arch.parentArchiveId || null;
    updateActiveSession((cur) => {
      const nextLayouts = { ...cur.cardLayouts };
      delete nextLayouts[archiveId];

      const original = arch.originalLayout;
      const originalGroups = new Map((original?.groups ?? []).map((group) => [group.id, group]));
      const nextGroups = cur.groups
        .filter((group) => !originalGroups.has(group.id))
        .map((group) => group.archiveId === archiveId ? { ...group, archiveId: parentId } : group);
      nextGroups.push(...[...originalGroups.values()].map((group) => ({ ...group, archiveId: parentId })));
      const restoredGroups = new Map(nextGroups
        .filter((group) => (group.archiveId ?? null) === parentId)
        .map((group) => [group.id, group]));

      for (const id of arch.memberIds) {
        const saved = original?.cards[id];
        if (!saved || !nextLayouts[id]) continue;
        if (!saved.groupId) {
          nextLayouts[id] = saved;
          continue;
        }
        const group = restoredGroups.get(saved.groupId);
        const position = original?.positions?.[id];
        if (position) {
          nextLayouts[id] = {
            ...saved,
            groupId: group?.id,
            x: position.x - (group?.x ?? 0),
            y: position.y - (group?.y ?? 0),
          };
        } else if (group) {
          nextLayouts[id] = saved;
        }
      }

      const memberSet = new Set(arch.memberIds);
      const nextArchives = (cur.archives || [])
        .filter((a) => a.id !== archiveId)
        .map((a) => {
          if (memberSet.has(a.id)) {
            return { ...a, parentArchiveId: parentId };
          }
          if (parentId && a.id === parentId) {
            return {
              ...a,
              memberIds: [
                ...a.memberIds.filter((id) => id !== archiveId),
                ...arch.memberIds,
              ],
            };
          }
          return a;
        });

      const nextEdges = cur.edges.filter(
        (edge) => edge.source !== archiveId && edge.target !== archiveId
      );
      const edgeIds = new Set(nextEdges.map((edge) => edge.id));
      for (const edge of original?.connections ?? []) {
        if (!edgeIds.has(edge.id) && nextLayouts[edge.source] && nextLayouts[edge.target]) {
          nextEdges.push(edge);
          edgeIds.add(edge.id);
        }
      }

      return {
        ...cur,
        archives: nextArchives,
        groups: nextGroups,
        cardLayouts: nextLayouts,
        edges: nextEdges,
      };
    });

    const curState = get();
    set({
      activeArchiveId:
        curState.activeArchiveId === archiveId
          ? parentId
          : curState.activeArchiveId,
      selectedItem:
        curState.selectedItem?.type === "archive" &&
        curState.selectedItem.id === archiveId
          ? null
          : curState.selectedItem,
      selectedCanvasIds: arch.memberIds,
    });
  },

  updateArchiveNode: (archiveId, patch) =>
    updateActiveSession((cur) => ({
      ...cur,
      archives: (cur.archives || []).map((a) =>
        a.id === archiveId
          ? {
              ...a,
              ...patch,
              html: patch.html !== undefined ? ensurePassageAnchors(patch.html) : a.html,
              plainText:
                patch.html !== undefined
                  ? stripHtml(patch.html)
                  : a.plainText,
              updatedAt: new Date().toISOString(),
            }
          : a
      ),
    })),

  addArchiveOutput: (archiveId, label) => {
    const clean = label.trim();
    if (!clean) return null;
    pushCheckpointInternal("add archive output");
    const port: ArchiveOutputPort = { id: uid("out"), label: clean };
    updateActiveSession((cur) => ({
      ...cur,
      archives: (cur.archives || []).map((a) =>
        a.id === archiveId
          ? {
              ...a,
              outputs: [...a.outputs, port],
              updatedAt: new Date().toISOString(),
            }
          : a
      ),
    }));
    return port;
  },

  updateArchiveOutput: (archiveId, outputId, label) =>
    updateActiveSession((cur) => ({
      ...cur,
      archives: (cur.archives || []).map((a) =>
        a.id === archiveId
          ? {
              ...a,
              outputs: a.outputs.map((o) =>
                o.id === outputId ? { ...o, label } : o
              ),
              updatedAt: new Date().toISOString(),
            }
          : a
      ),
    })),

  deleteArchiveOutput: (archiveId, outputId) => {
    pushCheckpointInternal("remove archive output");
    const leftHandle = `out-left-${outputId}`;
    const rightHandle = `out-right-${outputId}`;
    updateActiveSession((cur) => ({
      ...cur,
      archives: (cur.archives || []).map((a) =>
        a.id === archiveId
          ? {
              ...a,
              outputs: a.outputs.filter((o) => o.id !== outputId),
              updatedAt: new Date().toISOString(),
            }
          : a
      ),
      edges: cur.edges.filter(
        (e) =>
          e.sourceHandle !== leftHandle &&
          e.sourceHandle !== rightHandle &&
          e.targetHandle !== leftHandle &&
          e.targetHandle !== rightHandle
      ),
    }));
  },

  pushNoteFromArchiveOutput: (archiveId, outputId) => {
    const session = get().getActiveSession();
    const archives = session.archives || [];
    const arch = archives.find((a) => a.id === archiveId);
    if (!arch) return null;
    const resolved = resolveArchiveOutputs(archiveId, archives, true);
    const port =
      resolved.own.find((o) => o.id === outputId) ||
      resolved.inherited.find((o) => o.id === outputId);
    if (!port) return null;

    const archRect = getAbsolutePos(
      archiveId,
      session.cardLayouts,
      session.groups
    );
    const note = get().createFieldNote(port.label.slice(0, 44), undefined, {
      x: Math.round(archRect.x + archRect.width + 90),
      y: Math.round(archRect.y + 9999),
      color: "sage",
      spawnedFromId: archiveId,
    });

    get().updateFieldNote(note.id, {
      html: `<p><strong>Output from Archive:</strong> ${escapeHtml(
        arch.title
      )} → <em>${escapeHtml(port.label)}</em></p><p>Build your next argument or synthesis here...</p>`,
    });

    updateActiveSession((cur) => ({
      ...cur,
      edges: [
        ...cur.edges,
        {
          id: uid("edge"),
          source: archiveId,
          target: note.id,
          sourceHandle: `out-right-${port.id}`,
          targetHandle: "left",
          kind: "DERIVES",
          label: port.label,
        },
      ],
    }));
    set({ rightPanelOpen: true });
    return note;
  },

  deleteArchiveNode: (archiveId) => {
    get().unarchiveNode(archiveId);
  },
  };
};
