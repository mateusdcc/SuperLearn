import type React from "react";
import type { Disposable } from "../types";

export interface SettingsSectionDescriptor {
  id: string;
  label: string;
  description?: string;
  icon?: React.ComponentType<{ className?: string }>;
  order?: number;
  Component: React.ComponentType;
  pluginId?: string;
}

export class SettingsRegistry {
  private sections = new Map<string, SettingsSectionDescriptor>();
  private subscribers = new Set<() => void>();

  register(descriptor: SettingsSectionDescriptor): Disposable {
    this.sections.set(descriptor.id, descriptor);
    this.notify();
    return () => {
      if (this.sections.get(descriptor.id) === descriptor) {
        this.sections.delete(descriptor.id);
        this.notify();
      }
    };
  }

  get(id: string): SettingsSectionDescriptor | undefined {
    return this.sections.get(id);
  }

  list(): SettingsSectionDescriptor[] {
    return Array.from(this.sections.values()).sort(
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
