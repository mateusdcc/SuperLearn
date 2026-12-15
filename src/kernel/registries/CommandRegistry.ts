import type { AppSettings, HotkeyActionId } from "@/types/investigation";
import type { Disposable } from "../types";

export type CommandActionGroup = "search" | "create" | "canvas" | "navigate" | "app";

export interface RegisteredCommandDef {
  id: string;
  label: string;
  description: string;
  group: CommandActionGroup;
  defaultShortcut: string;
  legacyHotkeyId?: HotkeyActionId;
  showInPalette?: boolean;
  keywords?: string;
  pluginId?: string;
}

export type CommandHandler = () => boolean | void;

interface CommandEntry {
  def: RegisteredCommandDef;
  handler: CommandHandler;
}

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
  if (trimmed === "+") return "+";

  let mod = false;
  let alt = false;
  let shift = false;
  let key = "";

  for (const part of parts) {
    if (
      part === "mod" ||
      part === "cmd" ||
      part === "meta" ||
      part === "ctrl" ||
      part === "control" ||
      part === "⌘"
    ) {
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

export function keyboardEventToCombo(e: KeyboardEvent): string | null {
  if (MODIFIER_KEYS.has(e.key)) return null;
  const mod = e.metaKey || e.ctrlKey;
  const alt = e.altKey;
  const shift = e.shiftKey;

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
  if (shift && (mod || alt || /^[a-z]$/.test(key))) {
    tokens.push("shift");
  }
  tokens.push(key);
  return normalizeHotkeyCombo(tokens.join("+"));
}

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
    if (e.shiftKey && /^[a-z0-9]$/.test(targetKey)) return false;
  }

  return eventKey === targetKey;
}

export class CommandRegistry {
  private entries = new Map<string, CommandEntry>();
  private subscribers = new Set<() => void>();

  register(def: RegisteredCommandDef, handler: CommandHandler): Disposable {
    this.entries.set(def.id, { def, handler });
    this.notify();
    return () => {
      const current = this.entries.get(def.id);
      if (current?.handler === handler) {
        this.entries.delete(def.id);
        this.notify();
      }
    };
  }

  get(id: string): RegisteredCommandDef | undefined {
    return this.entries.get(id)?.def;
  }

  has(id: string): boolean {
    return this.entries.has(id);
  }

  list(): RegisteredCommandDef[] {
    return Array.from(this.entries.values()).map((e) => e.def);
  }

  listPaletteActions(): RegisteredCommandDef[] {
    return this.list().filter((d) => d.showInPalette !== false);
  }

  getActionHotkey(actionId: string, appSettings: AppSettings): string {
    const def = this.entries.get(actionId)?.def;
    if (!def) return "";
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

  execute(actionId: string): boolean {
    const entry = this.entries.get(actionId);
    if (!entry) return false;
    const result = entry.handler();
    return result !== false;
  }

  subscribe(listener: () => void): Disposable {
    this.subscribers.add(listener);
    return () => {
      this.subscribers.delete(listener);
    };
  }

  private notify(): void {
    for (const listener of Array.from(this.subscribers)) {
      listener();
    }
  }
}
