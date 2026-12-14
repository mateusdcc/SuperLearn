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

type SettingsSectionId =
  | "general"
  | "search"
  | "editor"
  | "canvas"
  | "hotkeys"
  | "ai"
  | "data";

const SECTION_META: Record<
  SettingsSectionId,
  { navLabel: string; title: string; subtitle: string }
> = {
  general: {
    navLabel: "General",
    title: "General & Interface",
    subtitle: "Tune overall density, defaults, and visual calm.",
  },
  search: {
    navLabel: "Search",
    title: "Search & Wikipedia",
    subtitle:
      "Configure Wikipedia languages, search providers, sentence search, and result behavior.",
  },
  editor: {
    navLabel: "Editor",
    title: "Editor & Notes",
    subtitle:
      "Customize typography, toolbar visibility, and zero-lag autosave cadence.",
  },
  canvas: {
    navLabel: "Canvas & Graph",
    title: "Canvas & Graph Physics",
    subtitle:
      "Configure cursor tools, grid aesthetics, shortest-side routing, and force layout.",
  },
  hotkeys: {
    navLabel: "Hotkeys",
    title: "Hotkeys & Command Keybinds",
    subtitle:
      "Click any action to record a single key or modifier combo (e.g. ⌘⇧P, ⌥P, N). Press Esc to cancel.",
  },
  ai: {
    navLabel: "AI CLI",
    title: "AI CLI",
    subtitle:
      "Zero API keys — invokes local authenticated CLI tools automatically, or uses the built-in canvas organizer.",
  },
  data: {
    navLabel: "Data & Reset",
    title: "Data, Backups & Reset",
    subtitle: "Export or restore your entire vault JSON, or reset defaults.",
  },
};

const NAV_GROUPS: {
  heading: string;
  items: {
    id: SettingsSectionId;
    label: string;
    icon: React.ReactNode;
  }[];
}[] = [
  {
    heading: "Options",
    items: [
      {
        id: "general",
        label: "General",
        icon: <SlidersHorizontal className="h-3.5 w-3.5" />,
      },
      {
        id: "search",
        label: "Search",
        icon: <Globe className="h-3.5 w-3.5" />,
      },
      {
        id: "editor",
        label: "Editor",
        icon: <FileText className="h-3.5 w-3.5" />,
      },
      {
        id: "canvas",
        label: "Canvas & Graph",
        icon: <Orbit className="h-3.5 w-3.5" />,
      },
    ],
  },
  {
    heading: "Advanced",
    items: [
      {
        id: "hotkeys",
        label: "Hotkeys",
        icon: <Keyboard className="h-3.5 w-3.5" />,
      },
      {
        id: "ai",
        label: "AI CLI",
        icon: <Terminal className="h-3.5 w-3.5" />,
      },
      {
        id: "data",
        label: "Data & Reset",
        icon: <Database className="h-3.5 w-3.5" />,
      },
    ],
  },
];

const WIKIPEDIA_LANGUAGE_PRESETS: { code: string; label: string; native: string }[] = [
  { code: "en", label: "English", native: "English" },
  { code: "pt", label: "Portuguese", native: "Português" },
  { code: "es", label: "Spanish", native: "Español" },
  { code: "fr", label: "French", native: "Français" },
  { code: "de", label: "German", native: "Deutsch" },
  { code: "it", label: "Italian", native: "Italiano" },
  { code: "ja", label: "Japanese", native: "日本語" },
  { code: "zh", label: "Chinese", native: "中文" },
  { code: "ru", label: "Russian", native: "Русский" },
  { code: "ko", label: "Korean", native: "한국어" },
  { code: "nl", label: "Dutch", native: "Nederlands" },
  { code: "pl", label: "Polish", native: "Polski" },
  { code: "ar", label: "Arabic", native: "العربية" },
  { code: "simple", label: "Simple English", native: "Simple EN" },
];

const COLOR_OPTIONS: { color: CardColor; label: string; dot: string }[] = [
  { color: "white", label: "White", dot: "bg-white border-zinc-300" },
  { color: "sage", label: "Sage", dot: "bg-[#d1edd8] border-emerald-400" },
  { color: "lavender", label: "Lavender", dot: "bg-[#e3dcff] border-violet-400" },
  { color: "sky", label: "Sky", dot: "bg-[#d6e9ff] border-blue-400" },
  { color: "yellow", label: "Yellow", dot: "bg-[#fcf1b1] border-amber-400" },
  { color: "rose", label: "Rose", dot: "bg-[#ffdce0] border-rose-400" },
];

interface SettingSearchEntry {
  id: string;
  section: SettingsSectionId;
  title: string;
  description: string;
  keywords?: string;
  render: () => React.ReactNode;
}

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

  const [section, setSection] = useState<SettingsSectionId>("general");
  const [searchQuery, setSearchQuery] = useState("");
  const [customWikiLang, setCustomWikiLang] = useState("");
  const [recordingHotkey, setRecordingHotkey] =
    useState<CommandActionId | null>(null);
  const [scanningCli, setScanningCli] = useState(false);
  const [customModelEditing, setCustomModelEditing] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Allow external shortcuts (e.g. ResearchOmnibar gear button) to jump directly to a Settings section
  useEffect(() => {
    const onSelectSection = (e: Event) => {
      const target = (e as CustomEvent<SettingsSectionId>).detail;
      if (target && target in SECTION_META) {
        setSection(target);
        setSearchQuery("");
      }
    };
    window.addEventListener("superlearn:settings-section", onSelectSection);
    return () =>
      window.removeEventListener("superlearn:settings-section", onSelectSection);
  }, []);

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
    const entries: SettingSearchEntry[] = [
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
                <SelectItem value="wikipedia">Wikipedia</SelectItem>
                <SelectItem value="sentences">In Sentence</SelectItem>
                <SelectItem value="pdfs">PDFs in here</SelectItem>
                <SelectItem value="arxiv">arXiv</SelectItem>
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
                  ["arxiv", "arXiv"],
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

      // ===================== 6. AI CLI & ORGANIZE =====================
      {
        id: "ai-backend",
        section: "ai",
        title: "Active evaluation backend",
        description:
          "Choose Auto-Detect, a specific installed CLI, Custom command, or Built-in offline mode.",
        keywords: "ai cli provider backend claude gemini codex ollama agy offline",
        render: () => (
          <SettingRow
            key="ai-backend"
            title="Active evaluation backend"
            description="Choose Auto-Detect, a specific installed CLI, Custom command, or Built-in offline mode."
          >
            <Select
              value={cliSettings.mode}
              onValueChange={(v) => updateCliSettings({ mode: v })}
            >
              <SelectTrigger className="w-48">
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
          "Auto-detected models for the active AI provider. Pick one or enter a custom model.",
        keywords: "ai llm model claude sonnet opus gemini flash pro gpt codex llama",
        render: () => (
          <SettingRow
            key="ai-model"
            title="Model"
            description="Auto-detected models for the active AI provider. Pick one or enter a custom model."
          >
            {(() => {
              const activeResolved = resolveActiveCliProvider(
                cliProviders,
                cliSettings
              );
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

    return entries;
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
      "search",
      "editor",
      "canvas",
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
                            <div className="mt-1.5 flex flex-wrap gap-1">
                              {p.models.slice(0, 4).map((m) => (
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

function SectionHeader({
  title,
  subtitle,
}: {
  title: string;
  subtitle: string;
}) {
  return (
    <div className="mb-4 border-b border-zinc-100 pb-4">
      <h2 className="text-base font-semibold tracking-tight text-zinc-950">
        {title}
      </h2>
      <p className="mt-0.5 text-xs text-zinc-500">{subtitle}</p>
    </div>
  );
}

function ToolbarOptions({
  legend,
  options,
  selected,
  onChange,
}: {
  legend: string;
  options: readonly (readonly [string, string])[];
  selected: string[];
  onChange: (items: string[]) => void;
}) {
  return (
    <fieldset className="border-b border-zinc-100 py-3 last:border-b-0">
      <legend className="text-xs font-medium text-zinc-900">{legend}</legend>
      <div className="mt-2 grid grid-cols-2 gap-2">
        {options.map(([id, label]) => (
          <label
            key={id}
            className="flex items-center gap-2 text-xs text-zinc-700"
          >
            <input
              type="checkbox"
              className="accent-zinc-900"
              checked={selected.includes(id)}
              onChange={(event) =>
                onChange(
                  event.target.checked
                    ? [...selected, id]
                    : selected.filter((item) => item !== id)
                )
              }
            />
            {label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function SettingRow({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-6 border-b border-zinc-100 py-3.5 last:border-b-0">
      <div className="min-w-0 flex-1">
        <p className="text-xs font-medium text-zinc-900">{title}</p>
        <p className="mt-0.5 text-[11px] leading-relaxed text-zinc-500">
          {description}
        </p>
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}
