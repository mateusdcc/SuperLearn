import type {
  ArticleLink,
  ClippedArticle,
  LinkPreviewData,
  SearchResultItem,
  SentenceMatchItem,
} from "@/types/investigation";
import type { SentenceSearchOptions, WebSearchOptions, WebSourceFilter } from "./ports";

export function normalizeWikiLangs(langs?: string[]): string[] {
  const clean = (langs || [])
    .map((l) => l.trim().toLowerCase().replace(/[^a-z-]/g, "").slice(0, 12))
    .filter((l) => l.length >= 2);
  const unique = Array.from(new Set(clean));
  return unique.length > 0 ? unique : ["en"];
}

export function extractWikiLangFromUrl(url: string): string {
  const m = url.match(/^https?:\/\/([a-z-]{2,12})\.wikipedia\.org\//i);
  return m ? m[1].toLowerCase() : "en";
}

export function domainFromUrl(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "web";
  }
}

export function decodeHtmlPlainText(raw: string): string {
  const withNewlines = raw
    .replace(/<\/?(?:p|div|br\s*\/?)>/gi, "\n")
    .replace(/<[^>]+>/g, " ");
  if (typeof DOMParser !== "undefined") {
    try {
      const doc = new DOMParser().parseFromString(withNewlines, "text/html");
      return (doc.body.textContent || "").replace(/\u00a0/g, " ");
    } catch {
      // fall through
    }
  }
  return withNewlines
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#x2F;/g, "/");
}

function cleanSentence(raw: string): string {
  return raw
    .split(/\s+/)
    .filter((tok) => !/^(https?:\/\/|www\.)/i.test(tok))
    .join(" ")
    .replace(/^[>\s]+|\s+$/g, "")
    .trim();
}

export function extractMatchingSentencesBrowser(
  rawText: string,
  query: string,
  maxPerDoc = 1
): string[] {
  const needle = query.trim().toLowerCase();
  if (needle.length < 2) return [];
  const plain = decodeHtmlPlainText(rawText);
  const out: string[] = [];

  for (const para of plain.split(/\n+/)) {
    const trimmed = para.trim();
    if (trimmed.length < 20) continue;

    let current = "";
    for (let i = 0; i < trimmed.length; i++) {
      const ch = trimmed[i];
      current += ch;
      const isEnder = ch === "." || ch === "!" || ch === "?";
      const nextBoundary = i + 1 >= trimmed.length || /\s/.test(trimmed[i + 1]);
      if (isEnder && nextBoundary) {
        const low = current.toLowerCase();
        const isAbbrev = /(?:e\.g\.|i\.e\.|dr\.|mr\.|ms\.|vs\.|etc\.)$/.test(low);
        if (!isAbbrev) {
          const cleaned = cleanSentence(current);
          if (
            cleaned.length >= 24 &&
            cleaned.length <= 360 &&
            cleaned.toLowerCase().includes(needle)
          ) {
            out.push(cleaned);
            if (out.length >= maxPerDoc) return out;
          }
          current = "";
        }
      }
    }

    if (current.trim()) {
      const cleaned = cleanSentence(current);
      if (
        cleaned.length >= 24 &&
        cleaned.length <= 360 &&
        cleaned.toLowerCase().includes(needle)
      ) {
        out.push(cleaned);
        if (out.length >= maxPerDoc) return out;
      }
    }
  }
  return out;
}

export function parseWikiHtmlInBrowser(
  html: string,
  lang = "en"
): {
  markdown: string;
  excerpt: string;
  outboundLinks: ArticleLink[];
} {
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, "text/html");
  doc
    .querySelectorAll(
      "table, sup, style, script, figure, .mw-editsection, .navbox, .reflist, .infobox, .hatnote, .toc, .ambox"
    )
    .forEach((n) => n.remove());

  const outboundLinks: ArticleLink[] = [];
  const lines: string[] = [];
  let excerpt = "";

  const inlineMd = (node: Node): string => {
    if (node.nodeType === Node.TEXT_NODE) return node.textContent || "";
    if (node.nodeType !== Node.ELEMENT_NODE) return "";
    const el = node as HTMLElement;
    const tag = el.tagName.toLowerCase();
    const inner = Array.from(el.childNodes).map(inlineMd).join("");
    if (tag === "a") {
      const href = el.getAttribute("href") || "";
      const txt = inner.replace(/\s+/g, " ").trim();
      if (txt && href.startsWith("/wiki/") && !href.includes(":")) {
        const fullUrl = `https://${lang}.wikipedia.org${href}`;
        if (
          outboundLinks.length < 30 &&
          txt.length >= 3 &&
          !outboundLinks.some((l) => l.url === fullUrl)
        ) {
          outboundLinks.push({ title: txt, url: fullUrl });
        }
        return `[${txt.replace(/\[|\]/g, "")}](${fullUrl})`;
      }
      return txt;
    }
    if (tag === "b" || tag === "strong") return inner.trim() ? `**${inner.trim()}**` : "";
    if (tag === "i" || tag === "em") return inner.trim() ? `*${inner.trim()}*` : "";
    return inner;
  };

  for (const el of Array.from(doc.querySelectorAll("p, h2, h3, ul > li, blockquote"))) {
    const tag = el.tagName.toLowerCase();
    const text = inlineMd(el).replace(/\s+/g, " ").trim();
    if (!text) continue;
    if (tag === "h2") {
      const low = text.toLowerCase();
      if (["references", "external links", "further reading", "see also", "notes"].includes(low)) {
        break;
      }
      lines.push(`## ${text}`, "");
    } else if (tag === "h3") {
      lines.push(`### ${text}`, "");
    } else if (tag === "li") {
      if (text.length < 8) continue;
      lines.push(`- ${text}`);
    } else if (tag === "blockquote") {
      lines.push(`> ${text}`, "");
    } else {
      if (text.length < 25) continue;
      if (!excerpt) excerpt = (el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 260);
      lines.push(text, "");
    }
  }

  return {
    markdown: lines.join("\n").trim(),
    excerpt: excerpt || lines[0]?.slice(0, 260) || "",
    outboundLinks,
  };
}

export async function searchWikipediaInBrowser(
  query: string,
  sourceFilter: WebSourceFilter = "all",
  options?: WebSearchOptions
): Promise<SearchResultItem[]> {
  const langs = normalizeWikiLangs(options?.wikipediaLanguages);
  const maxResults = Math.max(4, Math.min(24, options?.maxResults ?? 8));
  if (sourceFilter === "wikipedia" && options?.enabledProviders?.wikipedia === false) {
    return [];
  }
  const encoded = encodeURIComponent(query.trim());
  if (!encoded) return [];

  const perLang =
    langs.length <= 1 ? maxResults : Math.max(3, Math.ceil(maxResults / langs.length));

  const buckets = await Promise.all(
    langs.map(async (lang): Promise<SearchResultItem[]> => {
      try {
        const resp = await fetch(
          `https://${lang}.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encoded}&format=json&origin=*&srlimit=${perLang}`,
          { signal: AbortSignal.timeout(8000) }
        );
        const data = await resp.json();
        const list = (data?.query?.search || []) as Array<{
          pageid: number;
          title: string;
          snippet: string;
          timestamp?: string;
        }>;
        return list.map((item) => ({
          id: `wiki-${lang}-${item.pageid}`,
          title: item.title,
          url: `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(
            item.title.replace(/ /g, "_")
          )}`,
          snippet: item.snippet.replace(/<[^>]+>/g, ""),
          source_kind: "wikipedia",
          domain: `${lang}.wikipedia.org`,
          authors: null,
          published: item.timestamp ? item.timestamp.slice(0, 10) : null,
        }));
      } catch {
        return [];
      }
    })
  );

  const merged: SearchResultItem[] = [];
  const maxLen = Math.max(0, ...buckets.map((b) => b.length));
  for (let i = 0; i < maxLen && merged.length < maxResults; i++) {
    for (const bucket of buckets) {
      if (bucket[i] && merged.length < maxResults) {
        merged.push(bucket[i]);
      }
    }
  }
  return merged;
}

export async function searchSentencesInBrowser(
  query: string,
  options?: SentenceSearchOptions
): Promise<SentenceMatchItem[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];
  const langs = normalizeWikiLangs(options?.wikipediaLanguages);
  const maxResults = Math.max(6, Math.min(50, options?.maxResults ?? 24));
  const sources = options?.sources;
  const allowHn = sources?.hackerNews !== false;
  const allowWiki = sources?.wikipedia !== false;
  const quoted = encodeURIComponent(`"${trimmed}"`);

  const fetchHn = async (): Promise<SentenceMatchItem[]> => {
    if (!allowHn) return [];
    try {
      const resp = await fetch(
        `https://hn.algolia.com/api/v1/search?query=${quoted}&tags=comment&hitsPerPage=24`
      );
      if (!resp.ok) return [];
      const data = await resp.json();
      const hits = (data?.hits || []) as Array<{
        objectID?: string;
        author?: string;
        comment_text?: string;
        story_title?: string;
        created_at?: string;
      }>;
      const items: SentenceMatchItem[] = [];
      for (const hit of hits) {
        if (!hit.comment_text) continue;
        const sents = extractMatchingSentencesBrowser(hit.comment_text, trimmed, 1);
        sents.forEach((sentence, idx) => {
          items.push({
            id: `hn-${hit.objectID || items.length}-${idx}`,
            query: trimmed,
            sentence,
            source_title: hit.story_title || "Hacker News Discussion",
            author: hit.author ? `@${hit.author}` : null,
            source_kind: "discussion",
            domain: "news.ycombinator.com",
            url: `https://news.ycombinator.com/item?id=${hit.objectID || ""}`,
            published: hit.created_at ? hit.created_at.slice(0, 10) : null,
          });
        });
      }
      return items;
    } catch {
      return [];
    }
  };

  const fetchWiki = async (): Promise<SentenceMatchItem[]> => {
    if (!allowWiki) return [];
    const buckets = await Promise.all(
      langs.map(async (lang): Promise<SentenceMatchItem[]> => {
        try {
          const resp = await fetch(
            `https://${lang}.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${quoted}&gsrlimit=6&prop=extracts&exintro=1&explaintext=1&format=json&origin=*`
          );
          if (!resp.ok) return [];
          const data = await resp.json();
          const pages = (data?.query?.pages || {}) as Record<
            string,
            { pageid?: number; title?: string; extract?: string }
          >;
          const items: SentenceMatchItem[] = [];
          for (const [pageId, page] of Object.entries(pages)) {
            if (!page.title || !page.extract) continue;
            const sents = extractMatchingSentencesBrowser(page.extract, trimmed, 2);
            const pageUrl = `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(
              page.title.replace(/ /g, "_")
            )}`;
            sents.forEach((sentence, idx) => {
              items.push({
                id: `wikisent-${lang}-${pageId}-${idx}`,
                query: trimmed,
                sentence,
                source_title: page.title!,
                author: null,
                source_kind: "wikipedia",
                domain: `${lang}.wikipedia.org`,
                url: pageUrl,
                published: null,
              });
            });
          }
          return items;
        } catch {
          return [];
        }
      })
    );
    const out: SentenceMatchItem[] = [];
    const maxLen = Math.max(0, ...buckets.map((b) => b.length));
    for (let i = 0; i < maxLen; i++) {
      for (const b of buckets) {
        if (b[i]) out.push(b[i]);
      }
    }
    return out;
  };

  const [hnItems, wikiItems] = await Promise.all([fetchHn(), fetchWiki()]);
  const merged: SentenceMatchItem[] = [];
  const seen = new Set<string>();

  const pushUnique = (item: SentenceMatchItem) => {
    const key = item.sentence.toLowerCase().replace(/[^a-z0-9\s]/g, "");
    if (key.length >= 20 && !seen.has(key)) {
      seen.add(key);
      merged.push(item);
    }
  };

  const hnCap = allowWiki ? Math.max(4, Math.floor((maxResults * 3) / 4)) : maxResults;
  for (const item of hnItems) {
    if (merged.length >= hnCap) break;
    pushUnique(item);
  }
  for (const item of wikiItems) {
    if (merged.length >= maxResults) break;
    pushUnique(item);
  }
  return merged;
}

export async function fetchWikipediaArticleInBrowser(url: string): Promise<ClippedArticle> {
  if (url.includes("wikipedia.org/wiki/")) {
    const lang = extractWikiLangFromUrl(url);
    const slug = decodeURIComponent(
      url.split("/wiki/")[1]?.split("#")[0]?.split("?")[0] || ""
    );
    const resp = await fetch(
      `https://${lang}.wikipedia.org/w/api.php?action=parse&page=${encodeURIComponent(
        slug
      )}&prop=text&redirects=1&format=json&formatversion=2&origin=*`
    );
    const json = await resp.json();
    const title = json?.parse?.title || slug.replace(/_/g, " ");
    const html = json?.parse?.text || "";
    const parsed = parseWikiHtmlInBrowser(html, lang);
    return {
      title,
      url,
      domain: `${lang}.wikipedia.org`,
      source_kind: "wikipedia",
      wiki_complete: true,
      excerpt: parsed.excerpt,
      markdown: parsed.markdown || `Could not parse ${title}.`,
      word_count: parsed.markdown.split(/\s+/).filter(Boolean).length,
      fetched_at: new Date().toISOString(),
      outbound_links: parsed.outboundLinks,
    };
  }
  throw new Error(
    "Arbitrary external URLs require Tauri desktop (`npm run tauri dev`). Wikipedia pages work in both desktop and browser."
  );
}

export async function fetchLinkPreviewInBrowser(
  cleanUrl: string,
  fallbackTitle?: string
): Promise<LinkPreviewData> {
  const domain = domainFromUrl(cleanUrl);

  if (cleanUrl.includes("wikipedia.org/wiki/")) {
    const rawSlug = cleanUrl.split("/wiki/")[1]?.split("#")[0]?.split("?")[0] || "";
    const langMatch = cleanUrl.match(/^https?:\/\/([a-z]{2,5})\.wikipedia\.org/i);
    const lang = langMatch?.[1] || "en";
    if (rawSlug) {
      const trimWikiExtract = (raw: string, maxChars = 4800): string => {
        const out: string[] = [];
        let total = 0;
        for (const line of raw.split(/\r?\n/)) {
          const t = line.trim();
          if (!t) continue;
          const low = t.toLowerCase();
          if (
            low === "== see also ==" ||
            low === "== references ==" ||
            low === "== external links ==" ||
            low === "== notes ==" ||
            low === "== further reading =="
          ) {
            break;
          }
          if (total + t.length > maxChars && out.length > 0) break;
          total += t.length + 2;
          out.push(t);
        }
        return out.join("\n\n");
      };

      try {
        const [sumResp, extResp] = await Promise.all([
          fetch(`https://${lang}.wikipedia.org/api/rest_v1/page/summary/${rawSlug}`).catch(() => null),
          fetch(
            `https://${lang}.wikipedia.org/w/api.php?action=query&prop=extracts&explaintext=1&redirects=1&titles=${rawSlug}&format=json&formatversion=2&origin=*`
          ).catch(() => null),
        ]);
        const sumJson = sumResp && sumResp.ok ? await sumResp.json().catch(() => null) : null;
        const extJson = extResp && extResp.ok ? await extResp.json().catch(() => null) : null;
        const fullExtractRaw: string = extJson?.query?.pages?.[0]?.extract || "";
        const fullExtract = fullExtractRaw ? trimWikiExtract(fullExtractRaw) : "";

        if (sumJson || fullExtract) {
          const shortExtract: string = sumJson?.extract || "";
          const bestExtract = fullExtract.length > shortExtract.length ? fullExtract : shortExtract;
          return {
            url: cleanUrl,
            domain,
            title:
              sumJson?.title ||
              extJson?.query?.pages?.[0]?.title ||
              decodeURIComponent(rawSlug).replace(/_/g, " "),
            description: sumJson?.description || null,
            extract:
              bestExtract ||
              `Wikipedia article on ${decodeURIComponent(rawSlug).replace(/_/g, " ")}.`,
            thumbnail: sumJson?.thumbnail?.source || null,
            source_kind: "wikipedia",
          };
        }
      } catch {
        // fall through
      }
    }
  }

  if (cleanUrl.includes("news.ycombinator.com/item?id=")) {
    const itemId = cleanUrl.split("id=")[1]?.split("&")[0];
    if (itemId) {
      try {
        const resp = await fetch(`https://hn.algolia.com/api/v1/items/${encodeURIComponent(itemId)}`);
        if (resp.ok) {
          const json = await resp.json();
          const author = json?.author ? `@${json.author}` : null;
          const plain = json?.text
            ? decodeHtmlPlainText(String(json.text))
                .split(/\n+/)
                .map((l) => l.replace(/\s+/g, " ").trim())
                .filter(Boolean)
                .join("\n\n")
                .slice(0, 2500)
            : "";
          return {
            url: cleanUrl,
            domain,
            title: json?.title || (author ? `Comment by ${author}` : "Hacker News Discussion"),
            description: author ? `Discussion · ${author}` : "Hacker News",
            extract: plain || "Open discussion thread on Hacker News.",
            thumbnail: null,
            source_kind: "discussion",
          };
        }
      } catch {
        // fall through
      }
    }
  }

  return {
    url: cleanUrl,
    domain,
    title: fallbackTitle?.trim() || domain,
    description: domain,
    extract: `External web resource on ${domain}. Click Append to clip it into your canvas or Open to visit directly.`,
    thumbnail: null,
    source_kind: "web",
  };
}
