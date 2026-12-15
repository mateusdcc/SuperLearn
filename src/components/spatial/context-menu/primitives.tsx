import React from "react";
import type { CardColor } from "@/types/investigation";
import { cn } from "@/lib/utils";
import { COLOR_SWATCHES } from "./types";

export function MenuItem({
  icon,
  label,
  shortcut,
  danger,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  shortcut?: string;
  danger?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      className={cn(
        "flex w-full items-center justify-between gap-3 rounded-lg px-2 py-1.5 text-left text-xs transition-colors",
        danger
          ? "text-red-600 hover:bg-red-50 hover:text-red-700"
          : "text-zinc-700 hover:bg-zinc-100 hover:text-zinc-950"
      )}
    >
      <span className="flex min-w-0 items-center gap-2">
        <span className="shrink-0">{icon}</span>
        <span className="truncate">{label}</span>
      </span>
      {shortcut && (
        <kbd className="shrink-0 rounded bg-zinc-100 px-1 py-0.5 font-mono text-[10px] text-zinc-400">
          {shortcut}
        </kbd>
      )}
    </button>
  );
}

export function MenuDivider() {
  return <div data-menu-divider className="my-1 h-px bg-zinc-100" />;
}

export function ColorRow({
  active,
  onPick,
}: {
  active?: CardColor;
  onPick: (color: CardColor) => void;
}) {
  return (
    <div className="flex items-center justify-between px-2 py-1.5">
      <span className="text-[11px] text-zinc-500">Color</span>
      <div className="flex items-center gap-1.5">
        {COLOR_SWATCHES.map((s) => (
          <button
            key={s.color}
            type="button"
            title={s.label}
            aria-label={`Color ${s.label}`}
            onClick={() => onPick(s.color)}
            className={cn(
              "h-4 w-4 rounded-full border transition-transform hover:scale-115",
              s.bg,
              active === s.color && "ring-2 ring-zinc-900 ring-offset-1"
            )}
          />
        ))}
      </div>
    </div>
  );
}
