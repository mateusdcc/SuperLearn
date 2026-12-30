import { BOOKMARK_HEIGHT, BOOKMARK_WIDTH, getReferenceTarget } from "@/lib/bookmarks";
import { uid } from "@/lib/utils";
import type {
  CanvasCardLayout,
  CanvasImageModel,
  CardColor,
  EvidenceEdge,
  SymlinkNodeModel,
} from "@/types/investigation";
import {
  createInitialSession,
  getAbsolutePos,
  optimizeEdgesForShortestPaths,
  stackSpawnedSiblings,
} from "@/kernel/store/sessionHelpers";
import type { MediaSlice, StoreSliceCreator } from "@/kernel/store/types";

export const createMediaSlice: StoreSliceCreator<MediaSlice> = (
  set,
  get,
  { pushCheckpointInternal, triggerVaultSync, updateActiveSession }
) => {
  return {
  setNodeBookmarked: (caseId, nodeId, bookmarked) => {
    const session = get().sessions[caseId];
    if (!session || (bookmarked && !getReferenceTarget(session, nodeId))) return false;
    const existing = session.bookmarks ?? [];
    if (existing.includes(nodeId) === bookmarked) return false;
    set((state) => ({ sessions: { ...state.sessions, [caseId]: {
      ...session, bookmarks: bookmarked ? [nodeId, ...existing] : existing.filter((id) => id !== nodeId),
      lastUpdated: new Date().toISOString(),
    } } }));
    triggerVaultSync();
    return true;
  },

  createImageNode: (title, src, opts) => {
    pushCheckpointInternal("add image");
    const session = get().getActiveSession();
    const num = (session.images || []).length + 1;
    const img: CanvasImageModel = {
      id: uid("img"),
      title: title || `Image ${num}`,
      src,
      caption: opts?.caption || "",
      naturalWidth: opts?.naturalWidth,
      naturalHeight: opts?.naturalHeight,
      createdAt: new Date().toISOString(),
    };
    const aspect =
      opts?.naturalWidth && opts?.naturalHeight
        ? opts.naturalWidth / opts.naturalHeight
        : 1.35;
    const width = Math.round(opts?.width ?? Math.min(460, Math.max(260, 340)));
    const height = Math.round(
      opts?.height ?? Math.min(460, Math.max(200, Math.round(width / aspect) + 46))
    );
    const baseX = opts?.x ?? 220 + ((session.images || []).length % 5) * 55;
    const baseY = opts?.y ?? 200 + ((session.images || []).length % 4) * 50;

    updateActiveSession((cur) => {
      const activeArchId = get().activeArchiveId;
      return {
        ...cur,
        images: [img, ...(cur.images || [])],
        archives: activeArchId
          ? (cur.archives || []).map((a) =>
              a.id === activeArchId && !a.memberIds.includes(img.id)
                ? { ...a, memberIds: [...a.memberIds, img.id] }
                : a
            )
          : cur.archives || [],
        cardLayouts: {
          ...cur.cardLayouts,
          [img.id]: {
            x: baseX,
            y: baseY,
            width,
            height,
            color: "white",
            manuallyMoved: false,
          },
        },
      };
    });
    set({ selectedCanvasIds: [img.id] });
    return img;
  },

  updateImageNode: (imageId, patch) =>
    updateActiveSession((session) => ({
      ...session,
      images: (session.images || []).map((img) =>
        img.id === imageId ? { ...img, ...patch } : img
      ),
    })),

  deleteImageNode: (imageId) => {
    pushCheckpointInternal("delete image");
    updateActiveSession((session) => {
      const nextLayouts = { ...session.cardLayouts };
      delete nextLayouts[imageId];
      return {
        ...session,
        images: (session.images || []).filter((img) => img.id !== imageId),
        archives: (session.archives || []).map((a) => ({
          ...a,
          memberIds: a.memberIds.filter((mid) => mid !== imageId),
        })),
        cardLayouts: nextLayouts,
        edges: session.edges.filter(
          (e) => e.source !== imageId && e.target !== imageId
        ),
      };
    });
    const sel = get().selectedItem;
    if (sel?.type === "image" && sel.id === imageId) {
      set({ selectedItem: null });
    }
  },

  spawnImageFromPdf: (pdfId, page, title, src, dims) =>
    get().spawnImageFromCanvasSource(pdfId, page, title, src, dims),

  spawnImageFromWeb: (sourceId, title, src, dims) =>
    get().spawnImageFromCanvasSource(sourceId, null, title, src, dims),

  spawnImageFromCanvasSource: (cardId, page, title, src, dims) => {
    const session = get().getActiveSession();
    const original = page === null ? session.sources.find((item) => item.id === cardId)
      : session.pdfs.find((item) => item.id === cardId);
    if (!original) return null;

    pushCheckpointInternal(`extract image from "${original.title}"`);
    let anchorId = cardId;
    const seen = new Set<string>([cardId]);
    let owner = session.archives.find((archive) => archive.stack && archive.memberIds.includes(anchorId));
    while (owner && owner.id !== get().activeArchiveId && !seen.has(owner.id)) {
      anchorId = owner.id;
      seen.add(anchorId);
      owner = session.archives.find((archive) => archive.stack && archive.memberIds.includes(anchorId));
    }
    const position = getAbsolutePos(anchorId, session.cardLayouts, session.groups);
    const img: CanvasImageModel = {
      id: uid("img"),
      title: title || `${original.title} · ${page === null ? "Web crop" : `Fig p.${page}`}`,
      src,
      caption: `Extracted from ${original.title}${page === null ? "" : ` (page ${page})`}`,
      naturalWidth: dims?.naturalWidth,
      naturalHeight: dims?.naturalHeight,
      createdAt: new Date().toISOString(),
    };
    const aspect =
      dims?.naturalWidth && dims?.naturalHeight
        ? dims.naturalWidth / dims.naturalHeight
        : 1.35;
    const width = Math.round(Math.min(460, Math.max(260, 340)));
    const height = Math.round(
      Math.min(460, Math.max(200, Math.round(width / aspect) + 46))
    );
    const existingCount = session.edges.filter(
      (e) => e.source === cardId
    ).length;
    const imgX = Math.round(position.x + position.width + 64);
    const imgY = Math.round(position.y + existingCount * 46);

    updateActiveSession((cur) => {
      const activeArchId = get().activeArchiveId;
      return {
        ...cur,
        images: [img, ...(cur.images || [])],
        archives: activeArchId
          ? (cur.archives || []).map((a) =>
              a.id === activeArchId && !a.memberIds.includes(img.id)
                ? { ...a, memberIds: [...a.memberIds, img.id] }
                : a
            )
          : cur.archives || [],
        cardLayouts: {
          ...cur.cardLayouts,
          [img.id]: {
            x: imgX,
            y: imgY,
            width,
            height,
            color: "white",
            spawnedFromId: cardId,
            manuallyMoved: false,
          },
        },
        edges: [
          ...cur.edges,
          {
            id: uid("edge"),
            source: cardId,
            target: img.id,
            sourceHandle: "right",
            targetHandle: "left",
            kind: "DERIVES",
            label: page === null ? "web crop" : `fig p.${page}`,
          },
        ],
      };
    });
    set({ selectedCanvasIds: [img.id] });
    return img;
  },

  createSymlinkNode: (targetKind, targetId, opts) => {
    const state = get();
    const targetCaseId = opts?.targetCaseId ?? state.activeCaseId;
    const targetCaseDef = state.cases.find((c) => c.id === targetCaseId);
    if (!targetCaseDef) return null;
    const targetSession =
      state.sessions[targetCaseId] || createInitialSession(targetCaseDef);

    // Validate the live target, never copy its contents.
    if (getReferenceTarget(targetSession, targetId)?.kind !== targetKind) return null;
    if (!opts?.bookmark && (targetKind === "graph" || targetKind === "group")) return null;

    const destCaseId = opts?.destCaseId ?? state.activeCaseId;
    const destCaseDef = state.cases.find((c) => c.id === destCaseId);
    if (!destCaseDef) return null;

    const sameAsActive = destCaseId === state.activeCaseId;
    const destArchiveId =
      opts?.destArchiveId !== undefined
        ? opts.destArchiveId
        : sameAsActive
          ? state.activeArchiveId
          : null;

    const sym: SymlinkNodeModel = {
      id: uid("sym"),
      targetCaseId,
      targetId,
      targetKind,
      alias: opts?.alias,
      bookmark: opts?.bookmark,
      createdAt: new Date().toISOString(),
    };

    const origLayout = targetSession.cardLayouts[targetId];
    const origAbs = origLayout
      ? getAbsolutePos(targetId, targetSession.cardLayouts, targetSession.groups)
      : { x: 160, y: 140, width: 340, height: 240 };

    const origOwnerArchive =
      (targetSession.archives || []).find((a) => a.memberIds.includes(targetId))?.id ?? null;
    const sameScope = targetCaseId === destCaseId && destArchiveId === origOwnerArchive;

    const defaultWidth = opts?.bookmark ? BOOKMARK_WIDTH :
      targetKind === "source" ? 360 : targetKind === "archive" ? 360 : 320;
    const defaultHeight = opts?.bookmark ? BOOKMARK_HEIGHT :
      targetKind === "image" ? 250 : targetKind === "source" ? 260 : 230;
    const defaultColor: CardColor = origLayout?.color ?? "lavender";

    if (sameAsActive) {
      pushCheckpointInternal("create symlink");
      updateActiveSession((session) => {
        const count = (session.symlinks || []).length;
        const x =
          opts?.x ??
          (sameScope ? Math.round(origAbs.x + origAbs.width + 44) : 140 + (count % 4) * 52);
        const y =
          opts?.y ??
          (sameScope ? Math.round(origAbs.y + 16) : 140 + (count % 4) * 44);
        const nextArchives = destArchiveId
          ? (session.archives || []).map((a) =>
              a.id === destArchiveId && !a.memberIds.includes(sym.id)
                ? { ...a, memberIds: [...a.memberIds, sym.id] }
                : a
            )
          : session.archives || [];
        return {
          ...session,
          symlinks: [sym, ...(session.symlinks || [])],
          archives: nextArchives,
          cardLayouts: {
            ...session.cardLayouts,
            [sym.id]: {
              x,
              y,
              width: defaultWidth,
              height: defaultHeight,
              color: defaultColor,
              manuallyMoved: true,
            },
          },
        };
      });
      return sym;
    }

    // Cross-folder symlink placement
    const dstSession =
      state.sessions[destCaseId] || createInitialSession(destCaseDef);
    const count = (dstSession.symlinks || []).length;
    const x = opts?.x ?? 140 + (count % 4) * 52;
    const y = opts?.y ?? 140 + (count % 4) * 44;
    const nextDstArchives = destArchiveId
      ? (dstSession.archives || []).map((a) =>
          a.id === destArchiveId && !a.memberIds.includes(sym.id)
            ? { ...a, memberIds: [...a.memberIds, sym.id] }
            : a
        )
      : dstSession.archives || [];

    set({
      sessions: {
        ...state.sessions,
        [destCaseId]: {
          ...dstSession,
          symlinks: [sym, ...(dstSession.symlinks || [])],
          archives: nextDstArchives,
          cardLayouts: {
            ...dstSession.cardLayouts,
            [sym.id]: {
              x,
              y,
              width: defaultWidth,
              height: defaultHeight,
              color: defaultColor,
              manuallyMoved: true,
            },
          },
          lastUpdated: new Date().toISOString(),
        },
      },
    });
    triggerVaultSync();
    return sym;
  },

  updateSymlinkNode: (symlinkId, patch) => {
    updateActiveSession((session) => ({
      ...session,
      symlinks: (session.symlinks || []).map((sy) =>
        sy.id === symlinkId ? { ...sy, ...patch } : sy
      ),
    }));
  },

  deleteSymlinkNode: (symlinkId) => {
    pushCheckpointInternal("remove symlink");
    updateActiveSession((session) => {
      const nextLayouts = { ...session.cardLayouts };
      delete nextLayouts[symlinkId];
      return {
        ...session,
        symlinks: (session.symlinks || []).filter((sy) => sy.id !== symlinkId),
        archives: (session.archives || []).map((a) => ({
          ...a,
          memberIds: a.memberIds.filter((mid) => mid !== symlinkId),
        })),
        cardLayouts: nextLayouts,
        edges: session.edges.filter(
          (e) => e.source !== symlinkId && e.target !== symlinkId
        ),
      };
    });
  },
  };
};
