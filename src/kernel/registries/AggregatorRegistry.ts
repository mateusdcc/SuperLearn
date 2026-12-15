import type { FieldNote, NoteAggregatorAttachment } from "@/types/nodes";
import type { Disposable } from "../types";

export interface AggregatorExtensionDescriptor<TItem = unknown> {
  /** Unique extension identifier (e.g. "subgoals", "questions", "flashcards") */
  id: string;
  /** Display name (e.g. "Subgoals Aggregator") */
  label: string;
  /** Compact label for badges and delete impact warnings (e.g. "Subgoals") */
  shortLabel: string;
  /** Human-readable explanation of what this aggregator collects and sends to a goal canvas */
  description: string;
  /** Context menu label when attaching this aggregator to a note */
  enableLabel: string;
  /** Context menu label when detaching this aggregator from a note */
  disableLabel: string;
  /** Default extension-specific options when newly attached */
  defaultOptions?: Record<string, unknown>;
  /** Extract structured items from a source note for aggregation onto its goal canvas */
  extractItems: (note: FieldNote, attachment: NoteAggregatorAttachment) => TItem[];
  /** Count total items extracted from a note (used for HUD badges & delete impact warnings) */
  countItems: (note: FieldNote, attachment: NoteAggregatorAttachment) => number;
  /** Human-readable preview of items from this note (e.g. first few titles) */
  previewItemTitles?: (note: FieldNote, attachment: NoteAggregatorAttachment, max?: number) => string[];
  /** Ordering priority in menus & inspector */
  order?: number;
  pluginId?: string;
}

export class AggregatorRegistry {
  private byId = new Map<string, AggregatorExtensionDescriptor>();
  private subscribers = new Set<() => void>();

  register<TItem = unknown>(
    descriptor: AggregatorExtensionDescriptor<TItem>
  ): Disposable {
    this.byId.set(descriptor.id, descriptor as AggregatorExtensionDescriptor);
    this.notify();
    return () => {
      if (this.byId.get(descriptor.id) === descriptor) {
        this.byId.delete(descriptor.id);
        this.notify();
      }
    };
  }

  get(id: string): AggregatorExtensionDescriptor | undefined {
    return this.byId.get(id);
  }

  list(): AggregatorExtensionDescriptor[] {
    return Array.from(this.byId.values()).sort(
      (a, b) => (a.order ?? 100) - (b.order ?? 100)
    );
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
