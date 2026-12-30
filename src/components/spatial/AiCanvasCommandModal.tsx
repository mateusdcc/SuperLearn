import { consumeAiSourcePrompt } from "@/lib/chatSkills";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  CheckCircle2,
  FileText,
  Layers,
  Loader2,
  Sparkles,
  Target,
  Terminal,
  Undo2,
  Wand2,
} from "lucide-react";
import { toast } from "sonner";
import { useInvestigationStore } from "@/store/useInvestigationStore";
import { getVisibleCardIdSet } from "@/lib/archiveUtils";
import { resolveActiveCliProvider } from "@/services/cliProvider";
import {
  applyAiCanvasCommandPlan,
  runAiCanvasCommand,
  type AiCanvasCommandPlan,
  type AppliedCanvasCommandItem,
} from "@/services/aiCanvasCommand";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

interface AiCanvasCommandModalProps {
  getSpawnPos: () => { x: number; y: number };
  onFocusNode: (nodeId: string) => void;
}

const SUGGESTIONS = [
  "Add sources on ",
  "Generate a flashcard stack of the key concepts on this canvas",
  "Synthesize the cards on this canvas into a summary note",
  "Create a study checklist goal covering what is on this canvas",
];

export function AiCanvasCommandModal({
  getSpawnPos,
  onFocusNode,
}: AiCanvasCommandModalProps) {
  const open = useInvestigationStore((s) => s.aiCanvasCommandOpen);
  if (!open) return null;
  return (
    <AiCanvasCommandModalBody
      getSpawnPos={getSpawnPos}
      onFocusNode={onFocusNode}
    />
  );
}

function AiCanvasCommandModalBody({
  getSpawnPos,
  onFocusNode,
}: AiCanvasCommandModalProps) {
  const open = useInvestigationStore((s) => s.aiCanvasCommandOpen);
  const setOpen = useInvestigationStore((s) => s.setAiCanvasCommandOpen);
  const setCliSettingsOpen = useInvestigationStore((s) => s.setCliSettingsOpen);
  const activeCase = useInvestigationStore((s) => s.getActiveCase());
  const session = useInvestigationStore((s) => s.getActiveSession());
  const sessions = useInvestigationStore((s) => s.sessions);
  const activeArchiveId = useInvestigationStore((s) => s.activeArchiveId);
  const cliProviders = useInvestigationStore((s) => s.cliProviders);
  const cliSettings = useInvestigationStore((s) => s.cliSettings);
  const undo = useInvestigationStore((s) => s.undo);

  const [prompt, setPrompt] = useState("");
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState("");
  const [result, setResult] = useState<{
    plan: AiCanvasCommandPlan;
    created: AppliedCanvasCommandItem[];
  } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      const queued = consumeAiSourcePrompt();
      if (queued) setPrompt(queued);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const activeProvider = useMemo(
    () => resolveActiveCliProvider(cliProviders, cliSettings),
    [cliProviders, cliSettings]
  );

  const canvasContextSummary = useMemo(() => {
    const activeArchive = activeArchiveId
      ? (session.archives || []).find((a) => a.id === activeArchiveId)
      : null;
    const canvasTitle = activeArchive?.title || activeCase.title;
    const visible = getVisibleCardIdSet(session, activeArchiveId);
    const sources = session.sources.filter((s) => visible.has(s.id)).length;
    const notes = session.notes.filter((n) => visible.has(n.id)).length;
    const pdfs = (session.pdfs || []).filter((p) => visible.has(p.id)).length;
    const goals = (session.goals || []).filter((g) => visible.has(g.id)).length;
    const flashcards = (session.flashcards || []).filter((f) =>
      visible.has(f.id)
    ).length;
    const archives = (session.archives || []).filter(
      (a) => !a.stack && visible.has(a.id)
    ).length;

    const parts: string[] = [];
    if (sources > 0) parts.push(`${sources} source${sources === 1 ? "" : "s"}`);
    if (notes > 0) parts.push(`${notes} note${notes === 1 ? "" : "s"}`);
    if (pdfs > 0) parts.push(`${pdfs} PDF${pdfs === 1 ? "" : "s"}`);
    if (goals > 0) parts.push(`${goals} goal${goals === 1 ? "" : "s"}`);
    if (flashcards > 0)
      parts.push(`${flashcards} flashcard stack${flashcards === 1 ? "" : "s"}`);
    if (archives > 0) parts.push(`${archives} folder${archives === 1 ? "" : "s"}`);

    return {
      canvasTitle,
      total: sources + notes + pdfs + goals + flashcards + archives,
      summary: parts.length > 0 ? parts.join(" · ") : "Empty canvas",
    };
  }, [activeArchiveId, activeCase.title, session]);

  const handleRun = async (explicitPrompt?: string) => {
    const text = (explicitPrompt ?? prompt).trim();
    if (!text || running) return;
    setRunning(true);
    setResult(null);
    setProgress("Reading opened canvas…");

    const vaultId = useInvestigationStore.getState().activeVault?.id;
    try {
      const { plan } = await runAiCanvasCommand({
        instruction: text,
        caseDef: activeCase,
        session,
        sessions,
        activeArchiveId,
        cliProviders,
        cliSettings,
        onProgress: setProgress,
      });
      const current = useInvestigationStore.getState();
      if (current.activeVault?.id !== vaultId || current.activeCaseId !== activeCase.id ||
          current.activeArchiveId !== activeArchiveId || !current.aiCanvasCommandOpen) {
        toast.info("Canvas changed or AI helper closed; results were not appended.");
        return;
      }
      const created = applyAiCanvasCommandPlan(plan, getSpawnPos());
      if (plan.actions.some((action) => action.type === "add_sources")) {
        const count = created.filter((item) => item.kind === "source").length;
        plan.summary = count ? `Appended ${count} new reading source${count === 1 ? "" : "s"} to this canvas.`
          : "All discovered sources are already on this canvas.";
      }
      setResult({ plan, created });
      if (created.length > 0) {
        const firstCard = created.find((c) => c.kind !== "subgoal");
        if (firstCard) {
          requestAnimationFrame(() => onFocusNode(firstCard.id));
        }
        toast.success(plan.summary);
      } else {
        toast.info(plan.summary);
      }
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "AI Canvas Command failed"
      );
    } finally {
      setRunning(false);
      setProgress("");
    }
  };

  const renderKindIcon = (kind: AppliedCanvasCommandItem["kind"]) => {
    switch (kind) {
      case "flashcard":
        return <Layers className="h-3.5 w-3.5 shrink-0 text-violet-600" />;
      case "source":
        return <FileText className="h-3.5 w-3.5 shrink-0 text-blue-600" />;
      case "note":
        return <FileText className="h-3.5 w-3.5 shrink-0 text-emerald-600" />;
      case "goal":
      case "subgoal":
        return <Target className="h-3.5 w-3.5 shrink-0 text-amber-600" />;
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent
        data-testid="ai-canvas-command-dialog"
        className="flex w-[calc(100vw-2rem)] max-w-xl flex-col gap-0 overflow-hidden p-0"
        aria-describedby={undefined}
      >
        <DialogTitle className="sr-only">AI Canvas Command</DialogTitle>

        {/* Header */}
        <div className="flex min-w-0 items-center justify-between gap-2 border-b border-zinc-200 py-3 pl-4 pr-12">
          <div className="flex min-w-0 items-center gap-2">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-zinc-900 text-white">
              <Wand2 className="h-3.5 w-3.5" />
            </span>
            <div className="min-w-0">
              <h2 className="truncate text-sm font-semibold text-zinc-950">
                AI Canvas Command
              </h2>
              <p
                data-testid="ai-canvas-command-context"
                className="truncate text-[11px] text-zinc-500"
              >
                Reading &ldquo;{canvasContextSummary.canvasTitle}&rdquo; ·{" "}
                {canvasContextSummary.summary}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              setOpen(false);
              setCliSettingsOpen(true);
            }}
            title="Configure local AI CLI or endpoint"
            className="inline-flex shrink-0 items-center gap-1 rounded-md border border-zinc-200 bg-zinc-50 px-2 py-1 text-[10.5px] font-medium text-zinc-600 transition-colors hover:bg-zinc-100 hover:text-zinc-900"
          >
            <Terminal className="h-3 w-3" />
            <span className="max-w-[140px] truncate">
              {activeProvider.providerId
                ? activeProvider.label
                : "Built-in Canvas AI"}
            </span>
          </button>
        </div>

        {/* Command Input Bar */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleRun();
          }}
          className="min-w-0 border-b border-zinc-100 bg-zinc-50/70 px-4 py-3"
        >
          <div className="flex min-w-0 items-center gap-2">
            <input
              ref={inputRef}
              aria-label="AI canvas command input"
              data-testid="ai-canvas-command-input"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              disabled={running}
              placeholder="Ask AI to add sources, create notes, flashcards or study goals…"
              className="h-9 min-w-0 flex-1 rounded-lg border border-zinc-200 bg-white px-3 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-500 focus:outline-none"
            />
            <Button
              type="submit"
              size="sm"
              disabled={running || !prompt.trim()}
              className="h-9 shrink-0 gap-1.5 bg-zinc-900 px-3.5 text-xs text-white hover:bg-zinc-800"
            >
              {running ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              {running ? "Running…" : "Run"}
            </Button>
          </div>

          {!result && !running && (
            <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
              {SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => {
                    setPrompt(s);
                    inputRef.current?.focus();
                  }}
                  className="rounded-md border border-zinc-200/80 bg-white px-2 py-1 text-[10.5px] text-zinc-600 transition-colors hover:border-zinc-300 hover:bg-zinc-100 hover:text-zinc-900"
                >
                  {s}
                </button>
              ))}
            </div>
          )}
        </form>

        {/* Body: Running / Result */}
        <div className="min-w-0 max-h-[60vh] overflow-y-auto px-4 py-3.5">
          {running ? (
            <div className="flex flex-col items-center justify-center gap-2 py-8 text-center">
              <Loader2 className="h-5 w-5 animate-spin text-zinc-700" />
              <p className="text-xs font-medium text-zinc-800">
                {progress || "Reading opened canvas…"}
              </p>
              <p className="text-[11px] text-zinc-400">
                Working on &ldquo;{canvasContextSummary.canvasTitle}&rdquo;
              </p>
            </div>
          ) : result ? (
            <div
              data-testid="ai-canvas-command-result"
              className="space-y-3"
            >
              <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/50 p-3">
                <div className="flex items-center justify-between gap-2 text-[10.5px]">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-800">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Done
                  </span>
                  <span className="font-mono text-[10px] text-zinc-500">
                    {result.plan.engineLabel}
                  </span>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-zinc-800">
                  {result.plan.summary}
                </p>
              </div>

              {result.created.length > 0 && (
                <div className="space-y-1.5">
                  <p className="font-mono text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
                    Created on canvas ({result.created.length})
                  </p>
                  <div className="space-y-1">
                    {result.created.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setOpen(false);
                          if (item.kind !== "subgoal") {
                            onFocusNode(item.id);
                          }
                        }}
                        className="flex w-full items-center justify-between gap-2 rounded-lg border border-zinc-200 bg-white px-2.5 py-2 text-left text-xs transition-colors hover:bg-zinc-50"
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          {renderKindIcon(item.kind)}
                          <span className="truncate font-medium text-zinc-900">
                            {item.title}
                          </span>
                        </span>
                        <span className="inline-flex shrink-0 items-center gap-1.5 font-mono text-[10px] text-zinc-500">
                          {item.detail}
                          <ArrowRight className="h-3 w-3 text-zinc-400" />
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between border-t border-zinc-100 pt-2.5">
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    const undone = undo();
                    if (undone) {
                      toast.info(`Undid: ${undone}`);
                      setResult(null);
                    }
                  }}
                  className="h-7 gap-1 px-2 text-[11px] text-zinc-500 hover:text-zinc-900"
                >
                  <Undo2 className="h-3 w-3" />
                  Undo
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => setOpen(false)}
                  className="h-7 shrink-0 px-3 text-xs"
                >
                  Done
                </Button>
              </div>
            </div>
          ) : (
            <p className="py-2 text-[11.5px] leading-relaxed text-zinc-500">
              AI Canvas Command reads everything visible on{" "}
              <strong className="text-zinc-800">
                {canvasContextSummary.canvasTitle}
              </strong>{" "}
              and can discover external reading sources, create flashcard stacks, synthesis notes, checklist
              goals, or folder subgoals on the board. Press{" "}
              <kbd className="rounded bg-zinc-100 px-1 font-mono text-[10px] text-zinc-600">
                ⌘J
              </kbd>{" "}
              anytime.
            </p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
