import React from "react";
import {
  Database,
  FileText,
  Globe,
  Keyboard,
  LayoutGrid,
  ListChecks,
  MessageCircle,
  Orbit,
  SlidersHorizontal,
  Sparkles,
  Terminal,
} from "lucide-react";
import type {
  AppSettings,
  CardColor,
  CliProviderInfo,
  CliSettings,
} from "@/types/investigation";
import type { CommandActionId } from "@/lib/commandActions";

export type SettingsSectionId =
  | "general"
  | "discord"
  | "search"
  | "editor"
  | "canvas"
  | "contextMenus"
  | "hotkeys"
  | "ai"
  | "data";

export const SECTION_META: Record<
  SettingsSectionId,
  { navLabel: string; title: string; subtitle: string }
> = {
  general: {
    navLabel: "General",
    title: "General & Interface",
    subtitle: "Tune overall density, defaults, and visual calm.",
  },
  discord: {
    navLabel: "Discord",
    title: "Discord Rich Presence",
    subtitle: "Manage the activity SuperLearn shares through the Discord desktop client.",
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
  contextMenus: {
    navLabel: "Context Menus",
    title: "Right-Click Context Menus",
    subtitle:
      "Trim or customize right-click options per context. Child node types inherit from All Nodes (Base) and can override individual items.",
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
      "Shared AI provider for Chat Nodes and AI Organize — uses local authenticated CLI tools, a custom CLI, or an OpenAI-compatible endpoint.",
  },
  data: {
    navLabel: "Data & Reset",
    title: "Data, Backups & Reset",
    subtitle: "Export or restore your entire vault JSON, or reset defaults.",
  },
};

export const NAV_GROUPS: {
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
        id: "discord",
        label: "Discord",
        icon: <MessageCircle className="h-3.5 w-3.5" />,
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
      {
        id: "contextMenus",
        label: "Context Menus",
        icon: <ListChecks className="h-3.5 w-3.5" />,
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

export const WIKIPEDIA_LANGUAGE_PRESETS: { code: string; label: string; native: string }[] = [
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

export const COLOR_OPTIONS: { color: CardColor; label: string; dot: string }[] = [
  { color: "white", label: "White", dot: "bg-white border-zinc-300" },
  { color: "sage", label: "Sage", dot: "bg-[#d1edd8] border-emerald-400" },
  { color: "lavender", label: "Lavender", dot: "bg-[#e3dcff] border-violet-400" },
  { color: "sky", label: "Sky", dot: "bg-[#d6e9ff] border-blue-400" },
  { color: "yellow", label: "Yellow", dot: "bg-[#fcf1b1] border-amber-400" },
  { color: "rose", label: "Rose", dot: "bg-[#ffdce0] border-rose-400" },
];

export interface SettingSearchEntry {
  id: string;
  section: SettingsSectionId;
  title: string;
  description: string;
  keywords?: string;
  render: () => React.ReactNode;
}


export interface SettingsBuilderContext {
  appSettings: AppSettings;
  activeWikiLangs: string[];
  enabledProviders: AppSettings["searchEnabledProviders"];
  sentenceSources: AppSettings["sentenceSearchSources"];
  customWikiLang: string;
  setCustomWikiLang: React.Dispatch<React.SetStateAction<string>>;
  toggleWikiLang: (code: string) => void;
  addCustomWikiLang: () => void;
  updateAppSettings: (patch: Partial<AppSettings>) => void;
  recordingHotkey: CommandActionId | null;
  setRecordingHotkey: React.Dispatch<React.SetStateAction<CommandActionId | null>>;
  updateCommandHotkey: (action: CommandActionId, combo: string) => void;
  cliSettings: CliSettings;
  updateCliSettings: (patch: Partial<CliSettings>) => void;
  installedCli: CliProviderInfo[];
  cliProviders: CliProviderInfo[];
  scanningCli: boolean;
  handleRescanCli: () => Promise<void>;
  customModelEditing: boolean;
  setCustomModelEditing: React.Dispatch<React.SetStateAction<boolean>>;
  fileInputRef: React.RefObject<HTMLInputElement>;
  handleExportWorkspace: () => void;
  handleImportFile: (e: React.ChangeEvent<HTMLInputElement>) => Promise<void>;
  clearHistory: () => void;
  resetAppSettings: () => void;
  resetActiveCase: () => void;
}
