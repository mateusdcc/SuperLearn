import { DEFAULT_CLI_SETTINGS } from "@/services/cliProvider";
import type { StoreSliceCreator, UiSlice } from "../types";

export const createUiSlice: StoreSliceCreator<UiSlice> = (
  set,
  get,
  { pushCheckpointInternal, triggerVaultSync, updateActiveSession }
) => {
  return {
  cliProviders: [],
  cliSettings: { ...DEFAULT_CLI_SETTINGS },

  selectedItem: null,
  selectedCanvasIds: [],
  canvasCursorMode: "pan",
  activeArchiveId: null,
  activeSidebarTab: "folders",
  leftSidebarOpen: true,
  leftSidebarWidth: 256,
  rightPanelOpen: false,
  rightPanelWidth: 420,
  omnibarOpen: false,
  omnibarQuerySeed: "",
  omnibarSpawnPos: null,
  omnibarTab: "wikipedia",
  omnibarAppendSourceId: null,
  subgoalsHudOpen: false,
  shortcutsOpen: false,
  connectFromCardId: null,
  commandOpen: false,
  quickSwitcherOpen: false,
  settingsOpen: false,
  aiOrganizeOpen: false,
  aiCanvasCommandOpen: false,
  cliSettingsOpen: false,
  caseHubOpen: false,
  mobileInspectorOpen: false,
  searchQuerySeed: "",

  setWorkspaceMode: (workspaceMode) => {
    if (get().getActiveSession().workspaceMode === workspaceMode) return;
    updateActiveSession((session) => ({ ...session, workspaceMode }));
  },

  setSidebarTab: (activeSidebarTab) => set({ activeSidebarTab }),
  enterArchive: (archiveId) =>
    set((s) => {
      const exists = (s.getActiveSession().archives || []).some(
        (a) => a.id === archiveId
      );
      if (!exists) return s;
      return {
        activeArchiveId: archiveId,
        selectedCanvasIds: [],
        connectFromCardId: null,
      };
    }),
  exitToArchive: (targetArchiveId) =>
    set({
      activeArchiveId: targetArchiveId,
      selectedCanvasIds: [],
      connectFromCardId: null,
    }),
  setLeftSidebarOpen: (leftSidebarOpen) => set({ leftSidebarOpen }),
  setLeftSidebarWidth: (width) => {
    set({ leftSidebarWidth: Math.max(180, Math.min(520, Math.round(width))) });
    triggerVaultSync();
  },
  setRightPanelOpen: (rightPanelOpen) => set({ rightPanelOpen }),
  setRightPanelWidth: (width) => {
    set({ rightPanelWidth: Math.max(280, Math.min(780, Math.round(width))) });
    triggerVaultSync();
  },
  setSelectedItem: (selectedItem) =>
    set({
      selectedItem,
      rightPanelOpen: selectedItem ? true : get().rightPanelOpen,
    }),
  setSelectedCanvasIds: (selectedCanvasIds) => {
    const prev = get().selectedCanvasIds;
    if (
      prev.length === selectedCanvasIds.length &&
      prev.every((v, i) => v === selectedCanvasIds[i])
    ) {
      return;
    }
    set({ selectedCanvasIds });
  },
  setCanvasCursorMode: (canvasCursorMode) => {
    if (get().canvasCursorMode === canvasCursorMode) return;
    set({ canvasCursorMode });
  },
  setOmnibarOpen: (
    omnibarOpen,
    seedQuery,
    spawnPos,
    tab,
    appendTargetSourceId
  ) =>
    set({
      omnibarOpen,
      omnibarQuerySeed:
        seedQuery !== undefined
          ? seedQuery
          : omnibarOpen
          ? get().omnibarQuerySeed
          : "",
      omnibarSpawnPos:
        spawnPos !== undefined
          ? spawnPos
          : omnibarOpen
          ? get().omnibarSpawnPos
          : null,
      omnibarTab:
        tab !== undefined
          ? tab
          : omnibarOpen
          ? get().appSettings.defaultSearchTab || "wikipedia"
          : get().appSettings.defaultSearchTab || "wikipedia",
      omnibarAppendSourceId:
        appendTargetSourceId !== undefined
          ? appendTargetSourceId
          : omnibarOpen
          ? get().omnibarAppendSourceId
          : null,
    }),
  setSubgoalsHudOpen: (subgoalsHudOpen) => set({ subgoalsHudOpen }),
  setShortcutsOpen: (shortcutsOpen) => set({ shortcutsOpen }),
  setConnectFromCardId: (connectFromCardId) => set({ connectFromCardId }),
  setCommandOpen: (commandOpen) => set({ commandOpen }),
  setQuickSwitcherOpen: (quickSwitcherOpen) => set({ quickSwitcherOpen }),
  setSettingsOpen: (settingsOpen, settingsDestination) => set({ settingsOpen, settingsDestination }),
  setAiOrganizeOpen: (aiOrganizeOpen) => set({ aiOrganizeOpen }),
  setAiCanvasCommandOpen: (aiCanvasCommandOpen) => set({ aiCanvasCommandOpen }),
  setCliSettingsOpen: (cliSettingsOpen) => set({ cliSettingsOpen }),
  setCaseHubOpen: (caseHubOpen) => set({ caseHubOpen }),
  setMobileInspectorOpen: (mobileInspectorOpen) =>
    set({ mobileInspectorOpen }),

  triggerWebSearch: (query) =>
    set({
      omnibarOpen: true,
      omnibarQuerySeed: query,
      searchQuerySeed: query,
    }),

  setCliProviders: (cliProviders) => set({ cliProviders }),
  updateCliSettings: (patch) => {
    set((s) => ({ cliSettings: { ...s.cliSettings, ...patch } }));
    triggerVaultSync();
  },
  };
};
