import type { PlatformPort } from "./ports";
import { createTauriPlatformAdapter } from "./tauriAdapter";
import { createWebPlatformAdapter } from "./webAdapter";

export function isTauriRuntime(): boolean {
  return (
    typeof window !== "undefined" &&
    ("__TAURI_INTERNALS__" in window || "__TAURI__" in window)
  );
}

let activePlatform: PlatformPort | null = null;
let overridePlatform: PlatformPort | null = null;

export function getPlatform(): PlatformPort {
  if (overridePlatform) return overridePlatform;
  const desktop = isTauriRuntime();
  if (!activePlatform || activePlatform.system.isDesktop !== desktop) {
    activePlatform = desktop
      ? createTauriPlatformAdapter()
      : createWebPlatformAdapter();
  }
  return activePlatform;
}

export function setPlatformAdapter(adapter: PlatformPort | null): void {
  overridePlatform = adapter;
}

export * from "./ports";
export {
  extractMatchingSentencesBrowser,
  extractWikiLangFromUrl,
} from "./webSearchHelpers";
