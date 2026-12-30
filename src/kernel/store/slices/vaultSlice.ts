import { importNoteMarkdown } from "@/plugins/notes/table/tableHtml";
import { isMathRenderer, resolveNoteMathSettings } from "@/types/noteMath";
import { BUILTIN_CASES } from "@/data/cases";
import { getPlatform, isTauriRuntime } from "@/kernel/platform";
import { getChatSettings } from "@/lib/chatSettings";
import { DEFAULT_CLI_SETTINGS, normalizeCliSettings } from "@/services/cliProvider";
import { getCardOwnerArchiveId } from "@/lib/archiveUtils";
import { uid } from "@/lib/utils";
import type {
  AppSettings,
  ArchiveNodeModel,
  CanvasCardLayout,
  CardColor,
  CaseDefinition,
  CaseSessionState,
  CliSettings,
  EvidenceSource,
  FieldNote,
} from "@/types/investigation";
import { COLOR_CYCLE, DEFAULT_APP_SETTINGS, DEFAULT_HOTKEYS } from "../persistence";
import {
  createDefaultFolderMetadata,
  createInitialSession,
  fallbackSessionCache,
  normalizeSession,
  optimizeEdgesForShortestPaths,
} from "../sessionHelpers";
import type { StoreSliceCreator, VaultSlice } from "../types";

const initialCase = BUILTIN_CASES[0];
const bridgeListVaults = () => getPlatform().vault.listVaults();
const bridgeOpenVault = (path: string) => getPlatform().vault.openVault(path);
const bridgeCreateVault = (name: string, parentDir: string) =>
  getPlatform().vault.createVault(name, parentDir);
const bridgeRemoveVault = (vaultId: string) =>
  getPlatform().vault.removeVaultFromList(vaultId);

export const createVaultSlice: StoreSliceCreator<VaultSlice> = (
  set,
  get,
  { pushCheckpointInternal, triggerVaultSync, updateActiveSession }
) => {
  return {
  cases: BUILTIN_CASES,
  activeCaseId: initialCase.id,
  sessions: {
    [initialCase.id]: createInitialSession(initialCase),
  },
  totalXp: 0,
  defendedCaseIds: [],

  activeVault: null,
  vaults: [],
  vaultManagerOpen: false,
  vaultManagerMode: "home",

  setVaultManagerOpen: (vaultManagerOpen, mode) =>
    set((s) => ({
      vaultManagerOpen,
      vaultManagerMode: mode ?? (vaultManagerOpen ? "home" : s.vaultManagerMode),
    })),

  flushVaultToDisk: () => {
    triggerVaultSync();
  },

  applyVaultLoadResult: (result) => {
    let loadedCases: CaseDefinition[] | null = null;
    let loadedSessions: Record<string, CaseSessionState> | null = null;
    let loadedActiveCaseId: string | null = null;
    let loadedSettings: AppSettings = {
      ...DEFAULT_APP_SETTINGS,
      hotkeys: { ...DEFAULT_HOTKEYS },
    };
    let loadedCliSettings: CliSettings = { ...DEFAULT_CLI_SETTINGS };
    let loadedLeftWidth = get().leftSidebarWidth;
    let loadedRightWidth = get().rightPanelWidth;

    if (result.configJson) {
      try {
        const cfg = JSON.parse(result.configJson);
        if (cfg?.appSettings) {
          loadedSettings = {
            ...DEFAULT_APP_SETTINGS,
            ...cfg.appSettings,
            noteMath: resolveNoteMathSettings(cfg.appSettings.noteMath),
            chat: getChatSettings(cfg.appSettings.chat),
            hotkeys: { ...DEFAULT_HOTKEYS, ...(cfg.appSettings.hotkeys || {}) },
          };
        }
        if (cfg?.cliSettings || cfg?.appSettings?.chat) {
          loadedCliSettings = normalizeCliSettings(
            cfg?.cliSettings,
            cfg?.appSettings?.chat
          );
        }
        if (typeof cfg?.leftSidebarWidth === "number") loadedLeftWidth = cfg.leftSidebarWidth;
        if (typeof cfg?.rightPanelWidth === "number") loadedRightWidth = cfg.rightPanelWidth;
        if (typeof cfg?.activeCaseId === "string") loadedActiveCaseId = cfg.activeCaseId;
      } catch {
        // ignore malformed config
      }
    }

    if (result.workspaceJson) {
      try {
        const ws = JSON.parse(result.workspaceJson);
        const rawCases = Array.isArray(ws?.cases) && ws.cases.length > 0 ? ws.cases : BUILTIN_CASES;
        const rawSessions = ws?.sessions && typeof ws.sessions === "object" ? ws.sessions : {};
        const normalized: Record<string, CaseSessionState> = {};
        for (const c of rawCases) {
          normalized[c.id] = normalizeSession(rawSessions[c.id], c);
        }
        loadedCases = rawCases;
        loadedSessions = normalized;
        if (typeof ws?.activeCaseId === "string" && rawCases.some((c: CaseDefinition) => c.id === ws.activeCaseId)) {
          loadedActiveCaseId = ws.activeCaseId;
        } else {
          loadedActiveCaseId = rawCases[0].id;
        }
        if (ws?.appSettings && !result.configJson) {
          loadedSettings = {
            ...DEFAULT_APP_SETTINGS,
            ...ws.appSettings,
            noteMath: resolveNoteMathSettings(ws.appSettings.noteMath),
            chat: getChatSettings(ws.appSettings.chat),
            hotkeys: { ...DEFAULT_HOTKEYS, ...(ws.appSettings.hotkeys || {}) },
          };
        }
        if ((ws?.cliSettings || ws?.appSettings?.chat) && !result.configJson) {
          loadedCliSettings = normalizeCliSettings(
            ws?.cliSettings,
            ws?.appSettings?.chat
          );
        }
        if (typeof ws?.leftSidebarWidth === "number" && !result.configJson) {
          loadedLeftWidth = ws.leftSidebarWidth;
        }
        if (typeof ws?.rightPanelWidth === "number" && !result.configJson) {
          loadedRightWidth = ws.rightPanelWidth;
        }
      } catch {
        // fall through
      }
    } else if (result.importedFolders && result.importedFolders.length > 0) {
      const importedCases: CaseDefinition[] = [];
      const importedSessions: Record<string, CaseSessionState> = {};
      for (const folder of result.importedFolders) {
        const cid = uid("folder");
        const notes: FieldNote[] = folder.notes.map((n) => ({
          id: n.id || uid("note"),
          title: n.title || "Untitled Note",
          html: importNoteMarkdown(n.body || ""),
          mathRenderer: isMathRenderer(n.mathRenderer) ? n.mathRenderer : undefined,
          plainText: n.body || "",
          tags: Array.isArray(n.tags) ? n.tags : [],
          color: (COLOR_CYCLE.includes(n.color as CardColor) ? n.color : "sage") as CardColor,
          citedSourceIds: [],
          pinnedToCanvas: true,
          updatedAt: new Date().toISOString(),
        }));
        const def: CaseDefinition = {
          id: cid,
          title: folder.name,
          subtitle: "Local Vault Folder",
          discipline: "Vault",
          thesisQuestion: "",
          suggestedQueries: [folder.name],
          subgoals: [],
          starterSources: [],
          starterNotes: notes,
          starterGoals: [],
          starterFlashcards: [],
          starterImages: [],
          starterEdges: [],
          starterGroups: [],
          starterLayouts: {},
        };
        importedCases.push(def);
        importedSessions[cid] = createInitialSession(def);
      }
      loadedCases = importedCases;
      loadedSessions = importedSessions;
      loadedActiveCaseId = importedCases[0].id;
    } else if (result.isNewEmpty) {
      // Brand new empty vault: give it a clean blank starter canvas folder
      const cid = uid("folder");
      const starterDef: CaseDefinition = {
        id: cid,
        title: "General",
        subtitle: "Vault Folder",
        discipline: "Vault",
        thesisQuestion: "",
        suggestedQueries: [result.vault.name],
        subgoals: [],
        starterSources: [],
        starterNotes: [],
        starterGoals: [],
        starterFlashcards: [],
        starterImages: [],
        starterEdges: [],
        starterGroups: [],
        starterLayouts: {},
      };
      loadedCases = [starterDef];
      loadedSessions = { [cid]: createInitialSession(starterDef) };
      loadedActiveCaseId = cid;
    }

    set((s) => ({
      activeVault: result.vault,
      vaults: [
        result.vault,
        ...s.vaults.filter((v) => v.id !== result.vault.id && v.path !== result.vault.path),
      ],
      ...(loadedCases && loadedSessions && loadedActiveCaseId
        ? {
            cases: loadedCases,
            sessions: loadedSessions,
            activeCaseId: loadedActiveCaseId,
            activeArchiveId: null,
            selectedItem: null,
            selectedCanvasIds: [],
            historyPast: [],
            historyFuture: [],
          }
        : {}),
      appSettings: loadedSettings,
      canvasCursorMode: loadedSettings.defaultCursorMode,
      cliSettings: loadedCliSettings,
      leftSidebarWidth: Math.max(180, Math.min(520, Math.round(loadedLeftWidth))),
      rightPanelWidth: Math.max(280, Math.min(780, Math.round(loadedRightWidth))),
    }));

    // Immediately persist physical files & .superlearn config for the newly active vault
    triggerVaultSync();
  },

  initializeVaultSystem: async () => {
    try {
      const reg = await bridgeListVaults();
      set({ vaults: reg.vaults });
      const active =
        reg.vaults.find((v) => v.id === reg.activeVaultId) || reg.vaults[0];
      if (!active) return;

      if (isTauriRuntime()) {
        const res = await bridgeOpenVault(active.path);
        if (res.workspaceJson || res.importedFolders.length > 0) {
          get().applyVaultLoadResult(res);
        } else {
          // First run in Tauri: keep starter cases and materialize them into the default vault on disk
          set({ activeVault: res.vault });
          triggerVaultSync();
        }
      } else {
        set({ activeVault: active });
      }
    } catch {
      // Keep working with local state if vault registry fails
    }
  },

  switchToVault: async (vaultPath) => {
    try {
      const res = await bridgeOpenVault(vaultPath);
      const reg = await bridgeListVaults();
      set({ vaults: reg.vaults });
      get().applyVaultLoadResult(res);
      return true;
    } catch {
      return false;
    }
  },

  createNewVault: async (name, parentDir) => {
    try {
      const res = await bridgeCreateVault(name, parentDir);
      const reg = await bridgeListVaults();
      set({ vaults: reg.vaults });
      get().applyVaultLoadResult(res);
      return true;
    } catch {
      return false;
    }
  },

  removeVaultEntry: async (vaultId) => {
    const reg = await bridgeRemoveVault(vaultId);
    set({ vaults: reg.vaults });
  },

  getActiveCase: () => {
    const s = get();
    return s.cases.find((c) => c.id === s.activeCaseId) || s.cases[0];
  },

  getActiveSession: () => {
    const s = get();
    const c =
      s.cases.find((item) => item.id === s.activeCaseId) || s.cases[0];
    const existing = s.sessions[c.id];
    if (existing) return existing;
    let cached = fallbackSessionCache.get(c);
    if (!cached) {
      cached = createInitialSession(c);
      fallbackSessionCache.set(c, cached);
    }
    return cached;
  },

  selectCase: (caseId) => {
    const s = get();
    const target = s.cases.find((c) => c.id === caseId);
    if (!target) return;
    const sessions = s.sessions[caseId]
      ? s.sessions
      : { ...s.sessions, [caseId]: fallbackSessionCache.get(target) ?? createInitialSession(target) };
    set({
      activeCaseId: caseId,
      sessions,
      historyPast: [],
      historyFuture: [],
      selectedItem: null,
      selectedCanvasIds: [],
      activeArchiveId: null,
      caseHubOpen: false,
      rightPanelOpen: false,
    });
    triggerVaultSync();
  },

  addCustomCase: (caseDef) => {
    const s = get();
    const freshSession = createInitialSession(caseDef);
    set({
      cases: [caseDef, ...s.cases],
      activeCaseId: caseDef.id,
      sessions: { ...s.sessions, [caseDef.id]: freshSession },
      historyPast: [],
      historyFuture: [],
      selectedItem: null,
      selectedCanvasIds: [],
      activeArchiveId: null,
      caseHubOpen: false,
      rightPanelOpen: false,
    });
    triggerVaultSync();
  },

  createVaultFolder: (title, parentArchiveId = null) => {
    const clean = title.trim() || "Untitled Folder";

    // Creating a nested sub-folder inside the currently active root folder (or another sub-folder)
    if (parentArchiveId !== null && parentArchiveId !== undefined) {
      pushCheckpointInternal(`new subfolder "${clean}"`);
      const now = new Date().toISOString();
      const newArch: ArchiveNodeModel = {
        id: uid("arch"),
        title: clean,
        html: "<p></p>",
        plainText: "",
        outputs: [{ id: uid("out"), label: "Key takeaway" }],
        showInheritedOutputs: true,
        memberIds: [],
        parentArchiveId: parentArchiveId === "__ROOT__" ? null : parentArchiveId,
        subgoals: [],
        metadata: { description: "", tags: [], properties: [] },
        createdAt: now,
        updatedAt: now,
      };
      const targetParent =
        parentArchiveId === "__ROOT__" ? null : parentArchiveId;
      updateActiveSession((cur) => {
        const count = (cur.archives || []).length;
        return {
          ...cur,
          archives: [
            ...(cur.archives || []).map((a) =>
              targetParent && a.id === targetParent
                ? { ...a, memberIds: [...a.memberIds, newArch.id] }
                : a
            ),
            newArch,
          ],
          cardLayouts: {
            ...cur.cardLayouts,
            [newArch.id]: {
              x: 160 + (count % 4) * 60,
              y: 140 + (count % 4) * 50,
              width: 380,
              height: 300,
              color: "white",
              manuallyMoved: false,
            },
          },
        };
      });
      set({
        activeArchiveId: newArch.id,
        selectedCanvasIds: [],
        selectedItem: { type: "archive", id: newArch.id },
      });
      return newArch.id;
    }

    // Creating a new top-level Vault Folder (clean blank spatial canvas)
    const folderId = uid("folder");
    const newDef: CaseDefinition = {
      id: folderId,
      title: clean,
      subtitle: "Vault folder canvas",
      discipline: "Vault",
      thesisQuestion: "",
      suggestedQueries: [clean],
      subgoals: [],
      starterSources: [],
      starterNotes: [],
      starterGoals: [],
      starterFlashcards: [],
      starterImages: [],
      starterPdfs: [],
      starterSymlinks: [],
      starterEdges: [],
      starterGroups: [],
      starterLayouts: {},
    };
    const freshSession = createInitialSession(newDef);
    freshSession.folderMetadata = {
      description: "",
      tags: [],
      properties: [],
    };
    const s = get();
    set({
      cases: [newDef, ...s.cases],
      activeCaseId: folderId,
      sessions: { ...s.sessions, [folderId]: freshSession },
      historyPast: [],
      historyFuture: [],
      selectedItem: { type: "folder", id: folderId },
      selectedCanvasIds: [],
      activeArchiveId: null,
      caseHubOpen: false,
    });
    triggerVaultSync();
    return folderId;
  },

  renameVaultFolder: (folderId, title) => {
    const clean = title.trim();
    if (!clean) return;
    set((s) => ({
      cases: s.cases.map((c) =>
        c.id === folderId ? { ...c, title: clean } : c
      ),
    }));
    triggerVaultSync();
  },

  deleteVaultFolder: (folderId) => {
    const s = get();
    if (s.cases.length <= 1) return;
    const remaining = s.cases.filter((c) => c.id !== folderId);
    const nextSessions = { ...s.sessions };
    delete nextSessions[folderId];
    const nextActive =
      s.activeCaseId === folderId ? remaining[0].id : s.activeCaseId;
    const nextActiveDef =
      remaining.find((c) => c.id === nextActive) || remaining[0];
    if (!nextSessions[nextActive]) {
      nextSessions[nextActive] = createInitialSession(nextActiveDef);
    }
    set({
      cases: remaining,
      activeCaseId: nextActive,
      sessions: nextSessions,
      activeArchiveId: s.activeCaseId === folderId ? null : s.activeArchiveId,
      selectedItem:
        s.selectedItem?.type === "folder" && s.selectedItem.id === folderId
          ? null
          : s.selectedItem,
      selectedCanvasIds: s.activeCaseId === folderId ? [] : s.selectedCanvasIds,
    });
    triggerVaultSync();
  },

  resetActiveCase: () => {
    pushCheckpointInternal("reset case");
    const caseDef = get().getActiveCase();
    const fresh = createInitialSession(caseDef);
    set((s) => ({
      sessions: { ...s.sessions, [caseDef.id]: fresh },
      selectedItem: null,
      selectedCanvasIds: [],
      activeArchiveId: null,
      rightPanelOpen: false,
    }));
  },

  moveItemToFolder: (
    kind,
    itemId,
    sourceCaseId,
    targetCaseId,
    targetArchiveId
  ) => {
    const state = get();
    const srcCaseDef = state.cases.find((c) => c.id === sourceCaseId);
    const dstCaseDef = state.cases.find((c) => c.id === targetCaseId);
    if (!srcCaseDef || !dstCaseDef) return false;

    const srcSession =
      state.sessions[sourceCaseId] || createInitialSession(srcCaseDef);
    const sameCase = sourceCaseId === targetCaseId;
    const dstSession = sameCase
      ? srcSession
      : state.sessions[targetCaseId] || createInitialSession(dstCaseDef);

    // Prevent moving an archive into itself or one of its own descendants
    if (kind === "archive" && sameCase && targetArchiveId) {
      if (targetArchiveId === itemId) return false;
      const byId = new Map((srcSession.archives || []).map((a) => [a.id, a]));
      let cur = byId.get(targetArchiveId);
      const seen = new Set<string>();
      while (cur && !seen.has(cur.id)) {
        seen.add(cur.id);
        if (cur.parentArchiveId === itemId) return false;
        cur = cur.parentArchiveId ? byId.get(cur.parentArchiveId) : undefined;
      }
    }

    if (kind === "archive") {
      const arch = (srcSession.archives || []).find((a) => a.id === itemId);
      if (!arch) return false;
      if (sameCase && (arch.parentArchiveId ?? null) === targetArchiveId) {
        return false;
      }

      if (sameCase) {
        const nextArchives = (srcSession.archives || []).map((a) => {
          let members = a.memberIds.filter((m) => m !== itemId);
          if (targetArchiveId && a.id === targetArchiveId && !members.includes(itemId)) {
            members = [...members, itemId];
          }
          if (a.id === itemId) {
            return {
              ...a,
              parentArchiveId: targetArchiveId,
              memberIds: members,
              updatedAt: new Date().toISOString(),
            };
          }
          return { ...a, memberIds: members };
        });
        const nextLayouts = { ...srcSession.cardLayouts };
        if (nextLayouts[itemId]) {
          nextLayouts[itemId] = { ...nextLayouts[itemId], groupId: undefined };
        }
        set({
          sessions: {
            ...state.sessions,
            [sourceCaseId]: {
              ...srcSession,
              archives: nextArchives,
              cardLayouts: nextLayouts,
              lastUpdated: new Date().toISOString(),
            },
          },
        });
        triggerVaultSync();
        return true;
      }

      // Cross-folder archive move: collect the archive and all nested descendant archives + member IDs
      const archById = new Map((srcSession.archives || []).map((a) => [a.id, a]));
      const movedArchIds = new Set<string>();
      const movedMemberIds = new Set<string>();
      const collect = (aid: string) => {
        if (movedArchIds.has(aid)) return;
        movedArchIds.add(aid);
        const node = archById.get(aid);
        if (!node) return;
        for (const mid of node.memberIds) {
          movedMemberIds.add(mid);
          if (archById.has(mid)) collect(mid);
        }
      };
      collect(itemId);
      const allMovedIds = new Set<string>([...movedArchIds, ...movedMemberIds]);

      const movedNotes = srcSession.notes.filter((n) => allMovedIds.has(n.id));
      const movedSources = srcSession.sources.filter((s) => allMovedIds.has(s.id));
      const movedGraphs = (srcSession.graphs || []).filter((g) => allMovedIds.has(g.id));
      const movedFunctions = (srcSession.functions || []).filter((fn) => allMovedIds.has(fn.id));
      const movedGoals = (srcSession.goals || []).filter((g) => allMovedIds.has(g.id));
      const movedFlashcards = (srcSession.flashcards || []).filter((f) => allMovedIds.has(f.id));
      const movedImages = (srcSession.images || []).filter((i) => allMovedIds.has(i.id));
      const movedPdfs = (srcSession.pdfs || []).filter((p) => allMovedIds.has(p.id));
      const movedSymlinks = (srcSession.symlinks || []).filter((sy) => allMovedIds.has(sy.id));
      const movedArchives = (srcSession.archives || [])
        .filter((a) => movedArchIds.has(a.id))
        .map((a) =>
          a.id === itemId ? { ...a, parentArchiveId: targetArchiveId } : a
        );
      const movedEdges = srcSession.edges.filter(
        (e) => allMovedIds.has(e.source) && allMovedIds.has(e.target)
      );
      const movedLayouts: Record<string, CanvasCardLayout> = {};
      const nextSrcLayouts = { ...srcSession.cardLayouts };
      for (const id of allMovedIds) {
        if (nextSrcLayouts[id]) {
          movedLayouts[id] =
            id === itemId
              ? { ...nextSrcLayouts[id], groupId: undefined }
              : nextSrcLayouts[id];
          delete nextSrcLayouts[id];
        }
      }

      const updatedSrc: CaseSessionState = {
        ...srcSession,
        notes: srcSession.notes.filter((n) => !allMovedIds.has(n.id)),
        sources: srcSession.sources.filter((s) => !allMovedIds.has(s.id)),
        graphs: (srcSession.graphs || []).filter((g) => !allMovedIds.has(g.id)),
        functions: (srcSession.functions || []).filter((fn) => !allMovedIds.has(fn.id)),
        goals: (srcSession.goals || []).filter((g) => !allMovedIds.has(g.id)),
        flashcards: (srcSession.flashcards || []).filter((f) => !allMovedIds.has(f.id)),
        images: (srcSession.images || []).filter((i) => !allMovedIds.has(i.id)),
        pdfs: (srcSession.pdfs || []).filter((p) => !allMovedIds.has(p.id)),
        symlinks: (srcSession.symlinks || []).filter((sy) => !allMovedIds.has(sy.id)),
        bookmarks: (srcSession.bookmarks || []).filter((id) => !allMovedIds.has(id)),
        archives: (srcSession.archives || [])
          .filter((a) => !movedArchIds.has(a.id))
          .map((a) => ({
            ...a,
            memberIds: a.memberIds.filter((m) => !allMovedIds.has(m)),
          })),
        edges: srcSession.edges.filter(
          (e) => !allMovedIds.has(e.source) && !allMovedIds.has(e.target)
        ),
        cardLayouts: nextSrcLayouts,
        lastUpdated: new Date().toISOString(),
      };

      const updatedDstArchives = (dstSession.archives || []).map((a) =>
        targetArchiveId && a.id === targetArchiveId && !a.memberIds.includes(itemId)
          ? { ...a, memberIds: [...a.memberIds, itemId] }
          : a
      );
      const updatedDst: CaseSessionState = {
        ...dstSession,
        notes: [...movedNotes, ...dstSession.notes],
        sources: [...movedSources, ...dstSession.sources],
        graphs: [...movedGraphs, ...(dstSession.graphs || [])],
        functions: [...movedFunctions, ...(dstSession.functions || [])],
        goals: [...movedGoals, ...(dstSession.goals || [])],
        flashcards: [...movedFlashcards, ...(dstSession.flashcards || [])],
        images: [...movedImages, ...(dstSession.images || [])],
        pdfs: [...movedPdfs, ...(dstSession.pdfs || [])],
        symlinks: [...movedSymlinks, ...(dstSession.symlinks || [])],
        bookmarks: [...(srcSession.bookmarks || []).filter((id) => allMovedIds.has(id)), ...(dstSession.bookmarks || [])],
        archives: [...updatedDstArchives, ...movedArchives],
        edges: [...dstSession.edges, ...movedEdges],
        cardLayouts: { ...dstSession.cardLayouts, ...movedLayouts },
        lastUpdated: new Date().toISOString(),
      };

      set({
        sessions: {
          ...state.sessions,
          [sourceCaseId]: updatedSrc,
          [targetCaseId]: updatedDst,
        },
        ...(state.activeCaseId === sourceCaseId &&
        state.activeArchiveId &&
        movedArchIds.has(state.activeArchiveId)
          ? { activeArchiveId: null }
          : {}),
      });
      triggerVaultSync();
      return true;
    }

    // Moving a single item (note, source, goal, flashcard, image)
    if (sameCase) {
      const currentOwner =
        (srcSession.archives || []).find((a) => a.memberIds.includes(itemId))?.id ?? null;
      if (currentOwner === targetArchiveId) return false;

      const nextArchives = (srcSession.archives || []).map((a) => {
        const filtered = a.memberIds.filter((m) => m !== itemId);
        if (targetArchiveId && a.id === targetArchiveId) {
          return { ...a, memberIds: [...filtered, itemId] };
        }
        return { ...a, memberIds: filtered };
      });
      const nextLayouts = { ...srcSession.cardLayouts };
      if (nextLayouts[itemId]) {
        nextLayouts[itemId] = { ...nextLayouts[itemId], groupId: undefined };
      }
      set({
        sessions: {
          ...state.sessions,
          [sourceCaseId]: {
            ...srcSession,
            archives: nextArchives,
            cardLayouts: nextLayouts,
            lastUpdated: new Date().toISOString(),
          },
        },
      });
      triggerVaultSync();
      return true;
    }

    // Cross-folder single item move
    const movedLayout = srcSession.cardLayouts[itemId]
      ? { ...srcSession.cardLayouts[itemId], groupId: undefined }
      : { x: 180, y: 180, width: 320, height: 260, color: "sage" as CardColor };
    const nextSrcLayouts = { ...srcSession.cardLayouts };
    delete nextSrcLayouts[itemId];

    let nextSrc = {
      ...srcSession,
      bookmarks: (srcSession.bookmarks || []).filter((id) => id !== itemId),
      archives: (srcSession.archives || []).map((a) => ({
        ...a,
        memberIds: a.memberIds.filter((m) => m !== itemId),
      })),
      edges: srcSession.edges.filter(
        (e) => e.source !== itemId && e.target !== itemId
      ),
      cardLayouts: nextSrcLayouts,
      lastUpdated: new Date().toISOString(),
    };

    let nextDst = {
      ...dstSession,
      bookmarks: srcSession.bookmarks?.includes(itemId) ? [itemId, ...(dstSession.bookmarks || [])] : (dstSession.bookmarks || []),
      archives: (dstSession.archives || []).map((a) =>
        targetArchiveId && a.id === targetArchiveId && !a.memberIds.includes(itemId)
          ? { ...a, memberIds: [...a.memberIds, itemId] }
          : a
      ),
      cardLayouts: { ...dstSession.cardLayouts, [itemId]: movedLayout },
      lastUpdated: new Date().toISOString(),
    };

    if (kind === "note") {
      const item = srcSession.notes.find((n) => n.id === itemId);
      if (!item) return false;
      nextSrc = { ...nextSrc, notes: srcSession.notes.filter((n) => n.id !== itemId) };
      nextDst = { ...nextDst, notes: [item, ...dstSession.notes] };
    } else if (kind === "source") {
      const item = srcSession.sources.find((s) => s.id === itemId);
      if (!item) return false;
      nextSrc = { ...nextSrc, sources: srcSession.sources.filter((s) => s.id !== itemId) };
      nextDst = { ...nextDst, sources: [item, ...dstSession.sources] };
    } else if (kind === "graph") {
      const item = (srcSession.graphs || []).find((g) => g.id === itemId);
      if (!item) return false;
      nextSrc = { ...nextSrc, graphs: (srcSession.graphs || []).filter((g) => g.id !== itemId) };
      nextDst = { ...nextDst, graphs: [item, ...(dstSession.graphs || [])] };
    } else if (kind === "goal") {
      const item = (srcSession.goals || []).find((g) => g.id === itemId);
      if (!item) return false;
      nextSrc = { ...nextSrc, goals: (srcSession.goals || []).filter((g) => g.id !== itemId) };
      nextDst = { ...nextDst, goals: [item, ...(dstSession.goals || [])] };
    } else if (kind === "flashcard") {
      const item = (srcSession.flashcards || []).find((f) => f.id === itemId);
      if (!item) return false;
      nextSrc = {
        ...nextSrc,
        flashcards: (srcSession.flashcards || []).filter((f) => f.id !== itemId),
      };
      nextDst = { ...nextDst, flashcards: [item, ...(dstSession.flashcards || [])] };
    } else if (kind === "image") {
      const item = (srcSession.images || []).find((i) => i.id === itemId);
      if (!item) return false;
      nextSrc = { ...nextSrc, images: (srcSession.images || []).filter((i) => i.id !== itemId) };
      nextDst = { ...nextDst, images: [item, ...(dstSession.images || [])] };
    } else if (kind === "pdf") {
      const item = (srcSession.pdfs || []).find((p) => p.id === itemId);
      if (!item) return false;
      nextSrc = { ...nextSrc, pdfs: (srcSession.pdfs || []).filter((p) => p.id !== itemId) };
      nextDst = { ...nextDst, pdfs: [item, ...(dstSession.pdfs || [])] };
    } else if (kind === "symlink") {
      const item = (srcSession.symlinks || []).find((sy) => sy.id === itemId);
      if (!item) return false;
      nextSrc = { ...nextSrc, symlinks: (srcSession.symlinks || []).filter((sy) => sy.id !== itemId) };
      nextDst = { ...nextDst, symlinks: [item, ...(dstSession.symlinks || [])] };
    }

    set({
      sessions: {
        ...state.sessions,
        [sourceCaseId]: nextSrc,
        [targetCaseId]: nextDst,
      },
      ...(state.selectedItem?.id === itemId && state.activeCaseId === sourceCaseId
        ? { selectedItem: null }
        : {}),
    });
    triggerVaultSync();
    return true;
  },
  };
};
