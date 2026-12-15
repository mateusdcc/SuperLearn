import { useState } from "react";
import {
  Check,
  Loader2,
  Play,
  RefreshCw,
} from "lucide-react";
import { toast } from "sonner";
import { useInvestigationStore } from "@/store/useInvestigationStore";
import { detectCliProviders, runCliPrompt } from "@/services/tauriBridge";
import { resolveActiveCliProvider, runSharedAiPrompt } from "@/services/cliProvider";
import { DEFAULT_AI_ENDPOINT } from "@/lib/chatSettings";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  ScrollArea,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  TextInput,
} from "@/components/ui/primitives";
import { cn } from "@/lib/utils";

export function CliEngineDialog() {
  const open = useInvestigationStore((s) => s.cliSettingsOpen);
  if (!open) return null;
  return <CliEngineDialogBody />;
}

function CliEngineDialogBody() {
  const open = useInvestigationStore((s) => s.cliSettingsOpen);
  const setOpen = useInvestigationStore((s) => s.setCliSettingsOpen);
  const providers = useInvestigationStore((s) => s.cliProviders);
  const setCliProviders = useInvestigationStore((s) => s.setCliProviders);
  const cliSettings = useInvestigationStore((s) => s.cliSettings);
  const updateCliSettings = useInvestigationStore((s) => s.updateCliSettings);

  const [scanning, setScanning] = useState(false);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<string | null>(null);

  const active = resolveActiveCliProvider(providers, cliSettings);
  const activeProviderInfo =
    cliSettings.mode === "endpoint"
      ? undefined
      : providers.find((p) => p.id === active.providerId) ||
        providers.find((p) => p.id === cliSettings.mode) ||
        providers.find((p) => p.available);
  const detectedModels = activeProviderInfo?.models || [];
  const isCustomModel =
    Boolean(cliSettings.modelOverride) &&
    !detectedModels.includes(cliSettings.modelOverride);

  const handleRescan = async () => {
    setScanning(true);
    try {
      const found = await detectCliProviders();
      setCliProviders(found);
      toast.success(
        `${found.filter((p) => p.available).length} local CLI(s) found`
      );
    } finally {
      setScanning(false);
    }
  };

  const handlePing = async (providerId: string) => {
    setTestingId(providerId);
    setTestResult(null);
    try {
      const res =
        providerId === "endpoint"
          ? await runSharedAiPrompt({
              providers,
              cliSettings: { ...cliSettings, mode: "endpoint" },
              prompt: "Reply with exactly: OK",
              timeoutSecs: 45,
            })
          : await runCliPrompt({
              provider_id: providerId,
              prompt: "Reply with exactly: OK",
              model: cliSettings.modelOverride || undefined,
              custom_command: cliSettings.customCommand || undefined,
              timeout_secs: 45,
            });
      if (res.ok) {
        setTestResult(`${providerId} responded in ${res.duration_ms}ms`);
        toast.success(`${providerId} OK`);
      } else {
        setTestResult(res.error || res.stderr || "Failed");
        toast.error(res.error || "AI provider error");
      }
    } finally {
      setTestingId(null);
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <div className="flex items-center justify-between pr-6">
            <DialogTitle>AI CLI Engine</DialogTitle>
            <Button
              size="sm"
              variant="ghost"
              disabled={scanning}
              onClick={handleRescan}
            >
              <RefreshCw
                className={cn("h-3.5 w-3.5", scanning && "animate-spin")}
              />
              Rescan
            </Button>
          </div>
          <DialogDescription>
            Shared across Chat Nodes and AI Organize. Detects locally installed CLIs (no API keys), or uses an OpenAI-compatible endpoint. Active:{" "}
            <strong className="font-medium text-foreground">
              {active.label}
            </strong>
          </DialogDescription>
        </DialogHeader>

        <ScrollArea className="max-h-[380px] pr-1">
          <div className="space-y-2">
            {/* Auto, Endpoint & Offline rows */}
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => updateCliSettings({ mode: "auto" })}
                className={cn(
                  "rounded-lg border p-3 text-left transition-colors",
                  cliSettings.mode === "auto"
                    ? "border-zinc-900 bg-zinc-50"
                    : "border-border hover:bg-zinc-50/70"
                )}
              >
                <div className="flex items-center justify-between text-xs font-medium">
                  <span>Auto-detect</span>
                  {cliSettings.mode === "auto" && (
                    <Check className="h-3.5 w-3.5" />
                  )}
                </div>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  Uses the best detected local CLI.
                </p>
              </button>

              <button
                type="button"
                onClick={() =>
                  updateCliSettings({
                    mode: "endpoint",
                    endpoint: cliSettings.endpoint || DEFAULT_AI_ENDPOINT,
                  })
                }
                className={cn(
                  "rounded-lg border p-3 text-left transition-colors",
                  cliSettings.mode === "endpoint"
                    ? "border-zinc-900 bg-zinc-50"
                    : "border-border hover:bg-zinc-50/70"
                )}
              >
                <div className="flex items-center justify-between text-xs font-medium">
                  <span>HTTP Endpoint</span>
                  {cliSettings.mode === "endpoint" && (
                    <Check className="h-3.5 w-3.5" />
                  )}
                </div>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  Ollama or OpenAI-compatible API.
                </p>
              </button>

              <button
                type="button"
                onClick={() => updateCliSettings({ mode: "offline" })}
                className={cn(
                  "rounded-lg border p-3 text-left transition-colors",
                  cliSettings.mode === "offline"
                    ? "border-zinc-900 bg-zinc-50"
                    : "border-border hover:bg-zinc-50/70"
                )}
              >
                <div className="flex items-center justify-between text-xs font-medium">
                  <span>Built-in offline</span>
                  {cliSettings.mode === "offline" && (
                    <Check className="h-3.5 w-3.5" />
                  )}
                </div>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  Organizes locally without AI calls.
                </p>
              </button>
            </div>

            {cliSettings.mode === "endpoint" && (
              <div className="space-y-2 rounded-lg border border-border bg-zinc-50/60 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium">OpenAI-compatible endpoint</span>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 px-2 text-[11px]"
                    disabled={testingId === "endpoint"}
                    onClick={() => void handlePing("endpoint")}
                  >
                    {testingId === "endpoint" ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <Play className="h-3 w-3" />
                    )}
                    Test
                  </Button>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <label className="text-[11px] text-muted-foreground">Endpoint URL</label>
                    <TextInput
                      aria-label="Endpoint URL"
                      value={cliSettings.endpoint ?? DEFAULT_AI_ENDPOINT}
                      onChange={(e) => updateCliSettings({ endpoint: e.target.value })}
                      placeholder={DEFAULT_AI_ENDPOINT}
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] text-muted-foreground">API key env var</label>
                    <TextInput
                      aria-label="Endpoint API key env var"
                      value={cliSettings.apiKeyEnv ?? ""}
                      onChange={(e) => updateCliSettings({ apiKeyEnv: e.target.value })}
                      placeholder="Optional · Desktop"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* Detected CLIs */}
            <div className="divide-y divide-border rounded-lg border border-border">
              {providers.map((p) => {
                const selected = cliSettings.mode === p.id;
                return (
                  <div
                    key={p.id}
                    className={cn(
                      "p-3 transition-colors",
                      !p.available && "opacity-50"
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-medium">{p.name}</span>
                          <code className="rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-[10px] text-zinc-700">
                            {p.binary}
                          </code>
                          {p.available && (
                            <Badge variant="success">Installed</Badge>
                          )}
                        </div>
                        {p.resolved_path && (
                          <p className="mt-0.5 truncate font-mono text-[10px] text-muted-foreground">
                            {p.resolved_path}
                            {p.version ? ` · ${p.version}` : ""}
                          </p>
                        )}
                      </div>

                      {p.available && (
                        <div className="flex shrink-0 items-center gap-1">
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-7 px-2 text-[11px]"
                            disabled={testingId === p.id}
                            onClick={() => void handlePing(p.id)}
                          >
                            {testingId === p.id ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <Play className="h-3 w-3" />
                            )}
                            Test
                          </Button>
                          <Button
                            size="sm"
                            variant={selected ? "default" : "outline"}
                            className="h-7 px-2.5 text-[11px]"
                            onClick={() => updateCliSettings({ mode: p.id })}
                          >
                            {selected ? "Active" : "Use"}
                          </Button>
                        </div>
                      )}
                    </div>

                    {p.models.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1">
                        {p.models.map((m) => (
                          <button
                            key={m}
                            type="button"
                            onClick={() =>
                              updateCliSettings({
                                mode: p.available ? p.id : cliSettings.mode,
                                modelOverride: m,
                              })
                            }
                            className={cn(
                              "rounded border px-1.5 py-0.5 font-mono text-[10px]",
                              (cliSettings.mode === p.id ||
                                (cliSettings.mode === "auto" &&
                                  active.providerId === p.id)) &&
                                cliSettings.modelOverride === m
                                ? "border-zinc-900 bg-zinc-900 text-white"
                                : "border-border bg-white text-zinc-600 hover:bg-zinc-50"
                            )}
                          >
                            {m}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Detected Model Selector & Optional Overrides */}
            <div className="grid grid-cols-2 gap-2 pt-1">
              <div className="space-y-1">
                <label className="text-[11px] text-muted-foreground">
                  Model ({detectedModels.length} detected)
                </label>
                {detectedModels.length > 0 ? (
                  <div className="space-y-1.5">
                    <Select
                      value={
                        !cliSettings.modelOverride
                          ? "__default__"
                          : isCustomModel
                          ? "__custom__"
                          : cliSettings.modelOverride
                      }
                      onValueChange={(v) => {
                        if (v === "__default__") {
                          updateCliSettings({ modelOverride: "" });
                        } else if (v === "__custom__") {
                          updateCliSettings({
                            modelOverride: cliSettings.modelOverride || "custom-model",
                          });
                        } else {
                          updateCliSettings({ modelOverride: v });
                        }
                      }}
                    >
                      <SelectTrigger aria-label="Select CLI model" className="h-8 text-xs">
                        <SelectValue placeholder="Provider default" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__default__">
                          Provider default
                        </SelectItem>
                        {detectedModels.map((m) => (
                          <SelectItem key={m} value={m}>
                            {m}
                          </SelectItem>
                        ))}
                        <SelectItem value="__custom__">
                          Custom model…
                        </SelectItem>
                      </SelectContent>
                    </Select>
                    {isCustomModel && (
                      <TextInput
                        value={cliSettings.modelOverride}
                        onChange={(e) =>
                          updateCliSettings({ modelOverride: e.target.value })
                        }
                        placeholder="Enter custom model name"
                      />
                    )}
                  </div>
                ) : (
                  <TextInput
                    value={cliSettings.modelOverride}
                    onChange={(e) =>
                      updateCliSettings({ modelOverride: e.target.value })
                    }
                    placeholder={
                      cliSettings.mode === "endpoint"
                        ? "Auto-detect from endpoint"
                        : "Default"
                    }
                  />
                )}
              </div>
              <div className="space-y-1">
                <label className="text-[11px] text-muted-foreground">
                  Custom CLI command
                </label>
                <TextInput
                  value={cliSettings.customCommand}
                  onChange={(e) =>
                    updateCliSettings({
                      customCommand: e.target.value,
                      mode: e.target.value.trim() ? "custom" : "auto",
                    })
                  }
                  placeholder="my-cli --prompt {prompt}"
                />
              </div>
            </div>

            {testResult && (
              <p className="rounded-md bg-zinc-100 px-3 py-2 font-mono text-[11px] text-zinc-700">
                {testResult}
              </p>
            )}
          </div>
        </ScrollArea>
      </DialogContent>
    </Dialog>
  );
}
