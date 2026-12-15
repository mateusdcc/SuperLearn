import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Eye, EyeOff, Link2 } from "lucide-react";
import { dispatchResearchCanvasAction } from "@/lib/commandActions";
import {
  isContextMenuItemVisible,
  type ContextMenuContextId,
} from "@/lib/contextMenuConfig";
import { useInvestigationStore } from "@/store/useInvestigationStore";
import type { CanvasContextMenuActions, ContextMenuTarget } from "./context-menu/types";
import { MenuItem } from "./context-menu/primitives";
import { PaneAndMultiMenu } from "./context-menu/PaneAndMultiMenu";
import { ContentNodeMenus } from "./context-menu/ContentNodeMenus";
import { StructureMenus } from "./context-menu/StructureMenus";

export type { CanvasContextMenuActions, ContextMenuTarget };

interface CanvasContextMenuProps {
  target: ContextMenuTarget | null;
  onClose: () => void;
  actions: CanvasContextMenuActions;
}

export function CanvasContextMenu({
  target,
  onClose,
  actions,
}: CanvasContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const overrides = useInvestigationStore(
    (s) => s.appSettings.contextMenuOverrides
  );
  const [pos, setPos] = useState<{ left: number; top: number }>({
    left: target?.x ?? 0,
    top: target?.y ?? 0,
  });

  useLayoutEffect(() => {
    if (!target) return;
    const el = menuRef.current;
    const w = el?.offsetWidth || 230;
    const h = el?.offsetHeight || 300;
    const pad = 10;
    const left = Math.max(pad, Math.min(target.x, window.innerWidth - w - pad));
    const top = Math.max(pad, Math.min(target.y, window.innerHeight - h - pad));
    setPos({ left, top });
  }, [target]);

  useEffect(() => {
    if (!target) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    const handlePointerDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKey);
    window.addEventListener("mousedown", handlePointerDown);
    return () => {
      window.removeEventListener("keydown", handleKey);
      window.removeEventListener("mousedown", handlePointerDown);
    };
  }, [target, onClose]);

  if (!target) return null;

  const run = (fn: () => void) => {
    onClose();
    fn();
  };

  const nodeMeta = "nodeId" in target ? actions.getNodeMeta(target.nodeId) : null;
  const effectiveContextId: ContextMenuContextId =
    target.kind === "browser" && nodeMeta?.isChat
      ? "chat"
      : target.kind === "archive" && nodeMeta?.isStack
      ? "stack"
      : target.kind;

  const show = (itemId: string) =>
    isContextMenuItemVisible(effectiveContextId, itemId, overrides);

  return (
    <div
      ref={menuRef}
      role="menu"
      aria-label="Canvas context menu"
      data-context-menu-kind={effectiveContextId}
      style={{ left: pos.left, top: pos.top }}
      onContextMenu={(e) => e.preventDefault()}
      className="fixed z-50 max-h-[calc(100dvh-16px)] min-w-[228px] overflow-y-auto rounded-xl border border-zinc-200 bg-white/98 p-1.5 text-zinc-800 shadow-xl backdrop-blur-md"
    >
      {"nodeId" in target && nodeMeta && show("node.hide") && (
        <MenuItem
          icon={
            nodeMeta.hidden ? (
              <Eye className="h-3.5 w-3.5 text-emerald-600" />
            ) : (
              <EyeOff className="h-3.5 w-3.5 text-zinc-500" />
            )
          }
          label={nodeMeta.hidden ? "Unhide node" : "Hide node"}
          onClick={() =>
            run(() => actions.onSetNodesHidden([target.nodeId], !nodeMeta.hidden))
          }
        />
      )}

      {"nodeId" in target && nodeMeta && show("node.stackOutput") && (
        <MenuItem
          icon={<Link2 className="h-3.5 w-3.5" />}
          label={nodeMeta.hideStackOutput ? "Show stack output" : "Hide output"}
          onClick={() =>
            run(() =>
              dispatchResearchCanvasAction("toggleStackOutput", target.nodeId)
            )
          }
        />
      )}

      {(target.kind === "pane" || target.kind === "multi") && (
        <PaneAndMultiMenu target={target} actions={actions} run={run} show={show} />
      )}

      {(target.kind === "browser" ||
        target.kind === "note" ||
        target.kind === "image" ||
        target.kind === "pdf") && (
        <ContentNodeMenus target={target} actions={actions} run={run} show={show} />
      )}

      {(target.kind === "goal" ||
        target.kind === "flashcard" ||
        target.kind === "archive" ||
        target.kind === "symlink" ||
        target.kind === "group" ||
        target.kind === "edge") && (
        <StructureMenus target={target} actions={actions} run={run} show={show} />
      )}
    </div>
  );
}
