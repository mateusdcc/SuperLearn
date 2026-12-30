import {
  Archive,
  FileText,
  Folder,
  Globe,
  Image as ImageIcon,
  Layers,
  Link2,
  StickyNote,
  Target,
} from "lucide-react";
import type { VaultMentionCandidate, VaultMentionKind } from "@/lib/vaultMentions";
import { cn } from "@/lib/utils";

interface VaultMentionMenuProps {
  query: string;
  candidates: VaultMentionCandidate[];
  activeIdx: number;
  onSelect: (candidate: VaultMentionCandidate) => void;
  onHoverIdx?: (idx: number) => void;
  testId?: string;
  title?: string;
}

export function renderVaultMentionIcon(kind: VaultMentionKind) {
  switch (kind) {
    case "canvas":
      return <Folder className="h-3.5 w-3.5 shrink-0 text-indigo-600" />;
    case "archive":
      return <Archive className="h-3.5 w-3.5 shrink-0 text-amber-700" />;
    case "note":
      return <StickyNote className="h-3.5 w-3.5 shrink-0 text-emerald-600" />;
    case "source":
      return <Globe className="h-3.5 w-3.5 shrink-0 text-sky-600" />;
    case "pdf":
      return <FileText className="h-3.5 w-3.5 shrink-0 text-rose-600" />;
    case "goal":
      return <Target className="h-3.5 w-3.5 shrink-0 text-amber-600" />;
    case "flashcard":
      return <Layers className="h-3.5 w-3.5 shrink-0 text-violet-600" />;
    case "image":
      return <ImageIcon className="h-3.5 w-3.5 shrink-0 text-zinc-500" />;
    case "symlink":
      return <Link2 className="h-3.5 w-3.5 shrink-0 text-indigo-500" />;
  }
}

const KIND_LABELS: Record<VaultMentionKind, string> = {
  canvas: "Canvas",
  archive: "Folder",
  note: "Note",
  source: "Source",
  pdf: "PDF",
  goal: "Goal",
  flashcard: "Flashcards",
  image: "Image",
  symlink: "Symlink",
};

export function VaultMentionMenu({
  query,
  candidates,
  activeIdx,
  onSelect,
  onHoverIdx,
  testId = "vault-mention-menu",
  title = "Mention anything in vault",
}: VaultMentionMenuProps) {
  return (
    <div
      role="listbox"
      data-testid={testId}
      className="rounded-xl border border-zinc-200/90 bg-white p-1.5 shadow-xl"
    >
      <div className="flex items-center justify-between gap-2 px-2 py-1 text-[10px] font-medium text-zinc-400">
        <span className="truncate">
          {title}
          {query ? ` · "@${query}"` : ""}
        </span>
        <span className="shrink-0 font-mono">↑↓ · ↵ insert · Esc</span>
      </div>
      {candidates.length === 0 ? (
        <p className="px-2 py-2.5 text-xs text-zinc-400">
          No matching items in vault{query ? ` for "${query}"` : ""}.
        </p>
      ) : (
        <div className="max-h-56 space-y-0.5 overflow-y-auto">
          {candidates.map((cand, idx) => (
            <button
              key={`${cand.caseId}:${cand.kind}:${cand.id}`}
              type="button"
              role="option"
              aria-selected={idx === activeIdx}
              onPointerMove={(event) => {
                if (event.movementX || event.movementY) onHoverIdx?.(idx);
              }}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => onSelect(cand)}
              className={cn(
                "flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition-colors",
                idx === activeIdx
                  ? "bg-indigo-50 text-zinc-950"
                  : "text-zinc-700 hover:bg-zinc-50"
              )}
            >
              <span className="flex min-w-0 flex-1 items-center gap-2">
                {renderVaultMentionIcon(cand.kind)}
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium text-zinc-900">
                    {cand.title}
                  </span>
                  <span className="block truncate text-[10px] text-zinc-400">
                    {cand.locationLabel}
                  </span>
                </span>
              </span>
              <span className="shrink-0 rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-[9px] uppercase text-zinc-500">
                {KIND_LABELS[cand.kind]}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
