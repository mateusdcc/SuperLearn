import type React from "react";
import type { NodeTypes } from "@xyflow/react";
import type { Disposable } from "../types";

export type CanvasEntityKind =
  | "source"
  | "note"
  | "pdf"
  | "goal"
  | "function"
  | "graph"
  | "flashcard"
  | "archive"
  | "image"
  | "symlink"
  | "group";

export interface ContextMenuItemContribution {
  id: string;
  label: string;
  shortcut?: string;
  danger?: boolean;
  disabled?: boolean;
  onSelect: () => void;
}

export interface ContextMenuSectionContribution {
  id: string;
  label?: string;
  order?: number;
  items: ContextMenuItemContribution[];
}

export interface NodeInspectorProps {
  entityId: string;
}

export interface NodeTypeDescriptor {
  /** React Flow node type key (e.g., "noteNode", "browserNode", "pdfNode") */
  flowType: string;
  /** Domain entity collection kind */
  entityKind: CanvasEntityKind;
  /** Human-readable label */
  label: string;
  /** React Flow node renderer */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  Component: React.ComponentType<any>;
  /** Optional Right Inspector component for this node kind */
  InspectorComponent?: React.ComponentType<NodeInspectorProps>;
  /** Optional ordering priority for UI lists */
  order?: number;
  pluginId?: string;
}

export class NodeRegistry {
  private byFlowType = new Map<string, NodeTypeDescriptor>();
  private subscribers = new Set<() => void>();
  private cachedFlowNodeTypes: NodeTypes | null = null;

  register(descriptor: NodeTypeDescriptor): Disposable {
    this.byFlowType.set(descriptor.flowType, descriptor);
    this.cachedFlowNodeTypes = null;
    this.notify();
    return () => {
      if (this.byFlowType.get(descriptor.flowType) === descriptor) {
        this.byFlowType.delete(descriptor.flowType);
        this.cachedFlowNodeTypes = null;
        this.notify();
      }
    };
  }

  getByFlowType(flowType: string): NodeTypeDescriptor | undefined {
    return this.byFlowType.get(flowType);
  }

  getByEntityKind(entityKind: CanvasEntityKind): NodeTypeDescriptor[] {
    return Array.from(this.byFlowType.values()).filter(
      (d) => d.entityKind === entityKind
    );
  }

  list(): NodeTypeDescriptor[] {
    return Array.from(this.byFlowType.values()).sort(
      (a, b) => (a.order ?? 100) - (b.order ?? 100)
    );
  }

  /**
   * Returns a stable memoized React Flow `nodeTypes` object.
   * Reference only changes when plugins register/unregister node types.
   */
  getFlowNodeTypes(): NodeTypes {
    if (!this.cachedFlowNodeTypes) {
      const map: NodeTypes = {};
      for (const [flowType, desc] of this.byFlowType) {
        map[flowType] = desc.Component;
      }
      this.cachedFlowNodeTypes = map;
    }
    return this.cachedFlowNodeTypes;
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
