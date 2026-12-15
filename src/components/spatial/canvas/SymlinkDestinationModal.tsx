import React from "react";
import { Archive, FolderPlus, Link2, X } from "lucide-react";
import { useInvestigationStore } from "@/store/useInvestigationStore";

export function SymlinkDestinationModal({
  targetTitle,
  onClose,
  onPick,
}: {
  targetTitle: string;
  onClose: () => void;
  onPick: (destCaseId: string, destArchiveId: string | null, destLabel: string) => void;
}) {
  const cases = useInvestigationStore((s) => s.cases);
  const sessions = useInvestigationStore((s) => s.sessions);
  const activeCaseId = useInvestigationStore((s) => s.activeCaseId);
  const activeArchiveId = useInvestigationStore((s) => s.activeArchiveId);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4 backdrop-blur-xs"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-zinc-200 px-4 py-3">
          <div className="flex min-w-0 items-center gap-2">
            <Link2 className="h-4 w-4 shrink-0 text-indigo-600" />
            <div className="min-w-0">
              <h3 className="truncate text-sm font-semibold text-zinc-900">
                Symlink to Folder or Archive
              </h3>
              <p className="truncate text-[11px] text-zinc-500">
                Create a live pointer to &ldquo;{targetTitle}&rdquo;
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="max-h-80 space-y-1 overflow-y-auto p-3">
          {cases.map((c) => {
            const sess = sessions[c.id];
            const archs = sess?.archives || [];
            const isCurRoot = c.id === activeCaseId && activeArchiveId === null;
            return (
              <div key={c.id} className="space-y-0.5">
                <button
                  type="button"
                  onClick={() => onPick(c.id, null, c.title)}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs font-medium text-zinc-800 transition-colors hover:bg-indigo-50 hover:text-indigo-900"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <FolderPlus className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
                    <span className="truncate">{c.title}</span>
                  </span>
                  {isCurRoot && (
                    <span className="rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] text-zinc-500">
                      Current
                    </span>
                  )}
                </button>
                {archs.map((a) => {
                  const isCurArch = c.id === activeCaseId && activeArchiveId === a.id;
                  return (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => onPick(c.id, a.id, `${c.title} / ${a.title}`)}
                      className="flex w-full items-center justify-between rounded-lg py-1.5 pr-2.5 pl-7 text-left text-xs text-zinc-700 transition-colors hover:bg-indigo-50 hover:text-indigo-900"
                    >
                      <span className="flex min-w-0 items-center gap-1.5">
                        <Archive className="h-3 w-3 shrink-0 text-amber-600" />
                        <span className="truncate">{a.title}</span>
                      </span>
                      {isCurArch && (
                        <span className="rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] text-zinc-500">
                          Current
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
