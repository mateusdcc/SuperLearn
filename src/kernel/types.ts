import type { AggregatorRegistry } from "./registries/AggregatorRegistry";
import type { CommandRegistry } from "./registries/CommandRegistry";
import type { NodeRegistry } from "./registries/NodeRegistry";
import type { SearchRegistry } from "./registries/SearchRegistry";
import type { SettingsRegistry } from "./registries/SettingsRegistry";
import type { SidebarRegistry } from "./registries/SidebarRegistry";
import type { WorkspaceViewRegistry } from "./registries/WorkspaceViewRegistry";
import type { EventBus, KernelEventMap } from "./EventBus";
import type { PlatformPort } from "./platform/ports";

export type Disposable = () => void;

export interface PluginManifest {
  id: string;
  name: string;
  version: string;
  description?: string;
  dependencies?: string[];
}

export interface PluginContext {
  readonly pluginId: string;
  readonly events: EventBus<KernelEventMap>;
  readonly commands: CommandRegistry;
  readonly nodes: NodeRegistry;
  readonly search: SearchRegistry;
  readonly settings: SettingsRegistry;
  readonly sidebar: SidebarRegistry;
  readonly views: WorkspaceViewRegistry;
  readonly aggregators: AggregatorRegistry;
  readonly platform: PlatformPort;
  track(disposable: Disposable): void;
}

export interface SuperLearnPlugin {
  readonly manifest: PluginManifest;
  register(ctx: PluginContext): void | Disposable;
  onStart?(ctx: PluginContext): void;
  onDispose?(): void;
}
