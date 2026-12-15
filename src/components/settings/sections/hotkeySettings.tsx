import React from "react";
import {
  Check,
  Download,
  FileText,
  Globe,
  HardDrive,
  Info,
  Keyboard,
  LayoutGrid,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Terminal,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { DEFAULT_APP_SETTINGS, DEFAULT_HOTKEYS } from "@/store/useInvestigationStore";
import {
  COMMAND_ACTIONS,
  formatHotkeyDisplay,
  getActionHotkey,
  normalizeHotkeyCombo,
  type CommandActionGroup,
} from "@/lib/commandActions";
import { CANVAS_BUTTONS, CANVAS_HINTS } from "@/lib/canvasToolbar";
import { DEFAULT_CHAT_SETTINGS, getChatSettings } from "@/lib/chatSettings";
import { AI_ORGANIZE_MODES } from "@/services/aiCanvasOrganizer";
import type {
  AiOrganizeMode,
  CanvasCursorMode,
  CanvasGridVariant,
  CardColor,
  EditorFontFamily,
  OmnibarSearchTab,
} from "@/types/investigation";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Slider,
  SwitchToggle,
  TextInput,
} from "@/components/ui/primitives";
import { resolveActiveCliProvider } from "@/services/cliProvider";
import { cn } from "@/lib/utils";
import {
  COLOR_OPTIONS,
  WIKIPEDIA_LANGUAGE_PRESETS,
  type SettingSearchEntry,
  type SettingsBuilderContext,
} from "../types";
import { SettingRow, ToolbarOptions } from "../primitives";


export function buildHotkeySettings(ctx: SettingsBuilderContext): SettingSearchEntry[] {
  const {
    appSettings,
    activeWikiLangs,
    enabledProviders,
    sentenceSources,
    customWikiLang,
    setCustomWikiLang,
    toggleWikiLang,
    addCustomWikiLang,
    updateAppSettings,
    recordingHotkey,
    setRecordingHotkey,
    updateCommandHotkey,
    cliSettings,
    updateCliSettings,
    installedCli,
    cliProviders,
    scanningCli,
    handleRescanCli,
    customModelEditing,
    setCustomModelEditing,
    fileInputRef,
    handleExportWorkspace,
    handleImportFile,
    clearHistory,
    resetAppSettings,
    resetActiveCase,
  } = ctx;
  return [
      // ===================== 5. HOTKEYS =====================
      ...COMMAND_ACTIONS.map((action): SettingSearchEntry => {
        const currentCombo = getActionHotkey(action.id, appSettings);
        const prettyCombo = formatHotkeyDisplay(currentCombo);
        const defaultNorm = normalizeHotkeyCombo(action.defaultShortcut);
        const isRecording = recordingHotkey === action.id;
        const isCustom = currentCombo !== defaultNorm;
        return {
          id: `hotkey-${action.id}`,
          section: "hotkeys",
          title: action.label,
          description: action.description,
          keywords: `hotkey shortcut keybind keyboard command palette ${currentCombo} ${prettyCombo} ${action.id} ${action.keywords || ""}`,
          render: () => (
            <div
              key={`hotkey-${action.id}`}
              className="flex items-center justify-between gap-4 border-b border-zinc-100 py-3 last:border-b-0"
            >
              <div className="min-w-0">
                <p className="text-xs font-medium text-zinc-900">
                  {action.label}
                </p>
                <p className="mt-0.5 text-[11px] text-zinc-500">
                  {action.description}
                </p>
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                {currentCombo && (
                  <button
                    type="button"
                    title="Clear shortcut"
                    aria-label={`Clear shortcut for ${action.label}`}
                    onClick={() => updateCommandHotkey(action.id, "")}
                    className="rounded p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
                {isCustom && (
                  <button
                    type="button"
                    title="Reset to default"
                    aria-label={`Reset shortcut for ${action.label}`}
                    onClick={() =>
                      updateCommandHotkey(action.id, action.defaultShortcut)
                    }
                    className="rounded p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
                  >
                    <RotateCcw className="h-3 w-3" />
                  </button>
                )}
                <button
                  type="button"
                  aria-label={`Rebind ${action.label}`}
                  onClick={() =>
                    setRecordingHotkey(isRecording ? null : action.id)
                  }
                  className={cn(
                    "min-w-[68px] rounded-md border px-2.5 py-1 text-center font-mono text-xs font-medium transition-colors",
                    isRecording
                      ? "border-zinc-900 bg-zinc-900 text-white"
                      : prettyCombo
                      ? "border-zinc-200 bg-zinc-50 text-zinc-800 hover:border-zinc-400 hover:bg-zinc-100"
                      : "border-dashed border-zinc-200 bg-white text-zinc-400 hover:border-zinc-400 hover:text-zinc-700"
                  )}
                >
                  {isRecording
                    ? "Press keys…"
                    : prettyCombo || "Set key"}
                </button>
              </div>
            </div>
          ),
        };
      }),

  ];
}
