import { getVisibleCardIdSet } from "@/lib/archiveUtils";
import { computeForceLayout } from "@/lib/forceLayout";
import { computeShortestHandles } from "@/lib/shortestHandles";
import { uid } from "@/lib/utils";
import type {
  CanvasCardLayout,
  CanvasGroup,
  CardColor,
  EvidenceEdge,
} from "@/types/investigation";
import { COLOR_CYCLE } from "../persistence";
import {
  getAbsolutePos,
  optimizeEdgesForShortestPaths,
} from "../sessionHelpers";
import type { GraphSlice, StoreSliceCreator } from "../types";

export const createGraphSlice: StoreSliceCreator<GraphSlice> = (
  set,
  get,
  { pushCheckpointInternal, triggerVaultSync, updateActiveSession }
) => {
  return {
  updateCardLayout: (cardId, patch, recordHistory) => {
    const cur = get().getActiveSession().cardLayouts[cardId];
    if (cur) {
      const unchanged = (
        Object.keys(patch) as (keyof CanvasCardLayout)[]
      ).every((k) => cur[k] === patch[k]);
      if (unchanged) return;
    }
    if (recordHistory) {
      pushCheckpointInternal(recordHistory);
    }
    updateActiveSession((session) => ({
      ...session,
      cardLayouts: {
        ...session.cardLayouts,
        [cardId]: {
          ...(session.cardLayouts[cardId] || {
            x: 120,
            y: 120,
            width: 340,
            height: 300,
            color: "white",
          }),
          ...patch,
        },
      },
    }));
  },

  setNodesHidden: (ids, hidden) => {
    const unique = Array.from(new Set(ids)).filter(Boolean);
    if (unique.length === 0) return;
    pushCheckpointInternal(hidden ? "hide node" : "unhide node");
    updateActiveSession((session) => {
      const nextLayouts = { ...session.cardLayouts };
      for (const id of unique) {
        const cur = nextLayouts[id] || {
          x: 120,
          y: 120,
          width: 340,
          height: 300,
          color: "white" as CardColor,
        };
        nextLayouts[id] = { ...cur, hidden };
      }
      return { ...session, cardLayouts: nextLayouts };
    });
    if (hidden) {
      const hiddenSet = new Set(unique);
      set((s) => ({
        selectedCanvasIds: s.selectedCanvasIds.filter((id) => !hiddenSet.has(id)),
      }));
    }
  },

  toggleNodesHidden: (ids) => {
    const unique = Array.from(new Set(ids)).filter(Boolean);
    if (unique.length === 0) return;
    const layouts = get().getActiveSession().cardLayouts;
    const allHidden = unique.every((id) => Boolean(layouts[id]?.hidden));
    get().setNodesHidden(unique, !allHidden);
  },

  cycleCardColor: (cardId) => {
    pushCheckpointInternal("change color");
    updateActiveSession((session) => {
      const cur = session.cardLayouts[cardId];
      const isGroup = session.groups.some((g) => g.id === cardId);
      if (isGroup) {
        return {
          ...session,
          groups: session.groups.map((g) => {
            if (g.id !== cardId) return g;
            const idx = COLOR_CYCLE.indexOf(g.color);
            const next = COLOR_CYCLE[(idx + 1) % COLOR_CYCLE.length];
            return { ...g, color: next };
          }),
        };
      }
      if (!cur) return session;
      const idx = COLOR_CYCLE.indexOf(cur.color);
      const next = COLOR_CYCLE[(idx + 1) % COLOR_CYCLE.length];
      const isNote = session.notes.some((n) => n.id === cardId);
      return {
        ...session,
        notes: isNote
          ? session.notes.map((n) =>
              n.id === cardId ? { ...n, color: next } : n
            )
          : session.notes,
        cardLayouts: {
          ...session.cardLayouts,
          [cardId]: { ...cur, color: next },
        },
      };
    });
  },

  setCardColor: (cardId, color) => {
    pushCheckpointInternal("set color");
    updateActiveSession((session) => {
      if (session.groups.some((g) => g.id === cardId)) {
        return {
          ...session,
          groups: session.groups.map((g) =>
            g.id === cardId ? { ...g, color } : g
          ),
        };
      }
      const cur = session.cardLayouts[cardId];
      if (!cur) return session;
      const isNote = session.notes.some((n) => n.id === cardId);
      return {
        ...session,
        notes: isNote
          ? session.notes.map((n) =>
              n.id === cardId ? { ...n, color } : n
            )
          : session.notes,
        cardLayouts: {
          ...session.cardLayouts,
          [cardId]: { ...cur, color },
        },
      };
    });
  },

  createGroupFromSelection: (cardIds, title, emptyPos) => {
    pushCheckpointInternal("group cards");
    const session = get().getActiveSession();
    const archiveId = get().activeArchiveId;
    const visibleIds = getVisibleCardIdSet(session, archiveId);
    const validCards = cardIds.filter((id) => visibleIds.has(id));

    let minX = emptyPos?.x ?? 120;
    let minY = emptyPos?.y ?? 120;
    let maxX = minX + 520;
    let maxY = minY + 380;

    if (validCards.length > 0) {
      minX = Infinity;
      minY = Infinity;
      maxX = -Infinity;
      maxY = -Infinity;
      for (const id of validCards) {
        const abs = getAbsolutePos(
          id,
          session.cardLayouts,
          session.groups
        );
        minX = Math.min(minX, abs.x);
        minY = Math.min(minY, abs.y);
        maxX = Math.max(maxX, abs.x + abs.width);
        maxY = Math.max(maxY, abs.y + abs.height);
      }
      minX -= 28;
      minY -= 54;
      maxX += 28;
      maxY += 28;
    } else if (!emptyPos) {
      minX = 120 + session.groups.length * 80;
      minY = 560;
      maxX = minX + 520;
      maxY = minY + 380;
    }

    const newGroup: CanvasGroup = {
      id: uid("grp"),
      archiveId,
      title: title || `Section ${session.groups.length + 1}`,
      color:
        COLOR_CYCLE[(session.groups.length + 2) % COLOR_CYCLE.length],
      x: Math.round(minX),
      y: Math.round(minY),
      width: Math.max(360, Math.round(maxX - minX)),
      height: Math.max(280, Math.round(maxY - minY)),
    };

    updateActiveSession((cur) => {
      const nextLayouts = { ...cur.cardLayouts };
      for (const id of validCards) {
        const abs = getAbsolutePos(id, cur.cardLayouts, cur.groups);
        nextLayouts[id] = {
          ...(nextLayouts[id] || {
            x: abs.x,
            y: abs.y,
            width: abs.width,
            height: abs.height,
            color: "white",
          }),
          groupId: newGroup.id,
          x: Math.round(abs.x - newGroup.x),
          y: Math.round(abs.y - newGroup.y),
        };
      }
      return {
        ...cur,
        groups: [...cur.groups, newGroup],
        cardLayouts: nextLayouts,
      };
    });

    set({ selectedCanvasIds: [newGroup.id] });
    return newGroup;
  },

  updateGroup: (groupId, patch, recordHistory) => {
    const cur = get()
      .getActiveSession()
      .groups.find((g) => g.id === groupId);
    if (cur) {
      const unchanged = (
        Object.keys(patch) as (keyof CanvasGroup)[]
      ).every((k) => cur[k] === patch[k]);
      if (unchanged) return;
    }
    if (recordHistory) {
      pushCheckpointInternal(recordHistory);
    }
    updateActiveSession((session) => ({
      ...session,
      groups: session.groups.map((g) =>
        g.id === groupId ? { ...g, ...patch } : g
      ),
    }));
  },

  fitGroupToMembers: (groupId) => {
    pushCheckpointInternal("fit section");
    updateActiveSession((session) => {
      const grp = session.groups.find((g) => g.id === groupId);
      if (!grp) return session;
      const memberEntries = Object.entries(session.cardLayouts).filter(
        ([, l]) => l.groupId === groupId
      );
      if (memberEntries.length === 0) return session;
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const [, l] of memberEntries) {
        const ax = grp.x + l.x;
        const ay = grp.y + l.y;
        minX = Math.min(minX, ax);
        minY = Math.min(minY, ay);
        maxX = Math.max(maxX, ax + l.width);
        maxY = Math.max(maxY, ay + (l.collapsed ? 86 : l.height));
      }
      const nextGx = Math.round(minX - 24);
      const nextGy = Math.round(minY - 52);
      const nextLayouts = { ...session.cardLayouts };
      for (const [id, l] of memberEntries) {
        nextLayouts[id] = {
          ...l,
          x: Math.round(grp.x + l.x - nextGx),
          y: Math.round(grp.y + l.y - nextGy),
        };
      }
      return {
        ...session,
        groups: session.groups.map((g) =>
          g.id === groupId
            ? {
                ...g,
                x: nextGx,
                y: nextGy,
                width: Math.max(320, Math.round(maxX - minX + 48)),
                height: Math.max(220, Math.round(maxY - minY + 76)),
              }
            : g
        ),
        cardLayouts: nextLayouts,
      };
    });
  },

  deleteGroup: (groupId) => {
    pushCheckpointInternal("ungroup section");
    updateActiveSession((session) => {
      const grp = session.groups.find((g) => g.id === groupId);
      const nextLayouts = { ...session.cardLayouts };
      if (grp) {
        for (const [id, layout] of Object.entries(nextLayouts)) {
          if (layout.groupId === groupId) {
            nextLayouts[id] = {
              ...layout,
              groupId: undefined,
              x: Math.round(grp.x + layout.x),
              y: Math.round(grp.y + layout.y),
            };
          }
        }
      }
      return {
        ...session,
        groups: session.groups.filter((g) => g.id !== groupId),
        cardLayouts: nextLayouts,
      };
    });
  },

  deleteCanvasItems: (ids) => {
    if (ids.length === 0) return;
    pushCheckpointInternal(`delete ${ids.length} item(s)`);
    const idSet = new Set(ids);
    updateActiveSession((session) => {
      // A stack is a container, not just a card. Delete all of its owned
      // descendants in the same history entry; never follow symlink targets.
      const archivesById = new Map(session.archives.map((archive) => [archive.id, archive]));
      const visited = new Set<string>();
      const collect = (id: string) => {
        if (visited.has(id)) return;
        visited.add(id);
        idSet.add(id);
        const archive = archivesById.get(id);
        if (!archive) return;
        for (const memberId of archive.memberIds) collect(memberId);
        for (const group of session.groups) {
          if (group.archiveId === id) idSet.add(group.id);
        }
      };
      for (const id of ids) {
        if (archivesById.get(id)?.stack) collect(id);
      }
      const nextLayouts = { ...session.cardLayouts };
      // Detach members of deleted groups first
      for (const grp of session.groups) {
        if (!idSet.has(grp.id)) continue;
        for (const [cid, l] of Object.entries(nextLayouts)) {
          if (l.groupId === grp.id && !idSet.has(cid)) {
            nextLayouts[cid] = {
              ...l,
              groupId: undefined,
              x: Math.round(grp.x + l.x),
              y: Math.round(grp.y + l.y),
            };
          }
        }
      }
      for (const id of idSet) {
        delete nextLayouts[id];
      }
      return {
        ...session,
        groups: session.groups.filter((g) => !idSet.has(g.id)),
        sources: session.sources.filter((s) => !idSet.has(s.id)),
        notes: session.notes.filter((n) => !idSet.has(n.id)),
        goals: (session.goals || []).filter((g) => !idSet.has(g.id)),
        graphs: (session.graphs || []).filter((g) => !idSet.has(g.id)),
        functions: (session.functions || []).filter((fn) => !idSet.has(fn.id)),
        flashcards: (session.flashcards || []).filter(
          (f) => !idSet.has(f.id)
        ),
        images: (session.images || []).filter(
          (img) => !idSet.has(img.id)
        ),
        pdfs: (session.pdfs || []).filter(
          (p) => !idSet.has(p.id)
        ),
        symlinks: (session.symlinks || []).filter(
          (sy) => !idSet.has(sy.id)
        ),
        archives: (session.archives || [])
          .filter((a) => !idSet.has(a.id))
          .map((a) => {
            const memberIds = a.memberIds.filter((mid) => !idSet.has(mid));
            return {
              ...a,
              memberIds,
              stack: a.stack && {
                ...a.stack,
                activeMemberId: a.stack.activeMemberId && idSet.has(a.stack.activeMemberId)
                  ? memberIds[0] : a.stack.activeMemberId,
                originalId: a.stack.originalId && idSet.has(a.stack.originalId)
                  ? undefined : a.stack.originalId,
              },
            };
          }),
        cardLayouts: nextLayouts,
        edges: session.edges.filter(
          (e) => !idSet.has(e.source) && !idSet.has(e.target)
        ),
      };
    });
    set((state) => ({
      selectedCanvasIds: [],
      selectedItem: state.selectedItem && idSet.has(state.selectedItem.id) ? null : state.selectedItem,
      connectFromCardId: state.connectFromCardId && idSet.has(state.connectFromCardId) ? null : state.connectFromCardId,
      activeArchiveId: state.activeArchiveId && idSet.has(state.activeArchiveId) ? null : state.activeArchiveId,
    }));
  },

  moveCanvasItems: (moves, dropGroup) => {
    if (!moves.length) return;
    pushCheckpointInternal(moves.length === 1 ? "move card" : "move selection");
    updateActiveSession((session) => {
      const positions = new Map(moves.map((move) => [move.id, move]));
      const groups = session.groups.map((group) => {
        const move = positions.get(group.id);
        return move ? { ...group, x: move.x, y: move.y } : group;
      });
      const groupById = new Map(groups.map((group) => [group.id, group]));
      const cardLayouts = { ...session.cardLayouts };
      for (const { id, x, y } of moves) {
        const layout = cardLayouts[id];
        if (groupById.has(id) || !layout) continue;
        const originalGroup = layout.groupId && groupById.get(layout.groupId);
        const targetGroup = dropGroup?.id && groupById.get(dropGroup.id);
        const absoluteX = x + (originalGroup ? originalGroup.x : 0);
        const absoluteY = y + (originalGroup ? originalGroup.y : 0);
        cardLayouts[id] = dropGroup && dropGroup.id !== layout.groupId
          ? {
              ...layout,
              x: targetGroup ? Math.max(16, absoluteX - targetGroup.x) : absoluteX,
              y: targetGroup ? Math.max(48, absoluteY - targetGroup.y) : absoluteY,
              groupId: dropGroup.id,
              manuallyMoved: true,
            }
          : { ...layout, x, y, manuallyMoved: true };
      }
      return { ...session, groups, cardLayouts };
    });
  },

  assignCardToGroup: (cardId, groupId) =>
    updateActiveSession((session) => {
      const abs = getAbsolutePos(
        cardId,
        session.cardLayouts,
        session.groups
      );
      const targetGrp = groupId
        ? session.groups.find((g) => g.id === groupId)
        : undefined;
      const cur = session.cardLayouts[cardId];
      if (!cur) return session;
      return {
        ...session,
        cardLayouts: {
          ...session.cardLayouts,
          [cardId]: {
            ...cur,
            groupId: targetGrp?.id,
            x: targetGrp
              ? Math.max(16, Math.round(abs.x - targetGrp.x))
              : Math.round(abs.x),
            y: targetGrp
              ? Math.max(48, Math.round(abs.y - targetGrp.y))
              : Math.round(abs.y),
          },
        },
      };
    }),

  autoArrangeCanvas: () => {
    pushCheckpointInternal("tidy layout");
    updateActiveSession((session) => {
      const nextLayouts = { ...session.cardLayouts };
      let cursorX = 40;
      const nextGroups = session.groups.map((grp) => {
        if ((grp.archiveId ?? null) !== get().activeArchiveId) return grp;
        const members = Object.entries(nextLayouts).filter(
          ([, l]) => l.groupId === grp.id
        );
        let innerX = 24;
        let maxH = 380;
        for (const [id, l] of members) {
          nextLayouts[id] = {
            ...l,
            x: innerX,
            y: 52,
            manuallyMoved: false,
          };
          innerX += l.width + 44;
          maxH = Math.max(maxH, l.height + 76);
        }
        const width = Math.max(440, innerX - 20);
        const updated = { ...grp, x: cursorX, y: 64, width, height: maxH };
        cursorX += width + 60;
        return updated;
      });

      let looseX = 40;
      const looseY = 610;
      const allIds = getVisibleCardIdSet(session, get().activeArchiveId);
      for (const id of allIds) {
        const l = nextLayouts[id];
        if (!l || !l.groupId) {
          const w = l?.width || 360;
          const h = l?.height || 300;
          nextLayouts[id] = {
            ...(l || { color: "white" }),
            x: looseX,
            y: looseY,
            width: w,
            height: h,
            manuallyMoved: false,
          };
          looseX += w + 48;
        }
      }
      const optimizedEdges = get().appSettings.shortestSideArrows
        ? optimizeEdgesForShortestPaths(
            session.edges,
            nextLayouts,
            nextGroups
          )
        : session.edges;
      return {
        ...session,
        groups: nextGroups,
        cardLayouts: nextLayouts,
        edges: optimizedEdges,
      };
    });
  },

  forceArrangeCanvas: () => {
    pushCheckpointInternal("force-directed graph arrange");
    updateActiveSession((session) => {
      const allIds = [...getVisibleCardIdSet(session, get().activeArchiveId)];

      // Compute absolute coordinates first for every card
      const absLayouts: Record<string, CanvasCardLayout> = {};
      for (const id of allIds) {
        const base = session.cardLayouts[id] || {
          x: 120,
          y: 120,
          width: 340,
          height: 280,
          color: "white" as CardColor,
        };
        const abs = getAbsolutePos(id, session.cardLayouts, session.groups);
        absLayouts[id] = { ...base, x: abs.x, y: abs.y };
      }

      const { forceRepulsion, forceSpringGap } = get().appSettings;
      const solved = computeForceLayout(
        allIds,
        absLayouts,
        session.edges,
        { repulsion: forceRepulsion, springGap: forceSpringGap }
      );
      const nextLayouts: Record<string, CanvasCardLayout> = {
        ...session.cardLayouts,
      };

      // Refit groups neatly around their members' new force-directed positions
      const nextGroups = session.groups.map((grp) => {
        if ((grp.archiveId ?? null) !== get().activeArchiveId) return grp;
        const members = allIds.filter(
          (id) => session.cardLayouts[id]?.groupId === grp.id
        );
        if (members.length === 0) return grp;
        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;
        for (const id of members) {
          const p = solved[id];
          const l = absLayouts[id];
          minX = Math.min(minX, p.x);
          minY = Math.min(minY, p.y);
          maxX = Math.max(maxX, p.x + l.width);
          maxY = Math.max(maxY, p.y + (l.collapsed ? 86 : l.height));
        }
        const gx = Math.round(minX - 24);
        const gy = Math.round(minY - 52);
        for (const id of members) {
          const p = solved[id];
          nextLayouts[id] = {
            ...session.cardLayouts[id],
            x: Math.round(p.x - gx),
            y: Math.round(p.y - gy),
            manuallyMoved: false,
          };
        }
        return {
          ...grp,
          x: gx,
          y: gy,
          width: Math.max(360, Math.round(maxX - minX + 48)),
          height: Math.max(260, Math.round(maxY - minY + 76)),
        };
      });

      // Position ungrouped cards directly at solved force coordinates
      for (const id of allIds) {
        if (!session.cardLayouts[id]?.groupId) {
          const p = solved[id];
          nextLayouts[id] = {
            ...(session.cardLayouts[id] || {
              width: 340,
              height: 280,
              color: "white",
            }),
            x: p.x,
            y: p.y,
            manuallyMoved: false,
          };
        }
      }

      // Re-choose the shortest exit & entry side for EVERY arrow freely!
      const optimizedEdges = get().appSettings.shortestSideArrows
        ? optimizeEdgesForShortestPaths(
            session.edges,
            nextLayouts,
            nextGroups
          )
        : session.edges;

      return {
        ...session,
        groups: nextGroups,
        cardLayouts: nextLayouts,
        edges: optimizedEdges,
      };
    });
  },

  addEvidenceEdge: (
    source,
    target,
    kind,
    label,
    sourceHandle,
    targetHandle,
    manualHandles = false
  ) => {
    if (source === target) return;
    const session = get().getActiveSession();
    const duplicate = session.edges.some(
      (e) =>
        e.source === source &&
        e.target === target &&
        e.sourceHandle === sourceHandle &&
        e.targetHandle === targetHandle
    );
    if (duplicate) return;

    // Auto-label with exact Goal checklist item or Archive output port text!
    let resolvedLabel = label;
    if (!resolvedLabel) {
      const handleStr = sourceHandle || targetHandle || "";
      const goalMatch = handleStr.match(/^item-(?:left|right)-(.+)$/);
      if (goalMatch) {
        const itemId = goalMatch[1];
        for (const g of session.goals || []) {
          const found = g.items.find((it) => it.id === itemId);
          if (found) {
            resolvedLabel = found.text;
            break;
          }
        }
      }
      const outMatch = handleStr.match(/^out-(?:left|right)-(.+)$/);
      if (!resolvedLabel && outMatch) {
        const portId = outMatch[1];
        for (const arch of session.archives || []) {
          const found = arch.outputs.find((o) => o.id === portId);
          if (found) {
            resolvedLabel = found.label;
            break;
          }
        }
      }
    }

    pushCheckpointInternal("connect cards");
    updateActiveSession((cur) => {
      let finalSourceHandle = sourceHandle || "right";
      let finalTargetHandle = targetHandle || "left";
      if (!manualHandles) {
        const sRect = getAbsolutePos(source, cur.cardLayouts, cur.groups);
        const tRect = getAbsolutePos(target, cur.cardLayouts, cur.groups);
        const best = computeShortestHandles(
          sRect,
          tRect,
          sourceHandle,
          targetHandle
        );
        finalSourceHandle = best.sourceHandle;
        finalTargetHandle = best.targetHandle;
      }
      return {
        ...cur,
        edges: [
          ...cur.edges,
          {
            id: uid("edge"),
            source,
            target,
            sourceHandle: finalSourceHandle,
            targetHandle: finalTargetHandle,
            manualHandles: manualHandles || undefined,
            kind,
            label: resolvedLabel || kind.toLowerCase(),
          },
        ],
      };
    });
  },

  updateEvidenceEdge: (edgeId, patch) => {
    pushCheckpointInternal("update link");
    updateActiveSession((session) => ({
      ...session,
      edges: session.edges.map((e) =>
        e.id === edgeId ? { ...e, ...patch } : e
      ),
    }));
  },

  reverseEvidenceEdge: (edgeId) => {
    pushCheckpointInternal("reverse link");
    updateActiveSession((session) => ({
      ...session,
      edges: session.edges.map((e) => {
        if (e.id !== edgeId) return e;
        // Manually placed arrows swap their exact pinned handles without auto-rerouting
        if (e.manualHandles) {
          return {
            ...e,
            source: e.target,
            target: e.source,
            sourceHandle: e.targetHandle || "right",
            targetHandle: e.sourceHandle || "left",
            manualHandles: true,
          };
        }
        const sRect = getAbsolutePos(
          e.target,
          session.cardLayouts,
          session.groups
        );
        const tRect = getAbsolutePos(
          e.source,
          session.cardLayouts,
          session.groups
        );
        const best = computeShortestHandles(
          sRect,
          tRect,
          e.targetHandle,
          e.sourceHandle
        );
        return {
          ...e,
          source: e.target,
          target: e.source,
          sourceHandle: best.sourceHandle,
          targetHandle: best.targetHandle,
        };
      }),
    }));
  },

  resetEdgeHandlesToAuto: (edgeId) => {
    pushCheckpointInternal("optimize link path");
    updateActiveSession((session) => ({
      ...session,
      edges: session.edges.map((e) => {
        if (e.id !== edgeId) return e;
        const sRect = getAbsolutePos(
          e.source,
          session.cardLayouts,
          session.groups
        );
        const tRect = getAbsolutePos(
          e.target,
          session.cardLayouts,
          session.groups
        );
        const best = computeShortestHandles(
          sRect,
          tRect,
          e.sourceHandle,
          e.targetHandle
        );
        return {
          ...e,
          sourceHandle: best.sourceHandle,
          targetHandle: best.targetHandle,
          manualHandles: false,
        };
      }),
    }));
  },

  removeEvidenceEdge: (edgeId) => {
    pushCheckpointInternal("delete link");
    updateActiveSession((session) => ({
      ...session,
      edges: session.edges.filter((e) => e.id !== edgeId),
    }));
  },
  };
};
