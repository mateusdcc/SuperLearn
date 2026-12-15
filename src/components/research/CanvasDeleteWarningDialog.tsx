import { AlertTriangle, FolderX, Link2Off, Trash2 } from "lucide-react";
import type { CanvasDeletionImpact } from "@/lib/aggregators";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

interface CanvasDeleteWarningDialogProps {
  open: boolean;
  impact: CanvasDeletionImpact | null;
  confirmLabel?: string;
  onCancel: () => void;
  onConfirm: () => void;
}

export function CanvasDeleteWarningDialog({
  open,
  impact,
  confirmLabel,
  onCancel,
  onConfirm,
}: CanvasDeleteWarningDialogProps) {
  if (!impact) return null;

  const { counts, outgoingAggregators, brokenIncomingAggregators, isRootFolder } =
    impact;
  const externalOutgoing = outgoingAggregators.filter(
    (item) => item.destinationSurvives
  );
  const internalOutgoing = outgoingAggregators.filter(
    (item) => !item.destinationSurvives
  );

  const countParts: string[] = [];
  if (counts.notes > 0) countParts.push(`${counts.notes} note${counts.notes === 1 ? "" : "s"}`);
  if (counts.sources > 0) countParts.push(`${counts.sources} source${counts.sources === 1 ? "" : "s"}`);
  if (counts.pdfs > 0) countParts.push(`${counts.pdfs} PDF${counts.pdfs === 1 ? "" : "s"}`);
  if (counts.flashcards > 0)
    countParts.push(`${counts.flashcards} flashcard stack${counts.flashcards === 1 ? "" : "s"}`);
  if (counts.goals > 0) countParts.push(`${counts.goals} goal${counts.goals === 1 ? "" : "s"}`);
  if (counts.images > 0) countParts.push(`${counts.images} image${counts.images === 1 ? "" : "s"}`);
  if (counts.subfolders > 0)
    countParts.push(`${counts.subfolders} subfolder${counts.subfolders === 1 ? "" : "s"}`);

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onCancel()}>
      <DialogContent
        data-testid="canvas-delete-warning-dialog"
        className="max-w-lg"
      >
        <DialogHeader>
          <div className="flex items-center gap-2 text-red-700">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-red-100 text-red-700">
              <AlertTriangle className="h-4 w-4" />
            </span>
            <DialogTitle className="text-zinc-950">
              {isRootFolder
                ? `Delete "${impact.targetTitle}"?`
                : `Remove canvas "${impact.targetTitle}"?`}
            </DialogTitle>
          </div>
          <DialogDescription className="pt-1 text-xs leading-relaxed text-zinc-600">
            {isRootFolder ? (
              <>
                This permanently deletes this canvas folder
                {countParts.length > 0 ? ` (${countParts.join(", ")})` : ""}.
                This cannot be undone with canvas undo.
              </>
            ) : (
              <>
                Unarchiving restores its cards to the parent canvas, but removes
                this subfolder canvas destination.
              </>
            )}
          </DialogDescription>
        </DialogHeader>

        <div className="max-h-[300px] space-y-3 overflow-y-auto py-1 text-xs">
          {/* 1. Aggregators inside this canvas whose aggregated items will be deleted */}
          {outgoingAggregators.length > 0 && (
            <div
              data-testid="delete-warning-outgoing-aggregators"
              className="rounded-xl border border-amber-200 bg-amber-50/75 p-3"
            >
              <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold text-amber-900">
                <FolderX className="h-3.5 w-3.5 shrink-0 text-amber-700" />
                <span>
                  Aggregator items that will be deleted ({outgoingAggregators.length}{" "}
                  aggregator{outgoingAggregators.length === 1 ? "" : "s"})
                </span>
              </div>
              <ul className="space-y-2 text-[11px] text-amber-950">
                {[...externalOutgoing, ...internalOutgoing].map((agg) => (
                  <li
                    key={`${agg.noteId}-${agg.kind}`}
                    className="rounded-lg border border-amber-200/80 bg-white/85 px-2.5 py-1.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-1">
                      <span className="font-semibold text-zinc-900">
                        {agg.noteTitle}
                      </span>
                      <span className="rounded bg-amber-100 px-1.5 py-0.5 font-mono text-[9.5px] font-medium text-amber-900">
                        {agg.extensionLabel} · {agg.itemCount} item
                        {agg.itemCount === 1 ? "" : "s"}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[10.5px] text-zinc-600">
                      {agg.destination ? (
                        agg.destinationSurvives ? (
                          <>
                            Removes aggregated items from{" "}
                            <strong className="text-zinc-900">
                              {agg.destination.pathLabel}
                            </strong>
                          </>
                        ) : (
                          <>
                            Aggregates into{" "}
                            <span className="font-medium">
                              {agg.destination.pathLabel}
                            </span>{" "}
                            (also deleted)
                          </>
                        )
                      ) : (
                        <>
                          Had broken destination &ldquo;
                          {agg.destinationMissingTitle || "Deleted canvas"}&rdquo;
                        </>
                      )}
                    </p>
                    {agg.itemPreview.length > 0 && (
                      <p className="mt-1 truncate text-[10px] text-zinc-500">
                        Includes: {agg.itemPreview.join(" · ")}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* 2. External aggregators pointing INTO this canvas that will break */}
          {brokenIncomingAggregators.length > 0 && (
            <div
              data-testid="delete-warning-broken-incoming"
              className="rounded-xl border border-red-200 bg-red-50/75 p-3"
            >
              <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold text-red-900">
                <Link2Off className="h-3.5 w-3.5 shrink-0 text-red-600" />
                <span>
                  External aggregators whose destination will break (
                  {brokenIncomingAggregators.length})
                </span>
              </div>
              <ul className="space-y-1.5 text-[11px] text-red-950">
                {brokenIncomingAggregators.map((inc) => (
                  <li
                    key={`${inc.noteId}-${inc.kind}`}
                    className="rounded-lg border border-red-200/80 bg-white/85 px-2.5 py-1.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-1">
                      <span className="font-semibold text-zinc-900">
                        {inc.noteTitle}
                      </span>
                      <span className="rounded bg-red-100 px-1.5 py-0.5 font-mono text-[9.5px] font-medium text-red-800">
                        {inc.extensionLabel}
                        {inc.itemCount > 0 ? ` · ${inc.itemCount}` : ""}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[10.5px] text-zinc-600">
                      In <strong className="text-zinc-800">{inc.sourceCaseTitle}</strong>{" "}
                      → targets{" "}
                      <strong className="text-red-700">{inc.targetCanvasTitle}</strong>{" "}
                      (will show broken-destination warning until reassigned)
                    </p>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {outgoingAggregators.length === 0 &&
            brokenIncomingAggregators.length === 0 && (
              <p className="rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-[11px] text-zinc-600">
                No aggregators in other canvases depend on this folder.
              </p>
            )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-zinc-100 pt-3">
          <Button type="button" size="sm" variant="outline" onClick={onCancel}>
            Cancel
          </Button>
          <Button
            type="button"
            size="sm"
            variant="destructive"
            onClick={onConfirm}
            className="gap-1.5"
          >
            <Trash2 className="h-3.5 w-3.5" />
            {confirmLabel ||
              (isRootFolder ? "Delete folder" : "Unarchive anyway")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
