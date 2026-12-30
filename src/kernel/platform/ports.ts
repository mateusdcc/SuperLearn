import type { AiPromptImage, ReasoningEffort } from "@/types/ai";
import type { MathRenderer } from "@/types/noteMath";
import type { DiscordPresenceRequest } from "@/types/discord";
import type {
  CliProviderInfo,
  ClippedArticle,
  LinkPreviewData,
  PaperCitationsResponse,
  SearchResultItem,
  SentenceMatchItem,
  VaultRegistryEntry,
} from "@/types/investigation";

export interface VaultRegistry {
  activeVaultId: string | null;
  vaults: VaultRegistryEntry[];
}

export interface ImportedNote {
  mathRenderer?: MathRenderer | null;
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
  images?: AiPromptImage[];
  system_prompt?: string;
  model?: string;
  reasoning_effort?: ReasoningEffort;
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

export type WebSourceFilter =
  | "all"
  | "harvest"
  | "wikipedia"
  | "papers"
  | "openalex"
  | "semantic_scholar"
  | "books"
  | "arxiv"
  | "web";

export interface WebSearchOptions {
  wikipediaLanguages?: string[];
  maxResults?: number;
  enabledProviders?: {
    wikipedia?: boolean;
    openalex?: boolean;
    semanticScholar?: boolean;
    books?: boolean;
    arxiv?: boolean;
    web?: boolean;
    searxngUrl?: string;
    useJinaReader?: boolean;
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

export interface EndpointModelRequest {
  endpoint: string;
  apiKeyEnv: string;
}

export interface EndpointPromptRequest extends EndpointModelRequest {
  reasoningEffort?: ReasoningEffort;
  model: string;
  system: string;
  user: string;
  images?: AiPromptImage[];
  temperature: number;
  maxOutputTokens: number;
}

export interface CliPort {
  detectProviders(): Promise<CliProviderInfo[]>;
  listEndpointModels(request: EndpointModelRequest): Promise<string[]>;
  runPrompt(request: CliPromptRequest): Promise<CliPromptResponse>;
  streamPrompt(
    request: CliPromptRequest,
    onDelta: (text: string) => void
  ): Promise<void>;
  streamEndpointPrompt(
    request: EndpointPromptRequest,
    onDelta: (text: string) => void
  ): Promise<void>;
}

export interface SearchPort {
  searchWebSources(
    query: string,
    sourceFilter?: WebSourceFilter,
    options?: WebSearchOptions
  ): Promise<SearchResultItem[]>;
  searchSentencesInContext(
    query: string,
    options?: SentenceSearchOptions
  ): Promise<SentenceMatchItem[]>;
  fetchUrlArticle(url: string, options?: { useJinaReader?: boolean }): Promise<ClippedArticle>;
  fetchRemotePdf(url: string, fallbackFileName?: string): Promise<File>;
  fetchPaperCitations(identifier: string, limit?: number): Promise<PaperCitationsResponse>;
  getCachedLinkPreview(url: string): LinkPreviewData | null;
  fetchLinkPreview(url: string, fallbackTitle?: string): Promise<LinkPreviewData>;
}

export interface VaultPort {
  persistWorkspaceToDisk(payload: string): Promise<void>;
  loadWorkspaceFromDisk(): Promise<string | null>;
  exportDossierMarkdown(filename: string, markdown: string): Promise<string>;
  listVaults(): Promise<VaultRegistry>;
  getDefaultVaultsDir(): Promise<string>;
  createVault(name: string, parentDir: string): Promise<VaultLoadResult>;
  openVault(path: string): Promise<VaultLoadResult>;
  removeVaultFromList(vaultId: string): Promise<VaultRegistry>;
  syncVaultToDisk(
    vaultPath: string,
    workspacePayload: string,
    configPayload?: string
  ): Promise<void>;
}

export interface AssetPort {
  readDroppedPdf(path: string): Promise<File>;
  saveVaultImage(
    vaultPath: string | null,
    filename: string,
    dataUrl: string
  ): Promise<string>;
  resolveVaultAssetUrl(src: string): string;
  resolveHtmlVaultAssets(html: string): string;
}

export interface SystemPort {
  readonly isDesktop: boolean;
  setDiscordPresence(request: DiscordPresenceRequest | null): Promise<void>;
  pickDirectoryDialog(prompt?: string): Promise<string | null>;
  revealInFinder(path: string): Promise<void>;
  listenMenuActions(handler: (actionId: string) => void): Promise<() => void>;
}

export interface PlatformPort {
  readonly cli: CliPort;
  readonly search: SearchPort;
  readonly vault: VaultPort;
  readonly assets: AssetPort;
  readonly system: SystemPort;
}
