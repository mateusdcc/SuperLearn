import React, { useCallback, useContext, useEffect, useRef, useState } from "react";
import type { CardColor } from "@/types/investigation";
import { cn } from "@/lib/utils";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/primitives";

export const CanvasReaderDetail = React.createContext<"full" | "visible" | "overview">("full");

export function NodeAction({ title, className, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  const detail = useContext(CanvasReaderDetail);
  const button = (
    <button
      {...props}
      title={detail === "overview" ? title : undefined}
      className={cn("whitespace-nowrap focus-visible:opacity-100", className)}
      aria-label={props["aria-label"] ?? title}
    />
  );
  if (detail === "overview") return button;
  return (
    <Tooltip>
      <TooltipTrigger asChild>{button}</TooltipTrigger>
      <TooltipContent>{title}</TooltipContent>
    </Tooltip>
  );
}

export const CARD_PALETTES: Record<
  CardColor,
  { card: string; group: string; chip: string }
> = {
  white: {
    card: "bg-white border-zinc-200/90",
    group: "bg-zinc-100/55 border-zinc-300/70",
    chip: "bg-zinc-700 text-white",
  },
  sage: {
    card: "bg-[#eef7f0] border-[#b7dfc1]",
    group: "bg-[#eef7f0]/60 border-[#a7d7b4]",
    chip: "bg-emerald-700 text-white",
  },
  lavender: {
    card: "bg-[#f3f0ff] border-[#d3c7fa]",
    group: "bg-[#f3f0ff]/55 border-[#c4b5fd]",
    chip: "bg-violet-600 text-white",
  },
  sky: {
    card: "bg-[#eef6ff] border-[#bfdbfe]",
    group: "bg-[#eef6ff]/60 border-[#93c5fd]",
    chip: "bg-blue-600 text-white",
  },
  yellow: {
    card: "bg-[#fefbe8] border-[#f5e38c]",
    group: "bg-[#fefbe8]/65 border-[#ebd56b]",
    chip: "bg-amber-600 text-white",
  },
  rose: {
    card: "bg-[#fff1f2] border-[#fecdd3]",
    group: "bg-[#fff1f2]/55 border-[#fda4af]",
    chip: "bg-rose-600 text-white",
  },
};

/* =========================================================
   ZERO-LAG INLINE DEBOUNCED INPUT FOR CANVAS CARD TITLES
   ========================================================= */

export function DebouncedInlineInput({
  value,
  onCommit,
  delay = 220,
  ...rest
}: Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange"> & {
  value: string;
  onCommit: (next: string) => void;
  delay?: number;
}) {
  const [draft, setDraft] = useState(value);
  const lastCommittedRef = useRef(value);
  const pendingRef = useRef<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onCommitRef = useRef(onCommit);
  onCommitRef.current = onCommit;

  useEffect(() => {
    if (value !== lastCommittedRef.current) {
      setDraft(value);
      lastCommittedRef.current = value;
    }
  }, [value]);

  const flush = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (pendingRef.current !== null) {
      const next = pendingRef.current;
      pendingRef.current = null;
      lastCommittedRef.current = next;
      onCommitRef.current(next);
    }
  }, []);

  useEffect(() => () => flush(), [flush]);

  return (
    <input
      {...rest}
      value={draft}
      onChange={(e) => {
        const next = e.target.value;
        setDraft(next);
        pendingRef.current = next;
        if (timerRef.current) clearTimeout(timerRef.current);
        timerRef.current = setTimeout(flush, delay);
      }}
      onBlur={(e) => {
        flush();
        rest.onBlur?.(e);
      }}
    />
  );
}

