import { buildFallbackClippedArticle, clipSearchResultItem, runResearchHarvest } from "@/lib/researchHarvest";
import type { AppSettings, ClippedArticle, SearchResultItem } from "@/types/investigation";

const SOURCE_REQUEST_PREFIX = /^(?:(?:could|can|would) you\s+)?(?:please\s+)?(?:add|append|find|search for|collect|gather|import|bring me|show me|give me)\s+(?:(?:some|more|academic|scholarly|reliable|reading|relevant|recent|\d+)\s+){0,4}(?:sources|papers|articles|references|resources|materials)\b(?:\s+(?:on|about|for|related to)\b)?\s*/i;

// Remove conversational scaffolding; never send the connected canvas text to search providers.
export function researchTopic(instruction: string) {
  return instruction.trim()
    .replace(SOURCE_REQUEST_PREFIX, "")
    .replace(/^(?:please\s+)?(?:explain|research|investigate|tell me about|help me understand|what (?:is|are))\s+/i, "")
    .replace(/\s+(?:so (?:that )?I can (?:read|study|learn)|to (?:read|study|learn))\s*[.!?]*$/i, "")
    .replace(/\[Requested child \d+:[^\]]*\]/g, "")
    .replace(/(?:^|\s)@(?:"[^"\n]+"|\[[^\]\n]+\]|[\p{Letter}\p{Number}_.-]+)/gu, " ")
    .replace(/[.!?]+$/, "").replace(/\s+/g, " ").trim().slice(0, 300);
}

export function isSourceRequest(instruction: string) {
  return SOURCE_REQUEST_PREFIX.test(instruction.trim());
}

function withDeadline<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(fallback), ms);
    promise.then((value) => { clearTimeout(timer); resolve(value); },
      () => { clearTimeout(timer); resolve(fallback); });
  });
}

export async function discoverResearchArticles(
  instruction: string, settings: AppSettings, papersOnly = false,
  onProgress?: (message: string) => void,
): Promise<ClippedArticle[]> {
  const topic = researchTopic(instruction);
  if (!topic) throw new Error("Enter a research topic.");
  onProgress?.("Searching external research providers…");
  const searchSettings = papersOnly ? { ...settings, searchEnabledProviders: {
    ...settings.searchEnabledProviders, wikipedia: false, books: false, web: false,
  } } : settings;
  const bundle = await runResearchHarvest(topic, `${topic} review`, searchSettings);
  const keywords = new Set(topic.toLowerCase().match(/[\p{Letter}\p{Number}]{4,}/gu) || []);
  const relevance = (item: SearchResultItem) => {
    const title = item.title.toLowerCase();
    const snippet = item.snippet.toLowerCase();
    return [...keywords].reduce((score, term) =>
      score + (title.includes(term) ? 3 : snippet.includes(term) ? 1 : 0), 0);
  };
  // Keep provider result order as the tie-breaker, but prioritize topic overlap over citation count.
  const rank = (items: SearchResultItem[]) => [...items].sort((a, b) => relevance(b) - relevance(a));
  // Pick across providers and resource types rather than simply taking the most cited papers.
  const buckets = papersOnly
    ? [bundle.papers.filter((item) => item.source_kind === "openalex"),
       bundle.papers.filter((item) => item.source_kind === "semantic_scholar"),
       bundle.papers.filter((item) => !["openalex", "semantic_scholar"].includes(item.source_kind))]
    : [bundle.overview, bundle.papers, bundle.web, bundle.books];
  const ranked = buckets.map(rank);
  const chosen: SearchResultItem[] = [];
  const seen = new Set<string>();
  const cap = Math.min(8, Math.max(1, settings.searchMaxResults || 8));
  for (let i = 0; i < Math.max(0, ...ranked.map((bucket) => bucket.length)) && chosen.length < cap; i++) {
    for (const bucket of ranked) {
      const item = bucket[i];
      if (!item || !/^https?:\/\//i.test(item.url) || seen.has(item.url) || chosen.length >= cap) continue;
      seen.add(item.url);
      chosen.push(item);
    }
  }
  if (!chosen.length) throw new Error("No external sources found. Try a shorter topic or check Settings → Search.");
  onProgress?.(`Reading ${chosen.length} discovered sources…`);
  return Promise.all(chosen.map(async (item) => {
    const fallback = buildFallbackClippedArticle(item);
    const article = await withDeadline(clipSearchResultItem(item, settings.useJinaReaderFallback !== false), 15_000, fallback);
    // Preserve the retrieved URL and bibliographic identity, even when the reader follows redirects.
    const isLiterature = item.source_kind === "Europe PMC" || item.source_kind === "Crossref";
    const markdown = isLiterature
      ? "> Publication metadata or abstract; not verified full text.\n\n" + article.markdown
      : article.markdown;
    return { ...article, markdown, word_count: markdown.split(/\s+/).filter(Boolean).length,
      url: item.url, title: item.title, source_kind: item.source_kind };
  }));
}

export function researchReferenceList(articles: ClippedArticle[]) {
  return articles.map((article, i) =>
    `- [${i + 1}. ${article.title.replace(/[\[\]\\]/g, "")}](<${article.url.replace(/>/g, "%3E")}>) — ${article.domain}`
  ).join("\n");
}

/** Resolve model citation tokens against the actual retrieval result, never a model-generated URL. */
export function resolveResearchCitations(markdown: string, articles: ClippedArticle[]) {
  return markdown.replace(/\[S(\d+)\](?!\()/g, (token, raw: string) => {
    const source = articles[Number(raw) - 1];
    return source ? `[${token.slice(1, -1)}](<${source.url.replace(/>/g, "%3E")}>)` : "[unverified citation]";
  });
}
