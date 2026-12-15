import { createPortal } from "react-dom";
import { useInView } from "framer-motion";
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  Archive,
  Copy,
  FilePlus2,
  FolderPlus,
  Link2,
  Pencil,
  SlidersHorizontal,
  Trash2,
} from "lucide-react";
import { cn } from "@/lib/utils";
import {
  CLUSTER_ROW_HEIGHT,
  CLUSTER_TONES,
  DRAG_MIME,
  FILE_PAGE_SIZE,
  FILE_ROW_HEIGHT,
  type DragMovePayload,
  type ExplorerFile,
  type FileCluster,
  type MovableKind,
  type SidebarMenuTarget,
} from "./folderIndex";

export function ExplorerFilePage({
  rows,
  viewport,
  windowed,
}: {
  rows: ExplorerFile[];
  viewport: React.RefObject<HTMLDivElement>;
  windowed: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const visible = useInView(ref, {
    root: windowed ? viewport : undefined,
    margin: "180px 0px",
  });
  const height = rows.reduce(
    (total, row) => total + (row.render ? FILE_ROW_HEIGHT : CLUSTER_ROW_HEIGHT),
    0
  );
  const sections: ExplorerFile[][] = [];
  if (!windowed || visible) {
    for (const row of rows) {
      const last = sections[sections.length - 1];
      if (last?.[0].cluster === row.cluster) last.push(row);
      else sections.push([row]);
    }
  }

  return (
    <div ref={windowed ? ref : undefined} style={{ height }}>
      {sections.map(([first, ...rest]) => (
        <section
          key={first.cluster.id}
          aria-label={first.render ? undefined : first.cluster.title}
          className={cn("relative", CLUSTER_TONES[first.cluster.tone])}
        >
          {first.render ? (
            first.render()
          ) : (
            <p
              className="h-[19px] truncate px-2 pt-1 text-[10px] leading-[15px] font-medium"
              title={first.cluster.title}
            >
              {first.cluster.title}
            </p>
          )}
          {rest.map((row) => row.render?.())}
        </section>
      ))}
    </div>
  );
}


export function ExplorerFileRow({
  selected,
  icon,
  title,
  badge,
  isRenaming,
  renameDraft,
  onRenameChange,
  onRenameCommit,
  onRenameCancel,
  onClick,
  onContextMenu,
  onDragStart,
}: {
  selected: boolean;
  icon: React.ReactNode;
  title: string;
  badge?: string;
  isRenaming?: boolean;
  renameDraft?: string;
  onRenameChange?: (val: string) => void;
  onRenameCommit?: () => void;
  onRenameCancel?: () => void;
  onClick: () => void;
  onContextMenu: (e: React.MouseEvent) => void;
  onDragStart: (e: React.DragEvent) => void;
}) {
  return (
    <div
      data-vault-file
      draggable={!isRenaming}
      onDragStart={onDragStart}
      onClick={onClick}
      onContextMenu={onContextMenu}
      className={cn(
        "group flex h-[26px] cursor-pointer items-center gap-1.5 rounded-md px-2 text-[12px] transition-colors select-none",
        selected
          ? "bg-zinc-200/75 font-medium text-zinc-950"
          : "text-zinc-600 hover:bg-zinc-100/90 hover:text-zinc-900"
      )}
    >
      <span className="shrink-0">{icon}</span>
      {isRenaming ? (
        <input
          autoFocus
          value={renameDraft ?? title}
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => onRenameChange?.(e.target.value)}
          onBlur={() => onRenameCommit?.()}
          onKeyDown={(e) => {
            if (e.key === "Enter") onRenameCommit?.();
            if (e.key === "Escape") onRenameCancel?.();
          }}
          className="min-w-0 flex-1 rounded border border-zinc-300 bg-white px-1 py-0 text-xs text-zinc-900 focus:outline-none"
        />
      ) : (
        <span className="min-w-0 flex-1 truncate">{title}</span>
      )}
      {badge && !isRenaming && (
        <span className="shrink-0 font-mono text-[9.5px] text-zinc-400">
          {badge}
        </span>
      )}
    </div>
  );
}

/**
 * Zero-flicker fixed-position context menu for the Left Navigator Panel.
 * Opens synchronously at cursor coordinates (never flashes at bottom of viewport).
 */
export function SidebarContextMenu({
  target,
  onClose,
  children,
}: {
  target: { x: number; y: number } | null;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const menuRef = useRef<HTMLDivElement>(null);
  const [coords, setCoords] = useState<{ left: number; top: number; ready: boolean }>(() => ({
    left: target ? Math.max(8, Math.min(target.x, window.innerWidth - 220)) : 0,
    top: target ? Math.max(8, Math.min(target.y, window.innerHeight - 240)) : 0,
    ready: false,
  }));

  useLayoutEffect(() => {
    if (!target) return;
    const el = menuRef.current;
    const w = el?.offsetWidth || 200;
    const h = el?.offsetHeight || 220;
    const pad = 8;
    const left = Math.max(pad, Math.min(target.x, window.innerWidth - w - pad));
    const top = Math.max(pad, Math.min(target.y, window.innerHeight - h - pad));
    setCoords({ left, top, ready: true });
  }, [target]);

  useEffect(() => {
    if (!target) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    const onPointerDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const onScroll = () => onClose();
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onPointerDown, true);
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onPointerDown, true);
      window.removeEventListener("resize", onScroll);
    };
  }, [target, onClose]);

  if (!target) return null;

  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      aria-label="Navigator context menu"
      style={{
        left: coords.left,
        top: coords.top,
        visibility: coords.ready ? "visible" : "hidden",
      }}
      onContextMenu={(e) => e.preventDefault()}
      className="fixed z-50 min-w-[196px] rounded-xl border border-zinc-200 bg-white/98 p-1 text-zinc-800 shadow-xl backdrop-blur-md"
    >
      {children}
    </div>,
    document.body
  );
}

export function SidebarMenuItem({
  icon,
  label,
  danger,
  onClick,
}: {
  icon?: React.ReactNode;
  label: string;
  danger?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      className={cn(
        "flex w-full cursor-pointer select-none items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors",
        danger
          ? "text-red-600 hover:bg-red-50 hover:text-red-700"
          : "text-zinc-700 hover:bg-zinc-100 hover:text-zinc-950"
      )}
    >
      {icon && <span className="shrink-0">{icon}</span>}
      <span className="truncate">{label}</span>
    </button>
  );
}

export function SidebarMenuSeparator() {
  return <div className="my-1 h-px bg-zinc-100" />;
}

