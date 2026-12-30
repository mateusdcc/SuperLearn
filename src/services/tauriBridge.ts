/**
 * Platform Bridge Facade — delegates all desktop/browser platform operations
 * through the Microkernel's Dependency-Inverted PlatformPort (`getPlatform()`).
 *
 * Consumers can migrate incrementally to `kernel.platform` / `getPlatform()`.
 */
import type {
  CliProviderInfo,
  ClippedArticle,
  LinkPreviewData,
  PaperCitationsResponse,
  SearchResultItem,
  SentenceMatchItem,
} from "@/types/investigation";
import {
  extractMatchingSentencesBrowser,
  extractWikiLangFromUrl,
  getPlatform,
  isTauriRuntime,
  type CliPromptRequest,
  type CliPromptResponse,
  type ImportedFolder,
  type ImportedNote,
  type SentenceSearchOptions,
  type VaultLoadResult,
  type VaultRegistry,
  type WebSearchOptions,
  type WebSourceFilter,
} from "@/kernel/platform";

export type {
  CliPromptRequest,
  CliPromptResponse,
  ImportedFolder,
  ImportedNote,
  SentenceSearchOptions,
  VaultLoadResult,
  VaultRegistry,
  WebSearchOptions,
  WebSourceFilter,
};

export { extractMatchingSentencesBrowser, extractWikiLangFromUrl, isTauriRuntime };

export function detectCliProviders(): Promise<CliProviderInfo[]> {
  return getPlatform().cli.detectProviders();
}

export function runCliPrompt(request: CliPromptRequest): Promise<CliPromptResponse> {
  return getPlatform().cli.runPrompt(request);
}

export function searchWebSources(
  query: string,
  sourceFilter: WebSourceFilter = "all",
  options?: WebSearchOptions
): Promise<SearchResultItem[]> {
  return getPlatform().search.searchWebSources(query, sourceFilter, options);
}

export function searchSentencesInContext(
  query: string,
  options?: SentenceSearchOptions
): Promise<SentenceMatchItem[]> {
  return getPlatform().search.searchSentencesInContext(query, options);
}

export function fetchUrlArticle(
  url: string,
  options?: { useJinaReader?: boolean }
): Promise<ClippedArticle> {
  return getPlatform().search.fetchUrlArticle(url, options);
}

export function fetchRemotePdf(
  url: string,
  fallbackFileName?: string
): Promise<File> {
  return getPlatform().search.fetchRemotePdf(url, fallbackFileName);
}

export function fetchPaperCitations(
  identifier: string,
  limit = 10
): Promise<PaperCitationsResponse> {
  return getPlatform().search.fetchPaperCitations(identifier, limit);
}

export function getCachedLinkPreview(url: string): LinkPreviewData | null {
  return getPlatform().search.getCachedLinkPreview(url);
}

export function fetchLinkPreview(
  url: string,
  fallbackTitle?: string
): Promise<LinkPreviewData> {
  return getPlatform().search.fetchLinkPreview(url, fallbackTitle);
}

export function persistWorkspaceToDisk(payload: string): Promise<void> {
  return getPlatform().vault.persistWorkspaceToDisk(payload);
}

export function loadWorkspaceFromDisk(): Promise<string | null> {
  return getPlatform().vault.loadWorkspaceFromDisk();
}

export function exportDossierMarkdown(
  filename: string,
  markdown: string
): Promise<string> {
  return getPlatform().vault.exportDossierMarkdown(filename, markdown);
}

export function listVaults(): Promise<VaultRegistry> {
  return getPlatform().vault.listVaults();
}

export function getDefaultVaultsDir(): Promise<string> {
  return getPlatform().vault.getDefaultVaultsDir();
}

export function createVault(
  name: string,
  parentDir: string
): Promise<VaultLoadResult> {
  return getPlatform().vault.createVault(name, parentDir);
}

export function openVault(path: string): Promise<VaultLoadResult> {
  return getPlatform().vault.openVault(path);
}

export function removeVaultFromList(vaultId: string): Promise<VaultRegistry> {
  return getPlatform().vault.removeVaultFromList(vaultId);
}

export function syncVaultToDisk(
  vaultPath: string,
  workspacePayload: string,
  configPayload?: string
): Promise<void> {
  return getPlatform().vault.syncVaultToDisk(
    vaultPath,
    workspacePayload,
    configPayload
  );
}

export function readDroppedPdf(path: string): Promise<File> {
  return getPlatform().assets.readDroppedPdf(path);
}

export function saveVaultImage(
  vaultPath: string | null,
  filename: string,
  dataUrl: string
): Promise<string> {
  return getPlatform().assets.saveVaultImage(vaultPath, filename, dataUrl);
}

export function resolveVaultAssetUrl(src: string): string {
  return getPlatform().assets.resolveVaultAssetUrl(src);
}

export function resolveHtmlVaultAssets(html: string): string {
  return getPlatform().assets.resolveHtmlVaultAssets(html);
}

export function pickDirectoryDialog(prompt?: string): Promise<string | null> {
  return getPlatform().system.pickDirectoryDialog(prompt);
}

export function revealInFinder(path: string): Promise<void> {
  return getPlatform().system.revealInFinder(path);
}

export function listenMenuActions(
  handler: (actionId: string) => void
): Promise<() => void> {
  return getPlatform().system.listenMenuActions(handler);
}
