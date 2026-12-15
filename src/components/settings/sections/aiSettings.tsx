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
import { DEFAULT_AI_ENDPOINT, getChatSettings } from "@/lib/chatSettings";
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
  type SettingsSectionId,
} from "../types";
import { SettingRow, ToolbarOptions } from "../primitives";


export function buildAiSettings(ctx: SettingsBuilderContext): SettingSearchEntry[] {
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
  const activeResolved = resolveActiveCliProvider(cliProviders, cliSettings);
  return [
      // ===================== 6. SHARED AI PROVIDER, CHAT NODES & ORGANIZE =====================
      {
        id: "ai-backend",
        section: "ai",
        title: "Active AI provider",
        description:
          "Shared across Chat Nodes and AI Organize Canvas. Choose Auto-detect, a local CLI, an OpenAI-compatible endpoint, a Custom CLI, or Offline.",
        keywords: "ai cli provider backend claude gemini codex ollama agy openai endpoint chat organize offline",
        render: () => (
          <SettingRow
            key="ai-backend"
            title="Active AI provider"
            description="Shared across Chat Nodes and AI Organize Canvas. Choose Auto-detect, a local CLI, an OpenAI-compatible endpoint, a Custom CLI, or Offline."
          >
            <Select
              value={cliSettings.mode}
              onValueChange={(v) =>
                updateCliSettings({
                  mode: v,
                  ...(v === "endpoint" && !cliSettings.endpoint
                    ? { endpoint: DEFAULT_AI_ENDPOINT }
                    : {}),
                })
              }
            >
              <SelectTrigger aria-label="Active AI provider" className="w-56">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="auto">
                  Auto-detect ({installedCli[0]?.name || "Offline"})
                </SelectItem>
                <SelectItem value="offline">
                  Built-in offline organizer
                </SelectItem>
                {installedCli.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.name} ({p.binary})
                  </SelectItem>
                ))}
                <SelectItem value="endpoint">
                  OpenAI-compatible endpoint
                </SelectItem>
                <SelectItem value="custom">Custom CLI command</SelectItem>
              </SelectContent>
            </Select>
          </SettingRow>
        ),
      },
      {
        id: "ai-model",
        section: "ai",
        title: "Model",
        description:
          "Shared model for Chat Nodes and AI Organize. Pick an auto-detected model or enter a custom model id.",
        keywords: "ai llm model chat claude sonnet opus gemini flash pro gpt codex llama",
        render: () => (
          <SettingRow
            key="ai-model"
            title="Model"
            description="Shared model for Chat Nodes and AI Organize. Pick an auto-detected model or enter a custom model id."
          >
            {(() => {
              if (cliSettings.mode === "endpoint") {
                return (
                  <TextInput
                    aria-label="AI provider model"
                    value={cliSettings.modelOverride}
                    onChange={(e) =>
                      updateCliSettings({ modelOverride: e.target.value })
                    }
                    placeholder="Auto-detect from endpoint"
                    className="w-56"
                  />
                );
              }
              const targetProvider =
                cliProviders.find((p) => p.id === cliSettings.mode) ||
                cliProviders.find((p) => p.id === activeResolved.providerId) ||
                cliProviders.find((p) => p.available) ||
                cliProviders[0];
              const detectedModels = targetProvider?.models || [];
              const isCustom =
                customModelEditing ||
                (Boolean(cliSettings.modelOverride) &&
                  !detectedModels.includes(cliSettings.modelOverride));

              if (detectedModels.length === 0) {
                return (
                  <TextInput
                    aria-label="Model override"
                    value={cliSettings.modelOverride}
                    onChange={(e) =>
                      updateCliSettings({ modelOverride: e.target.value })
                    }
                    placeholder="e.g. llama3.2 or sonnet"
                    className="w-52"
                  />
                );
              }

              return (
                <div className="flex flex-col items-end gap-1.5">
                  <Select
                    value={
                      isCustom
                        ? "__custom__"
                        : cliSettings.modelOverride || "__default__"
                    }
                    onValueChange={(v) => {
                      if (v === "__default__") {
                        setCustomModelEditing(false);
                        updateCliSettings({ modelOverride: "" });
                      } else if (v === "__custom__") {
                        setCustomModelEditing(true);
                      } else {
                        setCustomModelEditing(false);
                        updateCliSettings({ modelOverride: v });
                      }
                    }}
                  >
                    <SelectTrigger
                      aria-label="AI provider model"
                      className="w-56"
                    >
                      <SelectValue placeholder="Provider default" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__default__">
                        Provider default ({targetProvider?.binary || "auto"})
                      </SelectItem>
                      {detectedModels.map((m) => (
                        <SelectItem key={m} value={m}>
                          {m}
                        </SelectItem>
                      ))}
                      <SelectItem value="__custom__">Custom model…</SelectItem>
                    </SelectContent>
                  </Select>

                  {isCustom && (
                    <TextInput
                      aria-label="Custom model name"
                      value={cliSettings.modelOverride}
                      onChange={(e) =>
                        updateCliSettings({
                          modelOverride: e.target.value,
                        })
                      }
                      placeholder="Enter custom model id"
                      className="w-56 font-mono text-[11px]"
                    />
                  )}
                </div>
              );
            })()}
          </SettingRow>
        ),
      },
      ...(cliSettings.mode === "endpoint"
        ? [
            {
              id: "ai-endpoint",
              section: "ai" as SettingsSectionId,
              title: "AI endpoint",
              description:
                "OpenAI-compatible or local Ollama HTTP endpoint (HTTPS or localhost HTTP).",
              keywords: "ai chat endpoint ollama openai compatible url server",
              render: () => (
                <SettingRow
                  key="ai-endpoint"
                  title="AI endpoint"
                  description="OpenAI-compatible or local Ollama HTTP endpoint (HTTPS or localhost HTTP)."
                >
                  <TextInput
                    aria-label="AI endpoint"
                    value={cliSettings.endpoint ?? DEFAULT_AI_ENDPOINT}
                    onChange={(e) =>
                      updateCliSettings({ endpoint: e.target.value })
                    }
                    placeholder={DEFAULT_AI_ENDPOINT}
                    className="w-64 font-mono text-[11px]"
                  />
                </SettingRow>
              ),
            },
            {
              id: "ai-api-key-env",
              section: "ai" as SettingsSectionId,
              title: "API key environment variable",
              description:
                "Optional environment variable ending in _API_KEY (read by the desktop app).",
              keywords: "api key env token auth openai",
              render: () => (
                <SettingRow
                  key="ai-api-key-env"
                  title="API key environment variable"
                  description="Optional environment variable ending in _API_KEY (read by the desktop app)."
                >
                  <TextInput
                    aria-label="API key environment variable"
                    value={cliSettings.apiKeyEnv ?? ""}
                    onChange={(e) =>
                      updateCliSettings({ apiKeyEnv: e.target.value })
                    }
                    placeholder="Optional · Desktop"
                    className="w-56 font-mono text-[11px]"
                  />
                </SettingRow>
              ),
            },
          ]
        : []),
      ...(cliSettings.mode === "custom"
        ? [
            {
              id: "ai-custom-cli",
              section: "ai" as SettingsSectionId,
              title: "Custom CLI template",
              description: "Use {prompt} placeholder or stdin piping.",
              keywords: "custom cli command template shell",
              render: () => (
                <SettingRow
                  key="ai-custom-cli"
                  title="Custom CLI template"
                  description="Use {prompt} placeholder or stdin piping."
                >
                  <TextInput
                    value={cliSettings.customCommand}
                    onChange={(e) =>
                      updateCliSettings({ customCommand: e.target.value })
                    }
                    placeholder='my-cli --prompt "{prompt}"'
                    className="w-64 font-mono text-[11px]"
                  />
                </SettingRow>
              ),
            },
          ]
        : []),
      {
        id: "ai-chat",
        section: "ai",
        title: "Chat Nodes",
        description: "System instructions, context budget, and generation parameters for Chat Nodes",
        keywords: "Chat system prompt temperature context input output token pdf pages",
        render: () => {
          const chat = getChatSettings(appSettings.chat);
          const patch = (values: Partial<typeof chat>) =>
            updateAppSettings({ chat: { ...chat, ...values } });
          const inputClass = "w-full rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs";
          return (
            <div key="ai-chat" className="space-y-3 border-b border-zinc-100 py-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-zinc-800">Chat Nodes</h3>
                <span className="truncate rounded-md bg-zinc-100 px-2 py-0.5 font-mono text-[10px] text-zinc-600">
                  {activeResolved.label}
                  {cliSettings.modelOverride ? ` · ${cliSettings.modelOverride}` : ""}
                </span>
              </div>
              <p className="text-xs text-zinc-500">
                Uses the shared AI provider and model configured above.
              </p>
              <div className="grid grid-cols-2 gap-2">
                {([
                  ["contextCharacters", "Input context characters", 1000, 200000, 1000],
                  ["pdfPages", "PDF pages per source", 1, 300, 1],
                  ["maxOutputTokens", "Maximum output tokens", 128, 32000, 128],
                  ["temperature", "Temperature", 0, 2, 0.1],
                ] as const).map(([key, label, min, max, step]) => (
                  <label key={key} className="grid gap-1 text-xs">{label}
                    <input className={inputClass} type="number" min={min} max={max} step={step}
                      defaultValue={chat[key]} onBlur={(event) => {
                        const value = event.target.valueAsNumber;
                        if (Number.isFinite(value)) patch({ [key]: Math.min(max, Math.max(min, value)) });
                      }} />
                  </label>
                ))}
                <label className="col-span-2 grid gap-1 text-xs">Chat system instructions
                  <textarea className={inputClass} rows={3} value={chat.systemPrompt}
                    onChange={(e) => patch({ systemPrompt: e.target.value })} />
                </label>
              </div>
            </div>
          );
        },
      },
      {
        id: "ai-organize-mode",
        section: "ai",
        title: "Default organization mode",
        description:
          "Strategy preselected when you open AI Organize Canvas.",
        keywords: "ai organize mode balanced archive distill sections study map",
        render: () => (
          <SettingRow
            key="ai-organize-mode"
            title="Default organization mode"
            description="Strategy preselected when you open AI Organize Canvas."
          >
            <Select
              value={appSettings.aiOrganizeDefaultMode || "balanced"}
              onValueChange={(v) =>
                updateAppSettings({
                  aiOrganizeDefaultMode: v as AiOrganizeMode,
                })
              }
            >
              <SelectTrigger
                aria-label="Default AI organize mode"
                className="w-52"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="balanced">Balanced Organize</SelectItem>
                <SelectItem value="archive-distill">
                  Archive &amp; Distill
                </SelectItem>
                <SelectItem value="structure-sections">
                  Thematic Sections
                </SelectItem>
                <SelectItem value="links-only">
                  Connections &amp; Links Only
                </SelectItem>
                <SelectItem value="study-map">
                  Thesis &amp; Study Map
                </SelectItem>
              </SelectContent>
            </Select>
          </SettingRow>
        ),
      },
      {
        id: "ai-allow-archive",
        section: "ai",
        title: "Allow AI to archive dense clusters",
        description:
          "Lets AI Organize collapse related notes and sources into collapsible Archive folder nodes with summaries.",
        keywords: "ai organize archive cluster summarize folder",
        render: () => (
          <SettingRow
            key="ai-allow-archive"
            title="Allow AI to archive dense clusters"
            description="Lets AI Organize collapse related notes and sources into collapsible Archive folder nodes with summaries."
          >
            <SwitchToggle
              aria-label="Allow AI archiving by default"
              checked={appSettings.aiOrganizeAllowArchiveByDefault !== false}
              onCheckedChange={(v) =>
                updateAppSettings({
                  aiOrganizeAllowArchiveByDefault: v,
                })
              }
            />
          </SettingRow>
        ),
      },
      {
        id: "ai-organize-prepend",
        section: "ai",
        title: "Prepend prompt for AI Organize Canvas",
        description:
          "Automatically prepended to your instructions whenever AI organizes a canvas (e.g. domain conventions, archiving preferences, or naming rules).",
        keywords: "prepend system prompt instruction custom ai organize",
        render: () => (
          <div
            key="ai-organize-prepend"
            className="border-b border-zinc-100 py-3.5 last:border-b-0"
          >
            <label
              htmlFor="ai-organize-prepend-textarea"
              className="block text-xs font-medium text-zinc-900"
            >
              Prepend prompt for AI Organize Canvas
            </label>
            <p className="mt-0.5 mb-2 text-[11px] leading-relaxed text-zinc-500">
              Automatically prepended to your instructions whenever AI organizes
              a canvas (e.g. domain conventions, archiving preferences, or
              naming rules).
            </p>
            <textarea
              id="ai-organize-prepend-textarea"
              aria-label="AI Organize prepend prompt"
              rows={3}
              value={appSettings.aiOrganizePrepend || ""}
              onChange={(e) =>
                updateAppSettings({ aiOrganizePrepend: e.target.value })
              }
              placeholder="e.g. Group clinical phenotypes separately from pharmacology. Archive dense clusters of 4+ notes into labeled folders with 3 key outputs."
              className="w-full resize-none rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs leading-relaxed text-zinc-800 placeholder:text-zinc-400 focus:border-zinc-400 focus:outline-none"
            />
          </div>
        ),
      },

  ];
}
