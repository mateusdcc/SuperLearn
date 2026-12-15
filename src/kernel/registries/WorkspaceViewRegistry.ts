import type React from "react";
import type { WorkspaceMode } from "@/types/investigation";
import type { Disposable } from "../types";

export interface WorkspaceViewDescriptor {
  id: WorkspaceMode | string;
  label: string;
  order?: number;
  Component: React.ComponentType;
  pluginId?: string;
}

export class WorkspaceViewRegistry {
  private views = new Map<string, WorkspaceViewDescriptor>();
  private subscribers = new Set<() => void>();

  register(descriptor: WorkspaceViewDescriptor): Disposable {
    this.views.set(descriptor.id, descriptor);
    this.notify();
    return () => {
      if (this.views.get(descriptor.id) === descriptor) {
        this.views.delete(descriptor.id);
        this.notify();
      }
    };
  }

  get(id: string): WorkspaceViewDescriptor | undefined {
    return this.views.get(id);
  }

  list(): WorkspaceViewDescriptor[] {
    return Array.from(this.views.values()).sort(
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
