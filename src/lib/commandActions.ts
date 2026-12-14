import { toast } from "sonner";
import { navigateWorkspace, queueWorkspaceNavigation } from "@/lib/workspaceNavigation";
import type { AppSettings, HotkeyActionId } from "@/types/investigation";
import { useInvestigationStore } from "@/store/useInvestigationStore";

export type CommandActionGroup = "search" | "create" | "canvas" | "navigate" | "app";

export type CommandActionId =
  | HotkeyActionId
  | "quickSwitcher"
  | "commandPalette"
  | "searchPdfs"
  | "searchSentences"
  | "newPdf"
  | "uploadPdf"
  | "addImage"
  | "newFolder"
  | "openFolderMetadata"
  | "aiOrganize"
  | "collapseArchive"
  | "undo"
  | "redo"
  | "viewCanvas"
  | "viewFlashcards"
  | "toggleSidebar"
  | "toggleInspector"
  | "openSettings"
  | "openVaultManager"
  | "openCaseHub"
  | "openCliSettings"
  | "resetActiveCase";

export interface CommandActionDef {
  id: CommandActionId;
  label: string;
  description: string;
  group: CommandActionGroup;
  /** Default shortcut combo: single key ("n", "/") or modifier combo ("mod+o", "mod+shift+p", "alt+p"), or "" for unbound */
  defaultShortcut: string;
  /** If this action backs one of the legacy HotkeyActionId slots in appSettings.hotkeys */
  legacyHotkeyId?: HotkeyActionId;
  /** If true, appears in Command Palette (⌘K). Defaults to true. */
  showInPalette?: boolean;
  /** Keywords for Command Palette & Settings search */
  keywords?: string;
}

export const COMMAND_ACTIONS: CommandActionDef[] = [
  // ---- Search & Jump ----
  {
    id: "quickSwitcher",
    label: "Universal Quick Switcher (Jump Anywhere)",
    description: "Search and jump across all canvases, notes, PDFs, sources, and archives",
    group: "search",
    defaultShortcut: "mod+o",
    keywords: "universal search jump switch canvas quick switcher go to open",
  },
  {
    id: "commandPalette",
    label: "Open Command Palette",
    description: "Run any SuperLearn command or switch vault folders",
    group: "search",
    defaultShortcut: "mod+k",
    showInPalette: false,
    keywords: "command palette actions menu",
  },
  {
    id: "omnibar",
    label: "Append Wikipedia / arXiv / Web Page to Canvas",
    description: "Open the research search omnibar to append sources onto the canvas",
    group: "search",
    defaultShortcut: "/",
    legacyHotkeyId: "omnibar",
    keywords: "wikipedia arxiv web search append source omnibar",
  },
  {
    id: "searchPdfs",
    label: "Search PDFs in Here (Book / Document Search)",
    description: "Search across pages of PDFs on the current canvas with per-PDF filters",
    group: "search",
    defaultShortcut: "",
    keywords: "pdf search book find text pages quotes research",
  },
  {
    id: "searchSentences",
    label: "In Sentence Search (Real Usage → Stacked Web Note)",
    description: "Search real-world sentence usages across Wikipedia, HN, and Reddit",
    group: "search",
    defaultShortcut: "",
    keywords: "sentence context usage stack quote",
  },

  // ---- Create Nodes ----
  {
    id: "newNote",
    label: "New Note Card",
    description: "Create a rich markdown note card at the viewport center",
    group: "create",
    defaultShortcut: "n",
    legacyHotkeyId: "newNote",
    keywords: "note markdown card write",
  },
  {
    id: "newPdf",
    label: "New PDF Node (Upload or Drop PDF)",
    description: "Spawn a PDF reader card on the canvas ready for upload or drag-and-drop",
    group: "create",
    defaultShortcut: "",
    keywords: "pdf document book reader paper upload highlight",
  },
  {
    id: "uploadPdf",
    label: "Upload PDF File to Canvas…",
    description: "Open the file picker to add a .pdf document straight to the canvas",
    group: "create",
    defaultShortcut: "",
    keywords: "pdf import upload file book paper",
  },
  {
    id: "addImage",
    label: "Add Image to Canvas",
    description: "Open the file picker to place an image card on the canvas",
    group: "create",
    defaultShortcut: "",
    keywords: "image picture figure photo diagram",
  },
  {
    id: "newGoal",
    label: "New Goal / TODO Checklist Node",
    description: "Spawn a checklist goal card at the viewport center",
    group: "create",
    defaultShortcut: "t",
    legacyHotkeyId: "newGoal",
    keywords: "goal todo checklist task",
  },
  {
    id: "newFlashcard",
    label: "New 3D Flashcard Stack Node",
    description: "Spawn a flippable 3D flashcard deck at the viewport center",
    group: "create",
    defaultShortcut: "d",
    legacyHotkeyId: "newFlashcard",
    keywords: "flashcard deck study spaced repetition",
  },
  {
    id: "newFolder",
    label: "New Vault Folder (Blank Canvas)",
    description: "Create a new empty canvas folder inside the current vault",
    group: "create",
    defaultShortcut: "",
    keywords: "folder canvas case new board",
  },

  // ---- Canvas & Layout ----
  {
    id: "aiOrganize",
    label: "Organize Canvas with AI (Archive-First & Layout)",
    description: "Open the AI Canvas Organizer to archive topic clusters and arrange the board",
    group: "canvas",
    defaultShortcut: "",
    keywords: "ai organize cluster archive layout smart",
  },
  {
    id: "forceLayout",
    label: "Arrange Sequential Reading Tree (L→R)",
    description: "Auto-arrange cards into a left-to-right reading tree",
    group: "canvas",
    defaultShortcut: "a",
    legacyHotkeyId: "forceLayout",
    keywords: "arrange tree layout auto organize",
  },
  {
    id: "groupCards",
    label: "Group Selected Cards into Section",
    description: "Wrap selected cards inside a visual section group",
    group: "canvas",
    defaultShortcut: "g",
    legacyHotkeyId: "groupCards",
    keywords: "group section frame cluster",
  },
  {
    id: "collapseArchive",
    label: "Collapse Selection into Archive Summary Folder",
    description: "Fold selected cards into a summarized Archive folder with output ports",
    group: "canvas",
    defaultShortcut: "shift+g",
    keywords: "archive collapse folder summarize",
  },
  {
    id: "extractQuote",
    label: "Extract Quote from Selected Source",
    description: "Spawn a cited note from the selected web source card",
    group: "canvas",
    defaultShortcut: "e",
    legacyHotkeyId: "extractQuote",
    showInPalette: false,
    keywords: "quote cite extract source",
  },
  {
    id: "cycleColor",
    label: "Cycle Selected Card Color",
    description: "Cycle color theme on the selected card(s)",
    group: "canvas",
    defaultShortcut: "c",
    legacyHotkeyId: "cycleColor",
    showInPalette: false,
    keywords: "color tint theme card",
  },
  {
    id: "toggleCollapse",
    label: "Collapse / Expand Selected Card",
    description: "Fold or unfold the selected card on the canvas",
    group: "canvas",
    defaultShortcut: "m",
    legacyHotkeyId: "toggleCollapse",
    showInPalette: false,
    keywords: "collapse minimize expand fold",
  },
  {
    id: "linkMode",
    label: "Link Selected Card to Another",
    description: "Enter link mode to connect the selected card with an arrow",
    group: "canvas",
    defaultShortcut: "l",
    legacyHotkeyId: "linkMode",
    showInPalette: false,
    keywords: "link edge arrow connect",
  },
  {
    id: "fitBoard",
    label: "Fit All Cards in View",
    description: "Zoom and pan the canvas so all visible cards fit in frame",
    group: "canvas",
    defaultShortcut: "f",
    legacyHotkeyId: "fitBoard",
    keywords: "fit board zoom view center",
  },
  {
    id: "zoomCard",
    label: "Zoom to Selected Card",
    description: "Center and zoom the viewport onto the selected card",
    group: "canvas",
    defaultShortcut: "z",
    legacyHotkeyId: "zoomCard",
    showInPalette: false,
    keywords: "zoom focus center card",
  },
  {
    id: "toggleCursor",
    label: "Toggle Pan / Select Cursor",
    description: "Switch between Pan hand cursor and Select box cursor",
    group: "canvas",
    defaultShortcut: "v",
    legacyHotkeyId: "toggleCursor",
    keywords: "cursor pan select tool",
  },
  {
    id: "undo",
    label: "Undo Last Canvas Action",
    description: "Revert the most recent canvas change",
    group: "canvas",
    defaultShortcut: "mod+z",
    keywords: "undo revert history",
  },
  {
    id: "redo",
    label: "Redo Canvas Action",
    description: "Re-apply the last undone canvas change",
    group: "canvas",
    defaultShortcut: "mod+shift+z",
    keywords: "redo history",
  },

  // ---- Navigation & Panels ----
  {
    id: "viewCanvas",
    label: "Spatial Folder Canvas",
    description: "Switch main workspace view to the Spatial Canvas",
    group: "navigate",
    defaultShortcut: "mod+1",
    keywords: "canvas spatial board view",
  },
  {
    id: "viewFlashcards",
    label: "Flashcards Library & Study Mode",
    description: "Switch main workspace view to the Flashcards Library",
    group: "navigate",
    defaultShortcut: "mod+2",
    keywords: "flashcards study review library",
  },
  {
    id: "toggleSubgoals",
    label: "Toggle Folder Subgoals Overlay",
    description: "Show or hide the floating folder subgoals checklist HUD",
    group: "navigate",
    defaultShortcut: "s",
    legacyHotkeyId: "toggleSubgoals",
    keywords: "subgoals checklist overlay hud",
  },
  {
    id: "toggleSidebar",
    label: "Toggle Vault File Explorer",
    description: "Show or hide the left Vault navigator sidebar",
    group: "navigate",
    defaultShortcut: "mod+\\",
    keywords: "sidebar navigator explorer left panel",
  },
  {
    id: "toggleInspector",
    label: "Toggle Right Inspector Panel",
    description: "Show or hide the right reader/editor inspector panel",
    group: "navigate",
    defaultShortcut: "",
    keywords: "inspector right panel editor reader",
  },
  {
    id: "openFolderMetadata",
    label: "Open Folder Metadata & Subgoals",
    description: "Inspect properties, tags, and subgoals for the current folder or archive",
    group: "navigate",
    defaultShortcut: "",
    keywords: "folder metadata properties tags subgoals",
  },

  // ---- App & Vault ----
  {
    id: "openSettings",
    label: "Open Settings (Appearance, Search, Hotkeys, AI, Data)",
    description: "Open the Settings modal",
    group: "app",
    defaultShortcut: "mod+,",
    keywords: "settings preferences hotkeys search wikipedia",
  },
  {
    id: "openVaultManager",
    label: "Manage Local Vaults (Create / Switch / Open Folder)",
    description: "Open the local Vault Manager to create or switch vaults",
    group: "app",
    defaultShortcut: "",
    keywords: "vault local folder switch create obsidian",
  },
  {
    id: "openCaseHub",
    label: "Switch / Manage Vault Folders",
    description: "Open the Vault Folders Hub",
    group: "app",
    defaultShortcut: "",
    keywords: "folders cases canvases hub switch",
  },
  {
    id: "openCliSettings",
    label: "Configure Local AI CLI (Claude, Gemini, Codex, Ollama)",
    description: "Open AI CLI Provider Settings",
    group: "app",
    defaultShortcut: "",
    keywords: "cli ai claude gemini codex ollama",
  },
  {
    id: "resetActiveCase",
    label: "Reset Active Folder Workspace",
    description: "Reset the active folder canvas back to its starter layout",
    group: "app",
    defaultShortcut: "",
    keywords: "reset folder workspace clear",
  },
];

export const COMMAND_ACTION_MAP: Record<CommandActionId, CommandActionDef> =
  COMMAND_ACTIONS.reduce((acc, item) => {
    acc[item.id] = item;
    return acc;
  }, {} as Record<CommandActionId, CommandActionDef>);

const MODIFIER_KEYS = new Set([
  "Control",
  "Meta",
  "Shift",
  "Alt",
  "OS",
  "CapsLock",
  "Tab",
]);

/**
 * Normalize a keybind string like "Cmd+Shift+P", "mod+o", "N" into canonical
 * lowercase token form: `[mod+][alt+][shift+]<key>` (e.g. "mod+shift+p", "n", "/").
 */
export function normalizeHotkeyCombo(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  const parts = trimmed
    .toLowerCase()
    .split("+")
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return "";
  // Handle single "+" key edge case
  if (trimmed === "+") return "+";

  let mod = false;
  let alt = false;
  let shift = false;
  let key = "";

  for (const part of parts) {
    if (part === "mod" || part === "cmd" || part === "meta" || part === "ctrl" || part === "control" || part === "⌘") {
      mod = true;
    } else if (part === "alt" || part === "option" || part === "opt" || part === "⌥") {
      alt = true;
    } else if (part === "shift" || part === "⇧") {
      shift = true;
    } else {
      key = part === "comma" ? "," : part === "space" ? " " : part;
    }
  }
  if (!key) return "";
  const tokens: string[] = [];
  if (mod) tokens.push("mod");
  if (alt) tokens.push("alt");
  if (shift) tokens.push("shift");
  tokens.push(key);
  return tokens.join("+");
}

/**
 * Convert a DOM KeyboardEvent into our canonical shortcut combo string.
 * Returns null if the user only pressed a modifier key (Shift/Meta/Ctrl/Alt).
 */
export function keyboardEventToCombo(e: KeyboardEvent): string | null {
  if (MODIFIER_KEYS.has(e.key)) return null;
  const mod = e.metaKey || e.ctrlKey;
  const alt = e.altKey;
  const shift = e.shiftKey;

  // On macOS, Alt+Letter produces special characters (e.g. Alt+P -> "π"); fall back to e.code
  let key = e.key.toLowerCase();
  if (alt && e.code) {
    if (e.code.startsWith("Key") && e.code.length === 4) {
      key = e.code.slice(3).toLowerCase();
    } else if (e.code.startsWith("Digit") && e.code.length === 6) {
      key = e.code.slice(5);
    }
  }
  if (key === " ") key = "space";
  if (key === "escape") return null;

  const tokens: string[] = [];
  if (mod) tokens.push("mod");
  if (alt) tokens.push("alt");
  // Only include shift if combined with another modifier OR for a letter (so "?" or "/" stays clean)
  if (shift && (mod || alt || /^[a-z]$/.test(key))) {
    tokens.push("shift");
  }
  tokens.push(key);
  return normalizeHotkeyCombo(tokens.join("+"));
}

/** Format canonical combo into crisp macOS-style shortcut badge (e.g. "⌘O", "⌘⇧P", "N", "/"). */
export function formatHotkeyDisplay(combo: string): string {
  const norm = normalizeHotkeyCombo(combo);
  if (!norm) return "";
  const parts = norm.split("+");
  const key = parts[parts.length - 1];
  const hasMod = parts.includes("mod");
  const hasAlt = parts.includes("alt");
  const hasShift = parts.includes("shift");

  const keyLabel =
    key === "space"
      ? "Space"
      : key === "arrowup"
      ? "↑"
      : key === "arrowdown"
      ? "↓"
      : key === "arrowleft"
      ? "←"
      : key === "arrowright"
      ? "→"
      : key === "enter"
      ? "↵"
      : key === "backspace"
      ? "⌫"
      : key.length === 1
      ? key.toUpperCase()
      : key.charAt(0).toUpperCase() + key.slice(1);

  return `${hasMod ? "⌘" : ""}${hasAlt ? "⌥" : ""}${hasShift ? "⇧" : ""}${keyLabel}`;
}

export function isTypingEventTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  return (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    el.isContentEditable ||
    !!el.closest(".ProseMirror")
  );
}

/**
 * Check whether a KeyboardEvent matches a canonical hotkey combo.
 * Modifier shortcuts (with `mod` or `alt`) work globally (except when blocked);
 * single-key or Shift+letter shortcuts only match when NOT typing in an input.
 */
export function matchesHotkeyEvent(
  e: KeyboardEvent,
  combo: string,
  opts?: { isTyping?: boolean }
): boolean {
  const norm = normalizeHotkeyCombo(combo);
  if (!norm) return false;
  const parts = norm.split("+");
  const targetKey = parts[parts.length - 1];
  const wantMod = parts.includes("mod");
  const wantAlt = parts.includes("alt");
  const wantShift = parts.includes("shift");

  const isTyping = opts?.isTyping ?? isTypingEventTarget(e.target);
  if (!wantMod && !wantAlt && isTyping) {
    return false;
  }

  const hasMod = e.metaKey || e.ctrlKey;
  if (hasMod !== wantMod) return false;
  if (e.altKey !== wantAlt) return false;

  // Resolve physical key when Alt produces accented characters on macOS
  let eventKey = e.key.toLowerCase();
  if (e.altKey && e.code) {
    if (e.code.startsWith("Key") && e.code.length === 4) {
      eventKey = e.code.slice(3).toLowerCase();
    } else if (e.code.startsWith("Digit") && e.code.length === 6) {
      eventKey = e.code.slice(5);
    }
  }
  if (eventKey === " ") eventKey = "space";

  if (wantShift) {
    if (!e.shiftKey) return false;
  } else {
    // Allow Shift only when the key itself requires Shift (e.g. "?", ":")
    if (e.shiftKey && /^[a-z0-9]$/.test(targetKey)) return false;
  }

  return eventKey === targetKey;
}

/** Resolve the active shortcut combo for any action from AppSettings. */
export function getActionHotkey(
  actionId: CommandActionId,
  appSettings: AppSettings
): string {
  const def = COMMAND_ACTION_MAP[actionId];
  if (!def) return "";
  // Explicit override in commandHotkeys takes precedence (empty string means explicitly cleared)
  if (
    appSettings.commandHotkeys &&
    Object.prototype.hasOwnProperty.call(appSettings.commandHotkeys, actionId)
  ) {
    return normalizeHotkeyCombo(appSettings.commandHotkeys[actionId] || "");
  }
  if (def.legacyHotkeyId && appSettings.hotkeys?.[def.legacyHotkeyId] !== undefined) {
    return normalizeHotkeyCombo(appSettings.hotkeys[def.legacyHotkeyId] || "");
  }
  return normalizeHotkeyCombo(def.defaultShortcut);
}

/** Execute any Command Palette / global hotkey action cleanly. */
export function runCommandAction(actionId: CommandActionId): boolean {
  const store = useInvestigationStore.getState();

  switch (actionId) {
    case "quickSwitcher":
      store.setCommandOpen(false);
      store.setQuickSwitcherOpen(!store.quickSwitcherOpen);
      return true;
    case "commandPalette":
      store.setQuickSwitcherOpen(false);
      store.setCommandOpen(!store.commandOpen);
      return true;
    case "omnibar":
      navigateWorkspace({ mode: "canvas" }, () => {
        useInvestigationStore
          .getState()
          .setOmnibarOpen(true, "", null, "wikipedia", null);
      });
      return true;
    case "searchPdfs":
      navigateWorkspace({ mode: "canvas" }, () => {
        useInvestigationStore
          .getState()
          .setOmnibarOpen(true, "", null, "pdfs", null);
      });
      return true;
    case "searchSentences":
      navigateWorkspace({ mode: "canvas" }, () => {
        useInvestigationStore
          .getState()
          .setOmnibarOpen(true, "", null, "sentences", null);
      });
      return true;
    case "newNote": {
      navigateWorkspace({ mode: "canvas" }, () => {
        window.dispatchEvent(new CustomEvent("superlearn:new-note"));
      });
      return true;
    }
    case "newPdf": {
      navigateWorkspace({ mode: "canvas" }, () => {
        window.dispatchEvent(new CustomEvent("superlearn:new-pdf"));
      });
      return true;
    }
    case "uploadPdf": {
      navigateWorkspace({ mode: "canvas" }, () => {
        window.dispatchEvent(new CustomEvent("superlearn:add-pdf"));
      });
      return true;
    }
    case "addImage": {
      navigateWorkspace({ mode: "canvas" }, () => {
        window.dispatchEvent(new CustomEvent("superlearn:add-image"));
      });
      return true;
    }
    case "newGoal": {
      navigateWorkspace({ mode: "canvas" }, () => {
        window.dispatchEvent(new CustomEvent("superlearn:new-goal"));
      });
      return true;
    }
    case "newFlashcard": {
      navigateWorkspace({ mode: "canvas" }, () => {
        window.dispatchEvent(new CustomEvent("superlearn:new-flashcard"));
      });
      return true;
    }
    case "newFolder": {
      queueWorkspaceNavigation("Creating folder…", () => {
        const s = useInvestigationStore.getState();
        s.createVaultFolder(`Folder ${s.cases.length + 1}`);
        s.setWorkspaceMode("canvas");
        toast.success("Created new vault folder");
      });
      return true;
    }
    case "openFolderMetadata": {
      if (store.activeArchiveId) {
        store.setSelectedItem({ type: "archive", id: store.activeArchiveId });
      } else {
        store.setSelectedItem({ type: "folder", id: store.activeCaseId });
      }
      store.setRightPanelOpen(true);
      return true;
    }
    case "aiOrganize":
      navigateWorkspace({ mode: "canvas" }, () => {
        useInvestigationStore.getState().setAiOrganizeOpen(true);
      });
      return true;
    case "forceLayout":
      navigateWorkspace({ mode: "canvas" }, () => {
        useInvestigationStore.getState().forceArrangeCanvas();
        window.dispatchEvent(new CustomEvent("superlearn:fit-canvas"));
        toast.success("Arranged reading tree (L→R)");
      });
      return true;
    case "groupCards": {
      const grp = store.createGroupFromSelection(store.selectedCanvasIds);
      toast.success(`Created "${grp.title}"`);
      return true;
    }
    case "collapseArchive": {
      const arch = store.collapseSelectionIntoArchive(store.selectedCanvasIds);
      if (arch) {
        toast.success(`Collapsed into Archive "${arch.title}"`);
      } else {
        toast.info("Select one or more cards on the canvas first");
      }
      return true;
    }
    case "undo": {
      const label = store.undo();
      if (label) toast.info(`Undid: ${label}`);
      return true;
    }
    case "redo": {
      const label = store.redo();
      if (label) toast.info(`Redid: ${label}`);
      return true;
    }
    case "viewCanvas":
      navigateWorkspace({ mode: "canvas" });
      return true;
    case "viewFlashcards":
      navigateWorkspace({ mode: "flashcards" });
      return true;
    case "toggleSubgoals":
      store.setSubgoalsHudOpen(!store.subgoalsHudOpen);
      return true;
    case "toggleSidebar":
      store.setLeftSidebarOpen(!store.leftSidebarOpen);
      return true;
    case "toggleInspector":
      store.setRightPanelOpen(!store.rightPanelOpen);
      return true;
    case "toggleCursor": {
      const next = store.canvasCursorMode === "pan" ? "select" : "pan";
      store.setCanvasCursorMode(next);
      toast.info(
        next === "pan"
          ? "Pan cursor — drag to move canvas"
          : "Select cursor — drag to box-select cards"
      );
      return true;
    }
    case "fitBoard":
      navigateWorkspace({ mode: "canvas" }, () => {
        window.dispatchEvent(new CustomEvent("superlearn:fit-canvas"));
      });
      return true;
    case "openSettings":
      store.setSettingsOpen(!store.settingsOpen);
      return true;
    case "openVaultManager":
      store.setVaultManagerOpen(true, "home");
      return true;
    case "openCaseHub":
      store.setCaseHubOpen(true);
      return true;
    case "openCliSettings":
      store.setCliSettingsOpen(true);
      return true;
    case "resetActiveCase":
      store.resetActiveCase();
      toast.success("Workspace reset");
      return true;
    default:
      return false;
  }
}
