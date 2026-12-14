import type { CliProviderInfo, CliSettings } from "@/types/investigation";

const PREFERRED_CLI_ORDER = ["agy", "codex", "claude", "gemini", "ollama", "opencode"];

export function resolveActiveCliProvider(
  providers: CliProviderInfo[],
  settings: CliSettings
): { providerId: string | null; label: string } {
  if (settings.mode === "offline") {
    return { providerId: null, label: "Built-in offline organizer" };
  }
  if (settings.mode === "custom") {
    if (settings.customCommand.trim()) {
      return { providerId: "custom", label: `Custom CLI (${settings.customCommand.split(" ")[0]})` };
    }
    return { providerId: null, label: "Built-in offline organizer" };
  }
  if (settings.mode !== "auto") {
    const picked = providers.find((p) => p.id === settings.mode && p.available);
    if (picked) {
      return { providerId: picked.id, label: `${picked.name} (${picked.binary})` };
    }
  }
  for (const id of PREFERRED_CLI_ORDER) {
    const found = providers.find((p) => p.id === id && p.available);
    if (found) {
      return { providerId: found.id, label: `${found.name} (${found.binary})` };
    }
  }
  return { providerId: null, label: "Built-in offline organizer" };
}
