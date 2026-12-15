import { EventBus, type KernelEventMap } from "./EventBus";
import { getPlatform, type PlatformPort } from "./platform";
import { AggregatorRegistry } from "./registries/AggregatorRegistry";
import { CommandRegistry } from "./registries/CommandRegistry";
import { NodeRegistry } from "./registries/NodeRegistry";
import { SearchRegistry } from "./registries/SearchRegistry";
import { SettingsRegistry } from "./registries/SettingsRegistry";
import { SidebarRegistry } from "./registries/SidebarRegistry";
import { WorkspaceViewRegistry } from "./registries/WorkspaceViewRegistry";
import type { Disposable, PluginContext, SuperLearnPlugin } from "./types";

interface RegisteredPluginRecord {
  plugin: SuperLearnPlugin;
  context: PluginContext;
  disposables: Disposable[];
  started: boolean;
}

export class SuperLearnKernel {
  readonly events = new EventBus<KernelEventMap>();
  readonly commands = new CommandRegistry();
  readonly nodes = new NodeRegistry();
  readonly search = new SearchRegistry();
  readonly settings = new SettingsRegistry();
  readonly sidebar = new SidebarRegistry();
  readonly views = new WorkspaceViewRegistry();
  readonly aggregators = new AggregatorRegistry();

  private plugins = new Map<string, RegisteredPluginRecord>();
  private booted = false;

  get platform(): PlatformPort {
    return getPlatform();
  }

  registerPlugin(plugin: SuperLearnPlugin): Disposable {
    const id = plugin.manifest.id;
    if (this.plugins.has(id)) {
      return () => this.disposePlugin(id);
    }

    const disposables: Disposable[] = [];
    const context: PluginContext = {
      pluginId: id,
      events: this.events,
      commands: this.commands,
      nodes: this.nodes,
      search: this.search,
      settings: this.settings,
      sidebar: this.sidebar,
      views: this.views,
      aggregators: this.aggregators,
      get platform() {
        return getPlatform();
      },
      track: (disposable: Disposable) => {
        disposables.push(disposable);
      },
    };

    const result = plugin.register(context);
    if (typeof result === "function") {
      disposables.push(result);
    }

    const record: RegisteredPluginRecord = {
      plugin,
      context,
      disposables,
      started: false,
    };
    this.plugins.set(id, record);
    this.events.emit("plugin:registered", { pluginId: id });

    if (this.booted && plugin.onStart) {
      plugin.onStart(context);
      record.started = true;
    }

    return () => this.disposePlugin(id);
  }

  boot(): void {
    if (this.booted) return;
    this.booted = true;
    for (const record of this.plugins.values()) {
      if (!record.started && record.plugin.onStart) {
        record.plugin.onStart(record.context);
        record.started = true;
      }
    }
  }

  disposePlugin(pluginId: string): void {
    const record = this.plugins.get(pluginId);
    if (!record) return;
    this.plugins.delete(pluginId);
    for (const dispose of record.disposables.reverse()) {
      try {
        dispose();
      } catch (err) {
        console.error(`[Kernel] error disposing resource for plugin "${pluginId}":`, err);
      }
    }
    try {
      record.plugin.onDispose?.();
    } catch (err) {
      console.error(`[Kernel] onDispose error for plugin "${pluginId}":`, err);
    }
    this.events.emit("plugin:disposed", { pluginId });
  }

  listPlugins() {
    return Array.from(this.plugins.values()).map((r) => r.plugin.manifest);
  }

  hasPlugin(pluginId: string): boolean {
    return this.plugins.has(pluginId);
  }
}

export const kernel = new SuperLearnKernel();
