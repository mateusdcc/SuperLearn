import type { ClippedArticle, SearchResultItem } from "@/types/investigation";

interface EuropePmcRecord {
  id: string;
  source: string;
  title?: string;
  abstractText?: string;
  authorString?: string;
  journalTitle?: string;
  firstPublicationDate?: string;
  doi?: string;
}

interface CrossrefRecord {
  DOI: string;
  title?: string[];
  abstract?: string;
  author?: { given?: string; family?: string }[];
  "container-title"?: string[];
  issued?: { "date-parts"?: number[][] };
}

function plainText(html = "") {
  return (new DOMParser().parseFromString(html, "text/html").body.textContent ?? "")
    .replace(/\s+/g, " ").trim();
}

async function load<T>(url: string): Promise<T> {
  const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new Error(`Literature search returned ${response.status}`);
  return response.json();
}

export async function searchLiterature(query: string, limit: number): Promise<SearchResultItem[]> {
  const terms = encodeURIComponent(query);
  const [pmc, crossref] = await Promise.allSettled([
    load<{ resultList?: { result?: EuropePmcRecord[] } }>(
      `https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=${terms}&resultType=core&format=json&pageSize=${limit}`),
    load<{ message?: { items?: CrossrefRecord[] } }>(
      `https://api.crossref.org/works?query.bibliographic=${terms}&rows=${limit}`),
  ]);
  if (pmc.status === "rejected" && crossref.status === "rejected") {
    throw new Error("Europe PMC and Crossref are unavailable");
  }
  const pmcResults = pmc.status === "fulfilled" ? pmc.value.resultList?.result ?? [] : [];
  const crossrefResults = crossref.status === "fulfilled" ? crossref.value.message?.items ?? [] : [];
  const rows: SearchResultItem[][] = [
    pmcResults.map((record) => ({
      id: record.doi?.toLowerCase() || `pmc-${record.source}-${record.id}`,
      title: plainText(record.title),
      url: `https://europepmc.org/article/${encodeURIComponent(record.source)}/${encodeURIComponent(record.id)}`,
      snippet: plainText(record.abstractText || record.journalTitle),
      source_kind: "Europe PMC", domain: "europepmc.org",
      authors: record.authorString ?? null, published: record.firstPublicationDate ?? null,
      doi: record.doi ?? null, venue: record.journalTitle ?? null,
    })),
    crossrefResults.map((record) => ({
      id: record.DOI.toLowerCase(),
      title: plainText(record.title?.[0]),
      url: `https://doi.org/${encodeURI(record.DOI)}`,
      snippet: plainText(record.abstract || record["container-title"]?.[0]),
      source_kind: "Crossref", domain: "doi.org", doi: record.DOI, venue: record["container-title"]?.[0] ?? null,
      authors: record.author?.map(({ given, family }) => [given, family].filter(Boolean).join(" ")).join(", ") ?? null,
      published: record.issued?.["date-parts"]?.[0]?.join("-") ?? null,
    })),
  ];

  const combined = rows[0].flatMap((result, index) => [result, rows[1][index]]).concat(rows[1].slice(rows[0].length));
  const seen = new Set<string>();
  return combined.filter((result): result is SearchResultItem => {
    if (!result?.title || seen.has(result.id)) return false;
    seen.add(result.id);
    return true;
  }).slice(0, limit);
}

export function getLiteratureArticle(item: SearchResultItem): ClippedArticle | undefined {
  if (item.source_kind !== "Europe PMC" && item.source_kind !== "Crossref") return undefined;
  const markdown = [
    [item.authors, item.published].filter(Boolean).join(" · "),
    item.snippet,
    `[Open publication](<${item.url}>)`,
  ].filter(Boolean).join("\n\n");
  return {
    title: item.title, url: item.url, domain: item.domain, source_kind: "primary",
    excerpt: item.snippet.slice(0, 260), markdown,
    fetched_at: new Date().toISOString(), word_count: markdown.split(/\s+/).length,
  };
}
