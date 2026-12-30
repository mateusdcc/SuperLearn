import { openPassage } from "@/plugins/passages/passageNavigation";
import { getLiteratureArticle, searchLiterature } from "@/services/literatureSearch";
import { getVisibleCardIdSet } from "@/lib/archiveUtils";
import { runCommandAction } from "@/lib/commandActions";
import {
  buildWebSearchOptionsFromSettings,
  clipSearchResultItem,
  downloadAndIngestRemotePdf,
  isPaperKind,
  runResearchHarvest,
} from "@/lib/researchHarvest";
import { ResearchHarvestView } from "./ResearchHarvestView";
import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  ArrowRight,
  BookOpenText,
  Check,
  ExternalLink,
  FileDown,
  FileText,
  FileUp,
  GitBranch,
  Globe,
  Highlighter,
  Layers,
  Link,
  Loader2,
  MessageSquareQuote,
  Plus,
  Quote,
  Search,
  Settings,
  SlidersHorizontal,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";
import { useInvestigationStore } from "@/store/useInvestigationStore";
import {
  extractWikiLangFromUrl,
  fetchPaperCitations,
  fetchUrlArticle,
  searchSentencesInContext,
  searchWebSources,
} from "@/services/tauriBridge";
import {
  searchAcrossCanvasPdfs,
  type PdfSearchMatch,
  pdfMatchReference,
} from "@/lib/pdfAssets";
import type {
  ClippedArticle,
  OmnibarSearchTab,
  PaperCitationsResponse,
  SearchResultItem,
  SentenceMatchItem,
} from "@/types/investigation";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { kernel } from "@/kernel";
import { bootstrapSuperLearnKernel } from "@/plugins";
import { cn } from "@/lib/utils";

bootstrapSuperLearnKernel();

interface ResearchOmnibarProps {
  onCardSpawned?: (cardId: string) => void;
  getDefaultSpawnPos?: () => { x: number; y: number };
}

const FILTER_TABS: { id: OmnibarSearchTab; label: string }[] = kernel.search
  .listTabs()
  .map((t) => ({ id: t.id, label: t.label }));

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
  const createPdfNode = useInvestigationStore((s) => s.createPdfNode);
  const addEvidenceEdge = useInvestigationStore((s) => s.addEvidenceEdge);
  const collapseSelectionIntoArchive = useInvestigationStore(
    (s) => s.collapseSelectionIntoArchive
  );
  const activeVaultPath = useInvestigationStore((s) => s.activeVault?.path ?? null);
  const extractPdfQuoteToNote = useInvestigationStore(
    (s) => s.extractPdfQuoteToNote
  );

  const archiveId = useInvestigationStore((s) => s.activeArchiveId);
  const canvasPdfs = useMemo(() => {
    const visible = getVisibleCardIdSet(session, archiveId);
    const stacks = new Map(session.archives.filter((archive) => archive.stack).map((archive) => [archive.id, archive]));
    for (const id of visible) {
      const stack = stacks.get(id);
      stack?.memberIds.filter((memberId) => memberId !== stack.stack?.originalId).forEach((memberId) => visible.add(memberId));
    }
    return session.pdfs.filter((pdf) => pdf.src && visible.has(pdf.id));
  }, [archiveId, session]);
  const [excludedPdfIds, setExcludedPdfIds] = useState<string[]>([]);
  const [pdfSourcesExpanded, setPdfSourcesExpanded] = useState(true);
  const [selectedPdfMatchIds, setSelectedPdfMatchIds] = useState<string[]>([]);

  const selectedPdfIdSet = useMemo(() => {
    const excluded = new Set(excludedPdfIds);
    return new Set(canvasPdfs.filter((p) => !excluded.has(p.id)).map((p) => p.id));
  }, [canvasPdfs, excludedPdfIds]);

  const togglePdfSource = (pdfId: string) => {
    setExcludedPdfIds((prev) =>
      prev.includes(pdfId) ? prev.filter((id) => id !== pdfId) : [...prev, pdfId]
    );
  };

  const wikiLanguages =
    appSettings.wikipediaLanguages && appSettings.wikipediaLanguages.length > 0
      ? appSettings.wikipediaLanguages
      : ["en"];
  const enabledProviders = appSettings.searchEnabledProviders || {
    wikipedia: true,
    openalex: true,
    semanticScholar: true,
    books: true,
    arxiv: true,
    literature: true,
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
      if (t.id === "papers") {
        return (
          enabledProviders.openalex !== false ||
          enabledProviders.semanticScholar !== false ||
          enabledProviders.arxiv !== false
        );
      }
      if (t.id === "books") return enabledProviders.books !== false;
      if (t.id === "literature") return enabledProviders.literature !== false;
      if (t.id === "arxiv") return enabledProviders.arxiv !== false;
      if (t.id === "web") return enabledProviders.web !== false;
      if (t.id === "sentences") {
        return (
          sentenceSources.wikipedia !== false ||
          sentenceSources.hackerNews !== false ||
          sentenceSources.reddit !== false
        );
      }
      if (t.id === "all" || t.id === "harvest") {
        return (
          enabledProviders.wikipedia !== false ||
          enabledProviders.openalex !== false ||
          enabledProviders.semanticScholar !== false ||
          enabledProviders.books !== false ||
          enabledProviders.arxiv !== false ||
          enabledProviders.literature !== false ||
          enabledProviders.web !== false
        );
      }
      return true;
    });
    return tabs.length > 0 ? tabs : FILTER_TABS;
  }, [enabledProviders, sentenceSources]);

  const [input, setInput] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [secondaryQuery, setSecondaryQuery] = useState("");
  const [debouncedSecondaryQuery, setDebouncedSecondaryQuery] = useState("");
  const [showSecondaryInput, setShowSecondaryInput] = useState(false);
  const [selectedHarvestIds, setSelectedHarvestIds] = useState<string[]>([]);
  const [importingPdfId, setImportingPdfId] = useState<string | null>(null);
  const [isBatchAdding, setIsBatchAdding] = useState(false);
  const [activeCitations, setActiveCitations] =
    useState<PaperCitationsResponse | null>(null);
  const [citationsLoading, setCitationsLoading] = useState(false);
  const [citationsError, setCitationsError] = useState<string | null>(null);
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
      setSelectedPdfMatchIds([]);
      setSelectedHarvestIds([]);
      setActiveCitations(null);
      setCitationsError(null);
      setTimeout(() => inputRef.current?.focus(), 30);
    }
  }, [open, seedQuery, initialTab, appSettings.defaultSearchTab, visibleTabs]);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSecondaryQuery(secondaryQuery.trim());
    }, appSettings.searchDebounceMs || 280);
    return () => clearTimeout(t);
  }, [secondaryQuery, appSettings.searchDebounceMs]);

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
      setSelectedPdfMatchIds([]);
      setSelectedHarvestIds([]);
    }, appSettings.searchDebounceMs || 280);
    return () => clearTimeout(t);
  }, [input, appSettings.searchDebounceMs]);

  const isDirectUrl =
    input.trim().startsWith("http://") || input.trim().startsWith("https://");
  const isSentenceMode = filter === "sentences";
  const isPdfSearchMode = filter === "pdfs";
  const isHarvestMode = filter === "harvest";

  const wikiLangKey = wikiLanguages.join(",");
  const providersKey = `${enabledProviders.wikipedia}-${enabledProviders.openalex}-${enabledProviders.semanticScholar}-${enabledProviders.books}-${enabledProviders.arxiv}-${enabledProviders.web}-${enabledProviders.literature}-${appSettings.searxngUrl || ""}`;
  const sentenceSourcesKey = `${sentenceSources.wikipedia}-${sentenceSources.hackerNews}-${sentenceSources.reddit}`;
  const selectedPdfKey = Array.from(selectedPdfIdSet).sort().join(",");
  const useJinaFallback = appSettings.useJinaReaderFallback !== false;

  const harvestQuery = useQuery({
    queryKey: [
      "omnibar-harvest",
      debouncedQuery,
      debouncedSecondaryQuery,
      wikiLangKey,
      appSettings.searchMaxResults,
      providersKey,
    ],
    queryFn: () =>
      runResearchHarvest(debouncedQuery, debouncedSecondaryQuery, appSettings),
    enabled:
      open &&
      isHarvestMode &&
      !isDirectUrl &&
      (debouncedQuery.length >= 2 || debouncedSecondaryQuery.length >= 2),
    staleTime: 1000 * 60 * 5,
  });

  const searchQuery = useQuery({
    queryKey: [
      "omnibar-search",
      debouncedQuery,
      filter,
      wikiLangKey,
      appSettings.searchMaxResults,
      providersKey,
    ],
    queryFn: async () => {
      const limit = appSettings.searchMaxResults;
      if (filter === "literature") return searchLiterature(debouncedQuery, limit);
      const webOpts = buildWebSearchOptionsFromSettings(appSettings, limit);
      const web = searchWebSources(
        debouncedQuery,
        filter === "sentences" || filter === "pdfs" ? "all" : filter,
        webOpts
      );
      if (filter !== "all" || enabledProviders.literature === false) return web;
      const [webResults, papers] = await Promise.allSettled([web, searchLiterature(debouncedQuery, limit)]);
      const pages = webResults.status === "fulfilled" ? webResults.value : [];
      const publications = papers.status === "fulfilled" ? papers.value : [];
      const merged = [];
      for (let index = 0; index < Math.max(pages.length, publications.length) && merged.length < limit; index++) {
        if (pages[index]) merged.push(pages[index]);
        if (publications[index]) merged.push(publications[index]);
      }
      return merged.slice(0, limit);
    },
    enabled:
      open &&
      !isSentenceMode &&
      !isPdfSearchMode &&
      !isHarvestMode &&
      !isDirectUrl &&
      debouncedQuery.length >= 2,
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

  const pdfSearchQuery = useQuery({
    queryKey: ["omnibar-pdfs", debouncedQuery, selectedPdfKey, canvasPdfs.length],
    queryFn: () =>
      searchAcrossCanvasPdfs(canvasPdfs, selectedPdfIdSet, debouncedQuery, 50),
    enabled:
      open &&
      isPdfSearchMode &&
      !isDirectUrl &&
      debouncedQuery.length >= 2 &&
      selectedPdfIdSet.size > 0,
    staleTime: 1000 * 60 * 2,
  });

  const appendMutation = useMutation({
    mutationFn: async (params: {
      url: string;
      keepOpen?: boolean;
      clipped?: ClippedArticle;
      item?: SearchResultItem;
    }) => {
      const article = params.clipped
        ? params.clipped
        : params.item
        ? await clipSearchResultItem(params.item, useJinaFallback)
        : await fetchUrlArticle(params.url, { useJinaReader: useJinaFallback });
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

  const handleImportRemotePdf = async (item: SearchResultItem) => {
    if (!item.pdf_url) return;
    setImportingPdfId(item.id);
    try {
      const saved = await downloadAndIngestRemotePdf(item, activeVaultPath);
      const basePos = spawnPos || getDefaultSpawnPos?.();
      const parentId =
        appSettings.searchAutoLinkToSelected !== false &&
        !spawnPos &&
        selectedCanvasIds.length === 1 &&
        session.sources.some((s) => s.id === selectedCanvasIds[0])
          ? selectedCanvasIds[0]
          : undefined;
      const created = createPdfNode({
        title: saved.title,
        src: saved.src,
        fileName: saved.fileName,
        pageCount: saved.pageCount,
        extractedText: saved.extractedText,
        x: basePos?.x,
        y: basePos?.y,
      });
      if (parentId) {
        addEvidenceEdge(parentId, created.id, "CITES", "PDF");
      }
      toast.success(`Imported open-access PDF "${created.title}" (${saved.pageCount}p)`);
      onCardSpawned?.(created.id);
      if (!appSettings.searchKeepOpenAfterAdd && !isHarvestMode) {
        setOpen(false);
        setInput("");
      }
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Could not download open-access PDF"
      );
    } finally {
      setImportingPdfId(null);
    }
  };

  const handleOpenCitationsForItem = async (item: SearchResultItem) => {
    const identifier = item.openalex_id || item.doi || item.url || item.title;
    setCitationsLoading(true);
    setCitationsError(null);
    setActiveCitations(null);
    try {
      const res = await fetchPaperCitations(identifier, 12);
      setActiveCitations(res);
    } catch (err) {
      setCitationsError(
        err instanceof Error ? err.message : "Could not load citation graph"
      );
    } finally {
      setCitationsLoading(false);
    }
  };

  const handleBatchAddHarvest = async (
    items: SearchResultItem[],
    asArchive: boolean
  ) => {
    if (items.length === 0) return;
    setIsBatchAdding(true);
    try {
      const basePos = spawnPos || getDefaultSpawnPos?.() || { x: 240, y: 160 };
      const parentId =
        !asArchive &&
        appSettings.searchAutoLinkToSelected !== false &&
        !spawnPos &&
        selectedCanvasIds.length === 1 &&
        session.sources.some((s) => s.id === selectedCanvasIds[0])
          ? selectedCanvasIds[0]
          : undefined;

      const spawnedIds: string[] = [];
      const cols = Math.min(3, Math.max(1, Math.ceil(Math.sqrt(items.length))));
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        const col = i % cols;
        const row = Math.floor(i / cols);
        const pos = {
          x: basePos.x + col * 430,
          y: basePos.y + row * 380,
        };
        const article = await clipSearchResultItem(item, useJinaFallback);
        const created = spawnBrowserCardFromArticle(
          article,
          i === 0 ? parentId : undefined,
          pos
        );
        spawnedIds.push(created.id);
      }

      if (asArchive && spawnedIds.length > 0) {
        const topic = debouncedQuery || input.trim() || "Research Harvest";
        const archive = collapseSelectionIntoArchive(
          spawnedIds,
          `Harvest: ${topic}`
        );
        if (archive) {
          onCardSpawned?.(archive.id);
          toast.success(
            `Harvested ${spawnedIds.length} resources into archive "${archive.title}"`
          );
        } else {
          onCardSpawned?.(spawnedIds[0]);
        }
      } else if (spawnedIds.length > 0) {
        onCardSpawned?.(spawnedIds[0]);
        toast.success(
          `Added ${spawnedIds.length} harvested resource${
            spawnedIds.length === 1 ? "" : "s"
          } to canvas`
        );
      }

      setSelectedHarvestIds([]);
      if (!appSettings.searchKeepOpenAfterAdd) {
        setOpen(false);
        setInput("");
      }
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Could not harvest selected resources"
      );
    } finally {
      setIsBatchAdding(false);
    }
  };

  const results = searchQuery.data || [];
  const sentenceResults = sentenceQuery.data || [];
  const pdfResults = pdfSearchQuery.data || [];

  const jumpToPdfMatch = (match: PdfSearchMatch) => {
    setOpen(false);
    openPassage(pdfMatchReference(match));
    toast.success(`Jumped to "${match.pdfTitle}" · p. ${match.page}`);
  };

  const togglePdfMatchSelection = (id: string) => {
    setSelectedPdfMatchIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const commitSelectedPdfMatches = (explicitItems?: PdfSearchMatch[]) => {
    const picked =
      explicitItems ??
      pdfResults.filter((m) => selectedPdfMatchIds.includes(m.id));
    if (picked.length === 0) return;
    let lastCreatedId: string | null = null;
    for (const m of picked) {
      const created = extractPdfQuoteToNote(m.pdfId, m.page, m.excerpt, { highlightId: m.highlightId, offset: m.matchOffset, length: m.matchLength });
      if (created) lastCreatedId = created.id;
    }
    if (lastCreatedId) onCardSpawned?.(lastCreatedId);
    toast.success(
      `Extracted ${picked.length} PDF passage${picked.length === 1 ? "" : "s"} to linked note${picked.length === 1 ? "" : "s"}`
    );
    setOpen(false);
    setInput("");
    setSelectedPdfMatchIds([]);
  };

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
      : isPdfSearchMode
      ? pdfResults.length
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

      if (isPdfSearchMode) {
        if (selectedPdfMatchIds.length > 0) {
          commitSelectedPdfMatches();
        } else if (pdfResults[activeIdx]) {
          jumpToPdfMatch(pdfResults[activeIdx]);
        } else if (input.trim().length >= 2) {
          setDebouncedQuery(input.trim());
        }
        return;
      }

      if (isHarvestMode) {
        if (input.trim().length >= 2) {
          setDebouncedQuery(input.trim());
        }
        return;
      }

      if (results[activeIdx]) {
        appendMutation.mutate({
          url: results[activeIdx].url,
          clipped: getLiteratureArticle(results[activeIdx]),
          item: results[activeIdx],
          keepOpen: e.shiftKey,
        });
      } else if (input.trim().length >= 2) {
        setDebouncedQuery(input.trim());
      }
    }
  };

  const isBusy =
    appendMutation.isPending ||
    isBatchAdding ||
    Boolean(importingPdfId) ||
    (isHarvestMode
      ? harvestQuery.isFetching
      : isSentenceMode
      ? sentenceQuery.isFetching
      : isPdfSearchMode
      ? pdfSearchQuery.isFetching
      : searchQuery.isFetching);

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
        className={cn(
          "gap-0 overflow-hidden p-0",
          isHarvestMode ? "max-w-2xl" : "max-w-xl"
        )}
        aria-describedby={undefined}
      >
        <DialogTitle className="sr-only">Research Browser Omnibar</DialogTitle>

        {/* Omnibar Input */}
        <div className="flex items-center gap-2.5 border-b border-border px-3.5 py-2.5 pr-10">
          {isBusy ? (
            <Loader2 className="h-4 w-4 shrink-0 animate-spin text-zinc-500" />
          ) : isDirectUrl ? (
            <Link className="h-4 w-4 shrink-0 text-blue-600" />
          ) : isHarvestMode ? (
            <Sparkles className="h-4 w-4 shrink-0 text-indigo-600" />
          ) : isSentenceMode ? (
            <MessageSquareQuote className="h-4 w-4 shrink-0 text-sky-600" />
          ) : isPdfSearchMode ? (
            <BookOpenText className="h-4 w-4 shrink-0 text-rose-600" />
          ) : (
            <Search className="h-4 w-4 shrink-0 text-zinc-400" />
          )}

          <input
            ref={inputRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={
              isHarvestMode
                ? "Harvest a topic across Wikipedia, OpenAlex, Semantic Scholar, Books & Web..."
                : isSentenceMode
                ? "Find real sentences using a word (e.g. anhedonia)..."
                : isPdfSearchMode
                ? "Search across every page of the PDFs on this canvas..."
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
          <div className="flex shrink-0 flex-col items-end gap-1.5">
            {isPdfSearchMode && canvasPdfs.length > 0 && (
              <button
                type="button"
                aria-label="Toggle PDF source filter"
                aria-expanded={pdfSourcesExpanded}
                title="Select or unselect which PDFs on this canvas to search"
                onClick={() => setPdfSourcesExpanded((v) => !v)}
                className={cn(
                  "inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[10px] font-medium transition-colors",
                  pdfSourcesExpanded
                    ? "border-rose-300 bg-rose-50 text-rose-800"
                    : "border-zinc-200 bg-white text-zinc-600 hover:border-zinc-400 hover:text-zinc-950"
                )}
              >
                <SlidersHorizontal className="h-2.5 w-2.5" />
                {selectedPdfIdSet.size}/{canvasPdfs.length} PDFs
              </button>
            )}
            <span className="hidden font-mono text-[10px] text-zinc-400 sm:inline">
              {isHarvestMode
                ? "multi-select · 1-click PDF"
                : isSentenceMode
                ? "click select · ↵ stack"
                : isPdfSearchMode
                ? "↵ jump to page · click to pin"
                : "↵ append · ⇧↵ keep open"}
            </span>
            {(filter === "wikipedia" || filter === "all" || filter === "sentences" || filter === "harvest") && (
              <button
                type="button"
                title="Configure Wikipedia languages & search settings"
                onClick={() => runCommandAction("openSearchSettings")}
                className="inline-flex items-center gap-1 rounded border border-zinc-200 bg-white px-1.5 py-0.5 font-mono text-[10px] font-medium uppercase text-zinc-600 transition-colors hover:border-zinc-400 hover:text-zinc-950"
              >
                <Globe className="h-2.5 w-2.5 text-zinc-400" />
                {wikiLanguages.slice(0, 3).join("·")}
                {wikiLanguages.length > 3 ? `+${wikiLanguages.length - 3}` : ""}
                <Settings className="h-2.5 w-2.5 text-zinc-400" />
              </button>
            )}

          </div>
        </div>

        {/* Per-PDF Source Selector Strip (for book-based research across multiple PDFs) */}
        {isPdfSearchMode && canvasPdfs.length > 0 && pdfSourcesExpanded && (
          <div
            data-testid="pdf-search-sources-bar"
            className="flex flex-wrap items-center gap-1.5 border-b border-rose-100 bg-rose-50/40 px-3.5 py-2"
          >
            <span className="mr-0.5 text-[10px] font-semibold uppercase tracking-wider text-rose-700/80">
              Sources:
            </span>
            {canvasPdfs.map((pdf) => {
              const included = selectedPdfIdSet.has(pdf.id);
              return (
                <button
                  key={pdf.id}
                  type="button"
                  aria-pressed={included}
                  aria-label={`Filter PDF source ${pdf.title}`}
                  onClick={() => togglePdfSource(pdf.id)}
                  className={cn(
                    "inline-flex max-w-[200px] items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors",
                    included
                      ? "border-rose-300 bg-white text-zinc-900 shadow-2xs"
                      : "border-zinc-200 bg-zinc-100/70 text-zinc-400 line-through hover:text-zinc-600"
                  )}
                >
                  <span
                    className={cn(
                      "flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded border",
                      included
                        ? "border-rose-600 bg-rose-600 text-white"
                        : "border-zinc-300 bg-white"
                    )}
                  >
                    {included && <Check className="h-2.5 w-2.5 stroke-[3]" />}
                  </span>
                  <span className="truncate">{pdf.title || pdf.fileName}</span>
                  <span className="shrink-0 font-mono text-[9.5px] text-zinc-400">
                    {pdf.pageCount}p
                  </span>
                </button>
              );
            })}
            {canvasPdfs.length > 1 && (
              <div className="ml-auto flex items-center gap-1.5 text-[10px]">
                <button
                  type="button"
                  onClick={() => setExcludedPdfIds([])}
                  className="font-medium text-rose-700 hover:underline"
                >
                  All
                </button>
                <span className="text-zinc-300">·</span>
                <button
                  type="button"
                  onClick={() =>
                    setExcludedPdfIds(canvasPdfs.map((p) => p.id))
                  }
                  className="font-medium text-zinc-500 hover:text-zinc-900 hover:underline"
                >
                  None
                </button>
              </div>
            )}
          </div>
        )}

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
        {isHarvestMode && !isDirectUrl ? (
          <ResearchHarvestView
            query={debouncedQuery || input.trim()}
            secondaryQuery={secondaryQuery}
            onSecondaryQueryChange={setSecondaryQuery}
            showSecondaryInput={showSecondaryInput}
            onToggleSecondaryInput={setShowSecondaryInput}
            bundle={harvestQuery.data}
            isLoading={harvestQuery.isFetching}
            selectedIds={selectedHarvestIds}
            onToggleSelect={(id) =>
              setSelectedHarvestIds((prev) =>
                prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
              )
            }
            onSelectIds={setSelectedHarvestIds}
            onClearSelection={() => setSelectedHarvestIds([])}
            onAppendSingle={(item) =>
              appendMutation.mutate({
                url: item.url,
                clipped: getLiteratureArticle(item),
                item,
                keepOpen: true,
              })
            }
            onImportPdf={handleImportRemotePdf}
            importingPdfId={importingPdfId}
            onOpenCitations={handleOpenCitationsForItem}
            activeCitations={activeCitations}
            citationsLoading={citationsLoading}
            citationsError={citationsError}
            onCloseCitations={() => {
              setActiveCitations(null);
              setCitationsError(null);
            }}
            onBatchAddToCanvas={handleBatchAddHarvest}
            isBatchAdding={isBatchAdding}
            onPickLead={(lead) => {
              setInput(lead);
              setDebouncedQuery(lead);
            }}
            subgoalLeads={session.subgoals}
          />
        ) : (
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
          ) : isPdfSearchMode ? (
            canvasPdfs.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-2.5 py-8 text-center">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-rose-200 bg-rose-50 text-rose-600">
                  <FileText className="h-5 w-5" />
                </div>
                <div>
                  <p className="text-xs font-semibold text-zinc-900">
                    No loaded PDFs on this canvas yet
                  </p>
                  <p className="mt-0.5 text-[11px] text-zinc-500">
                    Drop a .pdf onto the canvas or upload one to search across every page.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    window.dispatchEvent(new CustomEvent("superlearn:add-pdf"));
                  }}
                  className="inline-flex items-center gap-1.5 rounded-md bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-zinc-800"
                >
                  <FileUp className="h-3.5 w-3.5" />
                  Upload PDF to Canvas
                </button>
              </div>
            ) : selectedPdfIdSet.size === 0 ? (
              <p className="py-8 text-center text-xs text-muted-foreground">
                All PDF sources are unselected. Click any PDF above to include it in search.
              </p>
            ) : input.trim().length < 2 ? (
              <div className="space-y-2 p-2.5">
                <p className="text-[11px] font-medium text-zinc-500">
                  Searching {selectedPdfIdSet.size} of {canvasPdfs.length} PDF
                  {canvasPdfs.length === 1 ? "" : "s"} on this canvas — type a concept,
                  author, or phrase to search every page &amp; highlight.
                </p>
                <div className="space-y-1">
                  {canvasPdfs
                    .filter((p) => selectedPdfIdSet.has(p.id))
                    .map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() =>
                          jumpToPdfMatch({
                            id: `open-${p.id}`,
                            pdfId: p.id,
                            pdfTitle: p.title,
                            fileName: p.fileName,
                            page: p.currentPage || 1,
                            excerpt: "",
                          })
                        }
                        className="flex w-full items-center justify-between rounded-lg border border-zinc-100 bg-white px-2.5 py-1.5 text-left text-xs hover:border-zinc-200 hover:bg-zinc-50"
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <FileText className="h-3.5 w-3.5 shrink-0 text-rose-600" />
                          <span className="truncate font-medium text-zinc-800">
                            {p.title}
                          </span>
                        </span>
                        <span className="shrink-0 font-mono text-[10px] text-zinc-400">
                          p.{p.currentPage || 1}/{p.pageCount} · {(p.highlights || []).length} hl
                        </span>
                      </button>
                    ))}
                </div>
              </div>
            ) : pdfResults.length === 0 && !pdfSearchQuery.isFetching ? (
              <p className="py-8 text-center text-xs text-muted-foreground">
                No matches for &ldquo;{debouncedQuery}&rdquo; across the selected PDFs.
              </p>
            ) : (
              <div className="space-y-1">
                {pdfResults.length > 0 && (
                  <div className="flex items-center justify-between px-2 py-1 text-[10.5px] text-zinc-500">
                    <span>
                      {pdfResults.length} passage
                      {pdfResults.length === 1 ? "" : "s"} found across{" "}
                      {selectedPdfIdSet.size} PDF
                      {selectedPdfIdSet.size === 1 ? "" : "s"}
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedPdfMatchIds(pdfResults.map((m) => m.id))
                        }
                        className="font-medium text-zinc-600 hover:text-zinc-950"
                      >
                        Select all
                      </button>
                      {selectedPdfMatchIds.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setSelectedPdfMatchIds([])}
                          className="font-medium text-zinc-500 hover:text-zinc-900"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {pdfResults.map((match, idx) => {
                  const isActive = idx === activeIdx;
                  const isSelected = selectedPdfMatchIds.includes(match.id);
                  return (
                    <div
                      key={match.id}
                      data-testid={`pdf-search-result-${idx}`}
                      onMouseEnter={() => setActiveIdx(idx)}
                      className={cn(
                        "flex items-start gap-2.5 rounded-lg border px-2.5 py-2 text-left transition-colors",
                        isSelected
                          ? "border-rose-300 bg-rose-50/60"
                          : isActive
                          ? "border-zinc-200 bg-zinc-50"
                          : "border-transparent hover:bg-zinc-50"
                      )}
                    >
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={isSelected}
                        aria-label={`Select passage from ${match.pdfTitle} page ${match.page}`}
                        onClick={() => togglePdfMatchSelection(match.id)}
                        className={cn(
                          "mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors",
                          isSelected
                            ? "border-zinc-900 bg-zinc-900 text-white"
                            : "border-zinc-300 bg-white hover:border-zinc-500"
                        )}
                      >
                        {isSelected && <Check className="h-2.5 w-2.5 stroke-[3]" />}
                      </button>

                      <div
                        className="min-w-0 flex-1 cursor-pointer"
                        onClick={() => jumpToPdfMatch(match)}
                      >
                        <p className="text-[12.5px] leading-relaxed text-zinc-800">
                          {renderHighlightedSentence(match.excerpt, debouncedQuery)}
                        </p>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px] text-zinc-400">
                          <span className="inline-flex items-center gap-1 rounded bg-rose-100/80 px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-rose-800">
                            p. {match.page}
                          </span>
                          {match.isHighlight && (
                            <span className="inline-flex items-center gap-0.5 rounded bg-amber-100 px-1.5 py-0.5 font-medium text-amber-800">
                              <Highlighter className="h-2.5 w-2.5" />
                              Highlight
                            </span>
                          )}
                          <span className="truncate font-medium text-zinc-600">
                            {match.pdfTitle}
                          </span>
                        </div>
                      </div>

                      <div className="flex shrink-0 flex-col gap-1">
                        <button
                          type="button"
                          onClick={() => jumpToPdfMatch(match)}
                          className="inline-flex items-center gap-1 rounded-md border border-zinc-200 bg-white px-2 py-0.5 text-[10px] font-medium text-zinc-700 hover:border-zinc-400 hover:text-zinc-950"
                        >
                          Open p.{match.page}
                        </button>
                        <button
                          type="button"
                          onClick={() => commitSelectedPdfMatches([match])}
                          className="inline-flex items-center gap-1 rounded-md border border-zinc-200 bg-white px-2 py-0.5 text-[10px] font-medium text-zinc-600 hover:border-zinc-400 hover:text-zinc-950"
                        >
                          <Quote className="h-2.5 w-2.5" />
                          To Note
                        </button>
                      </div>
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
          ) : searchQuery.isError ? (
            <p role="alert" className="py-8 text-center text-xs text-muted-foreground">
              {searchQuery.error.message}
            </p>
          ) : results.length === 0 && !searchQuery.isFetching ? (
            <p className="py-8 text-center text-xs text-muted-foreground">
              No matches. Press Tab to switch source or paste a direct URL.
            </p>
          ) : (
            <div className="space-y-0.5">
              {results.map((item, idx) => {
                const isActive = idx === activeIdx;
                const showExtras =
                  Boolean(item.pdf_url) ||
                  isPaperKind(item.source_kind) ||
                  item.source_kind === "books";
                return (
                  <div
                    key={item.id}
                    onMouseEnter={() => setActiveIdx(idx)}
                    className={cn(
                      "flex w-full items-start justify-between gap-2 rounded-lg px-2 py-1.5 transition-colors",
                      isActive ? "bg-zinc-100" : "hover:bg-zinc-50"
                    )}
                  >
                    <button
                      type="button"
                      onClick={() =>
                        appendMutation.mutate({
                          url: item.url,
                          clipped: getLiteratureArticle(item),
                          item,
                          keepOpen: false,
                        })
                      }
                      className="flex min-w-0 flex-1 items-start justify-between gap-3 px-1 py-0.5 text-left"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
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
                          {item.published && item.source_kind !== "wikipedia" && (
                            <span className="font-mono text-[9.5px] text-zinc-400">
                              {item.published.slice(0, 4)}
                            </span>
                          )}
                          {item.citation_count != null && item.source_kind !== "books" && (
                            <span className="rounded bg-amber-50 px-1 py-0.5 font-mono text-[9px] font-medium text-amber-800">
                              {item.citation_count.toLocaleString()} cites
                            </span>
                          )}
                        </div>
                        {item.authors && (
                          <p className="mt-0.5 truncate text-[10px] text-zinc-500">
                            {[item.authors, item.venue].filter(Boolean).join(" · ")}
                          </p>
                        )}
                        <p className="mt-0.5 line-clamp-2 text-[11px] text-zinc-500">
                          {item.tldr ? `TL;DR: ${item.tldr}` : item.snippet}
                        </p>
                      </div>

                      {!showExtras && (
                        <span className="mt-0.5 inline-flex shrink-0 items-center gap-1 rounded-md border border-zinc-200 bg-white px-2 py-0.5 text-[10px] font-medium text-zinc-700">
                          <Plus className="h-3 w-3" />
                          Canvas
                        </span>
                      )}
                    </button>

                    {showExtras && (
                      <div className="mt-0.5 flex shrink-0 items-center gap-1">
                        {item.pdf_url && (
                          <button
                            type="button"
                            disabled={Boolean(importingPdfId)}
                            onClick={() => handleImportRemotePdf(item)}
                            title="Import open-access PDF into a PDF node"
                            className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
                          >
                            {importingPdfId === item.id ? (
                              <Loader2 className="h-2.5 w-2.5 animate-spin" />
                            ) : (
                              <FileDown className="h-2.5 w-2.5" />
                            )}
                            PDF
                          </button>
                        )}
                        {isPaperKind(item.source_kind) && (
                          <button
                            type="button"
                            title="Explore citation graph"
                            onClick={() => {
                              setFilter("harvest");
                              void handleOpenCitationsForItem(item);
                            }}
                            className="inline-flex items-center gap-1 rounded-md border border-zinc-200 bg-white px-1.5 py-0.5 text-[10px] font-medium text-zinc-600 hover:border-zinc-400 hover:text-zinc-950"
                          >
                            <GitBranch className="h-2.5 w-2.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            appendMutation.mutate({
                              url: item.url,
                              clipped: getLiteratureArticle(item),
                              item,
                              keepOpen: false,
                            })
                          }
                          className="inline-flex items-center gap-1 rounded-md border border-zinc-200 bg-white px-2 py-0.5 text-[10px] font-medium text-zinc-700 hover:border-zinc-400 hover:text-zinc-950"
                        >
                          <Plus className="h-3 w-3" />
                          Canvas
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
        )}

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
        {/* Sticky Multi-Select Footer Bar for PDFs in Here Mode */}
        {isPdfSearchMode && pdfResults.length > 0 && (
          <div className="flex items-center justify-between border-t border-zinc-200 bg-zinc-50/90 px-3.5 py-2">
            <span className="text-[11px] text-zinc-600">
              {selectedPdfMatchIds.length > 0 ? (
                <>
                  <strong className="text-zinc-900">
                    {selectedPdfMatchIds.length}
                  </strong>{" "}
                  passage{selectedPdfMatchIds.length === 1 ? "" : "s"} selected
                </>
              ) : (
                "Click any passage to jump to that page, or select passages to pin as Quote Notes"
              )}
            </span>

            <button
              type="button"
              disabled={selectedPdfMatchIds.length === 0}
              onClick={() => commitSelectedPdfMatches()}
              className="inline-flex items-center gap-1.5 rounded-md bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Quote className="h-3.5 w-3.5" />
              Pin as Quote Note{selectedPdfMatchIds.length > 1 ? "s" : ""}
              {selectedPdfMatchIds.length > 0
                ? ` (${selectedPdfMatchIds.length})`
                : ""}
            </button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
