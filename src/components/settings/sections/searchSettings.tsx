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


export function buildSearchSettings(ctx: SettingsBuilderContext): SettingSearchEntry[] {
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
      // ===================== 2. SEARCH & WIKIPEDIA =====================
      {
        id: "search-wiki-languages",
        section: "search",
        title: "Wikipedia languages",
        description:
          "Select one or more Wikipedia editions to query simultaneously (results interleave in your chosen priority order).",
        keywords:
          "wikipedia language languages idioma multilingual multi pt en es fr de it ja zh ru ko nl pl ar simple locale",
        render: () => (
          <div
            key="search-wiki-languages"
            className="border-b border-zinc-100 py-3.5"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-medium text-zinc-900">
                  Wikipedia languages
                </p>
                <p className="mt-0.5 text-[11px] leading-relaxed text-zinc-500">
                  Select one or multiple Wikipedia editions to search at the
                  same time. Active:{" "}
                  <span className="font-mono font-semibold text-zinc-700">
                    {activeWikiLangs.join(", ")}
                  </span>
                </p>
              </div>
              <span className="shrink-0 rounded-md bg-zinc-100 px-2 py-0.5 font-mono text-[10.5px] font-medium text-zinc-700">
                {activeWikiLangs.length} active
              </span>
            </div>

            <div
              className="mt-3 flex flex-wrap gap-1.5"
              role="group"
              aria-label="Wikipedia languages"
            >
              {WIKIPEDIA_LANGUAGE_PRESETS.map((lang) => {
                const selected = activeWikiLangs.includes(lang.code);
                return (
                  <button
                    key={lang.code}
                    type="button"
                    aria-pressed={selected}
                    aria-label={`Wikipedia language ${lang.label} (${lang.code})`}
                    onClick={() => toggleWikiLang(lang.code)}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors",
                      selected
                        ? "border-zinc-900 bg-zinc-900 text-white shadow-2xs"
                        : "border-zinc-200 bg-white text-zinc-700 hover:border-zinc-400 hover:bg-zinc-50"
                    )}
                  >
                    <span
                      className={cn(
                        "font-mono text-[9.5px] uppercase",
                        selected ? "text-zinc-300" : "text-zinc-400"
                      )}
                    >
                      {lang.code}
                    </span>
                    <span>{lang.native}</span>
                    {selected && <Check className="h-3 w-3 stroke-[2.5]" />}
                  </button>
                );
              })}

              {/* Any custom language codes added by the user */}
              {activeWikiLangs
                .filter(
                  (code) =>
                    !WIKIPEDIA_LANGUAGE_PRESETS.some((p) => p.code === code)
                )
                .map((code) => (
                  <button
                    key={code}
                    type="button"
                    aria-pressed={true}
                    aria-label={`Remove Wikipedia language ${code}`}
                    onClick={() => toggleWikiLang(code)}
                    className="inline-flex items-center gap-1 rounded-lg border border-zinc-900 bg-zinc-900 px-2.5 py-1 font-mono text-[11px] font-medium text-white shadow-2xs"
                  >
                    <span>{code}.wikipedia.org</span>
                    <X className="h-3 w-3" />
                  </button>
                ))}
            </div>

            {/* Add custom Wikipedia subdomain code */}
            <div className="mt-2.5 flex items-center gap-2">
              <TextInput
                aria-label="Add custom Wikipedia language code"
                value={customWikiLang}
                onChange={(e) => setCustomWikiLang(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addCustomWikiLang();
                  }
                }}
                placeholder="Add custom code (e.g. sv, uk, tr, ca, he)…"
                className="h-7 max-w-[260px] font-mono text-[11px]"
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 gap-1 px-2.5 text-[11px]"
                onClick={addCustomWikiLang}
              >
                <Plus className="h-3 w-3" />
                Add language
              </Button>
            </div>
          </div>
        ),
      },
      {
        id: "search-default-tab",
        section: "search",
        title: "Default search tab",
        description:
          "Tab selected automatically whenever you open the Search Omnibar (/).",
        keywords: "omnibar default tab wikipedia sentences arxiv web all",
        render: () => (
          <SettingRow
            key="search-default-tab"
            title="Default search tab"
            description="Tab selected automatically whenever you open the Search Omnibar (/)."
          >
            <Select
              value={appSettings.defaultSearchTab || "wikipedia"}
              onValueChange={(v) =>
                updateAppSettings({
                  defaultSearchTab: v as OmnibarSearchTab,
                })
              }
            >
              <SelectTrigger
                aria-label="Default search tab"
                className="w-40"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="harvest">Harvest (Multi-Source)</SelectItem>
                <SelectItem value="wikipedia">Wikipedia</SelectItem>
                <SelectItem value="papers">Papers (OpenAlex / S2)</SelectItem>
                <SelectItem value="books">Books (Open Library)</SelectItem>
                <SelectItem value="sentences">In Sentence</SelectItem>
                <SelectItem value="pdfs">PDFs in here</SelectItem>
                <SelectItem value="arxiv">arXiv</SelectItem>
                <SelectItem value="literature">Literature</SelectItem>
                <SelectItem value="web">Web</SelectItem>
                <SelectItem value="all">All</SelectItem>
              </SelectContent>
            </Select>
          </SettingRow>
        ),
      },
      {
        id: "search-enabled-providers",
        section: "search",
        title: "Enabled web search providers",
        description:
          "Toggle which providers appear in the Search Omnibar and contribute to 'All' search results.",
        keywords: "providers engines wikipedia arxiv duckduckgo web sources",
        render: () => (
          <SettingRow
            key="search-enabled-providers"
            title="Enabled web search providers"
            description="Toggle which providers appear in the Search Omnibar and contribute to 'All' search results."
          >
            <div className="flex flex-wrap items-center justify-end gap-2">
              {(
                [
                  ["wikipedia", "Wikipedia"],
                  ["openalex", "OpenAlex"],
                  ["semanticScholar", "Semantic Scholar"],
                  ["books", "Books"],
                  ["arxiv", "arXiv"],
                  ["literature", "Literature"],
                  ["web", "Web"],
                ] as const
              ).map(([key, label]) => {
                const active = enabledProviders[key] !== false;
                return (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={active}
                    aria-label={`Search provider ${label}`}
                    onClick={() =>
                      updateAppSettings({
                        searchEnabledProviders: {
                          ...enabledProviders,
                          [key]: !active,
                        },
                      })
                    }
                    className={cn(
                      "inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors",
                      active
                        ? "border-zinc-900 bg-zinc-900 text-white"
                        : "border-zinc-200 bg-white text-zinc-500 hover:text-zinc-900"
                    )}
                  >
                    {active && <Check className="h-3 w-3" />}
                    {label}
                  </button>
                );
              })}
            </div>
          </SettingRow>
        ),
      },
      {
        id: "search-searxng-url",
        section: "search",
        title: "SearXNG metasearch instance (optional)",
        description:
          "Point SuperLearn at a local or self-hosted SearXNG instance (e.g. http://localhost:8888) for Google/Scholar/multi-engine web results with zero API keys.",
        keywords:
          "searxng metasearch google scholar web self-hosted docker url search engine harvest",
        render: () => {
          const currentUrl = appSettings.searxngUrl || "";
          return (
            <div
              key="search-searxng-url"
              className="border-b border-zinc-100 py-3.5"
            >
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-xs font-medium text-zinc-900">
                    SearXNG metasearch instance (optional)
                  </p>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-zinc-500">
                    Connect a local or self-hosted SearXNG URL (with JSON format
                    enabled) to power Web &amp; Harvest search across Google,
                    Scholar, and Portuguese/multilingual sources.
                  </p>
                </div>
                {currentUrl.trim() && (
                  <span className="shrink-0 rounded-md bg-emerald-50 px-2 py-0.5 font-mono text-[10px] font-medium text-emerald-700">
                    Configured
                  </span>
                )}
              </div>
              <div className="mt-2.5 flex items-center gap-2">
                <TextInput
                  aria-label="SearXNG instance URL"
                  value={currentUrl}
                  onChange={(e) =>
                    updateAppSettings({ searxngUrl: e.target.value })
                  }
                  placeholder="http://localhost:8888"
                  className="h-7 max-w-[320px] font-mono text-[11px]"
                />
                {currentUrl.trim() && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 px-2.5 text-[11px]"
                    onClick={() => updateAppSettings({ searxngUrl: "" })}
                  >
                    Clear
                  </Button>
                )}
              </div>
            </div>
          );
        },
      },
      {
        id: "search-jina-reader",
        section: "search",
        title: "Jina Reader fallback (r.jina.ai)",
        description:
          "Automatically fall back to Jina Reader when a web page is JavaScript-rendered or blocks direct HTML scraping.",
        keywords:
          "jina reader markdown scrape fallback js spa clean article fetch",
        render: () => (
          <SettingRow
            key="search-jina-reader"
            title="Jina Reader fallback (r.jina.ai)"
            description="Automatically fall back to Jina Reader when a web page is JavaScript-rendered or blocks direct HTML scraping."
          >
            <SwitchToggle
              aria-label="Jina Reader fallback"
              checked={appSettings.useJinaReaderFallback !== false}
              onCheckedChange={(v) =>
                updateAppSettings({ useJinaReaderFallback: v })
              }
            />
          </SettingRow>
        ),
      },
      {
        id: "search-max-results",
        section: "search",
        title: "Max results per search",
        description: `Maximum articles fetched per web or Wikipedia query (${appSettings.searchMaxResults || 8} results).`,
        keywords: "limit count results number pagination wikipedia arxiv",
        render: () => (
          <SettingRow
            key="search-max-results"
            title="Max results per search"
            description={`Maximum articles fetched per web or Wikipedia query (${appSettings.searchMaxResults || 8} results).`}
          >
            <div className="flex items-center gap-3">
              <Slider
                min={4}
                max={20}
                step={2}
                value={[appSettings.searchMaxResults || 8]}
                onValueChange={([v]) =>
                  updateAppSettings({ searchMaxResults: v })
                }
              />
              <span className="w-10 text-right font-mono text-xs text-zinc-500">
                {appSettings.searchMaxResults || 8}
              </span>
            </div>
          </SettingRow>
        ),
      },
      {
        id: "search-debounce",
        section: "search",
        title: "Search typing debounce",
        description: `Wait ${appSettings.searchDebounceMs || 280}ms after typing before sending live search requests.`,
        keywords: "debounce delay typing speed latency query",
        render: () => (
          <SettingRow
            key="search-debounce"
            title="Search typing debounce"
            description={`Wait ${appSettings.searchDebounceMs || 280}ms after typing before sending live search requests.`}
          >
            <div className="flex items-center gap-3">
              <Slider
                min={100}
                max={700}
                step={50}
                value={[appSettings.searchDebounceMs || 280]}
                onValueChange={([v]) =>
                  updateAppSettings({ searchDebounceMs: v })
                }
              />
              <span className="w-12 text-right font-mono text-xs text-zinc-500">
                {appSettings.searchDebounceMs || 280}ms
              </span>
            </div>
          </SettingRow>
        ),
      },
      {
        id: "search-sentence-sources",
        section: "search",
        title: "In-Sentence search sources",
        description:
          "Choose where 'In Sentence' searches for real-world usage examples (Wikipedia respects all active languages above).",
        keywords:
          "sentence context examples hacker news hn reddit wikipedia stack",
        render: () => (
          <SettingRow
            key="search-sentence-sources"
            title="In-Sentence search sources"
            description="Choose where 'In Sentence' searches for real-world usage examples (Wikipedia respects all active languages above)."
          >
            <div className="flex flex-wrap items-center justify-end gap-2">
              {(
                [
                  ["wikipedia", "Wikipedia"],
                  ["hackerNews", "Hacker News"],
                  ["reddit", "Reddit"],
                ] as const
              ).map(([key, label]) => {
                const active = sentenceSources[key] !== false;
                return (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={active}
                    aria-label={`Sentence source ${label}`}
                    onClick={() =>
                      updateAppSettings({
                        sentenceSearchSources: {
                          ...sentenceSources,
                          [key]: !active,
                        },
                      })
                    }
                    className={cn(
                      "inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors",
                      active
                        ? "border-zinc-900 bg-zinc-900 text-white"
                        : "border-zinc-200 bg-white text-zinc-500 hover:text-zinc-900"
                    )}
                  >
                    {active && <Check className="h-3 w-3" />}
                    {label}
                  </button>
                );
              })}
            </div>
          </SettingRow>
        ),
      },
      {
        id: "search-sentence-max",
        section: "search",
        title: "Max sentence matches",
        description: `Maximum real-world sentences returned in 'In Sentence' mode (${appSettings.sentenceMaxResults || 24}).`,
        keywords: "sentence limit count matches stack",
        render: () => (
          <SettingRow
            key="search-sentence-max"
            title="Max sentence matches"
            description={`Maximum real-world sentences returned in 'In Sentence' mode (${appSettings.sentenceMaxResults || 24}).`}
          >
            <div className="flex items-center gap-3">
              <Slider
                min={6}
                max={40}
                step={2}
                value={[appSettings.sentenceMaxResults || 24]}
                onValueChange={([v]) =>
                  updateAppSettings({ sentenceMaxResults: v })
                }
              />
              <span className="w-10 text-right font-mono text-xs text-zinc-500">
                {appSettings.sentenceMaxResults || 24}
              </span>
            </div>
          </SettingRow>
        ),
      },
      {
        id: "search-auto-link",
        section: "search",
        title: "Auto-link search results to selected card",
        description:
          "When a source card is selected before opening search, automatically connect the spawned page with an arrow.",
        keywords: "link arrow spawn connect selected parent omnibar",
        render: () => (
          <SettingRow
            key="search-auto-link"
            title="Auto-link search results to selected card"
            description="When a source card is selected before opening search, automatically connect the spawned page with an arrow."
          >
            <SwitchToggle
              aria-label="Auto-link search results to selected card"
              checked={appSettings.searchAutoLinkToSelected !== false}
              onCheckedChange={(v) =>
                updateAppSettings({ searchAutoLinkToSelected: v })
              }
            />
          </SettingRow>
        ),
      },
      {
        id: "search-keep-open",
        section: "search",
        title: "Keep search open after adding a card",
        description:
          "Stay inside the Search Omnibar after clicking a result so you can rapidly clip multiple pages in a row.",
        keywords: "keep open rapid clip multiple omnibar stay",
        render: () => (
          <SettingRow
            key="search-keep-open"
            title="Keep search open after adding a card"
            description="Stay inside the Search Omnibar after clicking a result so you can rapidly clip multiple pages in a row."
          >
            <SwitchToggle
              aria-label="Keep search open after adding a card"
              checked={Boolean(appSettings.searchKeepOpenAfterAdd)}
              onCheckedChange={(v) =>
                updateAppSettings({ searchKeepOpenAfterAdd: v })
              }
            />
          </SettingRow>
        ),
      },

  ];
}
