import React, { useMemo, useState } from "react";
import {
  ChevronRight,
  CornerDownRight,
  GitBranch,
  RotateCcw,
} from "lucide-react";
import { toast } from "sonner";
import {
  CONTEXT_BY_ID,
  CONTEXT_MENU_CONTEXTS,
  CONTEXT_MENU_ITEMS,
  countVisibleItemsInContext,
  getChildContexts,
  getContextBreadcrumb,
  getItemsForContext,
  resolveContextMenuItemState,
  updateContextMenuOverride,
  type ContextMenuContextDef,
  type ContextMenuContextId,
  type ContextMenuItemDef,
  type ContextMenuOverrides,
} from "@/lib/contextMenuConfig";
import { SwitchToggle } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { SettingSearchEntry, SettingsBuilderContext } from "../types";

interface ContextMenusEditorProps {
  overrides: ContextMenuOverrides;
  onChange: (next: ContextMenuOverrides) => void;
}

function ContextMenusEditor({ overrides, onChange }: ContextMenusEditorProps) {
  const [selectedId, setSelectedId] = useState<ContextMenuContextId>("node");

  const selectedContext = CONTEXT_BY_ID.get(selectedId) || CONTEXT_MENU_CONTEXTS[0];
  const breadcrumb = useMemo(() => getContextBreadcrumb(selectedId), [selectedId]);
  const { own, inherited } = useMemo(
    () => getItemsForContext(selectedId),
    [selectedId]
  );

  // Group inherited items by the ancestor that defines them (closest ancestor first!)
  const inheritedGroups = useMemo(() => {
    const groups: Array<{
      fromContext: ContextMenuContextDef;
      items: ContextMenuItemDef[];
    }> = [];
    const byFrom = new Map<ContextMenuContextId, ContextMenuItemDef[]>();
    for (const entry of inherited) {
      const list = byFrom.get(entry.fromContext.id) ?? [];
      list.push(entry.item);
      byFrom.set(entry.fromContext.id, list);
    }
    // Order closest parent first, then grandparent (e.g. Web Note before All Nodes)
    const ancestors = breadcrumb.slice(0, -1).reverse();
    for (const anc of ancestors) {
      const items = byFrom.get(anc.id);
      if (items?.length) {
        groups.push({ fromContext: anc, items });
      }
    }
    return groups;
  }, [inherited, breadcrumb]);

  const surfaceContexts = useMemo(
    () => CONTEXT_MENU_CONTEXTS.filter((c) => c.group === "surfaces"),
    []
  );
  const baseNodeContext = CONTEXT_BY_ID.get("node")!;

  const handleToggleItem = (
    contextId: ContextMenuContextId,
    itemId: string,
    checked: boolean
  ) => {
    const state = resolveContextMenuItemState(contextId, itemId, overrides);
    const ctx = CONTEXT_BY_ID.get(contextId);
    // If this context has a parent and the user sets the toggle back to what the parent resolves to,
    // clear the override so inheritance stays clean!
    if (ctx?.parentId && checked === state.parentVisible) {
      onChange(updateContextMenuOverride(overrides, contextId, itemId, undefined));
      return;
    }
    // At root level (no parent), `true` is the default — keep overrides map minimal
    if (!ctx?.parentId && checked === true) {
      onChange(updateContextMenuOverride(overrides, contextId, itemId, undefined));
      return;
    }
    onChange(updateContextMenuOverride(overrides, contextId, itemId, checked));
  };

  const handleResetToInherit = (
    contextId: ContextMenuContextId,
    itemId: string
  ) => {
    onChange(updateContextMenuOverride(overrides, contextId, itemId, undefined));
  };

  const handleResetContext = (contextId: ContextMenuContextId) => {
    const next = { ...overrides };
    delete next[contextId];
    onChange(next);
    toast.info(`Reset "${selectedContext.label}" menu overrides`);
  };

  const renderTreeItem = (ctx: ContextMenuContextDef, depth: number) => {
    const active = ctx.id === selectedId;
    const stats = countVisibleItemsInContext(ctx.id, overrides);
    const children = getChildContexts(ctx.id);
    const hasOwnOverrides = stats.overrideCount > 0;

    return (
      <div key={ctx.id}>
        <button
          type="button"
          data-testid={`context-menu-tree-${ctx.id}`}
          onClick={() => setSelectedId(ctx.id)}
          style={{ paddingLeft: `${8 + depth * 14}px` }}
          className={cn(
            "flex w-full items-center justify-between gap-1.5 rounded-lg py-1.5 pr-2 text-left text-xs transition-colors",
            active
              ? "bg-zinc-900 font-medium text-white shadow-2xs"
              : "text-zinc-700 hover:bg-zinc-100 hover:text-zinc-950"
          )}
        >
          <span className="flex min-w-0 items-center gap-1.5">
            {depth > 0 && (
              <CornerDownRight
                className={cn(
                  "h-3 w-3 shrink-0",
                  active ? "text-zinc-400" : "text-zinc-300"
                )}
              />
            )}
            <span className="truncate">{ctx.label}</span>
          </span>
          <span className="flex shrink-0 items-center gap-1">
            {hasOwnOverrides && (
              <span
                title={`${stats.overrideCount} customized option${stats.overrideCount === 1 ? "" : "s"}`}
                className={cn(
                  "h-1.5 w-1.5 rounded-full",
                  active ? "bg-indigo-300" : "bg-indigo-500"
                )}
              />
            )}
            <span
              className={cn(
                "font-mono text-[9.5px]",
                active ? "text-zinc-300" : "text-zinc-400"
              )}
            >
              {stats.visible}/{stats.total}
            </span>
          </span>
        </button>
        {children.length > 0 && (
          <div className="mt-0.5 space-y-0.5">
            {children.map((child) => renderTreeItem(child, depth + 1))}
          </div>
        )}
      </div>
    );
  };

  const selectedStats = countVisibleItemsInContext(selectedId, overrides);

  const renderItemRow = (item: ContextMenuItemDef, isInheritedSection: boolean) => {
    const resolved = resolveContextMenuItemState(selectedId, item.id, overrides);
    const parentName = resolved.inheritedFrom
      ? CONTEXT_BY_ID.get(resolved.inheritedFrom)?.shortLabel
      : undefined;

    return (
      <div
        key={item.id}
        data-testid={`context-menu-item-row-${selectedId}-${item.id}`}
        className={cn(
          "flex items-center justify-between gap-3 rounded-lg border px-3 py-2 transition-colors",
          resolved.visible
            ? "border-zinc-200/80 bg-white"
            : "border-zinc-100 bg-zinc-50/70 opacity-75"
        )}
      >
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span
              className={cn(
                "text-xs font-medium",
                item.danger ? "text-red-700" : "text-zinc-900",
                !resolved.visible && "line-through text-zinc-400"
              )}
            >
              {item.label}
            </span>
            {item.shortcut && (
              <kbd className="rounded bg-zinc-100 px-1 py-0.5 font-mono text-[9.5px] text-zinc-500">
                {item.shortcut}
              </kbd>
            )}
            {isInheritedSection && resolved.source === "own" && (
              <span className="rounded bg-indigo-50 px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase text-indigo-700">
                Override
              </span>
            )}
            {isInheritedSection && resolved.source !== "own" && (
              <span
                className={cn(
                  "rounded px-1.5 py-0.5 font-mono text-[9px] font-medium",
                  resolved.visible
                    ? "bg-zinc-100 text-zinc-500"
                    : "bg-amber-50 text-amber-800"
                )}
              >
                Inherited{parentName ? ` (${parentName})` : ""}:{" "}
                {resolved.visible ? "On" : "Off"}
              </span>
            )}
          </div>
          <p className="mt-0.5 text-[11px] leading-snug text-zinc-500">
            {item.description}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {isInheritedSection && resolved.source === "own" && (
            <button
              type="button"
              title="Reset to inherit from parent context"
              onClick={() => handleResetToInherit(selectedId, item.id)}
              className="inline-flex items-center gap-1 rounded-md border border-zinc-200 bg-white px-1.5 py-1 text-[10px] font-medium text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900"
            >
              <RotateCcw className="h-2.5 w-2.5" />
              Inherit
            </button>
          )}
          <SwitchToggle
            checked={resolved.visible}
            aria-label={`Toggle ${item.label} in ${selectedContext.label}`}
            onCheckedChange={(checked) =>
              handleToggleItem(selectedId, item.id, checked)
            }
          />
        </div>
      </div>
    );
  };

  return (
    <div
      data-testid="context-menus-settings-editor"
      className="flex gap-4 pt-1"
    >
      {/* Left: Visual Context Inheritance Tree */}
      <div className="w-52 shrink-0 space-y-4">
        <div>
          <p className="mb-1.5 px-2 text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
            Nodes (Inherits from Base)
          </p>
          <div className="space-y-0.5">{renderTreeItem(baseNodeContext, 0)}</div>
        </div>

        <div>
          <p className="mb-1.5 px-2 text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
            Canvas Surfaces
          </p>
          <div className="space-y-0.5">
            {surfaceContexts.map((ctx) => renderTreeItem(ctx, 0))}
          </div>
        </div>
      </div>

      {/* Right: Selected Context Options (Own + Inherited) */}
      <div className="min-w-0 flex-1 space-y-4">
        <div className="rounded-xl border border-zinc-200/90 bg-zinc-50/70 p-3">
          {/* Inheritance Breadcrumb */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 flex-wrap items-center gap-1 text-xs">
              {breadcrumb.map((step, idx) => {
                const isLast = idx === breadcrumb.length - 1;
                return (
                  <React.Fragment key={step.id}>
                    {idx > 0 && (
                      <ChevronRight className="h-3 w-3 shrink-0 text-zinc-400" />
                    )}
                    {isLast ? (
                      <span className="font-semibold text-zinc-950">
                        {step.label}
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setSelectedId(step.id)}
                        className="font-medium text-indigo-700 hover:underline"
                      >
                        {step.label}
                      </button>
                    )}
                  </React.Fragment>
                );
              })}
            </div>

            {selectedStats.overrideCount > 0 && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => handleResetContext(selectedId)}
                className="h-6 gap-1 px-2 text-[10.5px]"
              >
                <RotateCcw className="h-2.5 w-2.5" />
                Reset context
              </Button>
            )}
          </div>

          <p className="mt-1 text-[11px] leading-relaxed text-zinc-600">
            {selectedContext.description}
          </p>

          {selectedId === "node" && (
            <div className="mt-2 flex items-center gap-1.5 rounded-lg border border-indigo-200/70 bg-indigo-50/70 px-2.5 py-1.5 text-[10.5px] text-indigo-900">
              <GitBranch className="h-3.5 w-3.5 shrink-0 text-indigo-600" />
              <span>
                Base abstraction: toggling an option here updates every node
                type unless a specific child overrides it.
              </span>
            </div>
          )}
        </div>

        {/* Own options defined directly on this context */}
        {own.length > 0 && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <h3 className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">
                {selectedId === "node"
                  ? "Shared Node Options (Inherited by All Nodes)"
                  : `${selectedContext.label} Options`}
              </h3>
              <span className="font-mono text-[10px] text-zinc-400">
                {own.length} option{own.length === 1 ? "" : "s"}
              </span>
            </div>
            <div className="space-y-1.5">
              {own.map((item) => renderItemRow(item, false))}
            </div>
          </div>
        )}

        {/* Inherited options grouped by ancestor */}
        {inheritedGroups.map(({ fromContext, items }) => (
          <div key={fromContext.id} className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <GitBranch className="h-3 w-3 text-zinc-400" />
                <h3 className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">
                  Inherited from{" "}
                  <button
                    type="button"
                    onClick={() => setSelectedId(fromContext.id)}
                    className="text-indigo-700 hover:underline"
                  >
                    {fromContext.label}
                  </button>
                </h3>
              </div>
              <span className="font-mono text-[10px] text-zinc-400">
                {items.length} inherited
              </span>
            </div>
            <div className="space-y-1.5">
              {items.map((item) => renderItemRow(item, true))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function buildContextMenuSettings(
  ctx: SettingsBuilderContext
): SettingSearchEntry[] {
  const { appSettings, updateAppSettings } = ctx;
  const overrides = appSettings.contextMenuOverrides || {};
  const allItemLabels = CONTEXT_MENU_ITEMS.map((i) => i.label).join(" ");
  const allContextLabels = CONTEXT_MENU_CONTEXTS.map((c) => c.label).join(" ");

  return [
    {
      id: "context-menus-hierarchy",
      section: "contextMenus",
      title: "Right-Click Context Menus (Hierarchical)",
      description:
        "Show or hide right-click menu options for All Nodes (base), specific node types (Web Notes, Notes, PDFs, Chat, Archives), and canvas surfaces.",
      keywords: `right click context menu hide remove customize inherit hierarchy ${allContextLabels} ${allItemLabels}`,
      render: () => (
        <ContextMenusEditor
          key="context-menus-hierarchy"
          overrides={overrides}
          onChange={(next) => updateAppSettings({ contextMenuOverrides: next })}
        />
      ),
    },
  ];
}
