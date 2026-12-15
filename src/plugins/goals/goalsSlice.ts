import { escapeHtml, uid } from "@/lib/utils";
import type {
  CanvasCardLayout,
  EvidenceEdge,
  FieldNote,
  GoalChecklistItem,
  GoalNodeModel,
} from "@/types/investigation";
import {
  getAbsolutePos,
  optimizeEdgesForShortestPaths,
  stackSpawnedSiblings,
} from "@/kernel/store/sessionHelpers";
import type { GoalsSlice, StoreSliceCreator } from "@/kernel/store/types";

export const createGoalsSlice: StoreSliceCreator<GoalsSlice> = (
  set,
  get,
  { pushCheckpointInternal, triggerVaultSync, updateActiveSession }
) => {
  return {
  createGoalNode: (title, items, pos) => {
    pushCheckpointInternal("create goal node");
    const session = get().getActiveSession();
    const goal: GoalNodeModel = {
      id: uid("goal"),
      title: title || `Research Goal ${(session.goals || []).length + 1}`,
      items: (
        items && items.length > 0
          ? items
          : ["Core mechanism or definition", "Key evidence / counterexample"]
      ).map((text) => ({
        id: uid("gi"),
        text,
        completed: false,
      })),
    };
    const x = pos?.x ?? 140 + (session.goals || []).length * 60;
    const y = pos?.y ?? 600 + (session.goals || []).length * 40;

    updateActiveSession((cur) => {
      const activeArchId = get().activeArchiveId;
      return {
        ...cur,
        goals: [...(cur.goals || []), goal],
        archives: activeArchId
          ? (cur.archives || []).map((a) =>
              a.id === activeArchId && !a.memberIds.includes(goal.id)
                ? { ...a, memberIds: [...a.memberIds, goal.id] }
                : a
            )
          : cur.archives || [],
        cardLayouts: {
          ...cur.cardLayouts,
          [goal.id]: {
            x,
            y,
            width: 350,
            height: 245,
            color: "yellow",
          },
        },
      };
    });
    set({ selectedCanvasIds: [goal.id] });
    return goal;
  },

  updateGoalNodeTitle: (goalId, title) =>
    updateActiveSession((cur) => ({
      ...cur,
      goals: (cur.goals || []).map((g) =>
        g.id === goalId ? { ...g, title } : g
      ),
    })),

  addGoalItem: (goalId, text) => {
    const clean = text.trim();
    if (!clean) return null;
    pushCheckpointInternal("add goal item");
    const item: GoalChecklistItem = {
      id: uid("gi"),
      text: clean,
      completed: false,
    };
    updateActiveSession((cur) => ({
      ...cur,
      goals: (cur.goals || []).map((g) =>
        g.id === goalId ? { ...g, items: [...g.items, item] } : g
      ),
    }));
    return item;
  },

  updateGoalItem: (goalId, itemId, patch) => {
    if (patch.completed !== undefined) {
      pushCheckpointInternal("toggle goal item");
    }
    updateActiveSession((cur) => ({
      ...cur,
      goals: (cur.goals || []).map((g) =>
        g.id === goalId
          ? {
              ...g,
              items: g.items.map((it) =>
                it.id === itemId ? { ...it, ...patch } : it
              ),
            }
          : g
      ),
    }));
  },

  deleteGoalItem: (goalId, itemId) => {
    pushCheckpointInternal("remove goal item");
    const leftH = `item-left-${itemId}`;
    const rightH = `item-right-${itemId}`;
    updateActiveSession((cur) => ({
      ...cur,
      goals: (cur.goals || []).map((g) =>
        g.id === goalId
          ? { ...g, items: g.items.filter((it) => it.id !== itemId) }
          : g
      ),
      edges: cur.edges.filter(
        (e) =>
          e.sourceHandle !== leftH &&
          e.sourceHandle !== rightH &&
          e.targetHandle !== leftH &&
          e.targetHandle !== rightH
      ),
    }));
  },

  deleteGoalNode: (goalId) => {
    pushCheckpointInternal("delete goal node");
    updateActiveSession((cur) => {
      const nextLayouts = { ...cur.cardLayouts };
      delete nextLayouts[goalId];
      return {
        ...cur,
        goals: (cur.goals || []).filter((g) => g.id !== goalId),
        cardLayouts: nextLayouts,
        edges: cur.edges.filter(
          (e) => e.source !== goalId && e.target !== goalId
        ),
      };
    });
    const cur = get();
    set({
      selectedCanvasIds: cur.selectedCanvasIds.filter((id) => id !== goalId),
      connectFromCardId:
        cur.connectFromCardId === goalId ? null : cur.connectFromCardId,
    });
  },

  pushNoteFromGoalItem: (goalId, itemId) => {
    const session = get().getActiveSession();
    const goal = (session.goals || []).find((g) => g.id === goalId);
    const item = goal?.items.find((it) => it.id === itemId);
    if (!goal || !item) return null;

    const parentRect = getAbsolutePos(
      goalId,
      session.cardLayouts,
      session.groups
    );

    const note = get().createFieldNote(item.text, undefined, {
      x: Math.round(parentRect.x + parentRect.width + 78),
      y: Math.round(parentRect.y + 9999),
      color: "sage",
      spawnedFromId: goalId,
    });

    updateActiveSession((cur) => ({
      ...cur,
      notes: cur.notes.map((n) =>
        n.id === note.id
          ? {
              ...n,
              html: `<p><strong>Fulfilling goal:</strong> ${escapeHtml(goal.title)} — <em>${escapeHtml(item.text)}</em></p><p></p>`,
              plainText: `Fulfilling goal: ${goal.title} — ${item.text}`,
            }
          : n
      ),
      edges: [
        ...cur.edges,
        {
          id: uid("edge"),
          source: goalId,
          sourceHandle: `item-right-${itemId}`,
          target: note.id,
          kind: "SUPPORTS",
          label: item.text,
        },
      ],
    }));

    set({ rightPanelOpen: true });
    return note;
  },
  };
};
