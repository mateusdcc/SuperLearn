import { buildNoteMathSettings } from "./noteMathSettings";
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


export function buildEditorSettings(ctx: SettingsBuilderContext): SettingSearchEntry[] {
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
    ...buildNoteMathSettings(ctx),
      // ===================== 3. EDITOR & NOTES =====================
      {
        id: "editor-font-family",
        section: "editor",
        title: "Note font family",
        description:
          "Typography style used inside the right-hand field note sheet.",
        keywords: "font typeface inter sans georgia serif jetbrains mono typography",
        render: () => (
          <SettingRow
            key="editor-font-family"
            title="Note font family"
            description="Typography style used inside the right-hand field note sheet."
          >
            <Select
              value={appSettings.editorFontFamily}
              onValueChange={(v) =>
                updateAppSettings({
                  editorFontFamily: v as EditorFontFamily,
                })
              }
            >
              <SelectTrigger className="w-36">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="sans">Inter (Sans)</SelectItem>
                <SelectItem value="serif">Georgia (Serif)</SelectItem>
                <SelectItem value="mono">JetBrains (Mono)</SelectItem>
              </SelectContent>
            </Select>
          </SettingRow>
        ),
      },
      {
        id: "editor-font-size",
        section: "editor",
        title: "Editor font size",
        description: `Body text size while writing notes (${appSettings.editorFontSize}px).`,
        keywords: "font text size px reading writing",
        render: () => (
          <SettingRow
            key="editor-font-size"
            title="Editor font size"
            description={`Body text size while writing notes (${appSettings.editorFontSize}px).`}
          >
            <div className="flex items-center gap-3">
              <Slider
                min={12}
                max={20}
                step={1}
                value={[appSettings.editorFontSize]}
                onValueChange={([v]) =>
                  updateAppSettings({ editorFontSize: v })
                }
              />
              <span className="w-10 text-right font-mono text-xs text-zinc-500">
                {appSettings.editorFontSize}px
              </span>
            </div>
          </SettingRow>
        ),
      },
      {
        id: "editor-line-height",
        section: "editor",
        title: "Line height",
        description: `Vertical breathing room between lines (${appSettings.editorLineHeight.toFixed(2)}).`,
        keywords: "spacing leading typography readability",
        render: () => (
          <SettingRow
            key="editor-line-height"
            title="Line height"
            description={`Vertical breathing room between lines (${appSettings.editorLineHeight.toFixed(2)}).`}
          >
            <div className="flex items-center gap-3">
              <Slider
                min={1.4}
                max={2.0}
                step={0.05}
                value={[appSettings.editorLineHeight]}
                onValueChange={([v]) =>
                  updateAppSettings({
                    editorLineHeight: Number(v.toFixed(2)),
                  })
                }
              />
              <span className="w-10 text-right font-mono text-xs text-zinc-500">
                {appSettings.editorLineHeight.toFixed(2)}
              </span>
            </div>
          </SettingRow>
        ),
      },
      {
        id: "editor-toolbar",
        section: "editor",
        title: "Show formatting toolbar",
        description:
          "Display the quiet Bold / Highlight / Checklist strip above the editor.",
        keywords: "bold italic highlight checklist toolbar markdown",
        render: () => (
          <SettingRow
            key="editor-toolbar"
            title="Show formatting toolbar"
            description="Display the quiet Bold / Highlight / Checklist strip above the editor."
          >
            <SwitchToggle
              checked={appSettings.showEditorToolbar}
              onCheckedChange={(v) =>
                updateAppSettings({ showEditorToolbar: v })
              }
            />
          </SettingRow>
        ),
      },
      {
        id: "editor-info-section",
        section: "editor",
        title: "Show note Info section by default",
        description:
          "Display cited sources, linked subgoal, color metadata, and word count below each note.",
        keywords: "metadata info word count tags color cited sources",
        render: () => (
          <SettingRow
            key="editor-info-section"
            title="Show note Info section by default"
            description="Display cited sources, linked subgoal, and word count below each note."
          >
            <SwitchToggle
              checked={appSettings.showNoteInfoByDefault}
              onCheckedChange={(v) =>
                updateAppSettings({ showNoteInfoByDefault: v })
              }
            />
          </SettingRow>
        ),
      },
      {
        id: "editor-autosave-debounce",
        section: "editor",
        title: "Typing autosave debounce",
        description: `Wait ${appSettings.autosaveDebounceMs}ms after typing stops before syncing to canvas & disk (keeps typing 100% lag-free).`,
        keywords: "autosave debounce save delay typing performance disk",
        render: () => (
          <SettingRow
            key="editor-autosave-debounce"
            title="Typing autosave debounce"
            description={`Wait ${appSettings.autosaveDebounceMs}ms after typing stops before syncing to canvas & disk (keeps typing 100% lag-free).`}
          >
            <div className="flex items-center gap-3">
              <Slider
                min={150}
                max={900}
                step={50}
                value={[appSettings.autosaveDebounceMs]}
                onValueChange={([v]) =>
                  updateAppSettings({ autosaveDebounceMs: v })
                }
              />
              <span className="w-12 text-right font-mono text-xs text-zinc-500">
                {appSettings.autosaveDebounceMs}ms
              </span>
            </div>
          </SettingRow>
        ),
      },

  ];
}
