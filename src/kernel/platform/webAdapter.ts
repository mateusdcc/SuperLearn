import type {
  CliProviderInfo,
  LinkPreviewData,
  VaultRegistryEntry,
} from "@/types/investigation";
import type {
  CliPromptRequest,
  EndpointPromptRequest,
  PlatformPort,
  SentenceSearchOptions,
  VaultLoadResult,
  VaultRegistry,
  WebSearchOptions,
} from "./ports";
import {
  fetchLinkPreviewInBrowser,
  fetchWikipediaArticleInBrowser,
  searchSentencesInBrowser,
  searchWikipediaInBrowser,
} from "./webSearchHelpers";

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
          const list = await fetch(
            request.endpoint.replace(/\/chat\/completions$/, "/models"),
            { signal: AbortSignal.timeout(6000) }
          );
          if (!list.ok) {
            throw new Error(
              "Set an AI model in Settings → AI CLI or use an endpoint with model discovery."
            );
          }
          const catalog: { data?: { id?: string }[] } = await list.json();
          const models = (catalog.data ?? []).flatMap(({ id }) => (id ? [id] : []));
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
        const response = await fetch(request.endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            model,
            stream: true,
            temperature: request.temperature,
            max_tokens: request.maxOutputTokens,
            messages: [
              { role: "system", content: request.system },
              { role: "user", content: request.user },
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
      searchWebSources: (
        query: string,
        sourceFilter: "all" | "wikipedia" | "arxiv" | "web" = "all",
        options?: WebSearchOptions
      ) => searchWikipediaInBrowser(query, sourceFilter, options),

      searchSentencesInContext: (query: string, options?: SentenceSearchOptions) =>
        searchSentencesInBrowser(query, options),

      fetchUrlArticle: (url: string) => fetchWikipediaArticleInBrowser(url),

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
      pickDirectoryDialog: async () => null,
      revealInFinder: async () => {},
      listenMenuActions: async () => () => {},
    },
  };
}
