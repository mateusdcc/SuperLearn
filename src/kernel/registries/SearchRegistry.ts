import type { AppSettings, OmnibarSearchTab } from "@/types/investigation";
import type { Disposable } from "../types";

export interface SearchTabDescriptor {
  id: OmnibarSearchTab;
  label: string;
  placeholder: string;
  order?: number;
  isEnabled?: (settings: AppSettings) => boolean;
  pluginId?: string;
}

export class SearchRegistry {
  private tabs = new Map<string, SearchTabDescriptor>();
  private subscribers = new Set<() => void>();

  registerTab(descriptor: SearchTabDescriptor): Disposable {
    this.tabs.set(descriptor.id, descriptor);
    this.notify();
    return () => {
      if (this.tabs.get(descriptor.id) === descriptor) {
        this.tabs.delete(descriptor.id);
        this.notify();
      }
    };
  }

  getTab(id: string): SearchTabDescriptor | undefined {
    return this.tabs.get(id);
  }

  listTabs(): SearchTabDescriptor[] {
    return Array.from(this.tabs.values()).sort(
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
