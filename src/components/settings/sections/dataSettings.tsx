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


export function buildDataSettings(ctx: SettingsBuilderContext): SettingSearchEntry[] {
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
      // ===================== 7. DATA & RESET =====================
      {
        id: "data-export",
        section: "data",
        title: "Export workspace backup",
        description:
          "Downloads all cases, notes, browser cards, links, goals, and settings as JSON.",
        keywords: "export json download backup save",
        render: () => (
          <SettingRow
            key="data-export"
            title="Export workspace backup"
            description="Downloads all cases, notes, browser cards, links, goals, and settings as JSON."
          >
            <Button
              size="sm"
              variant="outline"
              className="h-7 text-xs"
              onClick={handleExportWorkspace}
            >
              <Download className="h-3.5 w-3.5" />
              Export JSON
            </Button>
          </SettingRow>
        ),
      },
      {
        id: "data-import",
        section: "data",
        title: "Import workspace backup",
        description: "Restore a previously exported SuperLearn JSON backup.",
        keywords: "import json upload restore backup",
        render: () => (
          <SettingRow
            key="data-import"
            title="Import workspace backup"
            description="Restore a previously exported SuperLearn JSON backup."
          >
            <>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                className="hidden"
                onChange={handleImportFile}
              />
              <Button
                size="sm"
                variant="outline"
                className="h-7 text-xs"
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload className="h-3.5 w-3.5" />
                Import JSON
              </Button>
            </>
          </SettingRow>
        ),
      },
      {
        id: "data-clear-history",
        section: "data",
        title: "Clear Undo / Redo stack",
        description:
          "Frees in-memory canvas history snapshots for the current session.",
        keywords: "undo redo clear history memory snapshots",
        render: () => (
          <SettingRow
            key="data-clear-history"
            title="Clear Undo / Redo stack"
            description="Frees in-memory canvas history snapshots for the current session."
          >
            <Button
              size="sm"
              variant="outline"
              className="h-7 text-xs"
              onClick={() => {
                clearHistory();
                toast.info("Cleared undo history");
              }}
            >
              Clear history
            </Button>
          </SettingRow>
        ),
      },
      {
        id: "data-reset-settings",
        section: "data",
        title: "Reset all settings to defaults",
        description:
          "Restores typography, search, Wikipedia languages, canvas grid, physics, and all hotkeys.",
        keywords: "reset defaults restore settings factory",
        render: () => (
          <SettingRow
            key="data-reset-settings"
            title="Reset all settings to defaults"
            description="Restores typography, search, Wikipedia languages, canvas grid, physics, and all hotkeys."
          >
            <Button
              size="sm"
              variant="outline"
              className="h-7 text-xs"
              onClick={() => {
                resetAppSettings();
                toast.info("All settings reset to defaults");
              }}
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset settings
            </Button>
          </SettingRow>
        ),
      },
      {
        id: "data-reset-case",
        section: "data",
        title: "Reset active case",
        description:
          "Resets the currently open root folder back to its starter cards and subgoals.",
        keywords: "reset case folder starter wipe",
        render: () => (
          <SettingRow
            key="data-reset-case"
            title="Reset active case"
            description="Resets the currently open root folder back to its starter cards and subgoals."
          >
            <Button
              size="sm"
              variant="outline"
              className="h-7 border-red-200 text-xs text-red-600 hover:bg-red-50 hover:text-red-700"
              onClick={() => {
                resetActiveCase();
                toast.info("Reset active case");
              }}
            >
              Reset case
            </Button>
          </SettingRow>
        ),
      },
  ];
}
