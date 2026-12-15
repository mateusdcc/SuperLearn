import type {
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

export interface EndpointPromptRequest {
  endpoint: string;
  model: string;
  system: string;
  user: string;
  apiKeyEnv: string;
  temperature: number;
  maxOutputTokens: number;
}

export interface CliPort {
  detectProviders(): Promise<CliProviderInfo[]>;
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
    sourceFilter?: "all" | "wikipedia" | "arxiv" | "web",
    options?: WebSearchOptions
  ): Promise<SearchResultItem[]>;
  searchSentencesInContext(
    query: string,
    options?: SentenceSearchOptions
  ): Promise<SentenceMatchItem[]>;
  fetchUrlArticle(url: string): Promise<ClippedArticle>;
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
