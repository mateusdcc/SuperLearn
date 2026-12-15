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


export function buildCanvasSettings(ctx: SettingsBuilderContext): SettingSearchEntry[] {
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
      // ===================== 4. CANVAS & GRAPH =====================
      {
        id: "canvas-cursor-mode",
        section: "canvas",
        title: "Default cursor mode",
        description:
          "Choose whether dragging empty canvas pans the board (Hand) or box-selects cards (Select).",
        keywords: "cursor pan hand select marquee box drag",
        render: () => (
          <SettingRow
            key="canvas-cursor-mode"
            title="Default cursor mode"
            description="Choose whether dragging empty canvas pans the board (Hand) or box-selects cards (Select)."
          >
            <Select
              value={appSettings.defaultCursorMode}
              onValueChange={(v) =>
                updateAppSettings({
                  defaultCursorMode: v as CanvasCursorMode,
                })
              }
            >
              <SelectTrigger className="w-44">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="pan">Pan / Hand</SelectItem>
                <SelectItem value="select">Select / Marquee</SelectItem>
              </SelectContent>
            </Select>
          </SettingRow>
        ),
      },
      {
        id: "canvas-grid-variant",
        section: "canvas",
        title: "Canvas background grid",
        description: "Visual pattern rendered behind your research cards.",
        keywords: "grid dots lines cross blank background pattern",
        render: () => (
          <SettingRow
            key="canvas-grid-variant"
            title="Canvas background grid"
            description="Visual pattern rendered behind your research cards."
          >
            <Select
              value={appSettings.canvasGridVariant}
              onValueChange={(v) =>
                updateAppSettings({
                  canvasGridVariant: v as CanvasGridVariant,
                })
              }
            >
              <SelectTrigger className="w-36">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="dots">Dots</SelectItem>
                <SelectItem value="lines">Lines</SelectItem>
                <SelectItem value="cross">Crosses</SelectItem>
                <SelectItem value="none">Blank</SelectItem>
              </SelectContent>
            </Select>
          </SettingRow>
        ),
      },
      {
        id: "canvas-grid-gap",
        section: "canvas",
        title: "Grid spacing",
        description: `Distance between background grid points (${appSettings.canvasGridGap}px).`,
        keywords: "grid gap spacing px dots",
        render: () => (
          <SettingRow
            key="canvas-grid-gap"
            title="Grid spacing"
            description={`Distance between background grid points (${appSettings.canvasGridGap}px).`}
          >
            <div className="flex items-center gap-3">
              <Slider
                min={16}
                max={40}
                step={2}
                value={[appSettings.canvasGridGap]}
                onValueChange={([v]) =>
                  updateAppSettings({ canvasGridGap: v })
                }
              />
              <span className="w-10 text-right font-mono text-xs text-zinc-500">
                {appSettings.canvasGridGap}px
              </span>
            </div>
          </SettingRow>
        ),
      },
      {
        id: "canvas-pan-speed",
        section: "canvas",
        title: "Scroll pan speed",
        description: `Sensitivity when panning the infinite canvas with scroll or trackpad (${appSettings.panScrollSpeed.toFixed(2)}×).`,
        keywords: "scroll pan speed trackpad mouse sensitivity",
        render: () => (
          <SettingRow
            key="canvas-pan-speed"
            title="Scroll pan speed"
            description={`Sensitivity when panning the infinite canvas with scroll or trackpad (${appSettings.panScrollSpeed.toFixed(2)}×).`}
          >
            <div className="flex items-center gap-3">
              <Slider
                min={0.6}
                max={3.0}
                step={0.15}
                value={[appSettings.panScrollSpeed]}
                onValueChange={([v]) =>
                  updateAppSettings({
                    panScrollSpeed: Number(v.toFixed(2)),
                  })
                }
              />
              <span className="w-10 text-right font-mono text-xs text-zinc-500">
                {appSettings.panScrollSpeed.toFixed(2)}×
              </span>
            </div>
          </SettingRow>
        ),
      },
      {
        id: "canvas-shortest-arrows",
        section: "canvas",
        title: "Dynamic shortest-side arrows",
        description:
          "Always pick the closest exit & entry side (top, bottom, left, right) between connected cards.",
        keywords: "arrows edges routing handles shortest side",
        render: () => (
          <SettingRow
            key="canvas-shortest-arrows"
            title="Dynamic shortest-side arrows"
            description="Always pick the closest exit & entry side (top, bottom, left, right) between connected cards."
          >
            <SwitchToggle
              checked={appSettings.shortestSideArrows}
              onCheckedChange={(v) =>
                updateAppSettings({ shortestSideArrows: v })
              }
            />
          </SettingRow>
        ),
      },
      {
        id: "canvas-auto-stack",
        section: "canvas",
        title: "Auto-stack spawned Wikipedia links",
        description:
          "Vertically arrange multiple pages opened from the same card one above the other unless manually moved.",
        keywords: "stack wikipedia links spawn layout children",
        render: () => (
          <SettingRow
            key="canvas-auto-stack"
            title="Auto-stack spawned Wikipedia links"
            description="Vertically arrange multiple pages opened from the same card one above the other unless manually moved."
          >
            <SwitchToggle
              checked={appSettings.autoStackSpawnedLinks}
              onCheckedChange={(v) =>
                updateAppSettings({ autoStackSpawnedLinks: v })
              }
            />
          </SettingRow>
        ),
      },
      {
        id: "canvas-force-repulsion",
        section: "canvas",
        title: "Force-layout repulsion strength",
        description:
          "Controls how strongly unconnected cards push away from each other during Force Layout (A).",
        keywords: "force physics repulsion layout graph spread",
        render: () => (
          <SettingRow
            key="canvas-force-repulsion"
            title="Force-layout repulsion strength"
            description="Controls how strongly unconnected cards push away from each other during Force Layout (A)."
          >
            <div className="flex items-center gap-3">
              <Slider
                min={120000}
                max={450000}
                step={20000}
                value={[appSettings.forceRepulsion]}
                onValueChange={([v]) =>
                  updateAppSettings({ forceRepulsion: v })
                }
              />
              <span className="w-12 text-right font-mono text-xs text-zinc-500">
                {Math.round(appSettings.forceRepulsion / 1000)}k
              </span>
            </div>
          </SettingRow>
        ),
      },
      {
        id: "canvas-spring-gap",
        section: "canvas",
        title: "Tree column spacing",
        description: `Horizontal channel width between sequential columns in Left-to-Right tree layout (${appSettings.forceSpringGap}px).`,
        keywords: "tree column gap spacing spring physics layout",
        render: () => (
          <SettingRow
            key="canvas-spring-gap"
            title="Tree column spacing"
            description={`Horizontal channel width between sequential columns in Left-to-Right tree layout (${appSettings.forceSpringGap}px).`}
          >
            <div className="flex items-center gap-3">
              <Slider
                min={40}
                max={180}
                step={10}
                value={[appSettings.forceSpringGap]}
                onValueChange={([v]) =>
                  updateAppSettings({ forceSpringGap: v })
                }
              />
              <span className="w-10 text-right font-mono text-xs text-zinc-500">
                {appSettings.forceSpringGap}px
              </span>
            </div>
          </SettingRow>
        ),
      },

  ];
}
