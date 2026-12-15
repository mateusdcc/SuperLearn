import type React from "react";
import type { Disposable } from "../types";

export interface SidebarTabDescriptor {
  id: string;
  label: string;
  icon?: React.ComponentType<{ className?: string }>;
  order?: number;
  Component: React.ComponentType;
  pluginId?: string;
}

export class SidebarRegistry {
  private tabs = new Map<string, SidebarTabDescriptor>();
  private subscribers = new Set<() => void>();

  register(descriptor: SidebarTabDescriptor): Disposable {
    this.tabs.set(descriptor.id, descriptor);
    this.notify();
    return () => {
      if (this.tabs.get(descriptor.id) === descriptor) {
        this.tabs.delete(descriptor.id);
        this.notify();
      }
    };
  }

  get(id: string): SidebarTabDescriptor | undefined {
    return this.tabs.get(id);
  }

  list(): SidebarTabDescriptor[] {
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
