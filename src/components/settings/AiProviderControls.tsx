import { useEffect, useState } from "react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue, TextInput } from "@/components/ui/primitives";
import { REASONING_LEVELS, isReasoningEffort, type CliProviderInfo, type CliSettings } from "@/types/ai";
import { getReasoningEfforts, getSelectedReasoningEffort, listAiEndpointModels, resolveActiveCliProvider } from "@/services/cliProvider";

interface ControlsProps {
  settings: CliSettings;
  providers: CliProviderInfo[];
  update: (patch: Partial<CliSettings>) => void;
}

export function AiModelControl({ settings, providers, update, customMode, onCustomModeChange }: ControlsProps & {
  customMode?: boolean;
  onCustomModeChange?: (value: boolean) => void;
}) {
  const { endpoint, apiKeyEnv, mode } = settings;
  const [localCustom, setLocalCustom] = useState(false);
  const custom = customMode ?? localCustom;
  const setCustom = onCustomModeChange ?? setLocalCustom;
  const [remote, setRemote] = useState<{ models: string[]; error?: string }>({ models: [] });
  useEffect(() => {
    setCustom(false);
  }, [mode, setCustom]);
  useEffect(() => {
    if (mode !== "endpoint") return;
    let active = true;
    setRemote({ models: [] });
    const timer = window.setTimeout(() => {
      // Only the endpoint and credential name determine catalog contents.
      void listAiEndpointModels({ mode, endpoint, apiKeyEnv, modelOverride: "", customCommand: "" })
        .then((models) => { if (active) setRemote({ models }); })
        .catch((error: unknown) => {
          if (active) setRemote({ models: [], error: error instanceof Error ? error.message : String(error) });
        });
    }, 220);
    return () => { active = false; window.clearTimeout(timer); };
  }, [mode, endpoint, apiKeyEnv]);

  const providerId = resolveActiveCliProvider(providers, settings).providerId;
  const local = providers.find((item) => item.id === providerId) ?? (mode === "auto" ? providers[0] : undefined);
  const models = mode === "endpoint" ? remote.models : local?.models ?? [];
  const manual = custom || Boolean(settings.modelOverride && !models.includes(settings.modelOverride));
  const value = manual ? "custom" : settings.modelOverride ? `model:${settings.modelOverride}` : "default";
  return (
    <div className="w-56 max-w-full space-y-1.5">
      {models.length > 0 && (
        <Select value={value} onValueChange={(choice) => {
          setCustom(choice === "custom");
          if (choice !== "custom") update({ modelOverride: choice === "default" ? "" : choice.slice("model:".length) });
        }}>
          <SelectTrigger aria-label="AI provider model"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="default">Provider default{local?.default_model ? ` (${local.default_model})` : ""}</SelectItem>
            {models.map((model) => <SelectItem key={model} value={`model:${model}`}>{model}</SelectItem>)}
            <SelectItem value="custom">Custom model…</SelectItem>
          </SelectContent>
        </Select>
      )}
      {(!models.length || manual) && (
        <TextInput aria-label={models.length ? "Custom model name" : mode === "endpoint" ? "AI provider model" : "Model override"}
          value={settings.modelOverride} onChange={(event) => update({ modelOverride: event.target.value })}
          placeholder={mode === "endpoint" ? "Auto-detect from endpoint" : "Provider default"}
          className="font-mono text-xs" />
      )}
      {mode === "endpoint" && remote.error && (
        <p className="text-[11px] text-muted-foreground" role="status">{remote.error}</p>
      )}
    </div>
  );
}

export function AiReasoningControl({ settings, providers, update }: ControlsProps) {
  const levels = getReasoningEfforts(providers, settings);
  const selected = getSelectedReasoningEffort(providers, settings);
  return (
    <Select value={selected ?? "default"} disabled={!levels.length} onValueChange={(level) => {
      update({ reasoningEffort: isReasoningEffort(level) ? level : undefined });
    }}>
      <SelectTrigger aria-label="Reasoning level" className="w-56 max-w-full"><SelectValue /></SelectTrigger>
      <SelectContent>
        <SelectItem value="default">Provider default</SelectItem>
        {levels.map((level) => <SelectItem key={level} value={level}>{REASONING_LEVELS[level]}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}
