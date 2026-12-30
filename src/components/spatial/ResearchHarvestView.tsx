import { useState } from "react";
import {
  BookMarked,
  Check,
  ExternalLink,
  FileDown,
  FileText,
  FolderArchive,
  GitBranch,
  Globe,
  GraduationCap,
  Languages,
  Loader2,
  Plus,
  Sparkles,
  X,
} from "lucide-react";
import type { PaperCitationsResponse, SearchResultItem } from "@/types/investigation";
import {
  isPaperKind,
  type HarvestBucketKey,
  type HarvestResultBundle,
} from "@/lib/researchHarvest";
import { extractWikiLangFromUrl } from "@/services/tauriBridge";
import { cn } from "@/lib/utils";

interface ResearchHarvestViewProps {
  query: string;
  secondaryQuery: string;
  onSecondaryQueryChange: (value: string) => void;
  showSecondaryInput: boolean;
  onToggleSecondaryInput: (show: boolean) => void;
  bundle: HarvestResultBundle | undefined;
  isLoading: boolean;
  selectedIds: string[];
  onToggleSelect: (id: string) => void;
  onSelectIds: (ids: string[]) => void;
  onClearSelection: () => void;
  onAppendSingle: (item: SearchResultItem) => void;
  onImportPdf: (item: SearchResultItem) => void;
  importingPdfId: string | null;
  onOpenCitations: (item: SearchResultItem) => void;
  activeCitations: PaperCitationsResponse | null;
  citationsLoading: boolean;
  citationsError: string | null;
  onCloseCitations: () => void;
  onBatchAddToCanvas: (items: SearchResultItem[], asArchive: boolean) => void;
  isBatchAdding: boolean;
  onPickLead: (lead: string) => void;
  subgoalLeads: Array<{ id: string; title: string; hintQuery: string }>;
}

const SOURCE_LABELS: Record<string, string> = {
  wikipedia: "wiki",
  openalex: "openalex",
  semantic_scholar: "s2",
  books: "book",
  arxiv: "arxiv",
  literature: "lit",
  web: "web",
};

export function ResearchHarvestView({
  query,
  secondaryQuery,
  onSecondaryQueryChange,
  showSecondaryInput,
  onToggleSecondaryInput,
  bundle,
  isLoading,
  selectedIds,
  onToggleSelect,
  onSelectIds,
  onClearSelection,
  onAppendSingle,
  onImportPdf,
  importingPdfId,
  onOpenCitations,
  activeCitations,
  citationsLoading,
  citationsError,
  onCloseCitations,
  onBatchAddToCanvas,
  isBatchAdding,
  onPickLead,
  subgoalLeads,
}: ResearchHarvestViewProps) {
  const [activeBucket, setActiveBucket] = useState<HarvestBucketKey>("all");
  const [citationTab, setCitationTab] = useState<"references" | "citations">("references");

  const buckets: Array<{
    key: HarvestBucketKey;
    label: string;
    count: number;
    icon: React.ReactNode;
  }> = [
    {
      key: "all",
      label: "All",
      count: bundle?.all.length ?? 0,
      icon: <Sparkles className="h-3 w-3" />,
    },
    {
      key: "overview",
      label: "Overview",
      count: bundle?.overview.length ?? 0,
      icon: <Globe className="h-3 w-3" />,
    },
    {
      key: "papers",
      label: "Papers",
      count: bundle?.papers.length ?? 0,
      icon: <GraduationCap className="h-3 w-3" />,
    },
    {
      key: "pdfs",
      label: "Open PDFs",
      count: bundle?.pdfs.length ?? 0,
      icon: <FileText className="h-3 w-3" />,
    },
    {
      key: "books",
      label: "Books",
      count: bundle?.books.length ?? 0,
      icon: <BookMarked className="h-3 w-3" />,
    },
    {
      key: "web",
      label: "Web",
      count: bundle?.web.length ?? 0,
      icon: <ExternalLink className="h-3 w-3" />,
    },
  ];

  const visibleItems: SearchResultItem[] = bundle ? bundle[activeBucket] : [];
  const allPool: SearchResultItem[] = [
    ...(bundle?.all ?? []),
    ...(activeCitations?.references ?? []),
    ...(activeCitations?.citations ?? []),
  ];
  const selectedItems = selectedIds
    .map((id) => allPool.find((item) => item.id === id))
    .filter((item): item is SearchResultItem => Boolean(item));

  const renderItemRow = (item: SearchResultItem, idx: number, prefix = "harvest") => {
    const isSelected = selectedIds.includes(item.id);
    const isImportingThisPdf = importingPdfId === item.id;
    const canExploreCitations =
      isPaperKind(item.source_kind) || Boolean(item.doi) || Boolean(item.openalex_id);

    return (
      <div
        key={item.id}
        data-testid={`${prefix}-result-${idx}`}
        className={cn(
          "flex items-start gap-2.5 rounded-lg border px-2.5 py-2 text-left transition-colors",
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
          onClick={() => onToggleSelect(item.id)}
          className={cn(
            "mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors",
            isSelected
              ? "border-zinc-900 bg-zinc-900 text-white"
              : "border-zinc-300 bg-white hover:border-zinc-500"
          )}
        >
          {isSelected && <Check className="h-2.5 w-2.5 stroke-[3]" />}
        </button>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="rounded bg-zinc-200/80 px-1.5 py-0.5 font-mono text-[9px] font-medium uppercase text-zinc-700">
              {SOURCE_LABELS[item.source_kind] || item.source_kind}
            </span>
            {item.source_kind === "wikipedia" && (
              <span className="rounded bg-sky-100 px-1 py-0.5 font-mono text-[9px] font-semibold uppercase text-sky-800">
                {extractWikiLangFromUrl(item.url)}
              </span>
            )}
            {item.published && (
              <span className="font-mono text-[10px] text-zinc-400">
                {item.published.slice(0, 4)}
              </span>
            )}
            {item.citation_count != null && item.source_kind !== "books" && (
              <span
                title="Citation count"
                className="rounded bg-amber-50 px-1.5 py-0.5 font-mono text-[9.5px] font-medium text-amber-800"
              >
                {item.citation_count.toLocaleString()} cites
              </span>
            )}
            {item.pdf_url && (
              <span className="rounded bg-emerald-50 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-emerald-700">
                Open PDF
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={() => onAppendSingle(item)}
            className="mt-0.5 block w-full text-left text-xs font-semibold leading-snug text-zinc-900 hover:underline"
          >
            {item.title}
          </button>

          {(item.authors || item.venue) && (
            <p className="mt-0.5 truncate text-[10.5px] text-zinc-500">
              {[item.authors, item.venue].filter(Boolean).join(" · ")}
            </p>
          )}

          {(item.tldr || item.snippet) && (
            <p className="mt-0.5 line-clamp-2 text-[11px] leading-relaxed text-zinc-600">
              {item.tldr ? `TL;DR: ${item.tldr}` : item.snippet}
            </p>
          )}
        </div>

        <div className="flex shrink-0 flex-col items-end gap-1">
          <div className="flex items-center gap-1">
            {item.pdf_url && (
              <button
                type="button"
                disabled={Boolean(importingPdfId)}
                onClick={() => onImportPdf(item)}
                title="Download open-access PDF directly into a PDF node on canvas"
                className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-800 transition-colors hover:border-emerald-400 hover:bg-emerald-100 disabled:opacity-50"
              >
                {isImportingThisPdf ? (
                  <Loader2 className="h-2.5 w-2.5 animate-spin" />
                ) : (
                  <FileDown className="h-2.5 w-2.5" />
                )}
                PDF
              </button>
            )}
            <button
              type="button"
              onClick={() => onAppendSingle(item)}
              className="inline-flex items-center gap-1 rounded-md border border-zinc-200 bg-white px-2 py-0.5 text-[10px] font-medium text-zinc-700 transition-colors hover:border-zinc-400 hover:text-zinc-950"
            >
              <Plus className="h-2.5 w-2.5" />
              Canvas
            </button>
          </div>

          {canExploreCitations && (
            <button
              type="button"
              onClick={() => onOpenCitations(item)}
              title="Explore foundational references and citing papers"
              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium text-zinc-500 transition-colors hover:bg-zinc-200/70 hover:text-zinc-900"
            >
              <GitBranch className="h-2.5 w-2.5" />
              Citations
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="flex flex-col">
      {/* Bilingual / Second-Language Query Strip */}
      <div className="flex items-center gap-2 border-b border-zinc-100 bg-white px-3.5 py-1.5">
        {showSecondaryInput ? (
          <>
            <Languages className="h-3.5 w-3.5 shrink-0 text-indigo-600" />
            <input
              aria-label="Secondary language query"
              value={secondaryQuery}
              onChange={(e) => onSecondaryQueryChange(e.target.value)}
              placeholder="Optional 2nd language query (e.g. Knowledge Space Theory)…"
              className="h-6 flex-1 bg-transparent text-xs text-foreground placeholder:text-zinc-400 focus:outline-none"
            />
            <button
              type="button"
              aria-label="Remove secondary query"
              onClick={() => {
                onSecondaryQueryChange("");
                onToggleSecondaryInput(false);
              }}
              className="rounded p-0.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </>
        ) : (
          <div className="flex w-full items-center justify-between gap-2 text-[11px] text-zinc-500">
            <span className="truncate">
              Zero-AI multi-source harvest · Wikipedia, OpenAlex, Semantic Scholar, Open Library, arXiv &amp; Web
            </span>
            <button
              type="button"
              onClick={() => onToggleSecondaryInput(true)}
              className="inline-flex shrink-0 items-center gap-1 rounded-md border border-zinc-200 bg-zinc-50 px-2 py-0.5 text-[10.5px] font-medium text-zinc-700 transition-colors hover:border-zinc-400 hover:bg-white hover:text-zinc-950"
            >
              <Languages className="h-3 w-3 text-indigo-600" />
              + 2nd language
            </button>
          </div>
        )}
      </div>

      {/* Inline Citations Explorer Drawer */}
      {(activeCitations || citationsLoading || citationsError) && (
        <div
          data-testid="harvest-citations-drawer"
          className="border-b border-indigo-100 bg-indigo-50/40 px-3 py-2"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1.5 text-xs font-semibold text-indigo-950">
              <GitBranch className="h-3.5 w-3.5 shrink-0 text-indigo-600" />
              <span className="truncate">
                {citationsLoading
                  ? "Loading citation graph…"
                  : activeCitations
                  ? `Citation graph: ${activeCitations.paper_title}`
                  : "Citation lookup"}
              </span>
            </div>
            <button
              type="button"
              aria-label="Close citation graph"
              onClick={onCloseCitations}
              className="rounded p-1 text-zinc-500 hover:bg-white hover:text-zinc-900"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          {citationsLoading ? (
            <div className="flex items-center gap-2 py-4 text-xs text-zinc-500">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Querying OpenAlex references &amp; citing papers…
            </div>
          ) : citationsError ? (
            <p className="py-2 text-xs text-rose-600">{citationsError}</p>
          ) : activeCitations ? (
            <div className="mt-2">
              <div className="mb-1.5 flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setCitationTab("references")}
                  className={cn(
                    "rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors",
                    citationTab === "references"
                      ? "bg-indigo-900 text-white"
                      : "bg-white text-zinc-600 hover:text-zinc-950"
                  )}
                >
                  Foundational References ({activeCitations.references.length})
                </button>
                <button
                  type="button"
                  onClick={() => setCitationTab("citations")}
                  className={cn(
                    "rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors",
                    citationTab === "citations"
                      ? "bg-indigo-900 text-white"
                      : "bg-white text-zinc-600 hover:text-zinc-950"
                  )}
                >
                  Cited By ({activeCitations.citations.length})
                </button>
              </div>
              <div className="max-h-[200px] space-y-1 overflow-y-auto rounded-lg border border-indigo-100 bg-white p-1">
                {(citationTab === "references"
                  ? activeCitations.references
                  : activeCitations.citations
                ).length === 0 ? (
                  <p className="py-4 text-center text-xs text-zinc-400">
                    No {citationTab === "references" ? "indexed references" : "citing works"} found.
                  </p>
                ) : (
                  (citationTab === "references"
                    ? activeCitations.references
                    : activeCitations.citations
                  ).map((item, idx) => renderItemRow(item, idx, "citation"))
                )}
              </div>
            </div>
          ) : null}
        </div>
      )}

      {/* Category Filter Strip */}
      {query.trim().length >= 2 && (
        <div className="flex items-center justify-between gap-2 border-b border-zinc-100 bg-zinc-50/50 px-3.5 py-1.5">
          <div className="flex flex-wrap items-center gap-1" role="tablist" aria-label="Harvest categories">
            {buckets.map((b) => (
              <button
                key={b.key}
                type="button"
                role="tab"
                aria-selected={activeBucket === b.key}
                onClick={() => setActiveBucket(b.key)}
                className={cn(
                  "inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors",
                  activeBucket === b.key
                    ? "bg-zinc-900 text-white"
                    : "text-zinc-600 hover:bg-zinc-200/70 hover:text-zinc-950"
                )}
              >
                {b.icon}
                <span>{b.label}</span>
                <span
                  className={cn(
                    "font-mono text-[9.5px]",
                    activeBucket === b.key ? "text-zinc-300" : "text-zinc-400"
                  )}
                >
                  {b.count}
                </span>
              </button>
            ))}
          </div>

          {visibleItems.length > 0 && (
            <div className="flex shrink-0 items-center gap-2 text-[10.5px]">
              <button
                type="button"
                onClick={() =>
                  onSelectIds(
                    Array.from(
                      new Set([...selectedIds, ...visibleItems.map((i) => i.id)])
                    )
                  )
                }
                className="font-medium text-zinc-600 hover:text-zinc-950"
              >
                Select all
              </button>
              {selectedIds.length > 0 && (
                <button
                  type="button"
                  onClick={onClearSelection}
                  className="font-medium text-zinc-400 hover:text-zinc-900"
                >
                  Clear
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* Scrollable Results List */}
      <div className="max-h-[380px] overflow-y-auto p-1.5">
        {query.trim().length < 2 ? (
          <div className="space-y-2.5 p-2">
            <div className="rounded-lg border border-zinc-200/80 bg-zinc-50/70 p-3">
              <p className="text-xs font-semibold text-zinc-900">
                Harvest a full bibliography without leaving SuperLearn
              </p>
              <p className="mt-1 text-[11px] leading-relaxed text-zinc-500">
                Type any concept (e.g.{" "}
                <span className="font-medium text-zinc-700">
                  Teoria dos Espaços de Conhecimento
                </span>
                ) and optionally add its English translation with{" "}
                <strong className="text-zinc-700">+ 2nd language</strong> to pull
                Wikipedia overviews, seminal OpenAlex &amp; Semantic Scholar papers,
                1-click Open PDFs, textbooks, and web sources side by side.
              </p>
            </div>
            {subgoalLeads.length > 0 && (
              <div className="space-y-1">
                <p className="px-1 text-[10.5px] font-semibold uppercase tracking-wider text-zinc-400">
                  Subgoal leads
                </p>
                {subgoalLeads.map((sg) => (
                  <button
                    key={sg.id}
                    type="button"
                    onClick={() => onPickLead(sg.hintQuery)}
                    className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs text-zinc-700 hover:bg-zinc-100"
                  >
                    <span className="truncate font-medium">{sg.title}</span>
                    <span className="ml-2 shrink-0 font-mono text-[10px] text-zinc-400">
                      {sg.hintQuery}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : isLoading && visibleItems.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 py-10 text-xs text-zinc-500">
            <Loader2 className="h-4 w-4 animate-spin text-zinc-400" />
            Harvesting across Wikipedia, OpenAlex, Semantic Scholar, Open Library &amp; Web…
          </div>
        ) : visibleItems.length === 0 ? (
          <p className="py-8 text-center text-xs text-muted-foreground">
            No {activeBucket === "all" ? "results" : activeBucket} found for &ldquo;
            {query}&rdquo;. Try switching category or adding an English 2nd language query.
          </p>
        ) : (
          <div className="space-y-1">
            {visibleItems.map((item, idx) => renderItemRow(item, idx, "harvest"))}
          </div>
        )}
      </div>

      {/* Sticky Batch-Add Footer */}
      {selectedItems.length > 0 && (
        <div
          data-testid="harvest-batch-footer"
          className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-200 bg-zinc-50/95 px-3.5 py-2"
        >
          <span className="text-[11px] text-zinc-600">
            <strong className="text-zinc-950">{selectedItems.length}</strong>{" "}
            resource{selectedItems.length === 1 ? "" : "s"} selected
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={isBatchAdding}
              onClick={() => onBatchAddToCanvas(selectedItems, true)}
              className="inline-flex items-center gap-1.5 rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-800 transition-colors hover:border-zinc-400 hover:bg-zinc-100 disabled:opacity-50"
            >
              {isBatchAdding ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <FolderArchive className="h-3.5 w-3.5" />
              )}
              Add as Archive ({selectedItems.length})
            </button>
            <button
              type="button"
              disabled={isBatchAdding}
              onClick={() => onBatchAddToCanvas(selectedItems, false)}
              className="inline-flex items-center gap-1.5 rounded-md bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-zinc-800 disabled:opacity-50"
            >
              {isBatchAdding ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Plus className="h-3.5 w-3.5" />
              )}
              Add {selectedItems.length} to Canvas
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
