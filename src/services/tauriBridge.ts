import type {
  ArticleLink,
  CliProviderInfo,
  ClippedArticle,
  LinkPreviewData,
  SearchResultItem,
  SentenceMatchItem,
  VaultRegistryEntry,
} from "@/types/investigation";

export interface VaultRegistry {
  activeVaultId: string | null;
  vaults: VaultRegistryEntry[];
}

export interface ImportedNote {
  id: string;
  title: string;
  body: string;
  color?: string | null;
  tags: string[];
}

export interface ImportedFolder {
  name: string;
  notes: ImportedNote[];
}

export interface VaultLoadResult {
  vault: VaultRegistryEntry;
  workspaceJson: string | null;
  configJson: string | null;
  importedFolders: ImportedFolder[];
  isNewEmpty: boolean;
}

export interface CliPromptRequest {
  provider_id: string;
  prompt: string;
  system_prompt?: string;
  model?: string;
  custom_command?: string;
  timeout_secs?: number;
}

export interface CliPromptResponse {
  ok: boolean;
  provider_id: string;
  output: string;
  stderr: string;
  duration_ms: number;
  error: string | null;
}

export function isTauriRuntime(): boolean {
  return (
    typeof window !== "undefined" &&
    ("__TAURI_INTERNALS__" in window || "__TAURI__" in window)
  );
}

async function tauriInvoke<T>(
  cmd: string,
  args?: Record<string, unknown>
): Promise<T> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(cmd, args);
}

export async function detectCliProviders(): Promise<CliProviderInfo[]> {
  if (!isTauriRuntime()) {
    return [
      {
        id: "agy",
        name: "Antigravity CLI",
        binary: "agy",
        resolved_path: null,
        available: false,
        version: null,
        models: [
          "gemini-2.5-pro",
          "gemini-2.5-flash",
          "claude-sonnet-4-5",
          "claude-opus-4-5",
        ],
        description: "Launch via `npm run tauri dev` to auto-detect local CLIs.",
        invocation_hint: "agy --print <prompt> --output-format text",
      },
      {
        id: "codex",
        name: "OpenAI Codex CLI",
        binary: "codex",
        resolved_path: null,
        available: false,
        version: null,
        models: ["gpt-5.4", "gpt-5.3-codex", "gpt-5-codex", "o4-mini", "o3"],
        description: "Detected automatically in Tauri desktop runtime.",
        invocation_hint:
          "codex exec --skip-git-repo-check --ephemeral -s read-only -",
      },
      {
        id: "claude",
        name: "Claude Code CLI",
        binary: "claude",
        resolved_path: null,
        available: false,
        version: null,
        models: ["sonnet", "opus", "haiku", "claude-sonnet-4-5", "claude-opus-4-5"],
        description: "Detected automatically in Tauri desktop runtime.",
        invocation_hint: "claude -p <prompt> --output-format text",
      },
      {
        id: "gemini",
        name: "Gemini CLI",
        binary: "gemini",
        resolved_path: null,
        available: false,
        version: null,
        models: ["gemini-2.5-pro", "gemini-2.5-flash", "gemini-2.5-flash-lite"],
        description: "Detected automatically in Tauri desktop runtime.",
        invocation_hint: "gemini -p <prompt>",
      },
      {
        id: "ollama",
        name: "Ollama Local CLI",
        binary: "ollama",
        resolved_path: null,
        available: false,
        version: null,
        models: ["llama3.2", "qwen2.5:14b", "deepseek-r1:8b"],
        description: "Detected automatically in Tauri desktop runtime.",
        invocation_hint: "ollama run <model>",
      },
    ];
  }
  return tauriInvoke<CliProviderInfo[]>("detect_cli_providers");
}

export async function runCliPrompt(
  request: CliPromptRequest
): Promise<CliPromptResponse> {
  if (!isTauriRuntime()) {
    return {
      ok: false,
      provider_id: request.provider_id,
      output: "",
      stderr: "",
      duration_ms: 0,
      error: "CLI execution requires the Tauri desktop app.",
    };
  }
  return tauriInvoke<CliPromptResponse>("run_cli_prompt", { request });
}

export interface WebSearchOptions {
  wikipediaLanguages?: string[];
  maxResults?: number;
  enabledProviders?: {
    wikipedia?: boolean;
    arxiv?: boolean;
    web?: boolean;
  };
}

export interface SentenceSearchOptions {
  wikipediaLanguages?: string[];
  maxResults?: number;
  sources?: {
    wikipedia?: boolean;
    hackerNews?: boolean;
    reddit?: boolean;
  };
}

function normalizeWikiLangs(langs?: string[]): string[] {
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

export async function searchWebSources(
  query: string,
  sourceFilter: "all" | "wikipedia" | "arxiv" | "web" = "all",
  options?: WebSearchOptions
): Promise<SearchResultItem[]> {
  const langs = normalizeWikiLangs(options?.wikipediaLanguages);
  const maxResults = Math.max(4, Math.min(24, options?.maxResults ?? 8));
  const enabledProviders = options?.enabledProviders;

  if (isTauriRuntime()) {
    return tauriInvoke<SearchResultItem[]>("search_web_sources", {
      query,
      sourceFilter,
      wikipediaLanguages: langs,
      maxResults,
      enabledProviders,
    });
  }

  // Browser fallback using CORS-enabled Wikipedia API across ALL configured languages!
  if (
    sourceFilter === "wikipedia" &&
    enabledProviders?.wikipedia === false
  ) {
    return [];
  }
  const encoded = encodeURIComponent(query.trim());
  if (!encoded) return [];

  const perLang =
    langs.length <= 1
      ? maxResults
      : Math.max(3, Math.ceil(maxResults / langs.length));

  const buckets = await Promise.all(
    langs.map(async (lang): Promise<SearchResultItem[]> => {
      try {
        const resp = await fetch(
          `https://${lang}.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encoded}&format=json&origin=*&srlimit=${perLang}`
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

  // Interleave results across selected languages in priority order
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

function decodeHtmlPlainText(raw: string): string {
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
        const isAbbrev =
          /(?:e\.g\.|i\.e\.|dr\.|mr\.|ms\.|vs\.|etc\.)$/.test(low);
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

export async function searchSentencesInContext(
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

  if (isTauriRuntime()) {
    return tauriInvoke<SentenceMatchItem[]>("search_sentences_in_context", {
      query: trimmed,
      wikipediaLanguages: langs,
      maxResults,
      sources,
    });
  }

  // Browser preview fallback: concurrently query CORS-enabled HN Algolia (real human comments)
  // and multi-language Wikipedia extracts (encyclopedic/clinical usage sentences).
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
        const sents = extractMatchingSentencesBrowser(
          hit.comment_text,
          trimmed,
          1
        );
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

function parseWikiHtmlInBrowser(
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
  let total = 0;

  const inlineMd = (node: Node): string => {
    if (node.nodeType === Node.TEXT_NODE) return node.textContent || "";
    if (node.nodeType !== Node.ELEMENT_NODE) return "";
    const el = node as HTMLElement;
    const tag = el.tagName.toLowerCase();
    const inner = Array.from(el.childNodes).map(inlineMd).join("");
    if (tag === "a") {
      const href = el.getAttribute("href") || "";
      const txt = inner.replace(/\s+/g, " ").trim();
      if (
        txt &&
        href.startsWith("/wiki/") &&
        !href.includes(":")
      ) {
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
    if (total > 14000) break;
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
    total += text.length;
  }

  return {
    markdown: lines.join("\n").trim(),
    excerpt: excerpt || lines[0]?.slice(0, 260) || "",
    outboundLinks,
  };
}

export async function fetchUrlArticle(url: string): Promise<ClippedArticle> {
  if (isTauriRuntime()) {
    return tauriInvoke<ClippedArticle>("fetch_url_article", { url });
  }

  // Browser preview fallback for Wikipedia URLs preserving live clickable wiki links in the article's exact language!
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

const linkPreviewCache = new Map<string, LinkPreviewData>();
const linkPreviewInflight = new Map<string, Promise<LinkPreviewData>>();

function domainFromUrl(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "web";
  }
}

export function getCachedLinkPreview(url: string): LinkPreviewData | null {
  return linkPreviewCache.get(url.trim()) || null;
}

export async function fetchLinkPreview(
  url: string,
  fallbackTitle?: string
): Promise<LinkPreviewData> {
  const cleanUrl = url.trim();
  const cached = linkPreviewCache.get(cleanUrl);
  if (cached) return cached;

  const inflight = linkPreviewInflight.get(cleanUrl);
  if (inflight) return inflight;

  const work = (async (): Promise<LinkPreviewData> => {
    const domain = domainFromUrl(cleanUrl);

    if (isTauriRuntime()) {
      try {
        const preview = await tauriInvoke<LinkPreviewData>("fetch_link_preview", {
          url: cleanUrl,
        });
        linkPreviewCache.set(cleanUrl, preview);
        return preview;
      } catch {
        // Fall back gracefully below
      }
    }

    // 1. Wikipedia REST Summary + full plain-text multi-paragraph extract for scrollable quick view
    if (cleanUrl.includes("wikipedia.org/wiki/")) {
      const rawSlug =
        cleanUrl.split("/wiki/")[1]?.split("#")[0]?.split("?")[0] || "";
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
            fetch(
              `https://${lang}.wikipedia.org/api/rest_v1/page/summary/${rawSlug}`
            ).catch(() => null),
            fetch(
              `https://${lang}.wikipedia.org/w/api.php?action=query&prop=extracts&explaintext=1&redirects=1&titles=${rawSlug}&format=json&formatversion=2&origin=*`
            ).catch(() => null),
          ]);

          const sumJson =
            sumResp && sumResp.ok ? await sumResp.json().catch(() => null) : null;
          const extJson =
            extResp && extResp.ok ? await extResp.json().catch(() => null) : null;
          const fullExtractRaw: string =
            extJson?.query?.pages?.[0]?.extract || "";
          const fullExtract = fullExtractRaw
            ? trimWikiExtract(fullExtractRaw)
            : "";

          if (sumJson || fullExtract) {
            const shortExtract: string = sumJson?.extract || "";
            const bestExtract =
              fullExtract.length > shortExtract.length
                ? fullExtract
                : shortExtract;
            const preview: LinkPreviewData = {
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
            linkPreviewCache.set(cleanUrl, preview);
            return preview;
          }
        } catch {
          // fall through
        }
      }
    }

    // 2. Hacker News item preview (CORS-enabled)
    if (cleanUrl.includes("news.ycombinator.com/item?id=")) {
      const itemId = cleanUrl.split("id=")[1]?.split("&")[0];
      if (itemId) {
        try {
          const resp = await fetch(
            `https://hn.algolia.com/api/v1/items/${encodeURIComponent(itemId)}`
          );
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
            const preview: LinkPreviewData = {
              url: cleanUrl,
              domain,
              title:
                json?.title ||
                (author ? `Comment by ${author}` : "Hacker News Discussion"),
              description: author ? `Discussion · ${author}` : "Hacker News",
              extract: plain || "Open discussion thread on Hacker News.",
              thumbnail: null,
              source_kind: "discussion",
            };
            linkPreviewCache.set(cleanUrl, preview);
            return preview;
          }
        } catch {
          // fall through
        }
      }
    }

    const fallback: LinkPreviewData = {
      url: cleanUrl,
      domain,
      title: fallbackTitle?.trim() || domain,
      description: domain,
      extract: `External web resource on ${domain}. Click Append to clip it into your canvas or Open to visit directly.`,
      thumbnail: null,
      source_kind: "web",
    };
    linkPreviewCache.set(cleanUrl, fallback);
    return fallback;
  })();

  linkPreviewInflight.set(cleanUrl, work);
  try {
    return await work;
  } finally {
    linkPreviewInflight.delete(cleanUrl);
  }
}

export async function persistWorkspaceToDisk(payload: string): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    await tauriInvoke<string>("save_workspace_state", { payload });
  } catch {
    // localStorage fallback
  }
}

export async function loadWorkspaceFromDisk(): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  try {
    return await tauriInvoke<string | null>("load_workspace_state");
  } catch {
    return null;
  }
}

export async function exportDossierMarkdown(
  filename: string,
  markdown: string
): Promise<string> {
  if (isTauriRuntime()) {
    return tauriInvoke<string>("export_dossier_markdown", {
      filename,
      markdown,
    });
  }
  const blob = new Blob([markdown], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename.endsWith(".md") ? filename : `${filename}.md`;
  a.click();
  URL.revokeObjectURL(url);
  return a.download;
}

/* =========================================================
   PHYSICAL VAULT & ASSET MANAGEMENT BRIDGE
   ========================================================= */

const BROWSER_VAULT_REG_KEY = "superlearn-browser-vaults-v1";
const BROWSER_VAULT_DATA_PREFIX = "superlearn-vault-data::";

function readBrowserRegistry(): VaultRegistry {
  if (typeof window === "undefined") {
    return { activeVaultId: null, vaults: [] };
  }
  try {
    const raw = window.localStorage.getItem(BROWSER_VAULT_REG_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as VaultRegistry;
      if (Array.isArray(parsed.vaults) && parsed.vaults.length > 0) {
        return parsed;
      }
    }
  } catch {
    // fall through
  }
  const def: VaultRegistryEntry = {
    id: "vault-default",
    name: "SuperLearn Vault",
    path: "~/Documents/SuperLearn Vault",
    lastOpenedAt: new Date().toISOString(),
  };
  const reg: VaultRegistry = { activeVaultId: def.id, vaults: [def] };
  try {
    window.localStorage.setItem(BROWSER_VAULT_REG_KEY, JSON.stringify(reg));
  } catch {
    // ignore
  }
  return reg;
}

function writeBrowserRegistry(reg: VaultRegistry): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(BROWSER_VAULT_REG_KEY, JSON.stringify(reg));
  } catch {
    // ignore
  }
}

export async function listVaults(): Promise<VaultRegistry> {
  if (isTauriRuntime()) {
    return tauriInvoke<VaultRegistry>("list_vaults");
  }
  return readBrowserRegistry();
}

export async function getDefaultVaultsDir(): Promise<string> {
  if (isTauriRuntime()) {
    return tauriInvoke<string>("get_default_vaults_dir");
  }
  return "~/Documents";
}

export async function createVault(
  name: string,
  parentDir: string
): Promise<VaultLoadResult> {
  if (isTauriRuntime()) {
    return tauriInvoke<VaultLoadResult>("create_vault", { name, parentDir });
  }
  const cleanName = name.trim() || "SuperLearn Vault";
  const base = parentDir.trim().replace(/\/+$/, "") || "~/Documents";
  const fullPath = `${base}/${cleanName}`;
  const reg = readBrowserRegistry();
  const existing = reg.vaults.find((v) => v.path === fullPath);
  const now = new Date().toISOString();
  const entry: VaultRegistryEntry = existing
    ? { ...existing, name: cleanName, lastOpenedAt: now }
    : {
        id: `vault-${Date.now().toString(36)}`,
        name: cleanName,
        path: fullPath,
        lastOpenedAt: now,
      };
  const vaults = existing
    ? reg.vaults.map((v) => (v.id === existing.id ? entry : v))
    : [entry, ...reg.vaults];
  writeBrowserRegistry({ activeVaultId: entry.id, vaults });
  const saved = window.localStorage.getItem(`${BROWSER_VAULT_DATA_PREFIX}${entry.path}`);
  return {
    vault: entry,
    workspaceJson: saved,
    configJson: null,
    importedFolders: [],
    isNewEmpty: !saved,
  };
}

export async function openVault(path: string): Promise<VaultLoadResult> {
  if (isTauriRuntime()) {
    return tauriInvoke<VaultLoadResult>("open_vault", { path });
  }
  const cleanPath = path.trim().replace(/\/+$/, "");
  const name = cleanPath.split("/").filter(Boolean).pop() || "SuperLearn Vault";
  const reg = readBrowserRegistry();
  const existing = reg.vaults.find((v) => v.path === cleanPath);
  const now = new Date().toISOString();
  const entry: VaultRegistryEntry = existing
    ? { ...existing, lastOpenedAt: now }
    : {
        id: `vault-${Date.now().toString(36)}`,
        name,
        path: cleanPath,
        lastOpenedAt: now,
      };
  const vaults = existing
    ? reg.vaults.map((v) => (v.id === existing.id ? entry : v))
    : [entry, ...reg.vaults];
  writeBrowserRegistry({ activeVaultId: entry.id, vaults });
  const saved = window.localStorage.getItem(`${BROWSER_VAULT_DATA_PREFIX}${entry.path}`);
  return {
    vault: entry,
    workspaceJson: saved,
    configJson: null,
    importedFolders: [],
    isNewEmpty: !saved,
  };
}

export async function removeVaultFromList(vaultId: string): Promise<VaultRegistry> {
  if (isTauriRuntime()) {
    return tauriInvoke<VaultRegistry>("remove_vault_from_list", { vaultId });
  }
  const reg = readBrowserRegistry();
  const vaults = reg.vaults.filter((v) => v.id !== vaultId);
  const activeVaultId =
    reg.activeVaultId === vaultId ? vaults[0]?.id ?? null : reg.activeVaultId;
  const next = { activeVaultId, vaults };
  writeBrowserRegistry(next);
  return next;
}

export async function syncVaultToDisk(
  vaultPath: string,
  workspacePayload: string,
  configPayload?: string
): Promise<void> {
  if (!vaultPath) return;
  if (isTauriRuntime()) {
    try {
      await tauriInvoke<string>("sync_vault_to_disk", {
        vaultPath,
        workspacePayload,
        configPayload: configPayload ?? null,
      });
    } catch {
      // ignore transient write errors
    }
    return;
  }
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(
        `${BROWSER_VAULT_DATA_PREFIX}${vaultPath}`,
        workspacePayload
      );
    } catch {
      // ignore quota errors
    }
  }
}

export async function saveVaultImage(
  vaultPath: string | null,
  filename: string,
  dataUrl: string
): Promise<string> {
  if (isTauriRuntime() && vaultPath) {
    try {
      return await tauriInvoke<string>("save_vault_image", {
        vaultPath,
        filename,
        base64Data: dataUrl,
      });
    } catch {
      // fall back to inline data URL if disk write fails
    }
  }
  return dataUrl;
}

export function resolveVaultAssetUrl(src: string): string {
  if (!src) return "";
  if (
    src.startsWith("data:") ||
    src.startsWith("http://") ||
    src.startsWith("https://") ||
    src.startsWith("blob:") ||
    src.startsWith("slvault://")
  ) {
    return src;
  }
  if (isTauriRuntime()) {
    const clean = src.replace(/^\/+/, "");
    return `slvault://localhost/${clean
      .split("/")
      .map((seg) => encodeURIComponent(seg))
      .join("/")}`;
  }
  return src;
}

export function resolveHtmlVaultAssets(html: string): string {
  if (!html || !isTauriRuntime()) return html;
  return html.replace(
    /(<img\b[^>]*?\bsrc=")(assets\/[^"]+)(")/gi,
    (_, pre: string, rel: string, post: string) =>
      `${pre}${resolveVaultAssetUrl(rel)}${post}`
  );
}

export async function pickDirectoryDialog(
  prompt?: string
): Promise<string | null> {
  if (isTauriRuntime()) {
    return tauriInvoke<string | null>("pick_directory_dialog", {
      prompt: prompt ?? null,
    });
  }
  return null;
}

export async function revealInFinder(path: string): Promise<void> {
  if (isTauriRuntime() && path) {
    await tauriInvoke<void>("reveal_in_finder", { path });
  }
}

export async function listenMenuActions(
  handler: (actionId: string) => void
): Promise<() => void> {
  if (!isTauriRuntime()) return () => {};
  const { listen } = await import("@tauri-apps/api/event");
  const unlisten = await listen<string>("menu-action", (event) => {
    if (typeof event.payload === "string") {
      handler(event.payload);
    }
  });
  return unlisten;
}
