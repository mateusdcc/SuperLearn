import { getPlatform, type CliPromptResponse } from "@/kernel/platform";
import { DEFAULT_AI_ENDPOINT, getAiEndpoint } from "@/lib/chatSettings";
import { isReasoningEffort, type AiPromptImage, type ReasoningEffort } from "@/types/ai";
import type { ChatSettings, CliProviderInfo, CliSettings } from "@/types/investigation";

const PREFERRED_CLI_ORDER = ["agy", "codex", "claude", "gemini", "ollama", "opencode"];

export const DEFAULT_CLI_SETTINGS: CliSettings = {
  mode: "auto",
  modelOverride: "",
  customCommand: "",
  endpoint: DEFAULT_AI_ENDPOINT,
  apiKeyEnv: "",
};

export interface ResolvedAiProvider {
  providerId: string | null;
  label: string;
  kind: "cli" | "endpoint" | "offline";
}

export function normalizeCliSettings(
  settings?: Partial<CliSettings>,
  legacyChat?: Partial<ChatSettings>
): CliSettings {
  const endpoint =
    typeof settings?.endpoint === "string"
      ? settings.endpoint
      : typeof legacyChat?.endpoint === "string" && legacyChat.endpoint.trim()
      ? legacyChat.endpoint
      : DEFAULT_AI_ENDPOINT;
  const apiKeyEnv =
    typeof settings?.apiKeyEnv === "string"
      ? settings.apiKeyEnv
      : typeof legacyChat?.apiKeyEnv === "string"
      ? legacyChat.apiKeyEnv
      : "";
  return {
    mode: typeof settings?.mode === "string" && settings.mode.trim() ? settings.mode : "auto",
    modelOverride: typeof settings?.modelOverride === "string" ? settings.modelOverride : "",
    customCommand: typeof settings?.customCommand === "string" ? settings.customCommand : "",
    endpoint,
    apiKeyEnv,
    reasoningEffort: isReasoningEffort(settings?.reasoningEffort) ? settings.reasoningEffort : undefined,
  };
}

function endpointHostLabel(raw: string): string {
  try {
    return new URL(raw.trim()).host;
  } catch {
    return raw.trim();
  }
}

export function resolveActiveCliProvider(
  providers: CliProviderInfo[],
  settings: CliSettings
): ResolvedAiProvider {
  if (settings.mode === "offline") {
    return { providerId: null, label: "Built-in offline organizer", kind: "offline" };
  }
  if (settings.mode === "endpoint") {
    const raw = (settings.endpoint ?? "").trim();
    if (raw) {
      return {
        providerId: "endpoint",
        label: `Endpoint (${endpointHostLabel(raw)})`,
        kind: "endpoint",
      };
    }
    return { providerId: null, label: "Built-in offline organizer", kind: "offline" };
  }
  if (settings.mode === "custom") {
    if (settings.customCommand.trim()) {
      return {
        providerId: "custom",
        label: `Custom CLI (${settings.customCommand.split(" ")[0]})`,
        kind: "cli",
      };
    }
    return { providerId: null, label: "Built-in offline organizer", kind: "offline" };
  }
  if (settings.mode !== "auto") {
    const picked = providers.find((p) => p.id === settings.mode && p.available);
    if (picked) {
      return {
        providerId: picked.id,
        label: `${picked.name} (${picked.binary})`,
        kind: "cli",
      };
    }
  }
  for (const id of PREFERRED_CLI_ORDER) {
    const found = providers.find((p) => p.id === id && p.available);
    if (found) {
      return {
        providerId: found.id,
        label: `${found.name} (${found.binary})`,
        kind: "cli",
      };
    }
  }
  return { providerId: null, label: "Built-in offline organizer", kind: "offline" };
}

const STANDARD_EFFORTS = ["low", "medium", "high"] as const;
const OPENAI_EFFORTS = ["low", "medium", "high", "xhigh", "max", "ultra"] as const;
const AGY_EFFORTS = ["none", "low", "medium", "high", "xhigh", "max"] as const;

export function getReasoningEfforts(providers: CliProviderInfo[], settings: CliSettings): readonly ReasoningEffort[] {
  const { providerId } = resolveActiveCliProvider(providers, settings);
  const provider = providers.find((item) => item.id === providerId);
  const model = settings.modelOverride.trim() || provider?.default_model || "";
  if (providerId === "codex") {
    const levels = provider?.model_reasoning?.[model];
    return levels?.filter(isReasoningEffort) ?? ["none", "minimal", ...OPENAI_EFFORTS];
  }
  if (providerId === "agy") {
    const base = model.replace(/-(none|low|medium|high|xhigh|max)$/, "");
    const models = provider?.models ?? [];
    const levels = AGY_EFFORTS.filter((level) => models.includes(`${base}-${level}`));
    return levels.length ? levels : (models.includes(model) ? [] : AGY_EFFORTS);
  }
  if (providerId === "claude") return [...STANDARD_EFFORTS, "xhigh", "max"];
  if (providerId === "opencode") return model ? ["none", ...OPENAI_EFFORTS] : [];
  if (providerId === "ollama") return model.startsWith("gpt-oss") ? STANDARD_EFFORTS : ["none", "enabled"];
  if (providerId === "endpoint") return /^gpt-6/i.test(model) ? OPENAI_EFFORTS : ["none", "minimal", ...OPENAI_EFFORTS];
  return [];
}

export function getSelectedReasoningEffort(providers: CliProviderInfo[], settings: CliSettings) {
  const value = settings.reasoningEffort;
  return value && getReasoningEfforts(providers, settings).includes(value) ? value : undefined;
}

export function listAiEndpointModels(settings: CliSettings) {
  return getPlatform().cli.listEndpointModels({
    endpoint: getAiEndpoint(settings.endpoint || DEFAULT_AI_ENDPOINT),
    apiKeyEnv: (settings.apiKeyEnv || "").trim(),
  });
}

export interface SharedAiPromptOptions {
  providers: CliProviderInfo[];
  cliSettings: CliSettings;
  systemPrompt?: string;
  prompt: string;
  images?: AiPromptImage[];
  temperature?: number;
  maxOutputTokens?: number;
  timeoutSecs?: number;
}

export async function streamSharedAiPrompt(
  options: SharedAiPromptOptions,
  onDelta: (text: string) => void
): Promise<ResolvedAiProvider> {
  const { providers, cliSettings, systemPrompt, prompt } = options;
  const active = resolveActiveCliProvider(providers, cliSettings);
  const reasoningEffort = getSelectedReasoningEffort(providers, cliSettings);

  if (!active.providerId || active.kind === "offline") {
    if (cliSettings.mode === "offline") {
      throw new Error(
        "Shared AI provider is set to Offline. Select an AI provider in Settings → AI CLI to use Chat Nodes."
      );
    }
    if (cliSettings.mode === "endpoint") {
      throw new Error(
        "Set an OpenAI-compatible endpoint URL in Settings → AI CLI."
      );
    }
    throw new Error(
      "No active AI provider is available. Install a local AI CLI or select an OpenAI-compatible endpoint in Settings → AI CLI."
    );
  }

  if (active.kind === "endpoint") {
    const endpoint = getAiEndpoint(cliSettings.endpoint || DEFAULT_AI_ENDPOINT);
    await getPlatform().cli.streamEndpointPrompt(
      {
        endpoint,
        model: cliSettings.modelOverride.trim(),
        reasoningEffort,
        system: systemPrompt?.trim() || "",
        user: prompt,
        images: options.images,
        apiKeyEnv: (cliSettings.apiKeyEnv || "").trim(),
        temperature: options.temperature ?? 0.3,
        maxOutputTokens: options.maxOutputTokens ?? 4000,
      },
      onDelta
    );
    return active;
  }

  await getPlatform().cli.streamPrompt(
    {
      provider_id: active.providerId,
      prompt,
      images: options.images,
      system_prompt: systemPrompt?.trim() || undefined,
      model: cliSettings.modelOverride.trim() || undefined,
      reasoning_effort: reasoningEffort,
      custom_command: cliSettings.customCommand.trim() || undefined,
      timeout_secs: options.timeoutSecs ?? 180,
    },
    onDelta
  );
  return active;
}

export async function runSharedAiPrompt(
  options: SharedAiPromptOptions
): Promise<CliPromptResponse> {
  const { providers, cliSettings, systemPrompt, prompt } = options;
  const active = resolveActiveCliProvider(providers, cliSettings);
  const reasoningEffort = getSelectedReasoningEffort(providers, cliSettings);
  const started = Date.now();

  if (!active.providerId || active.kind === "offline") {
    return {
      ok: false,
      provider_id: cliSettings.mode || "offline",
      output: "",
      stderr: "",
      duration_ms: 0,
      error: "No active AI provider is configured.",
    };
  }

  if (active.kind === "endpoint") {
    let output = "";
    try {
      const endpoint = getAiEndpoint(cliSettings.endpoint || DEFAULT_AI_ENDPOINT);
      await getPlatform().cli.streamEndpointPrompt(
        {
          endpoint,
          model: cliSettings.modelOverride.trim(),
          reasoningEffort,
          system: systemPrompt?.trim() || "",
          user: prompt,
          images: options.images,
          apiKeyEnv: (cliSettings.apiKeyEnv || "").trim(),
          temperature: options.temperature ?? 0.2,
          maxOutputTokens: options.maxOutputTokens ?? 4000,
        },
        (delta) => {
          output += delta;
        }
      );
      return {
        ok: output.trim().length > 0,
        provider_id: "endpoint",
        output: output.trim(),
        stderr: "",
        duration_ms: Date.now() - started,
        error: output.trim().length > 0 ? null : "The AI endpoint returned an empty response.",
      };
    } catch (err) {
      return {
        ok: false,
        provider_id: "endpoint",
        output,
        stderr: "",
        duration_ms: Date.now() - started,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  return getPlatform().cli.runPrompt({
    provider_id: active.providerId,
    prompt,
    images: options.images,
    system_prompt: systemPrompt?.trim() || undefined,
    model: cliSettings.modelOverride.trim() || undefined,
    reasoning_effort: reasoningEffort,
    custom_command: cliSettings.customCommand.trim() || undefined,
    timeout_secs: options.timeoutSecs ?? 90,
  });
}
