import { useEffect, useState } from "react";
import {
  Check,
  FileDown,
  GitBranch,
  Loader2,
  Plus,
} from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { useInvestigationStore } from "@/store/useInvestigationStore";
import { fetchPaperCitations } from "@/services/tauriBridge";
import {
  clipSearchResultItem,
  downloadAndIngestRemotePdf,
} from "@/lib/researchHarvest";
import type { PaperCitationsResponse, SearchResultItem } from "@/types/investigation";
import { cn } from "@/lib/utils";

interface CitationEventDetail {
  sourceId?: string;
  identifier: string;
  title?: string;
}

export function PaperCitationsDialog({
  onCardSpawned,
}: {
  onCardSpawned?: (cardId: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [parentSourceId, setParentSourceId] = useState<string | undefined>(undefined);
  const [seedTitle, setSeedTitle] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<PaperCitationsResponse | null>(null);
  const [tab, setTab] = useState<"references" | "citations">("references");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [batchAdding, setBatchAdding] = useState(false);

  const spawnBrowserCardFromArticle = useInvestigationStore(
    (s) => s.spawnBrowserCardFromArticle
  );
  const createPdfNode = useInvestigationStore((s) => s.createPdfNode);
  const addEvidenceEdge = useInvestigationStore((s) => s.addEvidenceEdge);
  const activeVaultPath = useInvestigationStore((s) => s.activeVault?.path ?? null);
  const useJinaReaderFallback = useInvestigationStore(
    (s) => s.appSettings.useJinaReaderFallback !== false
  );

  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<CitationEventDetail>).detail;
      if (!detail?.identifier) return;
      setParentSourceId(detail.sourceId);
      setSeedTitle(detail.title || detail.identifier);
      setOpen(true);
      setLoading(true);
      setError(null);
      setData(null);
      setSelectedIds([]);
      setTab("references");

      void fetchPaperCitations(detail.identifier, 12)
        .then((res) => {
          setData(res);
          if (res.references.length === 0 && res.citations.length > 0) {
            setTab("citations");
          }
        })
        .catch((err: Error) => {
          setError(err.message || "Could not fetch citation graph from OpenAlex");
        })
        .finally(() => setLoading(false));
    };

    window.addEventListener("superlearn:explore-citations", handler);
    return () => window.removeEventListener("superlearn:explore-citations", handler);
  }, []);

  const visibleItems: SearchResultItem[] = data
    ? tab === "references"
      ? data.references
      : data.citations
    : [];

  const handleAddSingle = async (item: SearchResultItem) => {
    setBusyId(item.id);
    try {
      const article = await clipSearchResultItem(item, useJinaReaderFallback);
      const created = spawnBrowserCardFromArticle(article, parentSourceId);
      toast.success(`Added "${created.title}" to canvas`);
      onCardSpawned?.(created.id);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not add paper");
    } finally {
      setBusyId(null);
    }
  };

  const handleImportPdf = async (item: SearchResultItem) => {
    if (!item.pdf_url) return;
    setBusyId(item.id);
    try {
      const saved = await downloadAndIngestRemotePdf(item, activeVaultPath);
      const pdf = createPdfNode({
        title: saved.title,
        src: saved.src,
        fileName: saved.fileName,
        pageCount: saved.pageCount,
        extractedText: saved.extractedText,
      });
      if (parentSourceId) {
        addEvidenceEdge(parentSourceId, pdf.id, "CITES", "PDF");
      }
      toast.success(`Imported PDF "${pdf.title}" (${saved.pageCount}p)`);
      onCardSpawned?.(pdf.id);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not import remote PDF");
    } finally {
      setBusyId(null);
    }
  };

  const handleBatchAdd = async () => {
    if (!data || selectedIds.length === 0) return;
    const pool = [...data.references, ...data.citations];
    const picked = selectedIds
      .map((id) => pool.find((p) => p.id === id))
      .filter((p): p is SearchResultItem => Boolean(p));
    if (picked.length === 0) return;

    setBatchAdding(true);
    try {
      let lastId: string | null = null;
      for (const item of picked) {
        const article = await clipSearchResultItem(item, useJinaReaderFallback);
        const created = spawnBrowserCardFromArticle(article, parentSourceId);
        lastId = created.id;
      }
      if (lastId) onCardSpawned?.(lastId);
      toast.success(
        `Added ${picked.length} linked paper${picked.length === 1 ? "" : "s"} to canvas`
      );
      setSelectedIds([]);
      setOpen(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not add papers");
    } finally {
      setBatchAdding(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent
        className="max-w-2xl gap-0 overflow-hidden p-0"
        aria-describedby={undefined}
      >
        <DialogTitle className="sr-only">Explore Paper Citations &amp; References</DialogTitle>

        <div className="flex items-center justify-between gap-3 border-b border-zinc-200 px-4 py-3 pr-10">
          <div className="flex min-w-0 items-center gap-2">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-indigo-50 text-indigo-700">
              <GitBranch className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h2 className="truncate text-sm font-semibold text-zinc-900">
                {data?.paper_title || seedTitle || "Citation Graph"}
              </h2>
              <p className="text-[11px] text-zinc-500">
                {data?.citation_count != null
                  ? `${data.citation_count.toLocaleString()} total citations · OpenAlex`
                  : "Explore foundational references & citing papers via OpenAlex"}
              </p>
            </div>
          </div>
        </div>

        {data && (
          <div className="flex items-center justify-between border-b border-zinc-100 bg-zinc-50/70 px-4 py-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setTab("references")}
                className={cn(
                  "rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                  tab === "references"
                    ? "bg-zinc-900 text-white"
                    : "text-zinc-600 hover:bg-zinc-200/70 hover:text-zinc-950"
                )}
              >
                Foundational References ({data.references.length})
              </button>
              <button
                type="button"
                onClick={() => setTab("citations")}
                className={cn(
                  "rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                  tab === "citations"
                    ? "bg-zinc-900 text-white"
                    : "text-zinc-600 hover:bg-zinc-200/70 hover:text-zinc-950"
                )}
              >
                Cited By ({data.citations.length})
              </button>
            </div>
            {visibleItems.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  setSelectedIds(
                    Array.from(new Set([...selectedIds, ...visibleItems.map((i) => i.id)]))
                  )
                }
                className="text-[11px] font-medium text-zinc-600 hover:text-zinc-950"
              >
                Select all
              </button>
            )}
          </div>
        )}

        <div className="max-h-[420px] overflow-y-auto p-2">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-12 text-xs text-zinc-500">
              <Loader2 className="h-4 w-4 animate-spin" />
              Fetching references and citing papers…
            </div>
          ) : error ? (
            <p role="alert" className="py-10 text-center text-xs text-rose-600">
              {error}
            </p>
          ) : visibleItems.length === 0 ? (
            <p className="py-10 text-center text-xs text-zinc-500">
              No {tab === "references" ? "references" : "citing papers"} indexed for this work.
            </p>
          ) : (
            <div className="space-y-1">
              {visibleItems.map((item, idx) => {
                const isSelected = selectedIds.includes(item.id);
                const isBusy = busyId === item.id;
                return (
                  <div
                    key={item.id}
                    data-testid={`paper-citation-row-${idx}`}
                    className={cn(
                      "flex items-start gap-2.5 rounded-lg border px-3 py-2 transition-colors",
                      isSelected
                        ? "border-zinc-900/30 bg-zinc-100/80"
                        : "border-transparent hover:bg-zinc-50"
                    )}
                  >
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={isSelected}
                      aria-label={`Select ${item.title}`}
                      onClick={() =>
                        setSelectedIds((prev) =>
                          prev.includes(item.id)
                            ? prev.filter((x) => x !== item.id)
                            : [...prev, item.id]
                        )
                      }
                      className={cn(
                        "mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border",
                        isSelected
                          ? "border-zinc-900 bg-zinc-900 text-white"
                          : "border-zinc-300 bg-white"
                      )}
                    >
                      {isSelected && <Check className="h-2.5 w-2.5 stroke-[3]" />}
                    </button>

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {item.published && (
                          <span className="font-mono text-[10px] text-zinc-400">
                            {item.published.slice(0, 4)}
                          </span>
                        )}
                        {item.citation_count != null && (
                          <span className="rounded bg-amber-50 px-1.5 py-0.5 font-mono text-[9.5px] font-medium text-amber-800">
                            {item.citation_count.toLocaleString()} cites
                          </span>
                        )}
                        {item.pdf_url && (
                          <span className="rounded bg-emerald-50 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-emerald-700">
                            Open PDF
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-xs font-semibold text-zinc-900">
                        {item.title}
                      </p>
                      {(item.authors || item.venue) && (
                        <p className="truncate text-[10.5px] text-zinc-500">
                          {[item.authors, item.venue].filter(Boolean).join(" · ")}
                        </p>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      {item.pdf_url && (
                        <button
                          type="button"
                          disabled={Boolean(busyId)}
                          onClick={() => handleImportPdf(item)}
                          className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-1 text-[10px] font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
                        >
                          {isBusy ? (
                            <Loader2 className="h-2.5 w-2.5 animate-spin" />
                          ) : (
                            <FileDown className="h-2.5 w-2.5" />
                          )}
                          PDF
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={Boolean(busyId)}
                        onClick={() => handleAddSingle(item)}
                        className="inline-flex items-center gap-1 rounded-md border border-zinc-200 bg-white px-2 py-1 text-[10px] font-medium text-zinc-700 hover:border-zinc-400 hover:text-zinc-950 disabled:opacity-50"
                      >
                        <Plus className="h-2.5 w-2.5" />
                        Canvas
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {selectedIds.length > 0 && (
          <div className="flex items-center justify-between border-t border-zinc-200 bg-zinc-50 px-4 py-2">
            <span className="text-xs text-zinc-600">
              <strong className="text-zinc-900">{selectedIds.length}</strong> selected
            </span>
            <button
              type="button"
              disabled={batchAdding}
              onClick={handleBatchAdd}
              className="inline-flex items-center gap-1.5 rounded-md bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-50"
            >
              {batchAdding ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Plus className="h-3.5 w-3.5" />
              )}
              Add {selectedIds.length} Linked to Canvas
            </button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
