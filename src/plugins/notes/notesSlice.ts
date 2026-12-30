import { ensurePassageAnchors } from "@/lib/passageAnchors";
import { passageReferenceHtml } from "@/plugins/passages/passageModel";
import { SUBGOALS_AGGREGATOR_KIND, getNoteAggregators, resolveCanvasByUid } from "@/lib/aggregators";
import { toggleTaskInNote } from "@/lib/noteSubgoals";
import { readSourceView, renderCitedPassage } from "@/lib/sourceViews";
import { escapeHtml, stripHtml, uid } from "@/lib/utils";
import type {
  CanvasCardLayout,
  CardColor,
  EvidenceEdge,
  FieldNote,
} from "@/types/investigation";
import {
  getAbsolutePos,
  optimizeEdgesForShortestPaths,
  stackSpawnedSiblings,
} from "@/kernel/store/sessionHelpers";
import type { NotesSlice, StoreSliceCreator } from "@/kernel/store/types";

export const createNotesSlice: StoreSliceCreator<NotesSlice> = (
  set,
  get,
  { pushCheckpointInternal, triggerVaultSync, updateActiveSession }
) => {
  return {
  createFieldNote: (title, linkedSubgoalId, pos) => {
    pushCheckpointInternal("new note");
    const session = get().getActiveSession();
    const num = session.notes.length + 1;
    const defaultColor = get().appSettings.defaultNoteColor || "sage";
    const noteColor = pos?.color || defaultColor;
    const note: FieldNote = {
      id: uid("note"),
      title: title || `Note ${num}`,
      html: ensurePassageAnchors(`<p>Write your synthesis and key takeaways here...</p>`),
      plainText: "Write your synthesis and key takeaways here...",
      tags: [],
      color: noteColor,
      linkedSubgoalId:
        linkedSubgoalId || session.subgoals.find((s) => !s.completed)?.id,
      citedSourceIds: [],
      pinnedToCanvas: true,
      updatedAt: new Date().toISOString(),
    };

    const baseX = pos?.x ?? 180 + (session.notes.length % 5) * 60;
    const baseY = pos?.y ?? 580 + (session.notes.length % 4) * 45;

    updateActiveSession((cur) => {
      let nextLayouts: Record<string, CanvasCardLayout> = {
        ...cur.cardLayouts,
        [note.id]: {
          x: baseX,
          y: baseY,
          width: 310,
          height: 260,
          color: noteColor,
          spawnedFromId: pos?.spawnedFromId,
          spawnedSide: pos?.spawnedSide,
          manuallyMoved: false,
        },
      };
      if (pos?.spawnedFromId) {
        nextLayouts = stackSpawnedSiblings(
          pos.spawnedFromId,
          nextLayouts,
          cur.groups,
          pos.spawnedSide
        );
      }
      const activeArchId = get().activeArchiveId;
      return {
        ...cur,
        notes: [note, ...cur.notes],
        archives: activeArchId
          ? (cur.archives || []).map((a) =>
              a.id === activeArchId && !a.memberIds.includes(note.id)
                ? { ...a, memberIds: [...a.memberIds, note.id] }
                : a
            )
          : cur.archives || [],
        cardLayouts: nextLayouts,
      };
    });
    set({
      selectedCanvasIds: [note.id],
      selectedItem: { type: "note", id: note.id },
    });
    return note;
  },

  spawnLinkedNoteFromCard: (parentCardId, backwards = false) => {
    const session = get().getActiveSession();
    const parentRect = getAbsolutePos(
      parentCardId,
      session.cardLayouts,
      session.groups
    );
    const x = backwards
      ? Math.round(parentRect.x - 380)
      : Math.round(parentRect.x + parentRect.width + 78);
    const note = get().createFieldNote(
      "Follow-up Claim",
      undefined,
      {
        x,
        y: Math.round(parentRect.y + 9999),
        color: "sage",
        spawnedFromId: parentCardId,
        spawnedSide: backwards ? "left" : undefined,
      }
    );

    updateActiveSession((cur) => ({
      ...cur,
      edges: [
        ...cur.edges,
        {
          id: uid("edge"),
          source: parentCardId,
          target: note.id,
          kind: "DERIVES",
          label: "implies",
        },
      ],
    }));
    set({ rightPanelOpen: true });
    return note;
  },

  extractQuoteToNote: (sourceCardId, quoteText, seeLater, anchor) => {
    const session = get().getActiveSession();
    const src = session.sources.find((s) => s.id === sourceCardId);
    const parentRect = getAbsolutePos(
      sourceCardId,
      session.cardLayouts,
      session.groups
    );

    const rawClean = (quoteText || src?.excerpt || src?.title || "Excerpt")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 600);
    const original = src?.sectionView?.showFull
      ? session.sources.find(({ id }) => id === src.sectionView?.originalId) : undefined;
    const safeQuoteHtml = seeLater
      ? renderCitedPassage(rawClean, src && readSourceView(src, original))
      : escapeHtml(rawClean);
    pushCheckpointInternal(seeLater ? "save quote for later" : "extract quote");
    const stackEntryId = anchor?.stackEntryId ?? src?.stackEntries?.[src.activeStackIndex ?? 0]?.id;
    const highlight = src && (src.highlights?.find(h => h.id === anchor?.highlightId ||
       (h.text === rawClean && (h.occurrence ?? 0) === (anchor?.occurrence ?? 0) &&
        h.stackEntryId === stackEntryId && (h.fullArticle ?? false) === Boolean(src.sectionView?.showFull)))
      || get().addSourceHighlight(src.id, rawClean, "yellow", anchor?.occurrence, stackEntryId, false));
    const citation = src && highlight ? `<p data-passage-block="${uid("block")}">${passageReferenceHtml({ kind: "source", cardId: src.id, type: "highlight", anchorId: highlight.id, quote: highlight.text,
      resultId: src.chat?.results?.[src.chat.activeResultIndex ?? src.chat.results.length - 1]?.id })}</p>` : "";
    const shortTitle =
      rawClean.length > 42 ? `${rawClean.slice(0, 39)}...` : rawClean;

    const note: FieldNote = {
      id: uid("note"),
      title: shortTitle || `Excerpt from ${src?.title || "Source"}`,
      html: seeLater
        ? `<ul data-type="taskList"><li data-type="taskItem" data-checked="false"><p>Revisit passage from ${escapeHtml(src?.title || "source")}</p></li></ul><blockquote><p>${safeQuoteHtml}</p></blockquote>${citation}`
        : `<blockquote><p><mark>${safeQuoteHtml}</mark></p></blockquote><p><strong>My synthesis:</strong> </p>${citation}`,
      subgoalAggregator: seeLater ? { collapsible: true } : undefined,
      aggregators: seeLater
        ? [{ kind: SUBGOALS_AGGREGATOR_KIND, options: { collapsible: true } }]
        : undefined,
      plainText: seeLater ? rawClean : `${rawClean} — My synthesis:`,
      tags: seeLater ? ["excerpt", "see-later"] : ["excerpt"],
      linkedSubgoalId: src?.linkedSubgoalIds[0],
      citedSourceIds: src ? [src.id] : [],
      pinnedToCanvas: true,
      updatedAt: new Date().toISOString(),
    };

    updateActiveSession((cur) => {
      const rawLayouts: Record<string, CanvasCardLayout> = {
        ...cur.cardLayouts,
        [note.id]: {
          x: Math.round(parentRect.x + parentRect.width + 78),
          y: Math.round(parentRect.y + 9999),
          width: 320,
          height: 250,
          color: "yellow",
          spawnedFromId: sourceCardId,
          manuallyMoved: false,
        },
      };
      const stacked = stackSpawnedSiblings(
        sourceCardId,
        rawLayouts,
        cur.groups
      );
      const activeArchId = get().activeArchiveId;
      return {
        ...cur,
        notes: [note, ...cur.notes],
        archives: activeArchId
          ? (cur.archives || []).map((a) =>
              a.id === activeArchId && !a.memberIds.includes(note.id)
                ? { ...a, memberIds: [...a.memberIds, note.id] }
                : a
            )
          : cur.archives || [],
        cardLayouts: stacked,
        edges: [
          ...cur.edges,
          {
            id: uid("edge"),
            source: sourceCardId,
            target: note.id,
            kind: "CITES",
            label: "excerpt",
          },
        ],
      };
    });

    if (seeLater) set({ subgoalsHudOpen: true });
    else set({
      selectedCanvasIds: [note.id],
      selectedItem: { type: "note", id: note.id },
      rightPanelOpen: true,
    });
    return note;
  },

  configureNoteAggregator: (noteId, kind, config) => {
    const state = get();
    const resolvedTitle =
      config?.targetCanvasUid
        ? resolveCanvasByUid(config.targetCanvasUid, state.cases, state.sessions)?.pathLabel ||
          config.targetLastKnownTitle
        : undefined;
    pushCheckpointInternal(
      config ? `configure ${kind} aggregator` : `remove ${kind} aggregator`
    );
    updateActiveSession((session) => ({
      ...session,
      notes: session.notes.map((note) => {
        if (note.id !== noteId) return note;
        const existing = getNoteAggregators(note).filter((a) => a.kind !== kind);
        const nextAggregators = config
          ? [
              ...existing,
              {
                kind,
                targetCanvasUid: config.targetCanvasUid,
                targetLastKnownTitle: resolvedTitle,
                options: config.options,
              },
            ]
          : existing;
        const nextSubgoal =
          kind === SUBGOALS_AGGREGATOR_KIND
            ? config
              ? {
                  targetCanvasUid: config.targetCanvasUid,
                  targetLastKnownTitle: resolvedTitle,
                  collapsible:
                    config.options?.collapsible !== undefined
                      ? Boolean(config.options.collapsible)
                      : true,
                }
              : undefined
            : note.subgoalAggregator;
        return {
          ...note,
          aggregators: nextAggregators.length > 0 ? nextAggregators : undefined,
          subgoalAggregator: nextSubgoal,
          updatedAt: new Date().toISOString(),
        };
      }),
    }));
  },

  configureSubgoalAggregator: (noteId, config) => {
    const state = get();
    if (!config) {
      get().configureNoteAggregator(noteId, SUBGOALS_AGGREGATOR_KIND, undefined);
      return;
    }
    const targetCanvasUid =
      config.targetCanvasUid ??
      (config.targetArchiveId === null
        ? state.activeCaseId
        : config.targetArchiveId || undefined);
    const resolved = targetCanvasUid
      ? resolveCanvasByUid(targetCanvasUid, state.cases, state.sessions)
      : null;
    const targetLastKnownTitle =
      resolved?.pathLabel || config.targetLastKnownTitle;

    pushCheckpointInternal("configure subgoal aggregator");
    updateActiveSession((session) => ({
      ...session,
      notes: session.notes.map((note) => {
        if (note.id !== noteId) return note;
        const others = getNoteAggregators(note).filter(
          (a) => a.kind !== SUBGOALS_AGGREGATOR_KIND
        );
        const nextAttachment = {
          kind: SUBGOALS_AGGREGATOR_KIND,
          targetCanvasUid,
          targetLastKnownTitle,
          options: { collapsible: config.collapsible !== false },
        };
        return {
          ...note,
          subgoalAggregator: {
            ...config,
            targetCanvasUid,
            targetLastKnownTitle,
          },
          aggregators: [...others, nextAttachment],
          updatedAt: new Date().toISOString(),
        };
      }),
    }));
  },

  toggleNoteSubgoal: (noteId, taskId, sourceCaseId) => {
    const state = get();
    const targetCaseId = sourceCaseId || state.activeCaseId;
    const targetSession =
      targetCaseId === state.activeCaseId
        ? state.getActiveSession()
        : state.sessions[targetCaseId];
    const note = targetSession?.notes.find((n) => n.id === noteId);
    if (!note || !getNoteAggregators(note).some((a) => a.kind === SUBGOALS_AGGREGATOR_KIND)) {
      return;
    }
    const html = toggleTaskInNote(note.html, taskId);
    if (!html) return;
    if (targetCaseId === state.activeCaseId) {
      pushCheckpointInternal("toggle note subgoal");
      get().updateFieldNote(noteId, { html });
      return;
    }
    // Cross-folder aggregated note toggle: update source folder session directly and sync vault
    set((s) => {
      const sess = s.sessions[targetCaseId];
      if (!sess) return s;
      return {
        sessions: {
          ...s.sessions,
          [targetCaseId]: {
            ...sess,
            notes: sess.notes.map((n) =>
              n.id === noteId
                ? {
                    ...n,
                    html,
                    plainText: stripHtml(html),
                    updatedAt: new Date().toISOString(),
                  }
                : n
            ),
            lastUpdated: new Date().toISOString(),
          },
        },
      };
    });
    triggerVaultSync();
  },

  updateFieldNote: (noteId, patch) =>
    updateActiveSession((session) => {
      let edges = session.edges;
      if (patch.citedSourceIds) {
        for (const srcId of patch.citedSourceIds) {
          const hasEdge = edges.some(
            (e) =>
              (e.source === noteId && e.target === srcId) ||
              (e.source === srcId && e.target === noteId)
          );
          if (!hasEdge) {
            edges = [
              ...edges,
              {
                id: uid("edge"),
                source: srcId,
                target: noteId,
                kind: "CITES",
                label: "cites",
              },
            ];
          }
        }
      }
      const nextLayouts =
        patch.color !== undefined && session.cardLayouts[noteId]
          ? {
              ...session.cardLayouts,
              [noteId]: {
                ...session.cardLayouts[noteId],
                color: patch.color,
              },
            }
          : session.cardLayouts;
      return {
        ...session,
        edges,
        cardLayouts: nextLayouts,
        notes: session.notes.map((n) => {
          if (n.id !== noteId) return n;
          const nextHtml = patch.html !== undefined ? ensurePassageAnchors(patch.html) : n.html;
          return {
            ...n,
            ...patch,
            html: nextHtml,
            plainText:
              patch.html !== undefined ? stripHtml(nextHtml) : n.plainText,
            updatedAt: new Date().toISOString(),
          };
        }),
      };
    }),

  deleteFieldNote: (noteId) => {
    pushCheckpointInternal("delete note");
    updateActiveSession((session) => {
      const nextLayouts = { ...session.cardLayouts };
      delete nextLayouts[noteId];
      return {
        ...session,
        notes: session.notes.filter((n) => n.id !== noteId),
        cardLayouts: nextLayouts,
        edges: session.edges.filter(
          (e) => e.source !== noteId && e.target !== noteId
        ),
      };
    });
    const cur = get();
    const sel = cur.selectedItem;
    set({
      selectedItem: sel?.type === "note" && sel.id === noteId ? null : sel,
      selectedCanvasIds: cur.selectedCanvasIds.filter((id) => id !== noteId),
      connectFromCardId:
        cur.connectFromCardId === noteId ? null : cur.connectFromCardId,
    });
  },

  duplicateFieldNote: (noteId) => {
    const session = get().getActiveSession();
    const orig = session.notes.find((n) => n.id === noteId);
    if (!orig) return null;
    pushCheckpointInternal("duplicate note");
    const origRect = getAbsolutePos(
      noteId,
      session.cardLayouts,
      session.groups
    );
    const origLayout = session.cardLayouts[noteId];
    const clone: FieldNote = {
      ...orig,
      id: uid("note"),
      title: `${orig.title} (copy)`,
      updatedAt: new Date().toISOString(),
    };
    updateActiveSession((cur) => {
      const activeArchId = get().activeArchiveId;
      return {
        ...cur,
        notes: [clone, ...cur.notes],
        archives: activeArchId
          ? (cur.archives || []).map((a) =>
              a.id === activeArchId && !a.memberIds.includes(clone.id)
                ? { ...a, memberIds: [...a.memberIds, clone.id] }
                : a
            )
          : cur.archives || [],
        cardLayouts: {
          ...cur.cardLayouts,
          [clone.id]: {
            x: Math.round(origRect.x + 36),
            y: Math.round(origRect.y + 36),
            width: origLayout?.width || 310,
            height: origLayout?.height || 260,
            color: origLayout?.color || "sage",
            manuallyMoved: true,
          },
        },
      };
    });
    set({ selectedCanvasIds: [clone.id] });
    return clone;
  },
  };
};
