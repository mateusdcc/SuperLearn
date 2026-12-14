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
  Keyboard,
  Orbit,
  RefreshCw,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Terminal,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import {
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
} from "@/types/investigation";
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
  | "editor"
  | "canvas"
  | "hotkeys"
  | "ai"
  | "data";

const NAV_GROUPS: {
  heading: string;
  items: {
    id: SettingsSectionId;
    label: string;
    icon: React.ReactNode;
    keywords: string;
  }[];
}[] = [
  {
    heading: "Options",
    items: [
      {
        id: "general",
        label: "General",
        icon: <SlidersHorizontal className="h-3.5 w-3.5" />,
        keywords: "scale zoom hints toolbar shortcuts buttons color default browser note motion interface",
      },
      {
        id: "editor",
        label: "Editor",
        icon: <FileText className="h-3.5 w-3.5" />,
        keywords: "font serif mono size line height toolbar info autosave debounce typing",
      },
      {
        id: "canvas",
        label: "Canvas & Graph",
        icon: <Orbit className="h-3.5 w-3.5" />,
        keywords: "cursor pan select marquee grid dots lines scroll speed arrow shortest force repulsion spring stack",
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
        keywords: "shortcut keybind keyboard pan select note goal omnibar force",
      },
      {
        id: "ai",
        label: "AI CLI",
        icon: <Terminal className="h-3.5 w-3.5" />,
        keywords: "cli engine ollama codex claude gemini agy model offline prepend prompt organize archive mode",
      },
      {
        id: "data",
        label: "Data & Reset",
        icon: <Database className="h-3.5 w-3.5" />,
        keywords: "export import json backup history reset case defaults",
      },
    ],
  },
];

const COLOR_OPTIONS: { color: CardColor; label: string; dot: string }[] = [
  { color: "white", label: "White", dot: "bg-white border-zinc-300" },
  { color: "sage", label: "Sage", dot: "bg-[#d1edd8] border-emerald-400" },
  { color: "lavender", label: "Lavender", dot: "bg-[#e3dcff] border-violet-400" },
  { color: "sky", label: "Sky", dot: "bg-[#d6e9ff] border-blue-400" },
  { color: "yellow", label: "Yellow", dot: "bg-[#fcf1b1] border-amber-400" },
  { color: "rose", label: "Rose", dot: "bg-[#ffdce0] border-rose-400" },
];

const HOTKEY_META: {
  id: HotkeyActionId;
  label: string;
  description: string;
}[] = [
  {
    id: "toggleCursor",
    label: "Cursor",
    description: "Toggle between Pan (drag canvas) and Select (box-select) cursor modes.",
  },
  {
    id: "omnibar",
    label: "Append Wikipedia / Web page",
    description: "Opens the spatial browser search & URL bar.",
  },
  {
    id: "newNote",
    label: "New personal field note",
    description: "Creates a note card at the center of the viewport.",
  },
  {
    id: "newGoal",
    label: "New Goal / TODO node",
    description: "Spawns a checklist goal card with per-item handles.",
  },
  {
    id: "newFlashcard",
    label: "New 3D Flashcard stack",
    description: "Spawns a categorized layered flashcard deck on the canvas.",
  },
  {
    id: "groupCards",
    label: "Group into section",
    description: "Wraps selected cards into a Heptabase section frame.",
  },
  {
    id: "extractQuote",
    label: "Extract quote / excerpt",
    description: "Turns highlighted text or source excerpt into a linked note.",
  },
  {
    id: "forceLayout",
    label: "Sequential tree layout (L→R)",
    description: "Arranges your research graph into an ordered left-to-right reading tree.",
  },
  {
    id: "linkMode",
    label: "Link mode",
    description: "Starts linking the selected card to the next card you click.",
  },
  {
    id: "cycleColor",
    label: "Cycle pastel card color",
    description: "Rotates the selected card through Heptabase pastels.",
  },
  {
    id: "toggleCollapse",
    label: "Collapse / expand card",
    description: "Folds or unfolds the selected card.",
  },
  {
    id: "toggleSubgoals",
    label: "Toggle Subgoals HUD",
    description: "Shows or hides the floating folder subgoals panel.",
  },
  {
    id: "fitBoard",
    label: "Fit entire board",
    description: "Zooms out so every card and section fits on screen.",
  },
  {
    id: "zoomCard",
    label: "Zoom to selected card",
    description: "Centers and zooms onto the active card.",
  },
];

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
  const storeUpdateHotkey = useInvestigationStore((s) => s.updateHotkey);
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

  const updateHotkey = useCallback(
    (action: HotkeyActionId, key: string) => {
      const clean = key.trim().toLowerCase().slice(0, 1);
      if (!clean) return;
      setOptimisticAppSettings((prev) => ({
        ...prev,
        hotkeys: { ...prev.hotkeys, [action]: clean },
      }));
      requestAnimationFrame(() => {
        startTransition(() => {
          try {
            storeUpdateHotkey(action, clean);
            confirmedAppRef.current = useInvestigationStore.getState().appSettings;
          } catch {
            setOptimisticAppSettings(confirmedAppRef.current);
            toast.error("Failed to update shortcut — reverted");
          }
        });
      });
    },
    [storeUpdateHotkey]
  );

  const resetHotkeys = useCallback(() => {
    setOptimisticAppSettings((prev) => ({
      ...prev,
      hotkeys: { ...DEFAULT_HOTKEYS },
    }));
    requestAnimationFrame(() => {
      startTransition(() => {
        try {
          storeResetHotkeys();
          confirmedAppRef.current = useInvestigationStore.getState().appSettings;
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
  const [recordingHotkey, setRecordingHotkey] = useState<HotkeyActionId | null>(
    null
  );
  const [scanningCli, setScanningCli] = useState(false);
  const [customModelEditing, setCustomModelEditing] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Auto-detect models when entering AI CLI section if not yet populated
  useEffect(() => {
    if (section !== "ai") return;
    if (cliProviders.length > 0 && cliProviders.some((p) => p.models.length > 0)) {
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
  }, [section, cliProviders, setCliProviders]);

  // Capture key press when rebinding a hotkey in Obsidian style
  useEffect(() => {
    if (!recordingHotkey) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") {
        setRecordingHotkey(null);
        return;
      }
      if (e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey) {
        updateHotkey(recordingHotkey, e.key);
        toast.success(`Bound shortcut to "${e.key.toUpperCase()}"`);
        setRecordingHotkey(null);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [recordingHotkey, updateHotkey]);

  const query = searchQuery.trim().toLowerCase();

  // When searching across settings, auto-jump to first matching section
  const filteredNavGroups = useMemo(() => {
    if (!query) return NAV_GROUPS;
    return NAV_GROUPS.map((g) => ({
      ...g,
      items: g.items.filter(
        (it) =>
          it.label.toLowerCase().includes(query) ||
          it.keywords.toLowerCase().includes(query)
      ),
    })).filter((g) => g.items.length > 0);
  }, [query]);

  useEffect(() => {
    if (!query) return;
    const allMatching = filteredNavGroups.flatMap((g) => g.items);
    if (allMatching.length > 0 && !allMatching.some((i) => i.id === section)) {
      setSection(allMatching[0].id);
    }
  }, [query, filteredNavGroups, section]);

  const handleScanCli = async () => {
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
  };

  const handleExportWorkspace = () => {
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
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const ok = importWorkspaceJson(text);
    if (ok) toast.success("Imported workspace backup");
    else toast.error("Invalid backup JSON file");
    e.target.value = "";
  };

  const installedCli = cliProviders.filter((p) => p.available);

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
                placeholder="Search settings..."
                aria-label="Search settings"
                className="h-8 w-full rounded-md border border-zinc-200 bg-white pl-8 pr-2.5 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-400 focus:outline-none"
              />
            </div>
          </div>

          <nav className="flex-1 space-y-5 overflow-y-auto px-2.5 py-3">
            {filteredNavGroups.map((group) => (
              <div key={group.heading}>
                <p className="mb-1.5 px-2 text-[10.5px] font-semibold uppercase tracking-wider text-zinc-400">
                  {group.heading}
                </p>
                <div className="space-y-0.5">
                  {group.items.map((item) => {
                    const active = section === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setSection(item.id)}
                        className={cn(
                          "flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs font-medium transition-colors",
                          active
                            ? "bg-zinc-900 text-white shadow-2xs"
                            : "text-zinc-600 hover:bg-zinc-200/60 hover:text-zinc-950"
                        )}
                      >
                        <span
                          className={cn(
                            active ? "text-white" : "text-zinc-400"
                          )}
                        >
                          {item.icon}
                        </span>
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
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
            {/* 1. GENERAL */}
            {section === "general" && (
              <div>
                <SectionHeader
                  title="General & Interface"
                  subtitle="Tune overall density, defaults, and visual calm."
                />

                <SettingRow
                  title="Interface zoom scale"
                  description={`Adjust global UI font scaling (${appSettings.uiScale}%).`}
                >
                  <div className="flex items-center gap-3">
                    <Slider
                      min={90}
                      max={115}
                      step={5}
                      value={[appSettings.uiScale]}
                      onValueChange={([v]) =>
                        updateAppSettings({ uiScale: v })
                      }
                    />
                    <span className="w-10 text-right font-mono text-xs text-zinc-500">
                      {appSettings.uiScale}%
                    </span>
                  </div>
                </SettingRow>

                <SettingRow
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

                <SettingRow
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

                <SettingRow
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

                <ToolbarOptions
                  legend="Keyboard shortcut items"
                  options={CANVAS_HINTS}
                  selected={appSettings.canvasHints}
                  onChange={(canvasHints) => updateAppSettings({ canvasHints })}
                />

                <ToolbarOptions
                  legend="Canvas action buttons"
                  options={CANVAS_BUTTONS}
                  selected={appSettings.canvasButtons}
                  onChange={(canvasButtons) => updateAppSettings({ canvasButtons })}
                />

                <SettingRow
                  title="Reduce interface motion"
                  description="Minimize UI transitions for maximum responsiveness."
                >
                  <SwitchToggle
                    checked={appSettings.reduceMotion}
                    onCheckedChange={(v) =>
                      updateAppSettings({ reduceMotion: v })
                    }
                  />
                </SettingRow>
              </div>
            )}

            {/* 2. EDITOR & NOTES */}
            {section === "editor" && (
              <div>
                <SectionHeader
                  title="Editor & Notes"
                  subtitle="Customize typography, toolbar visibility, and zero-lag autosave cadence."
                />

                <SettingRow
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

                <SettingRow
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

                <SettingRow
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

                <SettingRow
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

                <SettingRow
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

                <SettingRow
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
              </div>
            )}

            {/* 3. CANVAS & GRAPH */}
            {section === "canvas" && (
              <div>
                <SectionHeader
                  title="Canvas & Graph Physics"
                  subtitle="Configure cursor tools, grid aesthetics, shortest-side routing, and force layout."
                />

                <SettingRow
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
                      <SelectItem value="select">
                        Select / Marquee
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </SettingRow>

                <SettingRow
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

                <SettingRow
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

                <SettingRow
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

                <SettingRow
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

                <SettingRow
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

                <SettingRow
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

                <SettingRow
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
              </div>
            )}

            {/* 4. HOTKEYS */}
            {section === "hotkeys" && (
              <div>
                <div className="mb-5 flex items-start justify-between gap-4 border-b border-zinc-100 pb-4">
                  <div>
                    <h2 className="text-base font-semibold tracking-tight text-zinc-950">
                      Hotkeys
                    </h2>
                    <p className="mt-0.5 text-xs text-zinc-500">
                      Click any keycap to rebind a single-key canvas shortcut.
                      Press Esc to cancel.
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

                <div className="divide-y divide-zinc-100">
                  {HOTKEY_META.map((hk) => {
                    const currentKey = appSettings.hotkeys[hk.id];
                    const isRecording = recordingHotkey === hk.id;
                    const isCustom = currentKey !== DEFAULT_HOTKEYS[hk.id];
                    return (
                      <div
                        key={hk.id}
                        className="flex items-center justify-between gap-4 py-3"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-medium text-zinc-900">
                            {hk.label}
                          </p>
                          <p className="mt-0.5 text-[11px] text-zinc-500">
                            {hk.description}
                          </p>
                        </div>

                        <div className="flex shrink-0 items-center gap-1.5">
                          {isCustom && (
                            <button
                              type="button"
                              title="Reset to default"
                              onClick={() =>
                                updateHotkey(hk.id, DEFAULT_HOTKEYS[hk.id])
                              }
                              className="rounded p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
                            >
                              <RotateCcw className="h-3 w-3" />
                            </button>
                          )}
                          <button
                            type="button"
                            aria-label={`Rebind ${hk.label}`}
                            onClick={() =>
                              setRecordingHotkey(isRecording ? null : hk.id)
                            }
                            className={cn(
                              "min-w-[44px] rounded-md border px-2.5 py-1 text-center font-mono text-xs font-medium transition-colors",
                              isRecording
                                ? "border-zinc-900 bg-zinc-900 text-white"
                                : "border-zinc-200 bg-zinc-50 text-zinc-800 hover:border-zinc-400 hover:bg-zinc-100"
                            )}
                          >
                            {isRecording
                              ? "Press key..."
                              : currentKey.toUpperCase()}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* 6. AI CLI */}
            {section === "ai" && (
              <div>
                <div className="mb-5 flex items-start justify-between gap-4 border-b border-zinc-100 pb-4">
                  <div>
                    <h2 className="text-base font-semibold tracking-tight text-zinc-950">
                      AI CLI
                    </h2>
                    <p className="mt-0.5 text-xs text-zinc-500">
                      Zero API keys — invokes local authenticated CLI tools
                      automatically, or uses the built-in canvas organizer.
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
                      className={cn("h-3 w-3", scanningCli && "animate-spin")}
                    />
                    Re-scan
                  </Button>
                </div>

                <SettingRow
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

                <SettingRow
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
                            <SelectItem value="__custom__">
                              Custom model…
                            </SelectItem>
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

                {cliSettings.mode === "custom" && (
                  <SettingRow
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
                )}

                {/* AI Canvas Organize Defaults & Prepend Prompt */}
                <div className="mt-5 border-t border-zinc-100 pt-4">
                  <p className="mb-1 text-xs font-semibold text-zinc-900">
                    AI Canvas Organize Preferences
                  </p>
                  <p className="mb-3 text-[11px] text-zinc-500">
                    Configure default mode, archiving permission, and a persistent prompt prepended to every AI Organize run.
                  </p>

                  <SettingRow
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

                  <SettingRow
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

                  <div className="py-3.5">
                    <label
                      htmlFor="ai-organize-prepend-textarea"
                      className="block text-xs font-medium text-zinc-900"
                    >
                      Prepend prompt for AI Organize Canvas
                    </label>
                    <p className="mt-0.5 mb-2 text-[11px] leading-relaxed text-zinc-500">
                      Automatically prepended to your instructions whenever AI organizes a canvas (e.g. domain conventions, archiving preferences, or naming rules).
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
                </div>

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
              </div>
            )}

            {/* 7. DATA & RESET */}
            {section === "data" && (
              <div>
                <SectionHeader
                  title="Data, Backups & Reset"
                  subtitle="Export or restore your entire vault JSON, or reset defaults."
                />

                <SettingRow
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

                <SettingRow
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

                <SettingRow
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

                <SettingRow
                  title="Reset all settings to defaults"
                  description="Restores typography, canvas grid, physics, language (English), and all hotkeys."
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

                <SettingRow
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
    <fieldset className="border-t border-border py-3">
      <legend className="text-xs font-medium text-zinc-900">{legend}</legend>
      <div className="grid grid-cols-2 gap-2">
        {options.map(([id, label]) => (
          <label key={id} className="flex items-center gap-2 text-xs text-zinc-700">
            <input
              type="checkbox"
              className="accent-zinc-900"
              checked={selected.includes(id)}
              onChange={(event) => onChange(event.target.checked
                ? [...selected, id]
                : selected.filter((item) => item !== id))}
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
