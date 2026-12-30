import type {
  ClippedArticle,
  PaperCitationsResponse,
  SearchResultItem,
} from "@/types/investigation";
import { domainFromUrl } from "./webSearchHelpers";

function reconstructInvertedAbstract(
  inverted: Record<string, number[]> | null | undefined
): string | null {
  if (!inverted || typeof inverted !== "object") return null;
  const pairs: Array<[number, string]> = [];
  for (const [word, positions] of Object.entries(inverted)) {
    if (!Array.isArray(positions)) continue;
    for (const pos of positions) {
      if (typeof pos === "number") pairs.push([pos, word]);
    }
  }
  if (pairs.length === 0) return null;
  pairs.sort((a, b) => a[0] - b[0]);
  return pairs
    .map(([, word]) => word)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

export function extractOpenAlexShortId(raw: string): string | null {
  const seg = raw.trim().replace(/\/+$/, "").split("/").pop() || "";
  const upper = seg.toUpperCase();
  return /^W\d{3,}$/.test(upper) ? upper : null;
}

function cleanDoi(raw?: string | null): string | null {
  if (!raw) return null;
  const stripped = raw
    .trim()
    .replace(/^https?:\/\/(dx\.)?doi\.org\//i, "")
    .replace(/^doi:/i, "")
    .trim();
  return stripped.includes("/") && stripped.length >= 5 ? stripped : null;
}

interface OpenAlexWork {
  id?: string;
  display_name?: string;
  title?: string;
  doi?: string;
  publication_year?: number;
  publication_date?: string;
  cited_by_count?: number;
  open_access?: { is_oa?: boolean; oa_url?: string };
  best_oa_location?: { pdf_url?: string; landing_page_url?: string };
  primary_location?: {
    pdf_url?: string;
    landing_page_url?: string;
    source?: { display_name?: string };
  };
  authorships?: Array<{ author?: { display_name?: string } }>;
  abstract_inverted_index?: Record<string, number[]>;
  referenced_works?: string[];
  topics?: Array<{ display_name?: string }>;
  concepts?: Array<{ display_name?: string }>;
}

function parseOpenAlexWork(work: OpenAlexWork, idx: number): SearchResultItem | null {
  const title = (work.display_name || work.title || "").replace(/\s+/g, " ").trim();
  if (!title) return null;
  const shortId = work.id ? extractOpenAlexShortId(work.id) : null;
  const doi = cleanDoi(work.doi);
  const pdfUrl =
    [work.best_oa_location?.pdf_url, work.primary_location?.pdf_url].find(
      (u): u is string => Boolean(u && /^https?:\/\//i.test(u))
    ) || null;
  const oaUrl =
    [
      work.open_access?.oa_url,
      work.best_oa_location?.landing_page_url,
      work.primary_location?.landing_page_url,
    ].find((u): u is string => Boolean(u && /^https?:\/\//i.test(u))) || null;

  const url = shortId
    ? `https://openalex.org/${shortId}`
    : oaUrl || (doi ? `https://doi.org/${doi}` : null);
  if (!url) return null;

  const authorsList = (work.authorships || [])
    .map((a) => a.author?.display_name)
    .filter((n): n is string => Boolean(n))
    .slice(0, 4);
  const authors = authorsList.length > 0 ? authorsList.join(", ") : null;
  const published =
    work.publication_date?.slice(0, 10) ||
    (work.publication_year ? String(work.publication_year) : null);
  const venue = work.primary_location?.source?.display_name?.trim() || null;
  const citationCount =
    typeof work.cited_by_count === "number" ? work.cited_by_count : null;
  const abstractText = reconstructInvertedAbstract(work.abstract_inverted_index);
  const snippet =
    abstractText?.slice(0, 320) ||
    [
      authors,
      venue,
      published,
      citationCount !== null ? `${citationCount} citations` : null,
    ]
      .filter(Boolean)
      .join(" · ");

  return {
    id: `openalex-${shortId || idx}`,
    title,
    url,
    snippet,
    source_kind: "openalex",
    domain: oaUrl ? domainFromUrl(oaUrl) : "openalex.org",
    authors,
    published,
    pdf_url: pdfUrl,
    citation_count: citationCount,
    doi,
    venue,
    open_access: Boolean(work.open_access?.is_oa || pdfUrl),
    tldr: null,
    openalex_id: shortId,
  };
}

export async function searchOpenAlexInBrowser(
  query: string,
  maxResults = 8
): Promise<SearchResultItem[]> {
  const encoded = encodeURIComponent(query.trim());
  if (!encoded) return [];
  try {
    const perPage = Math.max(3, Math.min(25, maxResults));
    const resp = await fetch(
      `https://api.openalex.org/works?search=${encoded}&per-page=${perPage}&select=id,display_name,doi,publication_year,publication_date,cited_by_count,open_access,best_oa_location,primary_location,authorships,abstract_inverted_index`
    );
    if (!resp.ok) return [];
    const data = (await resp.json()) as { results?: OpenAlexWork[] };
    return (data.results || [])
      .map((w, i) => parseOpenAlexWork(w, i))
      .filter((x): x is SearchResultItem => Boolean(x));
  } catch {
    return [];
  }
}

export async function searchSemanticScholarInBrowser(
  query: string,
  maxResults = 8
): Promise<SearchResultItem[]> {
  const encoded = encodeURIComponent(query.trim());
  if (!encoded) return [];
  try {
    const limit = Math.max(3, Math.min(20, maxResults));
    const fields =
      "paperId,title,abstract,tldr,authors,year,citationCount,isOpenAccess,openAccessPdf,url,externalIds,venue";
    const resp = await fetch(
      `https://api.semanticscholar.org/graph/v1/paper/search?query=${encoded}&limit=${limit}&fields=${fields}`
    );
    if (!resp.ok) return [];
    const json = (await resp.json()) as {
      data?: Array<{
        paperId?: string;
        title?: string;
        abstract?: string;
        tldr?: { text?: string };
        authors?: Array<{ name?: string }>;
        year?: number;
        citationCount?: number;
        isOpenAccess?: boolean;
        openAccessPdf?: { url?: string };
        url?: string;
        externalIds?: { DOI?: string };
        venue?: string;
      }>;
    };
    const out: SearchResultItem[] = [];
    for (const [idx, paper] of (json.data || []).entries()) {
      const title = (paper.title || "").replace(/\s+/g, " ").trim();
      if (!title) continue;
      const url =
        paper.url && /^https?:\/\//i.test(paper.url)
          ? paper.url
          : paper.paperId
          ? `https://www.semanticscholar.org/paper/${paper.paperId}`
          : null;
      if (!url) continue;
      const pdfUrl =
        paper.openAccessPdf?.url && /^https?:\/\//i.test(paper.openAccessPdf.url)
          ? paper.openAccessPdf.url
          : null;
      const tldr = paper.tldr?.text?.replace(/\s+/g, " ").trim() || null;
      const authorsList = (paper.authors || [])
        .map((a) => a.name)
        .filter((n): n is string => Boolean(n))
        .slice(0, 4);
      const authors = authorsList.length > 0 ? authorsList.join(", ") : null;
      const published = paper.year ? String(paper.year) : null;
      const venue = paper.venue?.trim() || null;
      const snippet =
        tldr ||
        paper.abstract?.replace(/\s+/g, " ").trim().slice(0, 320) ||
        [authors, venue, published].filter(Boolean).join(" · ");

      out.push({
        id: `s2-${paper.paperId || idx}`,
        title,
        url,
        snippet,
        source_kind: "semantic_scholar",
        domain: domainFromUrl(url),
        authors,
        published,
        pdf_url: pdfUrl,
        citation_count:
          typeof paper.citationCount === "number" ? paper.citationCount : null,
        doi: cleanDoi(paper.externalIds?.DOI),
        venue,
        open_access: Boolean(pdfUrl || paper.isOpenAccess),
        tldr,
        openalex_id: null,
      });
    }
    return out;
  } catch {
    return [];
  }
}

export async function searchOpenLibraryInBrowser(
  query: string,
  maxResults = 8
): Promise<SearchResultItem[]> {
  const encoded = encodeURIComponent(query.trim());
  if (!encoded) return [];
  try {
    const limit = Math.max(3, Math.min(20, maxResults));
    const resp = await fetch(
      `https://openlibrary.org/search.json?q=${encoded}&limit=${limit}&fields=key,title,author_name,first_publish_year,publisher,subject,edition_count,has_fulltext`
    );
    if (!resp.ok) return [];
    const data = (await resp.json()) as {
      docs?: Array<{
        key?: string;
        title?: string;
        author_name?: string[];
        first_publish_year?: number;
        publisher?: string[];
        subject?: string[];
        edition_count?: number;
        has_fulltext?: boolean;
      }>;
    };
    const out: SearchResultItem[] = [];
    for (const [idx, doc] of (data.docs || []).entries()) {
      const title = (doc.title || "").replace(/\s+/g, " ").trim();
      if (!title || !doc.key) continue;
      const authors = doc.author_name?.slice(0, 4).join(", ") || null;
      const published = doc.first_publish_year ? String(doc.first_publish_year) : null;
      const subjects = doc.subject?.slice(0, 5).join(", ");
      const snippet = [
        authors,
        published ? `First published ${published}` : null,
        doc.edition_count ? `${doc.edition_count} editions` : null,
        subjects ? `Subjects: ${subjects}` : null,
      ]
        .filter(Boolean)
        .join(" · ");

      out.push({
        id: `book-${doc.key.replace(/^\/+/, "").replace(/\//g, "-") || idx}`,
        title,
        url: `https://openlibrary.org${doc.key}`,
        snippet: snippet || "Book entry on Open Library",
        source_kind: "books",
        domain: "openlibrary.org",
        authors,
        published,
        pdf_url: null,
        citation_count: doc.edition_count ?? null,
        doi: null,
        venue: doc.publisher?.[0] || "Book · Open Library",
        open_access: Boolean(doc.has_fulltext),
        tldr: null,
        openalex_id: null,
      });
    }
    return out;
  } catch {
    return [];
  }
}

export async function searchSearXngInBrowser(
  baseUrl: string,
  query: string,
  maxResults = 8
): Promise<SearchResultItem[]> {
  const cleanBase = baseUrl.trim().replace(/\/+$/, "");
  if (!/^https?:\/\//i.test(cleanBase) || !query.trim()) return [];
  try {
    const resp = await fetch(
      `${cleanBase}/search?q=${encodeURIComponent(query.trim())}&format=json`
    );
    if (!resp.ok) return [];
    const data = (await resp.json()) as {
      results?: Array<{
        title?: string;
        url?: string;
        content?: string;
        publishedDate?: string;
        engine?: string;
      }>;
    };
    const out: SearchResultItem[] = [];
    for (const [idx, item] of (data.results || []).slice(0, maxResults).entries()) {
      const title = (item.title || "").replace(/\s+/g, " ").trim();
      const url = (item.url || "").trim();
      if (!title || !/^https?:\/\//i.test(url)) continue;
      const isPdf = /\.pdf($|\?)/i.test(url);
      out.push({
        id: `searxng-${idx}`,
        title,
        url,
        snippet: (item.content || "").replace(/\s+/g, " ").trim(),
        source_kind: "web",
        domain: domainFromUrl(url),
        authors: null,
        published: item.publishedDate?.slice(0, 10) || null,
        pdf_url: isPdf ? url : null,
        citation_count: null,
        doi: null,
        venue: item.engine ? `SearXNG · ${item.engine}` : "SearXNG",
        open_access: isPdf,
        tldr: null,
        openalex_id: null,
      });
    }
    return out;
  } catch {
    return [];
  }
}

export async function fetchOpenAlexArticleInBrowser(
  url: string
): Promise<ClippedArticle | null> {
  const shortId = extractOpenAlexShortId(url);
  if (!shortId) return null;
  const resp = await fetch(`https://api.openalex.org/works/${shortId}`);
  if (!resp.ok) return null;
  const work = (await resp.json()) as OpenAlexWork;
  const item = parseOpenAlexWork(work, 0);
  if (!item) return null;

  const fullAbstract =
    reconstructInvertedAbstract(work.abstract_inverted_index) ||
    "No abstract indexed by OpenAlex for this work.";
  const md: string[] = [];
  if (item.authors) md.push(`**Authors:** ${item.authors}`);
  const meta = [
    item.venue ? `**Venue:** ${item.venue}` : null,
    item.published ? `**Published:** ${item.published}` : null,
    item.citation_count != null ? `**Citations:** ${item.citation_count}` : null,
    item.doi ? `**DOI:** [${item.doi}](https://doi.org/${item.doi})` : null,
  ].filter(Boolean);
  if (meta.length) md.push(meta.join(" · "));
  if (item.pdf_url) md.push(`**Open-Access PDF:** [Download PDF](${item.pdf_url})`);
  md.push("## Abstract", fullAbstract);
  const markdown = md.join("\n\n");

  return {
    title: item.title,
    url: item.url,
    domain: "openalex.org",
    source_kind: "openalex",
    excerpt: fullAbstract.slice(0, 280),
    markdown,
    word_count: markdown.split(/\s+/).filter(Boolean).length,
    fetched_at: new Date().toISOString(),
    outbound_links: item.pdf_url
      ? [{ title: "Open-Access PDF", url: item.pdf_url }]
      : [],
  };
}

export async function fetchOpenLibraryArticleInBrowser(
  url: string
): Promise<ClippedArticle | null> {
  const clean = url.split("#")[0].split("?")[0].replace(/\/+$/, "");
  const jsonUrl = clean.endsWith(".json") ? clean : `${clean}.json`;
  const resp = await fetch(jsonUrl);
  if (!resp.ok) return null;
  const work = (await resp.json()) as {
    title?: string;
    description?: string | { value?: string };
    subjects?: string[];
    first_publish_date?: string;
  };
  if (!work.title) return null;
  const desc =
    typeof work.description === "string"
      ? work.description.trim()
      : work.description?.value?.trim() || "";
  const subjects = (work.subjects || []).slice(0, 10).map((s) => `\`${s}\``);
  const md = [
    `**Source:** [Open Library Book Record](${clean})`,
    work.first_publish_date ? `**First Published:** ${work.first_publish_date}` : null,
    subjects.length ? `**Subjects:** ${subjects.join(" ")}` : null,
    "## Overview",
    desc ||
      "Book record imported from Open Library. Add your chapter notes, syllabus references, or attach a PDF copy on this canvas.",
  ]
    .filter(Boolean)
    .join("\n\n");

  return {
    title: work.title,
    url: clean,
    domain: "openlibrary.org",
    source_kind: "books",
    excerpt: desc ? desc.slice(0, 260) : `Book: ${work.title}`,
    markdown: md,
    word_count: md.split(/\s+/).filter(Boolean).length,
    fetched_at: new Date().toISOString(),
    outbound_links: [],
  };
}

export async function fetchViaJinaReaderInBrowser(
  url: string
): Promise<ClippedArticle | null> {
  try {
    const resp = await fetch(`https://r.jina.ai/${url}`, {
      headers: { Accept: "text/plain" },
    });
    if (!resp.ok) return null;
    const raw = await resp.text();
    let title = domainFromUrl(url);
    const bodyLines: string[] = [];
    let inBody = false;
    for (const line of raw.split(/\r?\n/)) {
      const t = line.trim();
      if (!inBody) {
        if (t.startsWith("Title:")) {
          const v = t.slice(6).trim();
          if (v) title = v;
          continue;
        }
        if (
          t.startsWith("URL Source:") ||
          t.startsWith("Published Time:") ||
          t.startsWith("Markdown Content:")
        ) {
          if (t.startsWith("Markdown Content:")) inBody = true;
          continue;
        }
        if (t) {
          inBody = true;
          bodyLines.push(line);
        }
      } else {
        bodyLines.push(line);
      }
    }
    const markdown = bodyLines.join("\n").trim();
    const wordCount = markdown.split(/\s+/).filter(Boolean).length;
    if (wordCount < 10) return null;
    return {
      title,
      url,
      domain: domainFromUrl(url),
      source_kind: "web",
      excerpt: markdown.slice(0, 260),
      markdown,
      word_count: wordCount,
      fetched_at: new Date().toISOString(),
      outbound_links: [],
    };
  } catch {
    return null;
  }
}

export async function fetchRemotePdfInBrowser(
  url: string,
  fallbackFileName?: string
): Promise<File> {
  const resp = await fetch(url);
  if (!resp.ok) {
    throw new Error(`HTTP ${resp.status} while downloading PDF`);
  }
  const buf = await resp.arrayBuffer();
  const bytes = new Uint8Array(buf);
  const magic = String.fromCharCode(...bytes.slice(0, 5));
  if (bytes.byteLength < 5 || magic !== "%PDF-") {
    throw new Error(
      "Target URL did not return a direct PDF file (it may require publisher login or redirect to HTML)."
    );
  }
  const rawName =
    fallbackFileName ||
    decodeURIComponent(url.split("?")[0].split("/").pop() || "paper.pdf");
  const fileName = /\.pdf$/i.test(rawName) ? rawName : `${rawName}.pdf`;
  return new File([buf], fileName, { type: "application/pdf" });
}

export async function fetchPaperCitationsInBrowser(
  identifier: string,
  limit = 10
): Promise<PaperCitationsResponse> {
  const trimmed = identifier.trim();
  if (!trimmed) throw new Error("Missing paper identifier");

  let work: OpenAlexWork | null = null;
  const shortId = extractOpenAlexShortId(trimmed);
  if (shortId) {
    const r = await fetch(`https://api.openalex.org/works/${shortId}`);
    if (r.ok) work = (await r.json()) as OpenAlexWork;
  }
  if (!work) {
    const doi = cleanDoi(trimmed);
    if (doi?.startsWith("10.")) {
      const r = await fetch(
        `https://api.openalex.org/works/https://doi.org/${encodeURIComponent(doi)}`
      );
      if (r.ok) work = (await r.json()) as OpenAlexWork;
    }
  }
  if (!work) {
    const q = trimmed.replace(/^https?:\/\//i, "");
    const r = await fetch(
      `https://api.openalex.org/works?search=${encodeURIComponent(q)}&per-page=1`
    );
    if (r.ok) {
      const json = (await r.json()) as { results?: OpenAlexWork[] };
      work = json.results?.[0] || null;
    }
  }

  if (!work || !work.id) {
    throw new Error("Could not find this paper in OpenAlex");
  }
  const resolvedId = extractOpenAlexShortId(work.id);
  if (!resolvedId) throw new Error("OpenAlex record missing work ID");

  const capped = Math.max(4, Math.min(20, limit));
  const refIds = (work.referenced_works || [])
    .map((u) => extractOpenAlexShortId(u))
    .filter((id): id is string => Boolean(id))
    .slice(0, capped);

  const selectFields =
    "id,display_name,doi,publication_year,publication_date,cited_by_count,open_access,best_oa_location,primary_location,authorships,abstract_inverted_index";

  const [citingRes, refsRes] = await Promise.all([
    fetch(
      `https://api.openalex.org/works?filter=cites:${resolvedId}&sort=cited_by_count:desc&per-page=${capped}&select=${selectFields}`
    )
      .then((r) => (r.ok ? (r.json() as Promise<{ results?: OpenAlexWork[] }>) : null))
      .catch(() => null),
    refIds.length > 0
      ? fetch(
          `https://api.openalex.org/works?filter=openalex:${refIds.join("|")}&sort=cited_by_count:desc&per-page=${capped}&select=${selectFields}`
        )
          .then((r) => (r.ok ? (r.json() as Promise<{ results?: OpenAlexWork[] }>) : null))
          .catch(() => null)
      : Promise.resolve(null),
  ]);

  const citations = (citingRes?.results || [])
    .map((w, i) => parseOpenAlexWork(w, i))
    .filter((x): x is SearchResultItem => Boolean(x));
  const references = (refsRes?.results || [])
    .map((w, i) => parseOpenAlexWork(w, i))
    .filter((x): x is SearchResultItem => Boolean(x));

  return {
    paper_title: work.display_name || work.title || "Untitled Paper",
    paper_url: `https://openalex.org/${resolvedId}`,
    doi: cleanDoi(work.doi),
    openalex_id: resolvedId,
    citation_count: typeof work.cited_by_count === "number" ? work.cited_by_count : null,
    references,
    citations,
  };
}
