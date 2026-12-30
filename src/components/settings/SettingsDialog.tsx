import { getChatSettings } from "@/lib/chatSettings";
import React, {
  startTransition,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Check,
  Database,
  Download,
  FileText,
  Globe,
  Keyboard,
  Orbit,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Terminal,
  Upload,
  X,
} from "lucide-react";
import { toast } from "sonner";
import {
  DEFAULT_APP_SETTINGS,
  DEFAULT_HOTKEYS,
  useInvestigationStore,
} from "@/store/useInvestigationStore";
import {
  AiOrganizeMode,
  AppSettings,
  CanvasCursorMode,
  CanvasGridVariant,
  CardColor,
  CliSettings,
  EditorFontFamily,
  HotkeyActionId,
  OmnibarSearchTab,
} from "@/types/investigation";
import {
  COMMAND_ACTIONS,
  formatHotkeyDisplay,
  getActionHotkey,
  keyboardEventToCombo,
  normalizeHotkeyCombo,
  type CommandActionId,
} from "@/lib/commandActions";
import { resolveActiveCliProvider } from "@/services/cliProvider";
import { detectCliProviders } from "@/services/tauriBridge";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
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
import { cn } from "@/lib/utils";
import { CANVAS_BUTTONS, CANVAS_HINTS } from "@/lib/canvasToolbar";

import {
  NAV_GROUPS,
  SECTION_META,
  type SettingSearchEntry,
  type SettingsBuilderContext,
  type SettingsSectionId,
} from "./types";
import { SectionHeader } from "./primitives";
import { buildGeneralSettings } from "./sections/generalSettings";
import { buildDiscordSettings } from "./sections/discordSettings";
import { buildSearchSettings } from "./sections/searchSettings";
import { buildEditorSettings } from "./sections/editorSettings";
import { buildCanvasSettings } from "./sections/canvasSettings";
import { buildContextMenuSettings } from "./sections/contextMenuSettings";
import { buildHotkeySettings } from "./sections/hotkeySettings";
import { buildAiSettings } from "./sections/aiSettings";
import { buildDataSettings } from "./sections/dataSettings";

export function SettingsDialog() {
  const open = useInvestigationStore((s) => s.settingsOpen);
  if (!open) return null;
  return <SettingsDialogBody />;
}

function SettingsDialogBody() {
  const open = useInvestigationStore((s) => s.settingsOpen);
  const setOpen = useInvestigationStore((s) => s.setSettingsOpen);
  const storeAppSettings = useInvestigationStore((s) => s.appSettings);
  const storeUpdateAppSettings = useInvestigationStore(
    (s) => s.updateAppSettings
  );
  const storeResetAppSettings = useInvestigationStore(
    (s) => s.resetAppSettings
  );
  const storeUpdateCommandHotkey = useInvestigationStore(
    (s) => s.updateCommandHotkey
  );
  const storeResetHotkeys = useInvestigationStore((s) => s.resetHotkeys);
  const clearHistory = useInvestigationStore((s) => s.clearHistory);
  const resetActiveCase = useInvestigationStore((s) => s.resetActiveCase);
  const importWorkspaceJson = useInvestigationStore(
    (s) => s.importWorkspaceJson
  );

  const cliProviders = useInvestigationStore((s) => s.cliProviders);
  const storeCliSettings = useInvestigationStore((s) => s.cliSettings);
  const setCliProviders = useInvestigationStore((s) => s.setCliProviders);
  const storeUpdateCliSettings = useInvestigationStore(
    (s) => s.updateCliSettings
  );

  // Optimistic local state: every control updates immediately (<1 frame)
  // while global store updates commit in parallel with automatic rollback on failure.
  const [appSettings, setOptimisticAppSettings] = useState<AppSettings>(
    () => storeAppSettings
  );
  const [cliSettings, setOptimisticCliSettings] = useState<CliSettings>(
    () => storeCliSettings
  );
  const confirmedAppRef = useRef<AppSettings>(storeAppSettings);
  const confirmedCliRef = useRef<CliSettings>(storeCliSettings);
  const pendingAppPatchRef = useRef<Partial<AppSettings> | null>(null);
  const pendingCliPatchRef = useRef<Partial<CliSettings> | null>(null);
  const rafCommitRef = useRef<number | null>(null);

  useEffect(() => {
    confirmedAppRef.current = storeAppSettings;
    if (!pendingAppPatchRef.current) {
      setOptimisticAppSettings(storeAppSettings);
    }
  }, [storeAppSettings]);

  useEffect(() => {
    confirmedCliRef.current = storeCliSettings;
    if (!pendingCliPatchRef.current) {
      setOptimisticCliSettings(storeCliSettings);
    }
  }, [storeCliSettings]);

  const flushOptimisticCommits = useCallback(() => {
    if (rafCommitRef.current !== null) {
      cancelAnimationFrame(rafCommitRef.current);
      rafCommitRef.current = null;
    }
    const appPatch = pendingAppPatchRef.current;
    const cliPatch = pendingCliPatchRef.current;
    pendingAppPatchRef.current = null;
    pendingCliPatchRef.current = null;

    if (appPatch) {
      try {
        storeUpdateAppSettings(appPatch);
        confirmedAppRef.current = useInvestigationStore.getState().appSettings;
      } catch {
        setOptimisticAppSettings(confirmedAppRef.current);
        toast.error("Failed to save setting — reverted");
      }
    }
    if (cliPatch) {
      try {
        storeUpdateCliSettings(cliPatch);
        confirmedCliRef.current = useInvestigationStore.getState().cliSettings;
      } catch {
        setOptimisticCliSettings(confirmedCliRef.current);
        toast.error("Failed to save AI CLI setting — reverted");
      }
    }
  }, [storeUpdateAppSettings, storeUpdateCliSettings]);

  const scheduleParallelCommit = useCallback(() => {
    if (rafCommitRef.current !== null) return;
    rafCommitRef.current = requestAnimationFrame(() => {
      rafCommitRef.current = null;
      startTransition(() => {
        flushOptimisticCommits();
      });
    });
  }, [flushOptimisticCommits]);

  useEffect(() => {
    return () => {
      flushOptimisticCommits();
    };
  }, [flushOptimisticCommits]);

  const updateAppSettings = useCallback(
    (patch: Partial<AppSettings>) => {
      setOptimisticAppSettings((prev) => ({
        ...prev,
        ...patch,
        hotkeys: { ...prev.hotkeys, ...(patch.hotkeys || {}) },
      }));
      pendingAppPatchRef.current = {
        ...(pendingAppPatchRef.current || {}),
        ...patch,
        ...(patch.hotkeys
          ? {
              hotkeys: {
                ...(pendingAppPatchRef.current?.hotkeys || appSettings.hotkeys),
                ...patch.hotkeys,
              },
            }
          : {}),
      };
      scheduleParallelCommit();
    },
    [appSettings.hotkeys, scheduleParallelCommit]
  );

  const updateCliSettings = useCallback(
    (patch: Partial<CliSettings>) => {
      setOptimisticCliSettings((prev) => ({ ...prev, ...patch }));
      pendingCliPatchRef.current = {
        ...(pendingCliPatchRef.current || {}),
        ...patch,
      };
      scheduleParallelCommit();
    },
    [scheduleParallelCommit]
  );

  const updateCommandHotkey = useCallback(
    (action: CommandActionId, combo: string) => {
      const clean = normalizeHotkeyCombo(combo);
      const isLegacy = Object.prototype.hasOwnProperty.call(
        DEFAULT_HOTKEYS,
        action
      );
      setOptimisticAppSettings((prev) => ({
        ...prev,
        commandHotkeys: { ...(prev.commandHotkeys || {}), [action]: clean },
        ...(isLegacy
          ? { hotkeys: { ...prev.hotkeys, [action as HotkeyActionId]: clean } }
          : {}),
      }));
      requestAnimationFrame(() => {
        startTransition(() => {
          try {
            storeUpdateCommandHotkey(action, clean);
            confirmedAppRef.current =
              useInvestigationStore.getState().appSettings;
          } catch {
            setOptimisticAppSettings(confirmedAppRef.current);
            toast.error("Failed to update shortcut — reverted");
          }
        });
      });
    },
    [storeUpdateCommandHotkey]
  );

  const resetHotkeys = useCallback(() => {
    setOptimisticAppSettings((prev) => ({
      ...prev,
      hotkeys: { ...DEFAULT_HOTKEYS },
      commandHotkeys: {},
    }));
    requestAnimationFrame(() => {
      startTransition(() => {
        try {
          storeResetHotkeys();
          confirmedAppRef.current =
            useInvestigationStore.getState().appSettings;
        } catch {
          setOptimisticAppSettings(confirmedAppRef.current);
          toast.error("Failed to reset hotkeys — reverted");
        }
      });
    });
  }, [storeResetHotkeys]);

  const resetAppSettings = useCallback(() => {
    flushOptimisticCommits();
    storeResetAppSettings();
    const fresh = useInvestigationStore.getState().appSettings;
    confirmedAppRef.current = fresh;
    setOptimisticAppSettings(fresh);
  }, [flushOptimisticCommits, storeResetAppSettings]);

  const settingsDestination = useInvestigationStore((state) => state.settingsDestination);
  const [section, setSection] = useState<SettingsSectionId>(settingsDestination ?? "general");
  const [searchQuery, setSearchQuery] = useState("");
  const [customWikiLang, setCustomWikiLang] = useState("");
  const [recordingHotkey, setRecordingHotkey] =
    useState<CommandActionId | null>(null);
  const [scanningCli, setScanningCli] = useState(false);
  const [customModelEditing, setCustomModelEditing] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (settingsDestination) {
      setSection(settingsDestination);
      setSearchQuery("");
    }
  }, [settingsDestination]);

  // Auto-detect models when entering AI CLI section or searching for AI/model settings
  const query = searchQuery.trim().toLowerCase();
  const isSearchingAi =
    section === "ai" ||
    (query.length > 0 &&
      /\b(ai|cli|model|ollama|claude|gemini|codex|prepend|archive)\b/i.test(
        query
      ));

  useEffect(() => {
    if (!isSearchingAi) return;
    if (
      cliProviders.length > 0 &&
      cliProviders.some((p) => p.models.length > 0)
    ) {
      return;
    }
    let alive = true;
    setScanningCli(true);
    detectCliProviders()
      .then((found) => {
        if (alive) setCliProviders(found);
      })
      .finally(() => {
        if (alive) setScanningCli(false);
      });
    return () => {
      alive = false;
    };
  }, [isSearchingAi, cliProviders, setCliProviders]);

  // Capture single key OR full modifier combo (e.g. ⌘⇧P, ⌥P, N) when rebinding any Command Palette action
  useEffect(() => {
    if (!recordingHotkey) {
      delete document.body.dataset.recordingHotkey;
      return;
    }
    document.body.dataset.recordingHotkey = "true";
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") {
        setRecordingHotkey(null);
        return;
      }
      if (e.key === "Backspace" && !e.metaKey && !e.ctrlKey && !e.altKey) {
        updateCommandHotkey(recordingHotkey, "");
        toast.info("Cleared shortcut");
        setRecordingHotkey(null);
        return;
      }
      const combo = keyboardEventToCombo(e);
      if (!combo) return;
      const conflict = COMMAND_ACTIONS.find(
        (a) =>
          a.id !== recordingHotkey &&
          getActionHotkey(a.id, appSettings) === combo
      );
      updateCommandHotkey(recordingHotkey, combo);
      const pretty = formatHotkeyDisplay(combo);
      if (conflict) {
        toast.warning(
          `Bound to "${pretty}" (also used by "${conflict.label}")`
        );
      } else {
        toast.success(`Bound shortcut to "${pretty}"`);
      }
      setRecordingHotkey(null);
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      delete document.body.dataset.recordingHotkey;
      window.removeEventListener("keydown", onKey, true);
    };
  }, [recordingHotkey, updateCommandHotkey, appSettings]);

  const handleScanCli = useCallback(async () => {
    setScanningCli(true);
    try {
      const found = await detectCliProviders();
      setCliProviders(found);
      const count = found.filter((p) => p.available).length;
      toast.success(
        count > 0
          ? `Detected ${count} local AI CLI provider(s)`
          : "Built-in offline organizer"
      );
    } finally {
      setScanningCli(false);
    }
  }, [setCliProviders]);

  const handleExportWorkspace = useCallback(() => {
    const cur = useInvestigationStore.getState();
    const payload = JSON.stringify(
      {
        exportedAt: new Date().toISOString(),
        activeCaseId: cur.activeCaseId,
        cases: cur.cases,
        sessions: cur.sessions,
        totalXp: cur.totalXp,
        defendedCaseIds: cur.defendedCaseIds,
        appSettings: cur.appSettings,
      },
      null,
      2
    );
    const blob = new Blob([payload], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `superlearn-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("Exported workspace backup JSON");
  }, []);

  const handleImportFile = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const text = await file.text();
      const ok = importWorkspaceJson(text);
      if (ok) toast.success("Imported workspace backup");
      else toast.error("Invalid backup JSON file");
      e.target.value = "";
    },
    [importWorkspaceJson]
  );

  const installedCli = cliProviders.filter((p) => p.available);

  const activeWikiLangs =
    appSettings.wikipediaLanguages && appSettings.wikipediaLanguages.length > 0
      ? appSettings.wikipediaLanguages
      : DEFAULT_APP_SETTINGS.wikipediaLanguages;

  const enabledProviders =
    appSettings.searchEnabledProviders ||
    DEFAULT_APP_SETTINGS.searchEnabledProviders;
  const sentenceSources =
    appSettings.sentenceSearchSources ||
    DEFAULT_APP_SETTINGS.sentenceSearchSources;

  const toggleWikiLang = useCallback(
    (code: string) => {
      const clean = code.trim().toLowerCase().replace(/[^a-z-]/g, "").slice(0, 12);
      if (clean.length < 2) return;
      const exists = activeWikiLangs.includes(clean);
      if (exists) {
        if (activeWikiLangs.length <= 1) {
          toast.info("Keep at least one Wikipedia language enabled");
          return;
        }
        updateAppSettings({
          wikipediaLanguages: activeWikiLangs.filter((l) => l !== clean),
        });
      } else {
        updateAppSettings({
          wikipediaLanguages: [...activeWikiLangs, clean],
        });
      }
    },
    [activeWikiLangs, updateAppSettings]
  );

  const addCustomWikiLang = useCallback(() => {
    const clean = customWikiLang
      .trim()
      .toLowerCase()
      .replace(/[^a-z-]/g, "")
      .slice(0, 12);
    if (clean.length < 2) {
      toast.info("Enter a valid Wikipedia language code (e.g. pt, es, sv, uk)");
      return;
    }
    if (!activeWikiLangs.includes(clean)) {
      updateAppSettings({
        wikipediaLanguages: [...activeWikiLangs, clean],
      });
      toast.success(`Added ${clean}.wikipedia.org`);
    }
    setCustomWikiLang("");
  }, [activeWikiLangs, customWikiLang, updateAppSettings]);

  // Unified, searchable catalog of EVERY single setting across ALL 7 sections
  const allSettings: SettingSearchEntry[] = useMemo(() => {
    const ctx: SettingsBuilderContext = {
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
      handleRescanCli: handleScanCli,
      customModelEditing,
      setCustomModelEditing,
      fileInputRef,
      handleExportWorkspace,
      handleImportFile,
      clearHistory,
      resetAppSettings,
      resetActiveCase,
    };
    return [
      ...buildGeneralSettings(ctx),
      ...buildDiscordSettings(),
      ...buildSearchSettings(ctx),
      ...buildEditorSettings(ctx),
      ...buildCanvasSettings(ctx),
      ...buildContextMenuSettings(ctx),
      ...buildHotkeySettings(ctx),
      ...buildAiSettings(ctx),
      ...buildDataSettings(ctx),
    ];
  }, [
    appSettings,
    activeWikiLangs,
    enabledProviders,
    sentenceSources,
    customWikiLang,
    toggleWikiLang,
    addCustomWikiLang,
    updateAppSettings,
    recordingHotkey,
    updateCommandHotkey,
    cliSettings,
    updateCliSettings,
    installedCli,
    cliProviders,
    scanningCli,
    handleScanCli,
    customModelEditing,
    handleExportWorkspace,
    handleImportFile,
    clearHistory,
    resetAppSettings,
    resetActiveCase,
  ]);


  // Global search across ALL settings in ALL sections (supports multi-word queries)
  const searchMatches = useMemo(() => {
    if (!query) return null;
    const terms = query.split(/\s+/).filter(Boolean);
    return allSettings.filter((entry) => {
      const sec = SECTION_META[entry.section];
      const haystack = `${entry.title} ${entry.description} ${entry.keywords || ""} ${sec.navLabel} ${sec.title}`.toLowerCase();
      return terms.every((t) => haystack.includes(t));
    });
  }, [query, allSettings]);

  const matchCountBySection = useMemo(() => {
    const counts = new Map<SettingsSectionId, number>();
    if (!searchMatches) return counts;
    for (const m of searchMatches) {
      counts.set(m.section, (counts.get(m.section) || 0) + 1);
    }
    return counts;
  }, [searchMatches]);

  const groupedSearchMatches = useMemo(() => {
    if (!searchMatches) return [];
    const order: SettingsSectionId[] = [
      "general",
      "discord",
      "search",
      "editor",
      "canvas",
      "contextMenus",
      "hotkeys",
      "ai",
      "data",
    ];
    return order
      .map((secId) => ({
        section: secId,
        meta: SECTION_META[secId],
        items: searchMatches.filter((m) => m.section === secId),
      }))
      .filter((g) => g.items.length > 0);
  }, [searchMatches]);

  const filteredNavGroups = useMemo(() => {
    if (!query) return NAV_GROUPS;
    return NAV_GROUPS.map((g) => ({
      ...g,
      items: g.items.filter((it) => (matchCountBySection.get(it.id) || 0) > 0),
    })).filter((g) => g.items.length > 0);
  }, [query, matchCountBySection]);

  const activeSectionEntries = useMemo(
    () => allSettings.filter((e) => e.section === section),
    [allSettings, section]
  );

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent
        data-testid="obsidian-settings-dialog"
        className="flex h-[640px] max-h-[88vh] max-w-[920px] gap-0 overflow-hidden p-0"
        aria-describedby={undefined}
      >
        <DialogTitle className="sr-only">SuperLearn Settings</DialogTitle>

        {/* Left Obsidian-Style Navigation Rail */}
        <aside className="flex w-56 shrink-0 flex-col border-r border-zinc-200 bg-[#fafafa]">
          <div className="border-b border-zinc-200/80 p-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape" && searchQuery) {
                    e.stopPropagation();
                    setSearchQuery("");
                  }
                }}
                placeholder="Search all settings..."
                aria-label="Search settings"
                className="h-8 w-full rounded-md border border-zinc-200 bg-white pl-8 pr-7 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-400 focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  aria-label="Clear settings search"
                  onClick={() => setSearchQuery("")}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
          </div>

          <nav className="flex-1 space-y-5 overflow-y-auto px-2.5 py-3">
            {filteredNavGroups.length === 0 ? (
              <p className="px-2 py-4 text-center text-[11px] text-zinc-400">
                No matching sections
              </p>
            ) : (
              filteredNavGroups.map((group) => (
                <div key={group.heading}>
                  <p className="mb-1.5 px-2 text-[10.5px] font-semibold uppercase tracking-wider text-zinc-400">
                    {group.heading}
                  </p>
                  <div className="space-y-0.5">
                    {group.items.map((item) => {
                      const active = !query && section === item.id;
                      const matchCount = matchCountBySection.get(item.id) || 0;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            setSection(item.id);
                            setSearchQuery("");
                          }}
                          className={cn(
                            "flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-xs font-medium transition-colors",
                            active
                              ? "bg-zinc-900 text-white shadow-2xs"
                              : "text-zinc-600 hover:bg-zinc-200/60 hover:text-zinc-950"
                          )}
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            <span
                              className={cn(
                                active ? "text-white" : "text-zinc-400"
                              )}
                            >
                              {item.icon}
                            </span>
                            <span className="truncate">{item.label}</span>
                          </span>
                          {query && matchCount > 0 && (
                            <span className="rounded-full bg-zinc-200/80 px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-zinc-700">
                              {matchCount}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))
            )}
          </nav>

          <div className="flex items-center justify-between border-t border-zinc-200/80 px-3 py-2.5 font-mono text-[10px] text-zinc-400">
            <span>SuperLearn</span>
            <kbd className="rounded bg-zinc-200/70 px-1.5 py-0.5 text-zinc-600">
              ⌘,
            </kbd>
          </div>
        </aside>

        {/* Right Scrollable Settings Content Pane */}
        <section className="flex min-w-0 flex-1 flex-col bg-white">
          <div className="flex-1 overflow-y-auto px-8 py-6">
            {query ? (
              /* GLOBAL SEARCH RESULTS ACROSS ALL SETTINGS */
              <div data-testid="settings-global-search-results">
                <div className="mb-4 flex items-center justify-between gap-4 border-b border-zinc-100 pb-4">
                  <div>
                    <h2 className="text-base font-semibold tracking-tight text-zinc-950">
                      Search results for &ldquo;{searchQuery.trim()}&rdquo;
                    </h2>
                    <p className="mt-0.5 text-xs text-zinc-500">
                      {searchMatches?.length || 0} matching setting
                      {searchMatches?.length === 1 ? "" : "s"} across{" "}
                      {groupedSearchMatches.length} section
                      {groupedSearchMatches.length === 1 ? "" : "s"}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 shrink-0 text-xs"
                    onClick={() => setSearchQuery("")}
                  >
                    Clear search
                  </Button>
                </div>

                {groupedSearchMatches.length === 0 ? (
                  <div className="flex flex-col items-center justify-center gap-2 py-16 text-center">
                    <Search className="h-5 w-5 text-zinc-300" />
                    <p className="text-xs font-medium text-zinc-700">
                      No settings match &ldquo;{searchQuery.trim()}&rdquo;
                    </p>
                    <p className="text-[11px] text-zinc-400">
                      Try searching for &ldquo;wikipedia&rdquo;,
                      &ldquo;font&rdquo;, &ldquo;hotkey&rdquo;,
                      &ldquo;archive&rdquo;, or &ldquo;grid&rdquo;.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-6">
                    {groupedSearchMatches.map((grp) => (
                      <div key={grp.section}>
                        <div className="mb-1 flex items-center justify-between">
                          <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                            {grp.meta.title}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setSection(grp.section);
                              setSearchQuery("");
                            }}
                            className="text-[11px] font-medium text-zinc-500 hover:text-zinc-900 hover:underline"
                          >
                            Open {grp.meta.navLabel} →
                          </button>
                        </div>
                        <div className="rounded-xl border border-zinc-200/80 bg-zinc-50/30 px-4">
                          {grp.items.map((item) => item.render())}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              /* ACTIVE SETTINGS SECTION */
              <div>
                {section === "hotkeys" ? (
                  <div className="mb-5 flex items-start justify-between gap-4 border-b border-zinc-100 pb-4">
                    <div>
                      <h2 className="text-base font-semibold tracking-tight text-zinc-950">
                        {SECTION_META.hotkeys.title}
                      </h2>
                      <p className="mt-0.5 text-xs text-zinc-500">
                        {SECTION_META.hotkeys.subtitle}
                      </p>
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-7 shrink-0 text-xs"
                      onClick={() => {
                        resetHotkeys();
                        toast.info("Restored default hotkeys");
                      }}
                    >
                      <RotateCcw className="h-3 w-3" />
                      Reset defaults
                    </Button>
                  </div>
                ) : section === "contextMenus" ? (
                  <div className="mb-5 flex items-start justify-between gap-4 border-b border-zinc-100 pb-4">
                    <div>
                      <h2 className="text-base font-semibold tracking-tight text-zinc-950">
                        {SECTION_META.contextMenus.title}
                      </h2>
                      <p className="mt-0.5 text-xs text-zinc-500">
                        {SECTION_META.contextMenus.subtitle}
                      </p>
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-7 shrink-0 text-xs"
                      onClick={() => {
                        updateAppSettings({ contextMenuOverrides: {} });
                        toast.info("Restored all right-click menu options");
                      }}
                    >
                      <RotateCcw className="h-3 w-3" />
                      Reset all
                    </Button>
                  </div>
                ) : section === "ai" ? (
                  <div className="mb-5 flex items-start justify-between gap-4 border-b border-zinc-100 pb-4">
                    <div>
                      <h2 className="text-base font-semibold tracking-tight text-zinc-950">
                        {SECTION_META.ai.title}
                      </h2>
                      <p className="mt-0.5 text-xs text-zinc-500">
                        {SECTION_META.ai.subtitle}
                      </p>
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-7 shrink-0 text-xs"
                      disabled={scanningCli}
                      onClick={handleScanCli}
                    >
                      <RefreshCw
                        className={cn(
                          "h-3 w-3",
                          scanningCli && "animate-spin"
                        )}
                      />
                      Re-scan
                    </Button>
                  </div>
                ) : (
                  <SectionHeader
                    title={SECTION_META[section].title}
                    subtitle={SECTION_META[section].subtitle}
                  />
                )}

                <div>{activeSectionEntries.map((entry) => entry.render())}</div>

                {/* Detected Local AI Providers Grid (AI CLI tab footer) */}
                {section === "ai" && (
                  <div className="mt-4">
                    <p className="mb-2 text-[11px] font-medium text-zinc-400">
                      Detected local providers ({installedCli.length} available)
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      {cliProviders.map((p) => (
                        <div
                          key={p.id}
                          className={cn(
                            "rounded-lg border px-3 py-2 text-xs",
                            p.available
                              ? "border-emerald-200/80 bg-emerald-50/40"
                              : "border-zinc-100 bg-zinc-50/60 opacity-60"
                          )}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <p className="truncate font-medium text-zinc-900">
                                {p.name}
                              </p>
                              <p className="truncate font-mono text-[10px] text-zinc-400">
                                {p.binary}
                                {p.models.length > 0
                                  ? ` · ${p.models.length} model${p.models.length === 1 ? "" : "s"}`
                                  : ""}
                              </p>
                            </div>
                            {p.available ? (
                              <Check className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                            ) : (
                              <span className="text-[10px] text-zinc-400">
                                not found
                              </span>
                            )}
                          </div>
                          {p.models.length > 0 && (
                            <div className="mt-1.5 flex max-h-28 flex-wrap gap-1 overflow-y-auto">
                              {p.models.map((m) => (
                                <button
                                  key={m}
                                  type="button"
                                  onClick={() => {
                                    setCustomModelEditing(false);
                                    updateCliSettings({
                                      ...(p.available ? { mode: p.id } : {}),
                                      modelOverride: m,
                                    });
                                  }}
                                  className={cn(
                                    "max-w-full truncate rounded border px-1.5 py-0.5 font-mono text-[9.5px] transition-colors",
                                    cliSettings.modelOverride === m
                                      ? "border-zinc-900 bg-zinc-900 text-white"
                                      : "border-zinc-200 bg-white text-zinc-600 hover:border-zinc-400"
                                  )}
                                >
                                  {m}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </section>
      </DialogContent>
    </Dialog>
  );
}
