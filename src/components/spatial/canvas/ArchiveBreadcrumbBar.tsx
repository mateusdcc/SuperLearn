import React from "react";
import { Archive, ArrowLeft, ChevronRight } from "lucide-react";
import type { ArchiveNodeModel } from "@/types/investigation";
import { navigateWorkspace } from "@/lib/workspaceNavigation";
import { cn } from "@/lib/utils";

interface ArchiveBreadcrumbBarProps {
  currentArchiveObj: ArchiveNodeModel;
  archiveBreadcrumbs: ArchiveNodeModel[];
  onOpenArchiveEditor: (archiveId: string) => void;
}

export function ArchiveBreadcrumbBar({
  currentArchiveObj,
  archiveBreadcrumbs,
  onOpenArchiveEditor,
}: ArchiveBreadcrumbBarProps) {
  return (
    <div
      data-testid="archive-breadcrumb-bar"
      className="absolute left-1/2 top-3.5 z-20 flex max-w-[calc(100%-1.75rem)] -translate-x-1/2 items-center gap-1.5 whitespace-nowrap rounded-full border border-[#d6c6a8] bg-[#fcfaf4]/95 px-3 py-1.5 text-xs shadow-sm backdrop-blur"
    >
      <button
        type="button"
        aria-label="Zoom out to parent canvas"
        onClick={() =>
          navigateWorkspace({
            archiveId: currentArchiveObj.parentArchiveId || null,
            mode: "canvas",
          })
        }
        className="inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium text-zinc-700 transition-colors hover:bg-amber-900/10 hover:text-zinc-950"
      >
        <ArrowLeft className="h-3 w-3" />
        Back
      </button>

      <span className="h-3.5 w-px bg-[#dfd3bc]" />

      <button
        type="button"
        onClick={() => navigateWorkspace({ archiveId: null, mode: "canvas" })}
        className="shrink-0 rounded px-1.5 py-0.5 text-[11px] font-medium text-zinc-500 hover:bg-black/5 hover:text-zinc-900"
      >
        Root Canvas
      </button>

      <div className="flex min-w-0 items-center gap-1 overflow-x-auto [scrollbar-width:none]">
        {archiveBreadcrumbs.map((crumb, idx) => {
          const isCurrent = idx === archiveBreadcrumbs.length - 1;
          return (
            <div key={crumb.id} className="flex min-w-0 items-center gap-1">
              <ChevronRight className="h-3 w-3 text-zinc-400" />
              <button
                type="button"
                disabled={isCurrent}
                onClick={() =>
                  navigateWorkspace({ archiveId: crumb.id, mode: "canvas" })
                }
                className={cn(
                  "inline-flex min-w-0 items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium",
                  isCurrent
                    ? "bg-[#efe5d1] font-semibold text-[#5f4927]"
                    : "text-zinc-600 hover:bg-black/5 hover:text-zinc-950"
                )}
              >
                <Archive className="h-3 w-3 shrink-0" />
                <span className="max-w-[140px] truncate" title={crumb.title}>
                  {crumb.title}
                </span>
              </button>
            </div>
          );
        })}
      </div>

      <span className="h-3.5 w-px bg-[#dfd3bc]" />

      <button
        type="button"
        onClick={() => onOpenArchiveEditor(currentArchiveObj.id)}
        className="shrink-0 rounded-full bg-zinc-900 px-2.5 py-0.5 text-[10.5px] font-medium text-white hover:bg-zinc-800"
      >
        Edit summary
      </button>
    </div>
  );
}
