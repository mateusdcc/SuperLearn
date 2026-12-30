import type {
  CliProviderInfo,
  LinkPreviewData,
  SearchResultItem,
  VaultRegistryEntry,
} from "@/types/investigation";
import type {
  CliPromptRequest,
  EndpointPromptRequest,
  EndpointModelRequest,
  PlatformPort,
  SentenceSearchOptions,
  VaultLoadResult,
  VaultRegistry,
  WebSearchOptions,
  WebSourceFilter,
} from "./ports";
import {
  fetchLinkPreviewInBrowser,
  fetchWikipediaArticleInBrowser,
  searchSentencesInBrowser,
  searchWikipediaInBrowser,
} from "./webSearchHelpers";
import {
  fetchOpenAlexArticleInBrowser,
  fetchOpenLibraryArticleInBrowser,
  fetchPaperCitationsInBrowser,
  fetchRemotePdfInBrowser,
  fetchViaJinaReaderInBrowser,
  searchOpenAlexInBrowser,
  searchOpenLibraryInBrowser,
  searchSearXngInBrowser,
  searchSemanticScholarInBrowser,
} from "./academicSearchHelpers";

async function listEndpointModels({ endpoint, apiKeyEnv }: EndpointModelRequest): Promise<string[]> {
  if (apiKeyEnv.trim()) throw new Error("Environment-based credentials are available in the desktop app.");
  const url = new URL(endpoint);
  url.pathname = url.pathname.replace(/\/chat\/completions$/, "/models");
  const response = await fetch(url, { signal: AbortSignal.timeout(8000), redirect: "error" });
  if (!response.ok) throw new Error(`The model catalog returned HTTP ${response.status}.`);
  const catalog: { data?: { id?: string }[] } = await response.json();
  if (!Array.isArray(catalog.data)) throw new Error("The endpoint did not return an OpenAI-compatible model catalog.");
  return [...new Set(catalog.data.flatMap(({ id }) => typeof id === "string" && id ? [id] : []))];
}

const BROWSER_VAULT_REG_KEY = "superlearn-browser-vaults-v1";
const BROWSER_VAULT_DATA_PREFIX = "superlearn-vault-data::";

const BROWSER_CLI_FALLBACK: CliProviderInfo[] = [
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

const linkPreviewCache = new Map<string, LinkPreviewData>();
const linkPreviewInflight = new Map<string, Promise<LinkPreviewData>>();

export function createWebPlatformAdapter(): PlatformPort {
  return {
    cli: {
      detectProviders: async () => BROWSER_CLI_FALLBACK,
      listEndpointModels,
      runPrompt: async (request: CliPromptRequest) => ({
        ok: false,
        provider_id: request.provider_id,
        output: "",
        stderr: "",
        duration_ms: 0,
        error: "CLI execution requires the Tauri desktop app.",
      }),
      streamPrompt: async () => {
        throw new Error(
          "Local CLI providers require the Tauri desktop app. Switch the shared AI provider in Settings → AI CLI to an OpenAI-compatible endpoint to stream in the browser."
        );
      },
      streamEndpointPrompt: async (
        request: EndpointPromptRequest,
        onDelta: (text: string) => void
      ) => {
        if (request.apiKeyEnv.trim()) {
          throw new Error(
            "Environment-based credentials are available in the desktop app."
          );
        }
        let model = request.model;
        if (!model) {
          const models = await listEndpointModels(request);
          model =
            models.find((id) => /^(gemma|llama|qwen|mistral)/i.test(id)) ??
            models[0] ??
            "";
          if (!model) {
            throw new Error(
              "The AI endpoint has no models. Set the model in Settings → AI CLI."
            );
          }
        }
        const officialOpenAi = new URL(request.endpoint).hostname === "api.openai.com";
        const reasoningModel = /^(gpt-[56]|o[134])/.test(model);
        const response = await fetch(request.endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            model,
            stream: true,
            ...(officialOpenAi && reasoningModel ? {} : { temperature: request.temperature }),
            [officialOpenAi ? "max_completion_tokens" : "max_tokens"]: request.maxOutputTokens,
            ...(request.reasoningEffort ? { reasoning_effort: request.reasoningEffort } : {}),
            messages: [
              { role: "system", content: request.system },
              {
                role: "user",
                content: request.images?.length ? [
                  { type: "text", text: request.user },
                  ...request.images.flatMap((image) => [
                    { type: "text", text: image.label },
                    { type: "image_url", image_url: { url: image.dataUrl } },
                  ]),
                ] : request.user,
              },
            ],
          }),
          signal: AbortSignal.timeout(300_000),
        });
        if (!response.ok || !response.body) {
          throw new Error(`The AI model returned HTTP ${response.status}.`);
        }

        const reader = response.body
          .pipeThrough(new TextDecoderStream())
          .getReader();
        let buffer = "";
        function readLine(line: string) {
          if (!line.startsWith("data:")) return false;
          const data = line.slice(5).trim();
          if (data === "[DONE]") return true;
          let event;
          try {
            event = JSON.parse(data);
          } catch {
            return false;
          }
          if (event.error) {
            throw new Error("The AI model reported a generation error.");
          }
          const text = event.choices?.[0]?.delta?.content;
          if (typeof text === "string") onDelta(text);
          return false;
        }

        try {
          for (;;) {
            const { value, done } = await reader.read();
            if (done) {
              readLine(buffer);
              return;
            }
            const lines = (buffer + value).split("\n");
            buffer = lines.pop() ?? "";
            if (buffer.length > 1_000_000) {
              throw new Error("The model returned an invalid AI stream.");
            }
            if (lines.some(readLine)) return;
          }
        } finally {
          await reader.cancel().catch(() => undefined);
          reader.releaseLock();
        }
      },
    },

    search: {
      searchWebSources: async (
        query: string,
        sourceFilter: WebSourceFilter = "all",
        options?: WebSearchOptions
      ) => {
        const limit = Math.max(4, Math.min(32, options?.maxResults ?? 8));
        const ep = options?.enabledProviders;
        const allowWiki = ep?.wikipedia !== false;
        const allowOpenAlex = ep?.openalex !== false;
        const allowS2 = ep?.semanticScholar !== false;
        const allowBooks = ep?.books !== false;
        const allowWeb = ep?.web !== false;
        const searxngUrl = ep?.searxngUrl?.trim() || "";

        if (sourceFilter === "wikipedia") {
          return allowWiki ? searchWikipediaInBrowser(query, "wikipedia", options) : [];
        }
        if (sourceFilter === "openalex") {
          return allowOpenAlex ? searchOpenAlexInBrowser(query, limit) : [];
        }
        if (sourceFilter === "semantic_scholar") {
          return allowS2 ? searchSemanticScholarInBrowser(query, limit) : [];
        }
        if (sourceFilter === "books") {
          return allowBooks ? searchOpenLibraryInBrowser(query, limit) : [];
        }
        if (sourceFilter === "web") {
          if (!allowWeb) return [];
          if (searxngUrl) return searchSearXngInBrowser(searxngUrl, query, limit);
          return searchWikipediaInBrowser(query, "web", options);
        }

        const tasks: Array<Promise<SearchResultItem[]>> = [];
        if (sourceFilter === "papers") {
          if (allowOpenAlex) tasks.push(searchOpenAlexInBrowser(query, Math.max(4, limit)));
          if (allowS2) tasks.push(searchSemanticScholarInBrowser(query, Math.max(4, limit)));
        } else if (sourceFilter === "harvest" || sourceFilter === "all") {
          const perBucket = sourceFilter === "harvest" ? Math.min(10, Math.max(5, limit)) : Math.max(4, Math.ceil(limit / 3));
          if (allowWiki) tasks.push(searchWikipediaInBrowser(query, "wikipedia", { ...options, maxResults: perBucket }));
          if (allowOpenAlex) tasks.push(searchOpenAlexInBrowser(query, perBucket));
          if (allowS2) tasks.push(searchSemanticScholarInBrowser(query, perBucket));
          if (allowBooks) tasks.push(searchOpenLibraryInBrowser(query, perBucket));
          if (allowWeb && searxngUrl) tasks.push(searchSearXngInBrowser(searxngUrl, query, perBucket));
        } else {
          return searchWikipediaInBrowser(query, sourceFilter, options);
        }

        const buckets = await Promise.all(tasks);
        const merged: SearchResultItem[] = [];
        const seenUrls = new Set<string>();
        const maxLen = Math.max(0, ...buckets.map((b) => b.length));
        const cap = sourceFilter === "harvest" ? 60 : limit;
        for (let i = 0; i < maxLen && merged.length < cap; i++) {
          for (const bucket of buckets) {
            const item = bucket[i];
            if (item && !seenUrls.has(item.url) && merged.length < cap) {
              seenUrls.add(item.url);
              merged.push(item);
            }
          }
        }
        return merged;
      },

      searchSentencesInContext: (query: string, options?: SentenceSearchOptions) =>
        searchSentencesInBrowser(query, options),

      fetchUrlArticle: async (url: string, options?: { useJinaReader?: boolean }) => {
        if (url.includes("wikipedia.org/wiki/")) {
          return fetchWikipediaArticleInBrowser(url);
        }
        if (/openalex\.org\/W\d+/i.test(url)) {
          const oa = await fetchOpenAlexArticleInBrowser(url);
          if (oa) return oa;
          throw new Error("Could not fetch OpenAlex work record");
        }
        if (url.includes("openlibrary.org/works/") || url.includes("openlibrary.org/books/")) {
          const book = await fetchOpenLibraryArticleInBrowser(url);
          if (book) return book;
          throw new Error("Could not fetch Open Library book record");
        }
        if (options?.useJinaReader !== false) {
          const jina = await fetchViaJinaReaderInBrowser(url);
          if (jina) return jina;
        }
        return fetchWikipediaArticleInBrowser(url);
      },

      fetchRemotePdf: (url: string, fallbackFileName?: string) =>
        fetchRemotePdfInBrowser(url, fallbackFileName),

      fetchPaperCitations: (identifier: string, limit = 10) =>
        fetchPaperCitationsInBrowser(identifier, limit),

      getCachedLinkPreview: (url: string) =>
        linkPreviewCache.get(url.trim()) || null,

      fetchLinkPreview: async (url: string, fallbackTitle?: string) => {
        const cleanUrl = url.trim();
        const cached = linkPreviewCache.get(cleanUrl);
        if (cached) return cached;
        const inflight = linkPreviewInflight.get(cleanUrl);
        if (inflight) return inflight;

        const work = fetchLinkPreviewInBrowser(cleanUrl, fallbackTitle).then(
          (preview) => {
            linkPreviewCache.set(cleanUrl, preview);
            return preview;
          }
        );

        linkPreviewInflight.set(cleanUrl, work);
        try {
          return await work;
        } finally {
          linkPreviewInflight.delete(cleanUrl);
        }
      },
    },

    vault: {
      persistWorkspaceToDisk: async () => {},
      loadWorkspaceFromDisk: async () => null,
      exportDossierMarkdown: async (filename: string, markdown: string) => {
        const blob = new Blob([markdown], { type: "text/markdown;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = filename.endsWith(".md") ? filename : `${filename}.md`;
        a.click();
        URL.revokeObjectURL(url);
        return a.download;
      },
      listVaults: async () => readBrowserRegistry(),
      getDefaultVaultsDir: async () => "~/Documents",
      createVault: async (name: string, parentDir: string): Promise<VaultLoadResult> => {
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
        const saved =
          typeof window !== "undefined"
            ? window.localStorage.getItem(`${BROWSER_VAULT_DATA_PREFIX}${entry.path}`)
            : null;
        return {
          vault: entry,
          workspaceJson: saved,
          configJson: null,
          importedFolders: [],
          isNewEmpty: !saved,
        };
      },
      openVault: async (path: string): Promise<VaultLoadResult> => {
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
        const saved =
          typeof window !== "undefined"
            ? window.localStorage.getItem(`${BROWSER_VAULT_DATA_PREFIX}${entry.path}`)
            : null;
        return {
          vault: entry,
          workspaceJson: saved,
          configJson: null,
          importedFolders: [],
          isNewEmpty: !saved,
        };
      },
      removeVaultFromList: async (vaultId: string) => {
        const reg = readBrowserRegistry();
        const vaults = reg.vaults.filter((v) => v.id !== vaultId);
        const activeVaultId =
          reg.activeVaultId === vaultId ? vaults[0]?.id ?? null : reg.activeVaultId;
        const next = { activeVaultId, vaults };
        writeBrowserRegistry(next);
        return next;
      },
      syncVaultToDisk: async (vaultPath: string, workspacePayload: string) => {
        if (!vaultPath || typeof window === "undefined") return;
        try {
          window.localStorage.setItem(
            `${BROWSER_VAULT_DATA_PREFIX}${vaultPath}`,
            workspacePayload
          );
        } catch {
          // ignore quota errors
        }
      },
    },

    assets: {
      readDroppedPdf: async () => {
        throw new Error("Reading dropped filesystem PDF paths requires Tauri desktop runtime.");
      },
      saveVaultImage: async (_vaultPath, _filename, dataUrl) => dataUrl,
      resolveVaultAssetUrl: (src: string) => src || "",
      resolveHtmlVaultAssets: (html: string) => html,
    },

    system: {
      isDesktop: false,
      setDiscordPresence: async () => {},
      pickDirectoryDialog: async () => null,
      revealInFinder: async () => {},
      listenMenuActions: async () => () => {},
    },
  };
}
