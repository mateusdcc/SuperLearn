import { resolveNoteMathSettings } from "@/types/noteMath";
import { getChatSettings } from "@/lib/chatSettings";
import type {
  AppSettings,
  CaseDefinition,
  CaseSessionState,
  HotkeyActionId,
} from "@/types/investigation";
import { DEFAULT_APP_SETTINGS, DEFAULT_HOTKEYS } from "../persistence";
import { createInitialSession, normalizeSession } from "../sessionHelpers";
import type { SettingsSlice, StoreSliceCreator } from "../types";

export const createSettingsSlice: StoreSliceCreator<SettingsSlice> = (
  set,
  get,
  { pushCheckpointInternal, triggerVaultSync, updateActiveSession }
) => {
  return {
  appSettings: { ...DEFAULT_APP_SETTINGS, hotkeys: { ...DEFAULT_HOTKEYS } },

  updateAppSettings: (patch) => {
    const prev = get().appSettings;
    const next: AppSettings = {
      ...prev,
      ...patch,
      hotkeys: { ...prev.hotkeys, ...(patch.hotkeys || {}) },
      commandHotkeys: {
        ...(prev.commandHotkeys || {}),
        ...(patch.commandHotkeys || {}),
      },
    };
    set({
      appSettings: next,
      ...(patch.defaultCursorMode
        ? { canvasCursorMode: patch.defaultCursorMode }
        : {}),
    });
    triggerVaultSync();
  },
  resetAppSettings: () => {
    set({
      appSettings: {
        ...DEFAULT_APP_SETTINGS,
        highlightViews: get().appSettings.highlightViews,
        hotkeys: { ...DEFAULT_HOTKEYS },
        commandHotkeys: {},
      },
      canvasCursorMode: DEFAULT_APP_SETTINGS.defaultCursorMode,
    });
    triggerVaultSync();
  },
  updateHotkey: (action, key) => {
    const clean = key.trim().toLowerCase();
    if (!clean) return;
    set((s) => ({
      appSettings: {
        ...s.appSettings,
        hotkeys: {
          ...s.appSettings.hotkeys,
          [action]: clean,
        },
        commandHotkeys: {
          ...(s.appSettings.commandHotkeys || {}),
          [action]: clean,
        },
      },
    }));
    triggerVaultSync();
  },
  updateCommandHotkey: (actionId, combo) => {
    const clean = combo.trim().toLowerCase();
    set((s) => {
      const nextCommandHotkeys = {
        ...(s.appSettings.commandHotkeys || {}),
        [actionId]: clean,
      };
      const isLegacy = Object.prototype.hasOwnProperty.call(
        DEFAULT_HOTKEYS,
        actionId
      );
      return {
        appSettings: {
          ...s.appSettings,
          commandHotkeys: nextCommandHotkeys,
          ...(isLegacy
            ? {
                hotkeys: {
                  ...s.appSettings.hotkeys,
                  [actionId as HotkeyActionId]: clean,
                },
              }
            : {}),
        },
      };
    });
    triggerVaultSync();
  },
  resetHotkeys: () => {
    set((s) => ({
      appSettings: {
        ...s.appSettings,
        hotkeys: { ...DEFAULT_HOTKEYS },
        commandHotkeys: {},
      },
    }));
    triggerVaultSync();
  },
  importWorkspaceJson: (raw) => {
    try {
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object" || !parsed.sessions) {
        return false;
      }
      set((s) => {
        const nextCases: CaseDefinition[] = Array.isArray(parsed.cases)
          ? parsed.cases
          : s.cases;
        const normalizedSessions: Record<string, CaseSessionState> = {};
        for (const [cid, sess] of Object.entries(
          parsed.sessions as Record<string, Partial<CaseSessionState>>
        )) {
          const def =
            nextCases.find((c) => c.id === cid) || nextCases[0];
          if (def) {
            normalizedSessions[cid] = normalizeSession(sess, def);
          }
        }
        return {
          cases: nextCases,
          activeCaseId:
            typeof parsed.activeCaseId === "string"
              ? parsed.activeCaseId
              : s.activeCaseId,
          sessions: normalizedSessions,
          totalXp:
            typeof parsed.totalXp === "number" ? parsed.totalXp : s.totalXp,
          defendedCaseIds: Array.isArray(parsed.defendedCaseIds)
            ? parsed.defendedCaseIds
            : s.defendedCaseIds,
          appSettings: parsed.appSettings
            ? {
                ...DEFAULT_APP_SETTINGS,
                ...parsed.appSettings,
                noteMath: resolveNoteMathSettings(parsed.appSettings.noteMath),
                hotkeys: {
                  ...DEFAULT_HOTKEYS,
                  ...(parsed.appSettings.hotkeys || {}),
                  toggleCursor:
                    parsed.appSettings.hotkeys?.toggleCursor ||
                    DEFAULT_HOTKEYS.toggleCursor,
                },
              }
            : s.appSettings,
          historyPast: [],
          historyFuture: [],
        };
      });
      return true;
    } catch {
      return false;
    }
  },
  };
};
