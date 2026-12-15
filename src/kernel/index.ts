export { SuperLearnKernel, kernel } from "./Kernel";
export { EventBus, emitBridgedCanvasEvent } from "./EventBus";
export type { KernelEventMap, ResearchCanvasActionEvent } from "./EventBus";
export * from "./types";
export * from "./platform";
export {
  CommandRegistry,
  normalizeHotkeyCombo,
  keyboardEventToCombo,
  formatHotkeyDisplay,
  isTypingEventTarget,
  matchesHotkeyEvent,
} from "./registries/CommandRegistry";
export type {
  CommandActionGroup,
  CommandHandler,
  RegisteredCommandDef,
} from "./registries/CommandRegistry";
export { NodeRegistry } from "./registries/NodeRegistry";
export type {
  CanvasEntityKind,
  ContextMenuItemContribution,
  ContextMenuSectionContribution,
  NodeInspectorProps,
  NodeTypeDescriptor,
} from "./registries/NodeRegistry";
export { SearchRegistry } from "./registries/SearchRegistry";
export type { SearchTabDescriptor } from "./registries/SearchRegistry";
export { SettingsRegistry } from "./registries/SettingsRegistry";
export type { SettingsSectionDescriptor } from "./registries/SettingsRegistry";
export { SidebarRegistry } from "./registries/SidebarRegistry";
export type { SidebarTabDescriptor } from "./registries/SidebarRegistry";
export { WorkspaceViewRegistry } from "./registries/WorkspaceViewRegistry";
export type { WorkspaceViewDescriptor } from "./registries/WorkspaceViewRegistry";
export { AggregatorRegistry } from "./registries/AggregatorRegistry";
export type { AggregatorExtensionDescriptor } from "./registries/AggregatorRegistry";
