import { getLiteratureArticle, searchLiterature } from "@/services/literatureSearch";
import {
  fetchRemotePdf,
  fetchUrlArticle,
  searchWebSources,
  type WebSearchOptions,
} from "@/services/tauriBridge";
import { ingestPdfFileToVault } from "@/lib/pdfAssets";
import type {
  AppSettings,
  ClippedArticle,
  SearchResultItem,
} from "@/types/investigation";

export type HarvestBucketKey = "all" | "overview" | "papers" | "pdfs" | "books" | "web";

export interface HarvestResultBundle {
  all: SearchResultItem[];
  overview: SearchResultItem[];
  papers: SearchResultItem[];
  pdfs: SearchResultItem[];
  books: SearchResultItem[];
  web: SearchResultItem[];
  queriesRun: string[];
}

function normalizeUrlKey(url: string): string {
  return url
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .replace(/\/+$/, "");
}

function normalizeTitleKey(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9\u00c0-\u024f]+/g, " ")
    .trim();
}

function mergeItemMetadata(
  existing: SearchResultItem,
  incoming: SearchResultItem
): SearchResultItem {
  return {
    ...existing,
    pdf_url: existing.pdf_url || incoming.pdf_url || null,
    citation_count:
      existing.citation_count != null && incoming.citation_count != null
        ? Math.max(existing.citation_count, incoming.citation_count)
        : existing.citation_count ?? incoming.citation_count ?? null,
    doi: existing.doi || incoming.doi || null,
    venue: existing.venue || incoming.venue || null,
    open_access: Boolean(existing.open_access || incoming.open_access),
    tldr: existing.tldr || incoming.tldr || null,
    openalex_id: existing.openalex_id || incoming.openalex_id || null,
    authors: existing.authors || incoming.authors || null,
    published: existing.published || incoming.published || null,
    snippet:
      (incoming.tldr && incoming.tldr.length > existing.snippet.length
        ? incoming.tldr
        : existing.snippet.length >= incoming.snippet.length
        ? existing.snippet
        : incoming.snippet),
  };
}

export function deduplicateSearchResults(
  items: SearchResultItem[]
): SearchResultItem[] {
  const result: SearchResultItem[] = [];
  const byUrl = new Map<string, number>();
  const byDoi = new Map<string, number>();
  const byTitle = new Map<string, number>();

  for (const item of items) {
    const urlKey = normalizeUrlKey(item.url);
    const doiKey = item.doi?.trim().toLowerCase() || "";
    const titleKey = normalizeTitleKey(item.title);

    const existingIdx =
      byUrl.get(urlKey) ??
      (doiKey ? byDoi.get(doiKey) : undefined) ??
      (titleKey.length >= 16 ? byTitle.get(titleKey) : undefined);

    if (existingIdx !== undefined) {
      result[existingIdx] = mergeItemMetadata(result[existingIdx], item);
    } else {
      const idx = result.length;
      result.push(item);
      byUrl.set(urlKey, idx);
      if (doiKey) byDoi.set(doiKey, idx);
      if (titleKey.length >= 16) byTitle.set(titleKey, idx);
    }
  }
  return result;
}

export function isPaperKind(kind: string): boolean {
  return (
    kind === "openalex" ||
    kind === "semantic_scholar" ||
    kind === "arxiv" ||
    kind === "literature" || kind === "Europe PMC" || kind === "Crossref"
  );
}

export function buildWebSearchOptionsFromSettings(
  appSettings: AppSettings,
  maxResultsOverride?: number
): WebSearchOptions {
  const wikiLanguages =
    appSettings.wikipediaLanguages && appSettings.wikipediaLanguages.length > 0
      ? appSettings.wikipediaLanguages
      : ["en"];
  const ep = appSettings.searchEnabledProviders || {
    wikipedia: true,
    openalex: true,
    semanticScholar: true,
    books: true,
    arxiv: true,
    literature: true,
    web: true,
  };
  return {
    wikipediaLanguages: wikiLanguages,
    maxResults: maxResultsOverride ?? appSettings.searchMaxResults ?? 8,
    enabledProviders: {
      wikipedia: ep.wikipedia !== false,
      openalex: ep.openalex !== false,
      semanticScholar: ep.semanticScholar !== false,
      books: ep.books !== false,
      arxiv: ep.arxiv !== false,
      web: ep.web !== false,
      searxngUrl: appSettings.searxngUrl?.trim() || undefined,
      useJinaReader: appSettings.useJinaReaderFallback !== false,
    },
  };
}

export async function runResearchHarvest(
  primaryQuery: string,
  secondaryQuery: string,
  appSettings: AppSettings
): Promise<HarvestResultBundle> {
  const queries = [primaryQuery.trim(), secondaryQuery.trim()].filter(
    (q, idx, arr) => q.length >= 2 && arr.indexOf(q) === idx
  );
  if (queries.length === 0) {
    return {
      all: [],
      overview: [],
      papers: [],
      pdfs: [],
      books: [],
      web: [],
      queriesRun: [],
    };
  }

  const opts = buildWebSearchOptionsFromSettings(
    appSettings,
    Math.max(8, appSettings.searchMaxResults || 8)
  );
  const allowLiterature = appSettings.searchEnabledProviders?.literature !== false;

  const queryTasks = queries.flatMap((q) => {
    const tasks: Array<Promise<SearchResultItem[]>> = [
      searchWebSources(q, "harvest", opts).catch(() => []),
    ];
    if (allowLiterature) {
      tasks.push(searchLiterature(q, 6).catch(() => []));
    }
    return tasks;
  });

  const batches = await Promise.all(queryTasks);
  const flat: SearchResultItem[] = [];
  const maxLen = Math.max(0, ...batches.map((b) => b.length));
  for (let i = 0; i < maxLen; i++) {
    for (const batch of batches) {
      if (batch[i]) flat.push(batch[i]);
    }
  }

  const deduped = deduplicateSearchResults(flat);
  const overview = deduped.filter((item) => item.source_kind === "wikipedia");
  const books = deduped.filter((item) => item.source_kind === "books");
  const web = deduped.filter(
    (item) =>
      item.source_kind === "web" ||
      (!isPaperKind(item.source_kind) &&
        item.source_kind !== "wikipedia" &&
        item.source_kind !== "books")
  );
  const papers = deduped
    .filter((item) => isPaperKind(item.source_kind))
    .sort((a, b) => {
      const scoreA = (a.pdf_url ? 250 : 0) + Math.min(a.citation_count || 0, 2000);
      const scoreB = (b.pdf_url ? 250 : 0) + Math.min(b.citation_count || 0, 2000);
      return scoreB - scoreA;
    });
  const pdfs = deduped.filter((item) => Boolean(item.pdf_url));

  return {
    all: [...overview, ...papers, ...books, ...web],
    overview,
    papers,
    pdfs,
    books,
    web,
    queriesRun: queries,
  };
}

export function buildFallbackClippedArticle(item: SearchResultItem): ClippedArticle {
  const md: string[] = ["> Search result metadata or abstract; full text was not retrieved."];
  if (item.authors) md.push(`**Authors:** ${item.authors}`);
  const metaBits = [
    item.venue ? `**Venue:** ${item.venue}` : null,
    item.published ? `**Published:** ${item.published}` : null,
    item.citation_count != null ? `**Citations:** ${item.citation_count}` : null,
    item.doi ? `**DOI:** [${item.doi}](https://doi.org/${item.doi})` : null,
  ].filter(Boolean);
  if (metaBits.length > 0) md.push(metaBits.join(" · "));
  if (item.pdf_url) {
    md.push(`**Open-Access PDF:** [Download PDF](${item.pdf_url})`);
  }
  if (item.tldr) {
    md.push("## TL;DR", item.tldr);
  }
  if (item.snippet && item.snippet !== item.tldr) {
    md.push("## Summary", item.snippet);
  }
  if (md.length === 1) {
    md.push(`Resource imported from [${item.domain}](${item.url}).`);
  }
  const markdown = md.join("\n\n");
  return {
    title: item.title,
    url: item.url,
    domain: item.domain,
    source_kind: item.source_kind,
    excerpt: (item.tldr || item.snippet || item.title).slice(0, 280),
    markdown,
    word_count: markdown.split(/\s+/).filter(Boolean).length,
    fetched_at: new Date().toISOString(),
    outbound_links: item.pdf_url
      ? [{ title: "Open-Access PDF", url: item.pdf_url }]
      : [],
  };
}

export async function clipSearchResultItem(
  item: SearchResultItem,
  useJinaReader = true
): Promise<ClippedArticle> {
  const lit = getLiteratureArticle(item);
  if (lit) return lit;

  // Semantic Scholar & some publisher pages block scraping; use metadata if fetch fails
  try {
    const fetched = await fetchUrlArticle(item.url, { useJinaReader });
    if (fetched.word_count >= 12) return fetched;
  } catch {
    // Graceful fallback to rich structured metadata card
  }
  return buildFallbackClippedArticle(item);
}

export async function downloadAndIngestRemotePdf(
  item: Pick<SearchResultItem, "title" | "pdf_url" | "url">,
  vaultPath: string | null
) {
  const targetUrl = item.pdf_url || item.url;
  const safeBase =
    item.title
      .replace(/[^a-zA-Z0-9\u00c0-\u024f _-]+/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 72) || "paper";
  const file = await fetchRemotePdf(targetUrl, `${safeBase}.pdf`);
  const saved = await ingestPdfFileToVault(file, vaultPath);
  return {
    ...saved,
    title: item.title.trim() || saved.title,
  };
}
