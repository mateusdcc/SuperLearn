import type { Disposable } from "./types";

export interface ResearchCanvasActionEvent {
  action: string;
  nodeId?: string;
  position?: { x: number; y: number };
  prompt?: string;
}

export interface KernelEventMap {
  "canvas:new-note": undefined;
  "canvas:new-pdf": undefined;
  "canvas:add-pdf": undefined;
  "canvas:add-image": undefined;
  "canvas:new-goal": undefined;
  "canvas:new-flashcard": undefined;
  "canvas:fit": undefined;
  "canvas:focus-card": { cardId: string };
  "meta:run": { nodeId: string };
  "meta:select-part": { nodeId: string; key?: string };
  "canvas:research-action": ResearchCanvasActionEvent;
  "command:executed": { actionId: string; handled: boolean };
  "plugin:registered": { pluginId: string };
  "plugin:disposed": { pluginId: string };
  "vault:loaded": { vaultId: string; vaultPath: string };
  "vault:synced": { vaultPath: string };
}

type EventHandler<TPayload> = (payload: TPayload) => void;

export class EventBus<TEvents extends object = KernelEventMap> {
  private listeners = new Map<keyof TEvents, Set<EventHandler<unknown>>>();

  on<K extends keyof TEvents>(
    event: K,
    handler: EventHandler<TEvents[K]>
  ): Disposable {
    let bucket = this.listeners.get(event);
    if (!bucket) {
      bucket = new Set();
      this.listeners.set(event, bucket);
    }
    const wrapped = handler as EventHandler<unknown>;
    bucket.add(wrapped);
    return () => {
      bucket?.delete(wrapped);
      if (bucket && bucket.size === 0) {
        this.listeners.delete(event);
      }
    };
  }

  once<K extends keyof TEvents>(
    event: K,
    handler: EventHandler<TEvents[K]>
  ): Disposable {
    const off = this.on(event, (payload) => {
      off();
      handler(payload);
    });
    return off;
  }

  emit<K extends keyof TEvents>(
    event: K,
    ...args: TEvents[K] extends undefined ? [payload?: TEvents[K]] : [payload: TEvents[K]]
  ): void {
    const bucket = this.listeners.get(event);
    if (!bucket || bucket.size === 0) return;
    const payload = args[0];
    for (const listener of Array.from(bucket)) {
      try {
        listener(payload);
      } catch (err) {
        console.error(`[Kernel EventBus] listener error for "${String(event)}":`, err);
      }
    }
  }

  clear(): void {
    this.listeners.clear();
  }
}

const LEGACY_WINDOW_BRIDGE: Partial<Record<keyof KernelEventMap, string>> = {
  "canvas:new-note": "superlearn:new-note",
  "canvas:new-pdf": "superlearn:new-pdf",
  "canvas:add-pdf": "superlearn:add-pdf",
  "canvas:add-image": "superlearn:add-image",
  "canvas:new-goal": "superlearn:new-goal",
  "canvas:new-flashcard": "superlearn:new-flashcard",
  "canvas:fit": "superlearn:fit-canvas",
  "canvas:focus-card": "superlearn:focus-card",
  "canvas:research-action": "superlearn:research-canvas-action",
};

/**
 * Emit on the typed kernel EventBus AND dispatch the legacy DOM CustomEvent
 * so unmigrated listeners remain 100% compatible while we transition components.
 */
export function emitBridgedCanvasEvent<K extends keyof KernelEventMap>(
  bus: EventBus<KernelEventMap>,
  event: K,
  ...args: KernelEventMap[K] extends undefined
    ? [payload?: KernelEventMap[K]]
    : [payload: KernelEventMap[K]]
): void {
  const payload = args[0];
  (bus.emit as (e: K, p: unknown) => void)(event, payload);
  if (typeof window !== "undefined") {
    const legacyName = LEGACY_WINDOW_BRIDGE[event];
    if (legacyName) {
      window.dispatchEvent(
        payload === undefined
          ? new CustomEvent(legacyName)
          : new CustomEvent(legacyName, { detail: payload })
      );
    }
  }
}
