import { copyPassageWithToast } from "@/plugins/passages/clipboard";
import { openPassage } from "@/plugins/passages/passageNavigation";
import { openPassageLibrary } from "@/plugins/passages/libraryState";
import { Link2, Copy, ArrowUpRight } from "lucide-react";
import React from "react";
import {
  ChevronsRight,
  FileText,
  Highlighter,
  Quote,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { useInvestigationStore } from "@/store/useInvestigationStore";
import { PdfDocumentViewer } from "@/components/pdf/PdfDocumentViewer";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const HL_COLOR_BADGE: Record<string, string> = {
  yellow: "bg-amber-200/80 text-amber-950",
  green: "bg-emerald-200/80 text-emerald-950",
  blue: "bg-sky-200/80 text-sky-950",
  rose: "bg-rose-200/80 text-rose-950",
};

export function PdfInspectorView({ entityId }: { entityId: string }) {
  const pdf = useInvestigationStore((s) =>
    (s.getActiveSession().pdfs || []).find((p) => p.id === entityId)
  );
  const activeVaultPath = useInvestigationStore(
    (s) => s.activeVault?.path ?? null
  );
  const setRightPanelOpen = useInvestigationStore((s) => s.setRightPanelOpen);
  const updatePdfNode = useInvestigationStore((s) => s.updatePdfNode);
  const deletePdfNode = useInvestigationStore((s) => s.deletePdfNode);
  const addPdfHighlight = useInvestigationStore((s) => s.addPdfHighlight);
  const removePdfHighlight = useInvestigationStore((s) => s.removePdfHighlight);
  const extractPdfQuoteToNote = useInvestigationStore(
    (s) => s.extractPdfQuoteToNote
  );
  const spawnImageFromPdf = useInvestigationStore((s) => s.spawnImageFromPdf);

  if (!pdf) return null;

  return (
    <div className="flex h-full flex-col bg-white" data-testid="pdf-right-inspector">
      <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-border px-2.5">
        <Button
          size="icon"
          variant="ghost"
          onClick={() => setRightPanelOpen(false)}
          title="Collapse panel"
        >
          <ChevronsRight className="h-4 w-4" />
        </Button>
        <div className="flex min-w-0 max-w-[230px] items-center gap-1.5 rounded-md bg-rose-50 px-2.5 py-1 text-[11px] font-medium text-rose-800">
          <FileText className="h-3 w-3 shrink-0 text-rose-600" />
          <span className="truncate">{pdf.title}</span>
        </div>
        <Button
          size="icon"
          variant="ghost"
          title="Delete PDF"
          onClick={() => {
            deletePdfNode(pdf.id);
            toast.info("Deleted PDF");
          }}
          className="text-zinc-400 hover:bg-red-50 hover:text-red-600"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </Button>
      </div>

      <div className="shrink-0 border-b border-zinc-100 px-4 py-2.5">
        <input
          aria-label="PDF title"
          value={pdf.title}
          onChange={(e) => updatePdfNode(pdf.id, { title: e.target.value })}
          className="w-full bg-transparent text-sm font-bold tracking-tight text-zinc-950 focus:outline-none"
        />
        <p className="mt-0.5 font-mono text-[10px] text-zinc-400">
          {pdf.fileName || "Awaiting PDF upload"}
          {pdf.pageCount > 0 ? ` · ${pdf.pageCount} pages` : ""}
          {` · ${(pdf.highlights || []).length} highlights`}
        </p>
      </div>

      <div className="flex min-h-[320px] flex-1 flex-col overflow-hidden">
        <PdfDocumentViewer
          pdf={pdf}
          vaultPath={activeVaultPath}
          onUpdatePdf={updatePdfNode}
          onAddHighlight={addPdfHighlight}
          onRemoveHighlight={removePdfHighlight}
          onExtractQuote={(pid, page, text, anchor) => {
            const created = extractPdfQuoteToNote(pid, page, text, anchor);
            if (created) toast.success(`Extracted quote from p.${page} to note`);
          }}
          onExtractImage={(pid, page, title, src, dims) => {
            spawnImageFromPdf(pid, page, title, src, dims);
          }}
        />
      </div>

      <div className="max-h-[210px] shrink-0 overflow-y-auto border-t border-zinc-200 bg-zinc-50/60 px-4 py-3 space-y-3">
        {(pdf.highlights || []).length > 0 && (
          <div className="space-y-1.5">
            <p className="flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-wide text-zinc-500">
              <Highlighter className="h-3 w-3 text-amber-600" />
              Highlights ({pdf.highlights.length})
            </p>
            <div className="space-y-1">
              {pdf.highlights.map((hl) => (
                <div
                  key={hl.id}
                  className="group flex items-start justify-between gap-2 rounded-lg border border-zinc-200/80 bg-white px-2.5 py-1.5 text-[11px]"
                >
                  <button
                    type="button"
                    onClick={() => openPassage({ kind: "pdf", cardId: pdf.id, type: "highlight", anchorId: hl.id, page: hl.page, quote: hl.text })}
                    className="min-w-0 flex-1 text-left"
                  >
                    <span
                      className={cn(
                        "mr-1.5 inline-block rounded px-1 py-0.5 font-mono text-[9px] font-semibold",
                        HL_COLOR_BADGE[hl.color] || HL_COLOR_BADGE.yellow
                      )}
                    >
                      p.{hl.page}
                    </span>
                    <span className="text-zinc-700">{hl.text}</span>
                  </button>
                  <div className="flex shrink-0 items-center gap-0.5">
                    <Button size="icon" variant="ghost" className="h-6 w-6" title="Copy passage link" onClick={() => copyPassageWithToast({ kind: "pdf", cardId: pdf.id, type: "highlight", anchorId: hl.id, page: hl.page, quote: hl.text })}><Link2 className="h-3 w-3" /></Button>
                    <Button size="icon" variant="ghost" className="h-6 w-6" title="Copy passage embed" onClick={() => copyPassageWithToast({ kind: "pdf", cardId: pdf.id, type: "highlight", anchorId: hl.id, page: hl.page, quote: hl.text }, true)}><Copy className="h-3 w-3" /></Button>
                    <Button size="icon" variant="ghost" className="h-6 w-6" title="Passage backlinks" onClick={() => openPassageLibrary("backlinks", pdf.id, hl.id)}><ArrowUpRight className="h-3 w-3" /></Button>
                    <button
                      type="button"
                      title="Extract highlight to linked Note"
                      onClick={() => {
                        const created = extractPdfQuoteToNote(
                          pdf.id,
                          hl.page,
                          hl.text,
                          { highlightId: hl.id }
                        );
                        if (created) {
                          toast.success(`Extracted highlight p.${hl.page} to note`);
                        }
                      }}
                      className="rounded p-1 text-zinc-400 hover:bg-zinc-100 hover:text-emerald-700"
                    >
                      <Quote className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      title="Remove highlight"
                      onClick={() => removePdfHighlight(pdf.id, hl.id)}
                      className="rounded p-1 text-zinc-400 hover:bg-rose-50 hover:text-rose-600"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        <div>
          <label className="mb-1 block font-mono text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
            Notes on this PDF
          </label>
          <textarea
            rows={2}
            value={pdf.userNote || ""}
            onChange={(e) => updatePdfNode(pdf.id, { userNote: e.target.value })}
            placeholder="Write your synthesis or questions about this PDF..."
            className="w-full resize-none rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs leading-relaxed text-zinc-800 placeholder:text-zinc-400 focus:border-zinc-400 focus:outline-none"
          />
        </div>
      </div>
    </div>
  );
}
