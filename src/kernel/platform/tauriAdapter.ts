import type {
  CliProviderInfo,
  ClippedArticle,
  LinkPreviewData,
  PaperCitationsResponse,
  SearchResultItem,
  SentenceMatchItem,
} from "@/types/investigation";
import type {
  CliPromptRequest,
  CliPromptResponse,
  EndpointPromptRequest,
  PlatformPort,
  SentenceSearchOptions,
  VaultLoadResult,
  VaultRegistry,
  WebSearchOptions,
  WebSourceFilter,
} from "./ports";
import { fetchLinkPreviewInBrowser, normalizeWikiLangs } from "./webSearchHelpers";

async function tauriInvoke<T>(
  cmd: string,
  args?: Record<string, unknown>
): Promise<T> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(cmd, args);
}

const linkPreviewCache = new Map<string, LinkPreviewData>();
const linkPreviewInflight = new Map<string, Promise<LinkPreviewData>>();

export function createTauriPlatformAdapter(): PlatformPort {
  const resolveVaultAssetUrl = (src: string): string => {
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
    const clean = src.replace(/^\/+/, "");
    return `slvault://localhost/${clean
      .split("/")
      .map((seg) => encodeURIComponent(seg))
      .join("/")}`;
  };

  return {
    cli: {
      detectProviders: () => tauriInvoke<CliProviderInfo[]>("detect_cli_providers"),
      listEndpointModels: (request) => tauriInvoke<string[]>("list_ai_endpoint_models", { request }),
      runPrompt: (request: CliPromptRequest) =>
        tauriInvoke<CliPromptResponse>("run_cli_prompt", { request }),
      streamPrompt: async (
        request: CliPromptRequest,
        onDelta: (text: string) => void
      ) => {
        const { Channel, invoke } = await import("@tauri-apps/api/core");
        const onText = new Channel<string>(onDelta);
        await invoke("stream_cli_prompt", { request, onText });
      },
      streamEndpointPrompt: async (
        request: EndpointPromptRequest,
        onDelta: (text: string) => void
      ) => {
        const { Channel, invoke } = await import("@tauri-apps/api/core");
        const onText = new Channel<string>(onDelta);
        await invoke("stream_chat", { request, onText });
      },
    },

    search: {
      searchWebSources: (
        query: string,
        sourceFilter: WebSourceFilter = "all",
        options?: WebSearchOptions
      ) => {
        const langs = normalizeWikiLangs(options?.wikipediaLanguages);
        const maxResults = Math.max(4, Math.min(32, options?.maxResults ?? 8));
        return tauriInvoke<SearchResultItem[]>("search_web_sources", {
          query,
          sourceFilter,
          wikipediaLanguages: langs,
          maxResults,
          enabledProviders: options?.enabledProviders,
        });
      },

      searchSentencesInContext: (query: string, options?: SentenceSearchOptions) => {
        const trimmed = query.trim();
        if (trimmed.length < 2) return Promise.resolve([]);
        const langs = normalizeWikiLangs(options?.wikipediaLanguages);
        const maxResults = Math.max(6, Math.min(50, options?.maxResults ?? 24));
        return tauriInvoke<SentenceMatchItem[]>("search_sentences_in_context", {
          query: trimmed,
          wikipediaLanguages: langs,
          maxResults,
          sources: options?.sources,
        });
      },

      fetchUrlArticle: (url: string, options?: { useJinaReader?: boolean }) =>
        tauriInvoke<ClippedArticle>("fetch_url_article", {
          url,
          useJinaReader: options?.useJinaReader,
        }),

      fetchRemotePdf: async (url: string, fallbackFileName?: string) => {
        const bytes = await tauriInvoke<ArrayBuffer>("fetch_remote_pdf", { url });
        const rawName =
          fallbackFileName ||
          decodeURIComponent(url.split("?")[0].split("/").pop() || "paper.pdf");
        const name = /\.pdf$/i.test(rawName) ? rawName : `${rawName}.pdf`;
        return new File([bytes], name, { type: "application/pdf" });
      },

      fetchPaperCitations: (identifier: string, limit = 10) =>
        tauriInvoke<PaperCitationsResponse>("fetch_paper_citations", {
          identifier,
          limit,
        }),

      getCachedLinkPreview: (url: string) =>
        linkPreviewCache.get(url.trim()) || null,

      fetchLinkPreview: async (url: string, fallbackTitle?: string) => {
        const cleanUrl = url.trim();
        const cached = linkPreviewCache.get(cleanUrl);
        if (cached) return cached;
        const inflight = linkPreviewInflight.get(cleanUrl);
        if (inflight) return inflight;

        const work = (async () => {
          try {
            const preview = await tauriInvoke<LinkPreviewData>("fetch_link_preview", {
              url: cleanUrl,
            });
            linkPreviewCache.set(cleanUrl, preview);
            return preview;
          } catch {
            const fallback = await fetchLinkPreviewInBrowser(cleanUrl, fallbackTitle);
            linkPreviewCache.set(cleanUrl, fallback);
            return fallback;
          }
        })();

        linkPreviewInflight.set(cleanUrl, work);
        try {
          return await work;
        } finally {
          linkPreviewInflight.delete(cleanUrl);
        }
      },
    },

    vault: {
      persistWorkspaceToDisk: async (payload: string) => {
        try {
          await tauriInvoke<string>("save_workspace_state", { payload });
        } catch {
          // localStorage fallback handles persistence
        }
      },
      loadWorkspaceFromDisk: async () => {
        try {
          return await tauriInvoke<string | null>("load_workspace_state");
        } catch {
          return null;
        }
      },
      exportDossierMarkdown: (filename: string, markdown: string) =>
        tauriInvoke<string>("export_dossier_markdown", { filename, markdown }),
      listVaults: () => tauriInvoke<VaultRegistry>("list_vaults"),
      getDefaultVaultsDir: () => tauriInvoke<string>("get_default_vaults_dir"),
      createVault: (name: string, parentDir: string) =>
        tauriInvoke<VaultLoadResult>("create_vault", { name, parentDir }),
      openVault: (path: string) =>
        tauriInvoke<VaultLoadResult>("open_vault", { path }),
      removeVaultFromList: (vaultId: string) =>
        tauriInvoke<VaultRegistry>("remove_vault_from_list", { vaultId }),
      syncVaultToDisk: async (
        vaultPath: string,
        workspacePayload: string,
        configPayload?: string
      ) => {
        if (!vaultPath) return;
        try {
          await tauriInvoke<string>("sync_vault_to_disk", {
            vaultPath,
            workspacePayload,
            configPayload: configPayload ?? null,
          });
        } catch {
          // ignore transient write errors
        }
      },
    },

    assets: {
      readDroppedPdf: async (path: string) => {
        const bytes = await tauriInvoke<ArrayBuffer>("read_dropped_pdf", { path });
        const name = path.split(/[/\\]/).pop() || "document.pdf";
        return new File([bytes], name, { type: "application/pdf" });
      },
      saveVaultImage: async (
        vaultPath: string | null,
        filename: string,
        dataUrl: string
      ) => {
        if (vaultPath) {
          try {
            return await tauriInvoke<string>("save_vault_image", {
              vaultPath,
              filename,
              base64Data: dataUrl,
            });
          } catch {
            // fall back to inline data URL
          }
        }
        return dataUrl;
      },
      resolveVaultAssetUrl,
      resolveHtmlVaultAssets: (html: string) => {
        if (!html) return html;
        return html.replace(
          /(<img\b[^>]*?\bsrc=")(assets\/[^"]+)(")/gi,
          (_, pre: string, rel: string, post: string) =>
            `${pre}${resolveVaultAssetUrl(rel)}${post}`
        );
      },
    },

    system: {
      isDesktop: true,
      setDiscordPresence: (request) => tauriInvoke<void>("set_discord_presence", { request }),
      pickDirectoryDialog: (prompt?: string) =>
        tauriInvoke<string | null>("pick_directory_dialog", {
          prompt: prompt ?? null,
        }),
      revealInFinder: async (path: string) => {
        if (path) {
          await tauriInvoke<void>("reveal_in_finder", { path });
        }
      },
      listenMenuActions: async (handler: (actionId: string) => void) => {
        const { listen } = await import("@tauri-apps/api/event");
        return listen<string>("menu-action", (event) => {
          if (typeof event.payload === "string") {
            handler(event.payload);
          }
        });
      },
    },
  };
}
