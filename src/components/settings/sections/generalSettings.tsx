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


export function buildGeneralSettings(ctx: SettingsBuilderContext): SettingSearchEntry[] {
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
      // ===================== 1. GENERAL =====================
      {
        id: "general-ui-scale",
        section: "general",
        title: "Interface zoom scale",
        description: `Adjust global UI font scaling (${appSettings.uiScale}%).`,
        keywords: "zoom scale font size density ui interface",
        render: () => (
          <SettingRow
            key="general-ui-scale"
            title="Interface zoom scale"
            description={`Adjust global UI font scaling (${appSettings.uiScale}%).`}
          >
            <div className="flex items-center gap-3">
              <Slider
                min={90}
                max={115}
                step={5}
                value={[appSettings.uiScale]}
                onValueChange={([v]) => updateAppSettings({ uiScale: v })}
              />
              <span className="w-10 text-right font-mono text-xs text-zinc-500">
                {appSettings.uiScale}%
              </span>
            </div>
          </SettingRow>
        ),
      },
      {
        id: "general-default-note-color",
        section: "general",
        title: "Default color for new notes",
        description:
          "Pastel card color assigned whenever you spawn a fresh field note.",
        keywords: "color pastel white sage lavender sky yellow rose note theme",
        render: () => (
          <SettingRow
            key="general-default-note-color"
            title="Default color for new notes"
            description="Pastel card color assigned whenever you spawn a fresh field note."
          >
            <div className="flex items-center gap-2">
              {COLOR_OPTIONS.map((c) => (
                <button
                  key={c.color}
                  type="button"
                  title={c.label}
                  aria-label={`Default note color ${c.label}`}
                  onClick={() =>
                    updateAppSettings({ defaultNoteColor: c.color })
                  }
                  className={cn(
                    "h-5 w-5 rounded-full border transition-transform hover:scale-110",
                    c.dot,
                    appSettings.defaultNoteColor === c.color &&
                      "ring-2 ring-zinc-900 ring-offset-2"
                  )}
                />
              ))}
            </div>
          </SettingRow>
        ),
      },
      {
        id: "general-browser-side-panel",
        section: "general",
        title: "Open side summary panel on new browser cards",
        description:
          "Automatically expand the personal summary side-panel whenever you clip a new Wikipedia or web page.",
        keywords: "browser note side panel summary wikipedia clip",
        render: () => (
          <SettingRow
            key="general-browser-side-panel"
            title="Open side summary panel on new browser cards"
            description="Automatically expand the personal summary side-panel whenever you clip a new Wikipedia or web page."
          >
            <SwitchToggle
              checked={appSettings.openBrowserNoteByDefault}
              onCheckedChange={(v) =>
                updateAppSettings({ openBrowserNoteByDefault: v })
              }
            />
          </SettingRow>
        ),
      },
      {
        id: "general-shortcut-bar",
        section: "general",
        title: "Show keyboard shortcut bar",
        description: "Show keyboard shortcuts above the canvas buttons.",
        keywords: "hints bottom bar shortcuts toolbar keyboard",
        render: () => (
          <SettingRow
            key="general-shortcut-bar"
            title="Show keyboard shortcut bar"
            description="Show keyboard shortcuts above the canvas buttons."
          >
            <SwitchToggle
              aria-label="Show keyboard shortcut bar"
              checked={appSettings.showBottomHints}
              onCheckedChange={(v) =>
                updateAppSettings({ showBottomHints: v })
              }
            />
          </SettingRow>
        ),
      },
      {
        id: "general-shortcut-items",
        section: "general",
        title: "Keyboard shortcut items",
        description:
          "Choose which shortcut hints appear in the canvas bottom bar.",
        keywords: "hints toolbar items bottom bar shortcuts",
        render: () => (
          <ToolbarOptions
            key="general-shortcut-items"
            legend="Keyboard shortcut items"
            options={CANVAS_HINTS}
            selected={appSettings.canvasHints}
            onChange={(canvasHints) => updateAppSettings({ canvasHints })}
          />
        ),
      },
      {
        id: "general-canvas-buttons",
        section: "general",
        title: "Canvas action buttons",
        description:
          "Choose which quick action buttons appear on the canvas toolbar.",
        keywords: "buttons toolbar canvas controls actions",
        render: () => (
          <ToolbarOptions
            key="general-canvas-buttons"
            legend="Canvas action buttons"
            options={CANVAS_BUTTONS}
            selected={appSettings.canvasButtons}
            onChange={(canvasButtons) => updateAppSettings({ canvasButtons })}
          />
        ),
      },
      {
        id: "general-reduce-motion",
        section: "general",
        title: "Reduce interface motion",
        description: "Minimize UI transitions for maximum responsiveness.",
        keywords: "animation transitions motion performance speed accessibility",
        render: () => (
          <SettingRow
            key="general-reduce-motion"
            title="Reduce interface motion"
            description="Minimize UI transitions for maximum responsiveness."
          >
            <SwitchToggle
              checked={appSettings.reduceMotion}
              onCheckedChange={(v) => updateAppSettings({ reduceMotion: v })}
            />
          </SettingRow>
        ),
      },

  ];
}
