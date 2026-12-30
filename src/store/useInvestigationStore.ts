import { resolveNoteMathSettings } from "@/types/noteMath";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { getChatSettings } from "@/lib/chatSettings";
import { normalizeCliSettings } from "@/services/cliProvider";
import type {
  AppSettings,
  CaseDefinition,
  CaseSessionState,
} from "@/types/investigation";
import {
  DEFAULT_APP_SETTINGS,
  DEFAULT_HOTKEYS,
  MAX_HISTORY,
  debouncedStateStorage,
  scheduleVaultSync,
} from "@/kernel/store/persistence";
import {
  captureSnapshot,
  createInitialSession,
  normalizeSession,
} from "@/kernel/store/sessionHelpers";
import type {
  InvestigationStore,
  SelectedInspectorItem,
  StoreSliceHelpers,
} from "@/kernel/store/types";
import { createVaultSlice } from "@/kernel/store/slices/vaultSlice";
import { createHistorySlice } from "@/kernel/store/slices/historySlice";
import { createUiSlice } from "@/kernel/store/slices/uiSlice";
import { createSettingsSlice } from "@/kernel/store/slices/settingsSlice";
import { createFolderMetadataSlice } from "@/kernel/store/slices/folderMetadataSlice";
import { createGraphSlice } from "@/kernel/store/slices/graphSlice";
import { createSourcesSlice } from "@/plugins/browser/sourcesSlice";
import { createNotesSlice } from "@/plugins/notes/notesSlice";
import { createFunctionsSlice } from "@/plugins/functions/functionsSlice";
import { createMediaSlice } from "@/plugins/media/mediaSlice";
import { createPdfSlice } from "@/plugins/pdf/pdfSlice";
import { createGraphNodesSlice } from "@/plugins/charts/graphNodesSlice";
import { createGoalsSlice } from "@/plugins/goals/goalsSlice";
import { createFlashcardsSlice } from "@/plugins/flashcards/flashcardsSlice";
import { createArchivesSlice } from "@/plugins/archives/archivesSlice";
import { createAiOrganizeSlice } from "@/plugins/ai-organizer/aiOrganizeSlice";

export { DEFAULT_APP_SETTINGS, DEFAULT_HOTKEYS };
export type { InvestigationStore, SelectedInspectorItem };

export const useInvestigationStore = create<InvestigationStore>()(
  persist(
    (set, get) => {
      const pushCheckpointInternal = (label: string) => {
        const session = get().getActiveSession();
        const snap = captureSnapshot(session, label);
        set((s) => ({
          historyPast: [...s.historyPast.slice(-(MAX_HISTORY - 1)), snap],
          historyFuture: [],
        }));
      };

      const triggerVaultSync = () => {
        scheduleVaultSync(
          () => get().activeVault?.path ?? null,
          () => {
            const cur = get();
            const workspace = JSON.stringify({
              cases: cur.cases,
              activeCaseId: cur.activeCaseId,
              totalXp: cur.totalXp,
              defendedCaseIds: cur.defendedCaseIds,
              cliSettings: cur.cliSettings,
              appSettings: cur.appSettings,
              leftSidebarWidth: cur.leftSidebarWidth,
              rightPanelWidth: cur.rightPanelWidth,
              sessions: cur.sessions,
            });
            const config = JSON.stringify(
              {
                version: 1,
                activeCaseId: cur.activeCaseId,
                leftSidebarWidth: cur.leftSidebarWidth,
                rightPanelWidth: cur.rightPanelWidth,
                cliSettings: cur.cliSettings,
                appSettings: cur.appSettings,
              },
              null,
              2
            );
            return { workspace, config };
          }
        );
      };

      const updateActiveSession = (
        updater: (
          session: CaseSessionState,
          activeCase: CaseDefinition
        ) => CaseSessionState,
        opts?: { recordHistory?: string; syncDisk?: boolean }
      ) => {
        if (opts?.recordHistory) {
          pushCheckpointInternal(opts.recordHistory);
        }
        const activeCase = get().getActiveCase();
        const current = get().getActiveSession();
        const updated = updater(current, activeCase);
        set((state) => ({
          sessions: {
            ...state.sessions,
            [activeCase.id]: {
              ...updated,
              lastUpdated: new Date().toISOString(),
            },
          },
        }));
        if (opts?.syncDisk !== false) {
          triggerVaultSync();
        }
      };

      const helpers: StoreSliceHelpers = {
        pushCheckpointInternal,
        triggerVaultSync,
        updateActiveSession,
      };

      return {
        ...createVaultSlice(set, get, helpers),
        ...createHistorySlice(set, get, helpers),
        ...createUiSlice(set, get, helpers),
        ...createSettingsSlice(set, get, helpers),
        ...createFolderMetadataSlice(set, get, helpers),
        ...createGraphSlice(set, get, helpers),
        ...createSourcesSlice(set, get, helpers),
        ...createNotesSlice(set, get, helpers),
        ...createMediaSlice(set, get, helpers),
        ...createFunctionsSlice(set, get, helpers),
        ...createPdfSlice(set, get, helpers),
        ...createGoalsSlice(set, get, helpers),
        ...createGraphNodesSlice(set, get, helpers),
        ...createFlashcardsSlice(set, get, helpers),
        ...createArchivesSlice(set, get, helpers),
        ...createAiOrganizeSlice(set, get, helpers),
      };
    },
    {
      name: "superlearn-spatial-v5",
      storage: debouncedStateStorage,
      partialize: (state) => ({
        cases: state.cases,
        activeCaseId: state.activeCaseId,
        sessions: state.sessions,
        totalXp: state.totalXp,
        defendedCaseIds: state.defendedCaseIds,
        cliSettings: state.cliSettings,
        appSettings: state.appSettings,
        leftSidebarWidth: state.leftSidebarWidth,
        rightPanelWidth: state.rightPanelWidth,
      }),
      merge: (persistedState, currentState) => {
        const persisted = persistedState as
          | Partial<InvestigationStore>
          | undefined;
        const mergedCases: CaseDefinition[] =
          Array.isArray(persisted?.cases) && persisted.cases.length > 0
            ? persisted.cases
            : currentState.cases;

        const rawSessions = persisted?.sessions || {};
        const normalizedSessions: Record<string, CaseSessionState> = {};
        for (const [cid, sess] of Object.entries(rawSessions)) {
          const def = mergedCases.find((c) => c.id === cid) || mergedCases[0];
          if (def) {
            normalizedSessions[cid] = normalizeSession(sess, def);
          }
        }

        const mergedActiveId =
          typeof persisted?.activeCaseId === "string" &&
          mergedCases.some((c) => c.id === persisted.activeCaseId)
            ? persisted.activeCaseId
            : mergedCases[0].id;
        if (!normalizedSessions[mergedActiveId]) {
          const activeDef =
            mergedCases.find((c) => c.id === mergedActiveId) || mergedCases[0];
          normalizedSessions[mergedActiveId] = createInitialSession(activeDef);
        }

        const mergedSettings: AppSettings = {
          ...DEFAULT_APP_SETTINGS,
          ...(persisted?.appSettings || {}),
          noteMath: resolveNoteMathSettings(persisted?.appSettings?.noteMath),
          wikipediaLanguages:
            Array.isArray(persisted?.appSettings?.wikipediaLanguages) &&
            persisted.appSettings.wikipediaLanguages.length > 0
              ? persisted.appSettings.wikipediaLanguages
              : [...DEFAULT_APP_SETTINGS.wikipediaLanguages],
          chat: getChatSettings(persisted?.appSettings?.chat),
          searchEnabledProviders: {
            ...DEFAULT_APP_SETTINGS.searchEnabledProviders,
            ...(persisted?.appSettings?.searchEnabledProviders || {}),
          },
          sentenceSearchSources: {
            ...DEFAULT_APP_SETTINGS.sentenceSearchSources,
            ...(persisted?.appSettings?.sentenceSearchSources || {}),
          },
          hotkeys: {
            ...DEFAULT_HOTKEYS,
            ...(persisted?.appSettings?.hotkeys || {}),
            toggleCursor:
              persisted?.appSettings?.hotkeys?.toggleCursor ||
              DEFAULT_HOTKEYS.toggleCursor,
          },
        };
        return {
          ...currentState,
          ...(persisted || {}),
          cases: mergedCases,
          activeCaseId: mergedActiveId,
          sessions: normalizedSessions,
          cliSettings: normalizeCliSettings(
            persisted?.cliSettings,
            persisted?.appSettings?.chat
          ),
          appSettings: mergedSettings,
          canvasCursorMode: mergedSettings.defaultCursorMode,
        };
      },
    }
  )
);
