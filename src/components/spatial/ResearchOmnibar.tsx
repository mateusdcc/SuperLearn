import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  ArrowRight,
  Check,
  ExternalLink,
  Globe,
  Layers,
  Link,
  Loader2,
  MessageSquareQuote,
  Plus,
  Search,
  Settings,
} from "lucide-react";
import { toast } from "sonner";
import { useInvestigationStore } from "@/store/useInvestigationStore";
import {
  extractWikiLangFromUrl,
  fetchUrlArticle,
  searchSentencesInContext,
  searchWebSources,
} from "@/services/tauriBridge";
import type { OmnibarSearchTab, SentenceMatchItem } from "@/types/investigation";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

interface ResearchOmnibarProps {
  onCardSpawned?: (cardId: string) => void;
  getDefaultSpawnPos?: () => { x: number; y: number };
}

const FILTER_TABS: { id: OmnibarSearchTab; label: string }[] = [
  { id: "wikipedia", label: "Wikipedia" },
  { id: "sentences", label: "In Sentence" },
  { id: "arxiv", label: "arXiv" },
  { id: "web", label: "Web" },
  { id: "all", label: "All" },
];

const QUICK_SENTENCE_TERMS = [
  "anhedonia",
  "hypomania",
  "ego-syntonic",
  "kindling",
];

function renderHighlightedSentence(sentence: string, query: string) {
  const clean = query.trim();
  if (clean.length < 2) return sentence;
  const escaped = clean.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const regex = new RegExp(`(${escaped})`, "gi");
  const parts = sentence.split(regex);
  if (parts.length <= 1) return sentence;
  return parts.map((part, idx) =>
    idx % 2 === 1 ? (
      <mark
        key={idx}
        className="rounded-xs bg-[#fef08a] px-0.5 font-semibold text-zinc-950"
      >
        {part}
      </mark>
    ) : (
      <span key={idx}>{part}</span>
    )
  );
}

export function ResearchOmnibar({
  onCardSpawned,
  getDefaultSpawnPos,
}: ResearchOmnibarProps) {
  const open = useInvestigationStore((s) => s.omnibarOpen);
  if (!open) return null;
  return (
    <ResearchOmnibarBody
      onCardSpawned={onCardSpawned}
      getDefaultSpawnPos={getDefaultSpawnPos}
    />
  );
}

function ResearchOmnibarBody({
  onCardSpawned,
  getDefaultSpawnPos,
}: ResearchOmnibarProps) {
  const open = useInvestigationStore((s) => s.omnibarOpen);
  const setOpen = useInvestigationStore((s) => s.setOmnibarOpen);
  const seedQuery = useInvestigationStore((s) => s.omnibarQuerySeed);
  const spawnPos = useInvestigationStore((s) => s.omnibarSpawnPos);
  const initialTab = useInvestigationStore((s) => s.omnibarTab);
  const appendTargetSourceId = useInvestigationStore(
    (s) => s.omnibarAppendSourceId
  );
  const session = useInvestigationStore((s) => s.getActiveSession());
  const spawnBrowserCardFromArticle = useInvestigationStore(
    (s) => s.spawnBrowserCardFromArticle
  );
  const spawnStackedWebNoteFromSentences = useInvestigationStore(
    (s) => s.spawnStackedWebNoteFromSentences
  );
  const appendSentencesToStackedWebNote = useInvestigationStore(
    (s) => s.appendSentencesToStackedWebNote
  );
  const selectedCanvasIds = useInvestigationStore((s) => s.selectedCanvasIds);
  const appSettings = useInvestigationStore((s) => s.appSettings);
  const setSettingsOpen = useInvestigationStore((s) => s.setSettingsOpen);

  const wikiLanguages =
    appSettings.wikipediaLanguages && appSettings.wikipediaLanguages.length > 0
      ? appSettings.wikipediaLanguages
      : ["en"];
  const enabledProviders = appSettings.searchEnabledProviders || {
    wikipedia: true,
    arxiv: true,
    web: true,
  };
  const sentenceSources = appSettings.sentenceSearchSources || {
    wikipedia: true,
    hackerNews: true,
    reddit: true,
  };
  const visibleTabs = useMemo(() => {
    const tabs = FILTER_TABS.filter((t) => {
      if (t.id === "wikipedia") return enabledProviders.wikipedia !== false;
      if (t.id === "arxiv") return enabledProviders.arxiv !== false;
      if (t.id === "web") return enabledProviders.web !== false;
      if (t.id === "sentences") {
        return (
          sentenceSources.wikipedia !== false ||
          sentenceSources.hackerNews !== false ||
          sentenceSources.reddit !== false
        );
      }
      if (t.id === "all") {
        return (
          enabledProviders.wikipedia !== false ||
          enabledProviders.arxiv !== false ||
          enabledProviders.web !== false
        );
      }
      return true;
    });
    return tabs.length > 0 ? tabs : FILTER_TABS;
  }, [enabledProviders, sentenceSources]);

  const [input, setInput] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [filter, setFilter] = useState<OmnibarSearchTab>(
    initialTab || appSettings.defaultSearchTab || "wikipedia"
  );
  const [activeIdx, setActiveIdx] = useState(0);
  const [selectedSentenceIds, setSelectedSentenceIds] = useState<string[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  const appendTargetSource = useMemo(
    () =>
      appendTargetSourceId
        ? session.sources.find((s) => s.id === appendTargetSourceId) || null
        : null,
    [appendTargetSourceId, session.sources]
  );

  const alreadyInStackSet = useMemo(() => {
    if (!appendTargetSource?.stackEntries) return new Set<string>();
    return new Set(
      appendTargetSource.stackEntries.map((e) => e.sentence.toLowerCase().trim())
    );
  }, [appendTargetSource]);

  useEffect(() => {
    if (open) {
      const preferred = initialTab || appSettings.defaultSearchTab || "wikipedia";
      const valid = visibleTabs.some((t) => t.id === preferred)
        ? preferred
        : visibleTabs[0].id;
      setFilter(valid);
      if (seedQuery) {
        setInput(seedQuery);
        setDebouncedQuery(seedQuery);
      }
      setActiveIdx(0);
      setSelectedSentenceIds([]);
      setTimeout(() => inputRef.current?.focus(), 30);
    }
  }, [open, seedQuery, initialTab, appSettings.defaultSearchTab, visibleTabs]);

  useEffect(() => {
    const trimmed = input.trim();
    if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
      setDebouncedQuery("");
      return;
    }
    const t = setTimeout(() => {
      setDebouncedQuery(trimmed);
      setActiveIdx(0);
      setSelectedSentenceIds([]);
    }, appSettings.searchDebounceMs || 280);
    return () => clearTimeout(t);
  }, [input, appSettings.searchDebounceMs]);

  const isDirectUrl =
    input.trim().startsWith("http://") || input.trim().startsWith("https://");
  const isSentenceMode = filter === "sentences";

  const wikiLangKey = wikiLanguages.join(",");
  const providersKey = `${enabledProviders.wikipedia}-${enabledProviders.arxiv}-${enabledProviders.web}`;
  const sentenceSourcesKey = `${sentenceSources.wikipedia}-${sentenceSources.hackerNews}-${sentenceSources.reddit}`;

  const searchQuery = useQuery({
    queryKey: [
      "omnibar-search",
      debouncedQuery,
      filter,
      wikiLangKey,
      appSettings.searchMaxResults,
      providersKey,
    ],
    queryFn: () =>
      searchWebSources(debouncedQuery, filter === "sentences" ? "all" : filter, {
        wikipediaLanguages: wikiLanguages,
        maxResults: appSettings.searchMaxResults,
        enabledProviders,
      }),
    enabled:
      open && !isSentenceMode && !isDirectUrl && debouncedQuery.length >= 2,
    staleTime: 1000 * 60 * 5,
  });

  const sentenceQuery = useQuery({
    queryKey: [
      "omnibar-sentences",
      debouncedQuery,
      wikiLangKey,
      appSettings.sentenceMaxResults,
      sentenceSourcesKey,
    ],
    queryFn: () =>
      searchSentencesInContext(debouncedQuery, {
        wikipediaLanguages: wikiLanguages,
        maxResults: appSettings.sentenceMaxResults,
        sources: sentenceSources,
      }),
    enabled:
      open && isSentenceMode && !isDirectUrl && debouncedQuery.length >= 2,
    staleTime: 1000 * 60 * 5,
  });

  const appendMutation = useMutation({
    mutationFn: async (params: { url: string; keepOpen?: boolean }) => {
      const article = await fetchUrlArticle(params.url);
      return { article, keepOpen: params.keepOpen };
    },
    onSuccess: ({ article, keepOpen }) => {
      const targetPos = spawnPos || getDefaultSpawnPos?.();
      const parentId =
        appSettings.searchAutoLinkToSelected !== false &&
        !spawnPos &&
        selectedCanvasIds.length === 1 &&
        session.sources.some((s) => s.id === selectedCanvasIds[0])
          ? selectedCanvasIds[0]
          : undefined;
      const created = spawnBrowserCardFromArticle(
        article,
        parentId,
        targetPos || undefined
      );
      toast.success(`Appended "${created.title}" to canvas`);
      onCardSpawned?.(created.id);
      if (!(keepOpen || appSettings.searchKeepOpenAfterAdd)) {
        setOpen(false);
        setInput("");
      }
    },
    onError: (err: Error) => {
      toast.error(err.message || "Could not load page");
    },
  });

  const results = searchQuery.data || [];
  const sentenceResults = sentenceQuery.data || [];

  const toggleSentenceSelection = (id: string) => {
    setSelectedSentenceIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const commitSelectedSentences = (explicitItems?: SentenceMatchItem[]) => {
    const picked =
      explicitItems ??
      sentenceResults.filter((item) => selectedSentenceIds.includes(item.id));
    if (picked.length === 0) return;

    if (appendTargetSource) {
      const added = appendSentencesToStackedWebNote(
        appendTargetSource.id,
        picked
      );
      if (added > 0) {
        toast.success(
          `Added ${added} sentence${added === 1 ? "" : "s"} to "${appendTargetSource.title}"`
        );
        onCardSpawned?.(appendTargetSource.id);
      } else {
        toast.info("Selected sentences are already in this stack");
      }
      setOpen(false);
      setInput("");
      setSelectedSentenceIds([]);
      return;
    }

    const targetPos = spawnPos || getDefaultSpawnPos?.();
    const parentId =
      appSettings.searchAutoLinkToSelected !== false &&
      !spawnPos &&
      selectedCanvasIds.length === 1 &&
      session.sources.some((s) => s.id === selectedCanvasIds[0])
        ? selectedCanvasIds[0]
        : undefined;

    const created = spawnStackedWebNoteFromSentences(
      debouncedQuery || input.trim(),
      picked,
      parentId,
      targetPos || undefined
    );
    if (created) {
      toast.success(
        `Added stacked web note with ${picked.length} sentence${picked.length === 1 ? "" : "s"}`
      );
      onCardSpawned?.(created.id);
      setOpen(false);
      setInput("");
      setSelectedSentenceIds([]);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    const activeListLen = isSentenceMode
      ? sentenceResults.length
      : results.length;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (activeListLen > 0) {
        setActiveIdx((i) => (i + 1) % activeListLen);
      }
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (activeListLen > 0) {
        setActiveIdx((i) => (i - 1 + activeListLen) % activeListLen);
      }
    } else if (e.key === "Tab") {
      e.preventDefault();
      const order = visibleTabs.map((t) => t.id);
      const next = order[(order.indexOf(filter) + 1) % order.length];
      setFilter(next);
      setActiveIdx(0);
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (isDirectUrl) {
        appendMutation.mutate({ url: input.trim(), keepOpen: e.shiftKey });
        return;
      }

      if (isSentenceMode) {
        if (selectedSentenceIds.length > 0) {
          commitSelectedSentences();
        } else if (sentenceResults[activeIdx]) {
          commitSelectedSentences([sentenceResults[activeIdx]]);
        } else if (input.trim().length >= 2) {
          setDebouncedQuery(input.trim());
        }
        return;
      }

      if (results[activeIdx]) {
        appendMutation.mutate({
          url: results[activeIdx].url,
          keepOpen: e.shiftKey,
        });
      } else if (input.trim().length >= 2) {
        setDebouncedQuery(input.trim());
      }
    }
  };

  const isBusy =
    appendMutation.isPending ||
    (isSentenceMode ? sentenceQuery.isFetching : searchQuery.isFetching);

  const selectedCount = selectedSentenceIds.length;
  const selectableSentences = useMemo(
    () =>
      sentenceResults.filter(
        (s) => !alreadyInStackSet.has(s.sentence.toLowerCase().trim())
      ),
    [sentenceResults, alreadyInStackSet]
  );

  return (
    <Dialog open={open} onOpenChange={(v) => setOpen(v)}>
      <DialogContent
        className="max-w-xl gap-0 overflow-hidden p-0"
        aria-describedby={undefined}
      >
        <DialogTitle className="sr-only">Research Browser Omnibar</DialogTitle>

        {/* Omnibar Input */}
        <div className="flex items-center gap-2.5 border-b border-border px-3.5 py-2.5 pr-10">
          {isBusy ? (
            <Loader2 className="h-4 w-4 shrink-0 animate-spin text-zinc-500" />
          ) : isDirectUrl ? (
            <Link className="h-4 w-4 shrink-0 text-blue-600" />
          ) : isSentenceMode ? (
            <MessageSquareQuote className="h-4 w-4 shrink-0 text-sky-600" />
          ) : (
            <Search className="h-4 w-4 shrink-0 text-zinc-400" />
          )}

          <input
            ref={inputRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={
              isSentenceMode
                ? "Find real sentences using a word (e.g. anhedonia)..."
                : "Search Wikipedia, arXiv, web, or paste any URL to append to canvas..."
            }
            className="h-7 flex-1 bg-transparent text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"
          />
        </div>

        {/* Source filter strip */}
        <div className="flex items-center justify-between gap-2 border-b border-zinc-100 bg-zinc-50/70 px-3.5 py-1.5">
          <div className="flex flex-wrap items-center gap-1">
            {visibleTabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setFilter(tab.id);
                  setActiveIdx(0);
                }}
                className={cn(
                  "rounded px-2 py-0.5 text-[11px] font-medium transition-colors",
                  filter === tab.id
                    ? "bg-zinc-900 text-white"
                    : "text-zinc-500 hover:bg-zinc-200/70 hover:text-zinc-900"
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {(filter === "wikipedia" || filter === "all" || filter === "sentences") && (
              <button
                type="button"
                title="Configure Wikipedia languages & search settings"
                onClick={() => {
                  setOpen(false);
                  setSettingsOpen(true);
                  window.dispatchEvent(
                    new CustomEvent("superlearn:settings-section", {
                      detail: "search",
                    })
                  );
                }}
                className="inline-flex items-center gap-1 rounded border border-zinc-200 bg-white px-1.5 py-0.5 font-mono text-[10px] font-medium uppercase text-zinc-600 transition-colors hover:border-zinc-400 hover:text-zinc-950"
              >
                <Globe className="h-2.5 w-2.5 text-zinc-400" />
                {wikiLanguages.slice(0, 3).join("·")}
                {wikiLanguages.length > 3 ? `+${wikiLanguages.length - 3}` : ""}
                <Settings className="h-2.5 w-2.5 text-zinc-400" />
              </button>
            )}
            <span className="hidden font-mono text-[10px] text-zinc-400 sm:inline">
              {isSentenceMode
                ? "click select · ↵ stack"
                : "↵ append · ⇧↵ keep open"}
            </span>
          </div>
        </div>

        {/* Append-to-existing-stack context banner */}
        {isSentenceMode && appendTargetSource && (
          <div className="flex items-center justify-between border-b border-sky-100 bg-sky-50/70 px-3.5 py-1.5 text-[11px] text-sky-900">
            <span className="inline-flex items-center gap-1.5 truncate">
              <Layers className="h-3.5 w-3.5 shrink-0 text-sky-600" />
              Adding sentences to stack:{" "}
              <strong className="truncate">{appendTargetSource.title}</strong>
            </span>
            <span className="font-mono text-[10px] text-sky-700">
              {appendTargetSource.stackEntries?.length || 0} saved
            </span>
          </div>
        )}

        {/* Results or Quick-Leads */}
        <div className="max-h-[380px] overflow-y-auto p-1.5">
          {isDirectUrl ? (
            <button
              type="button"
              onClick={() => appendMutation.mutate({ url: input.trim() })}
              className="flex w-full items-center justify-between rounded-lg bg-zinc-100 px-3 py-2.5 text-left text-xs font-medium text-zinc-900"
            >
              <span className="flex min-w-0 items-center gap-2">
                <Globe className="h-4 w-4 shrink-0 text-blue-600" />
                <span className="truncate">
                  Open &amp; append {input.trim()} to canvas
                </span>
              </span>
              <ArrowRight className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
            </button>
          ) : isSentenceMode ? (
            input.trim().length < 2 ? (
              <div className="space-y-2 p-2">
                <p className="px-1 text-[11px] font-medium text-zinc-500">
                  See how people actually use a word or phrase in real sentences
                </p>
                <div className="flex flex-wrap gap-1.5 px-1">
                  {QUICK_SENTENCE_TERMS.map((term) => (
                    <button
                      key={term}
                      type="button"
                      onClick={() => {
                        setInput(term);
                        setDebouncedQuery(term);
                      }}
                      className="inline-flex items-center gap-1 rounded-md border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-700 transition-colors hover:border-zinc-300 hover:bg-zinc-50 hover:text-zinc-950"
                    >
                      <MessageSquareQuote className="h-3 w-3 text-sky-600" />
                      {term}
                    </button>
                  ))}
                </div>
                <p className="px-1 pt-1 text-[11px] text-zinc-400">
                  Select any number of sentences to pin onto your canvas as one
                  3D stacked web note.
                </p>
              </div>
            ) : sentenceResults.length === 0 && !sentenceQuery.isFetching ? (
              <p className="py-8 text-center text-xs text-muted-foreground">
                No real-world sentences found for &ldquo;{debouncedQuery}&rdquo;.
                Try a single term or shorter phrase.
              </p>
            ) : (
              <div className="space-y-1">
                {sentenceResults.length > 0 && (
                  <div className="flex items-center justify-between px-2 py-1 text-[10.5px] text-zinc-500">
                    <span>
                      {sentenceResults.length} real sentence
                      {sentenceResults.length === 1 ? "" : "s"} found
                    </span>
                    <div className="flex items-center gap-2">
                      {selectableSentences.length > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedSentenceIds(
                              selectableSentences.map((s) => s.id)
                            )
                          }
                          className="font-medium text-zinc-600 hover:text-zinc-950"
                        >
                          Select all
                        </button>
                      )}
                      {selectedCount > 0 && (
                        <button
                          type="button"
                          onClick={() => setSelectedSentenceIds([])}
                          className="font-medium text-zinc-500 hover:text-zinc-900"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {sentenceResults.map((item, idx) => {
                  const isActive = idx === activeIdx;
                  const alreadySaved = alreadyInStackSet.has(
                    item.sentence.toLowerCase().trim()
                  );
                  const isSelected = selectedSentenceIds.includes(item.id);

                  return (
                    <div
                      key={item.id}
                      role="checkbox"
                      aria-checked={isSelected}
                      aria-disabled={alreadySaved}
                      tabIndex={0}
                      data-testid={`sentence-result-${idx}`}
                      onMouseEnter={() => setActiveIdx(idx)}
                      onClick={() => {
                        if (alreadySaved) return;
                        toggleSentenceSelection(item.id);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === " " || e.key === "Enter") {
                          e.preventDefault();
                          if (!alreadySaved) toggleSentenceSelection(item.id);
                        }
                      }}
                      className={cn(
                        "flex cursor-pointer items-start gap-2.5 rounded-lg border px-2.5 py-2 text-left transition-colors",
                        alreadySaved
                          ? "cursor-default border-transparent bg-zinc-50/70 opacity-60"
                          : isSelected
                          ? "border-sky-300 bg-sky-50/70"
                          : isActive
                          ? "border-zinc-200 bg-zinc-50"
                          : "border-transparent hover:bg-zinc-50"
                      )}
                    >
                      <span
                        className={cn(
                          "mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors",
                          alreadySaved
                            ? "border-emerald-300 bg-emerald-50 text-emerald-600"
                            : isSelected
                            ? "border-zinc-900 bg-zinc-900 text-white"
                            : "border-zinc-300 bg-white"
                        )}
                      >
                        {(isSelected || alreadySaved) && (
                          <Check className="h-2.5 w-2.5 stroke-[3]" />
                        )}
                      </span>

                      <div className="min-w-0 flex-1">
                        <p className="text-[12.5px] leading-relaxed text-zinc-800">
                          &ldquo;
                          {renderHighlightedSentence(
                            item.sentence,
                            debouncedQuery
                          )}
                          &rdquo;
                        </p>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px] text-zinc-400">
                          <span className="rounded bg-zinc-200/70 px-1.5 py-0.5 font-mono text-[9px] uppercase text-zinc-600">
                            {item.source_kind}
                          </span>
                          {item.author && (
                            <span className="font-medium text-zinc-600">
                              {item.author}
                            </span>
                          )}
                          <span className="truncate">{item.source_title}</span>
                          <span>·</span>
                          <span className="font-mono">{item.domain}</span>
                          {alreadySaved && (
                            <span className="rounded bg-emerald-100 px-1.5 py-0.5 font-medium text-emerald-700">
                              In stack
                            </span>
                          )}
                        </div>
                      </div>

                      <a
                        href={item.url}
                        target="_blank"
                        rel="noreferrer"
                        title="Open original source"
                        onClick={(e) => e.stopPropagation()}
                        className="mt-0.5 shrink-0 rounded p-1 text-zinc-400 hover:bg-zinc-200/60 hover:text-zinc-800"
                      >
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
                  );
                })}
              </div>
            )
          ) : input.trim().length < 2 ? (
            <div className="space-y-1 p-1">
              <p className="px-2 py-1 text-[11px] font-medium text-zinc-400">
                Subgoal research leads
              </p>
              {session.subgoals.map((sg, i) => (
                <button
                  key={sg.id}
                  type="button"
                  onClick={() => {
                    setInput(sg.hintQuery);
                    setDebouncedQuery(sg.hintQuery);
                  }}
                  className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-zinc-100"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-xs font-medium text-zinc-800">
                      <kbd className="rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-[10px] text-zinc-500">
                        {i + 1}
                      </kbd>
                      <span className="truncate">{sg.title}</span>
                    </div>
                    <p className="mt-0.5 truncate pl-7 text-[11px] text-zinc-400">
                      Search &ldquo;{sg.hintQuery}&rdquo;
                    </p>
                  </div>
                  <ArrowRight className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                </button>
              ))}
            </div>
          ) : results.length === 0 && !searchQuery.isFetching ? (
            <p className="py-8 text-center text-xs text-muted-foreground">
              No matches. Press Tab to switch source or paste a direct URL.
            </p>
          ) : (
            <div className="space-y-0.5">
              {results.map((item, idx) => {
                const isActive = idx === activeIdx;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onMouseEnter={() => setActiveIdx(idx)}
                    onClick={() =>
                      appendMutation.mutate({ url: item.url, keepOpen: false })
                    }
                    className={cn(
                      "flex w-full items-start justify-between gap-3 rounded-lg px-3 py-2 text-left transition-colors",
                      isActive ? "bg-zinc-100" : "hover:bg-zinc-50"
                    )}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="rounded bg-zinc-200/70 px-1.5 py-0.5 font-mono text-[9px] uppercase text-zinc-600">
                          {item.source_kind}
                        </span>
                        {item.source_kind === "wikipedia" && (
                          <span className="rounded bg-sky-100/80 px-1 py-0.5 font-mono text-[9px] font-semibold uppercase text-sky-800">
                            {extractWikiLangFromUrl(item.url)}
                          </span>
                        )}
                        <span className="truncate text-xs font-semibold text-zinc-900">
                          {item.title}
                        </span>
                      </div>
                      <p className="mt-0.5 line-clamp-2 text-[11px] text-zinc-500">
                        {item.snippet}
                      </p>
                    </div>

                    <span className="mt-0.5 inline-flex shrink-0 items-center gap-1 rounded-md border border-zinc-200 bg-white px-2 py-0.5 text-[10px] font-medium text-zinc-700">
                      <Plus className="h-3 w-3" />
                      Canvas
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Sticky Multi-Select Footer Bar for In Sentence Mode */}
        {isSentenceMode && sentenceResults.length > 0 && (
          <div className="flex items-center justify-between border-t border-zinc-200 bg-zinc-50/90 px-3.5 py-2">
            <span className="text-[11px] text-zinc-600">
              {selectedCount > 0 ? (
                <>
                  <strong className="text-zinc-900">{selectedCount}</strong>{" "}
                  sentence{selectedCount === 1 ? "" : "s"} selected
                </>
              ) : (
                "Select any sentences to stack into a web note"
              )}
            </span>

            <button
              type="button"
              disabled={selectedCount === 0}
              onClick={() => commitSelectedSentences()}
              className="inline-flex items-center gap-1.5 rounded-md bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Layers className="h-3.5 w-3.5" />
              {appendTargetSource
                ? `Add to Stack${selectedCount > 0 ? ` (${selectedCount})` : ""}`
                : `Add as Stacked Web Note${
                    selectedCount > 0 ? ` (${selectedCount})` : ""
                  }`}
            </button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
