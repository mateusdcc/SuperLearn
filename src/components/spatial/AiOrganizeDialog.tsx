import { useMemo, useState } from "react";
import {
  Archive,
  ArrowLeftRight,
  ArrowRight,
  Check,
  Copy,
  Globe,
  Layers,
  Link2,
  Loader2,
  Plus,
  RefreshCw,
  Settings,
  Sparkles,
  Terminal,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { useInvestigationStore } from "@/store/useInvestigationStore";
import { resolveActiveCliProvider } from "@/services/cliProvider";
import {
  AI_ORGANIZE_MODES,
  AiOrganizeCapabilities,
  planAiCanvasOrganization,
} from "@/services/aiCanvasOrganizer";
import type { AiCanvasOrganizePlan, AiOrganizeMode } from "@/types/investigation";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { getVisibleCardIdSet } from "@/lib/archiveUtils";

interface AiOrganizeDialogProps {
  onApplied?: () => void;
}

export function AiOrganizeDialog({ onApplied }: AiOrganizeDialogProps) {
  const open = useInvestigationStore((s) => s.aiOrganizeOpen);
  if (!open) return null;
  return <AiOrganizeDialogBody onApplied={onApplied} />;
}

function AiOrganizeDialogBody({ onApplied }: AiOrganizeDialogProps) {
  const open = useInvestigationStore((s) => s.aiOrganizeOpen);
  const setOpen = useInvestigationStore((s) => s.setAiOrganizeOpen);
  const setCliSettingsOpen = useInvestigationStore((s) => s.setCliSettingsOpen);
  const setSettingsOpen = useInvestigationStore((s) => s.setSettingsOpen);
  const appSettings = useInvestigationStore((s) => s.appSettings);
  const activeCase = useInvestigationStore((s) => s.getActiveCase());
  const activeSession = useInvestigationStore((s) => s.getActiveSession());
  const archiveId = useInvestigationStore((s) => s.activeArchiveId);
  const session = useMemo(() => {
    const visible = getVisibleCardIdSet(activeSession, archiveId);
    return {
      ...activeSession,
      sources: activeSession.sources.filter(({ id }) => visible.has(id)),
      notes: activeSession.notes.filter(({ id }) => visible.has(id)),
      goals: activeSession.goals.filter(({ id }) => visible.has(id)),
      flashcards: activeSession.flashcards.filter(({ id }) => visible.has(id)),
      groups: activeSession.groups.filter((group) => (group.archiveId ?? null) === archiveId),
      edges: activeSession.edges.filter(({ source, target }) => visible.has(source) && visible.has(target)),
    };
  }, [activeSession, archiveId]);
  const cliProviders = useInvestigationStore((s) => s.cliProviders);
  const cliSettings = useInvestigationStore((s) => s.cliSettings);
  const applyAiOrganizePlan = useInvestigationStore(
    (s) => s.applyAiOrganizePlan
  );

  const [mode, setMode] = useState<AiOrganizeMode>(
    () => appSettings.aiOrganizeDefaultMode || "balanced"
  );
  const [instruction, setInstruction] = useState("");
  const [usePrepend, setUsePrepend] = useState(true);
  const [capabilities, setCapabilities] = useState<AiOrganizeCapabilities>(() => {
    const initialMode = appSettings.aiOrganizeDefaultMode || "balanced";
    const meta = AI_ORGANIZE_MODES.find((m) => m.id === initialMode);
    return {
      readLinks: true,
      allowDeleteEdges: meta?.preset.allowDeleteEdges ?? true,
      allowMoveEdges: meta?.preset.allowMoveEdges ?? true,
      allowCreateEdges: meta?.preset.allowCreateEdges ?? true,
      allowRegroup: meta?.preset.allowRegroup ?? true,
      allowArchive:
        meta?.preset.allowArchive ??
        (appSettings.aiOrganizeAllowArchiveByDefault !== false),
      chainArchives: meta?.preset.chainArchives ?? true,
    };
  });

  const [running, setRunning] = useState(false);
  const [progressText, setProgressText] = useState("");
  const [plan, setPlan] = useState<AiCanvasOrganizePlan | null>(null);

  // Per-operation toggles so the user can approve or skip any individual arrow/archive/layout change
  const [disabledDeleteIds, setDisabledDeleteIds] = useState<Set<string>>(
    () => new Set()
  );
  const [disabledMoveIds, setDisabledMoveIds] = useState<Set<string>>(
    () => new Set()
  );
  const [disabledCreateIdxs, setDisabledCreateIdxs] = useState<Set<number>>(
    () => new Set()
  );
  const [disabledArchiveIdxs, setDisabledArchiveIdxs] = useState<Set<number>>(
    () => new Set()
  );
  const [applyLayout, setApplyLayout] = useState(true);
  const [applyGroups, setApplyGroups] = useState(true);

  const handleSelectMode = (nextMode: AiOrganizeMode) => {
    setMode(nextMode);
    const meta = AI_ORGANIZE_MODES.find((m) => m.id === nextMode);
    if (meta?.preset) {
      setCapabilities((prev) => ({
        ...prev,
        ...meta.preset,
      }));
    }
  };

  const activeProvider = useMemo(
    () => resolveActiveCliProvider(cliProviders, cliSettings),
    [cliProviders, cliSettings]
  );

  const titleById = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of session.sources) map.set(s.id, s.title);
    for (const n of session.notes) map.set(n.id, n.title);
    for (const g of session.goals || []) map.set(g.id, g.title);
    for (const f of session.flashcards || []) map.set(f.id, f.title);
    if (plan?.archives) {
      for (const a of plan.archives) {
        if (a.id) map.set(a.id, `📦 ${a.title}`);
      }
    }
    return map;
  }, [session.sources, session.notes, session.goals, session.flashcards, plan?.archives]);

  const edgeById = useMemo(
    () => new Map(session.edges.map((e) => [e.id, e])),
    [session.edges]
  );

  const totalCards =
    session.sources.length +
    session.notes.length +
    (session.goals?.length || 0) +
    (session.flashcards?.length || 0);

  const handleRun = async () => {
    if (running) return;
    if (totalCards === 0) {
      toast.info("Add at least one card to the canvas first");
      return;
    }
    setRunning(true);
    setProgressText("Reading board cards & links...");
    try {
      const nextPlan = await planAiCanvasOrganization({
        caseDef: activeCase,
        session,
        mode,
        prependPrompt: usePrepend ? appSettings.aiOrganizePrepend : "",
        instruction,
        capabilities,
        providers: cliProviders,
        cliSettings,
        onProgress: (msg) => setProgressText(msg),
      });
      setPlan(nextPlan);
      setDisabledDeleteIds(new Set());
      setDisabledMoveIds(new Set());
      setDisabledCreateIdxs(new Set());
      setDisabledArchiveIdxs(new Set());
      setApplyLayout(mode !== "links-only");
      setApplyGroups(capabilities.allowRegroup && mode !== "links-only");
    } catch (err) {
      toast.error((err as Error).message || "AI organization failed");
    } finally {
      setRunning(false);
      setProgressText("");
    }
  };

  const handleApply = () => {
    if (!plan) return;
    const filteredPlan: AiCanvasOrganizePlan = {
      ...plan,
      deleteEdges: plan.deleteEdges.filter(
        (d) => !disabledDeleteIds.has(d.edgeId)
      ),
      moveEdges: plan.moveEdges.filter((m) => !disabledMoveIds.has(m.edgeId)),
      createEdges: plan.createEdges.filter(
        (_, idx) => !disabledCreateIdxs.has(idx)
      ),
      archives: (plan.archives || []).filter(
        (_, idx) => !disabledArchiveIdxs.has(idx)
      ),
    };

    const stats = applyAiOrganizePlan(filteredPlan, {
      applyLayout,
      applyGroups,
      applyArchives: filteredPlan.archives.length > 0,
    });

    const parts: string[] = [];
    if (stats.deletedEdges > 0) parts.push(`-${stats.deletedEdges} removed`);
    if (stats.movedEdges > 0) parts.push(`~${stats.movedEdges} moved`);
    if (stats.createdEdges > 0) parts.push(`+${stats.createdEdges} added`);
    if (stats.archivesCreated > 0)
      parts.push(`${stats.archivesCreated} archived`);
    if (stats.repositionedCards > 0)
      parts.push(`${stats.repositionedCards} arranged`);

    toast.success(
      `AI organized canvas${parts.length ? ` (${parts.join(", ")})` : ""} · ⌘Z to undo`
    );
    setOpen(false);
    onApplied?.();
  };

  const toggleCap = (key: keyof AiOrganizeCapabilities) => {
    setCapabilities((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const toggleSetItem = <T,>(
    setter: React.Dispatch<React.SetStateAction<Set<T>>>,
    item: T
  ) => {
    setter((prev) => {
      const next = new Set(prev);
      if (next.has(item)) next.delete(item);
      else next.add(item);
      return next;
    });
  };

  const approvedDeleteCount = plan
    ? plan.deleteEdges.filter((d) => !disabledDeleteIds.has(d.edgeId)).length
    : 0;
  const approvedMoveCount = plan
    ? plan.moveEdges.filter((m) => !disabledMoveIds.has(m.edgeId)).length
    : 0;
  const approvedCreateCount = plan
    ? plan.createEdges.filter((_, i) => !disabledCreateIdxs.has(i)).length
    : 0;
  const approvedArchiveCount = plan
    ? (plan.archives || []).filter((_, i) => !disabledArchiveIdxs.has(i)).length
    : 0;
  const activeModeMeta =
    AI_ORGANIZE_MODES.find((m) => m.id === mode) || AI_ORGANIZE_MODES[0];
  const hasPrepend = Boolean(appSettings.aiOrganizePrepend?.trim());

  return (
    <Dialog open={open} onOpenChange={(v) => setOpen(v)}>
      <DialogContent
        data-testid="ai-organize-dialog"
        className="max-w-xl gap-0 overflow-hidden p-0"
        aria-describedby={undefined}
      >
        <DialogTitle className="sr-only">Organize Canvas with AI</DialogTitle>

        {/* Clean Minimal Header */}
        <div className="flex items-center justify-between border-b border-zinc-200 px-4 py-3 pr-10">
          <div className="flex items-center gap-2">
            <span className="flex h-6 w-6 items-center justify-center rounded-md bg-zinc-900 text-white">
              <Sparkles className="h-3.5 w-3.5" />
            </span>
            <div>
              <h2 className="text-sm font-semibold text-zinc-950">
                Organize Canvas with AI
              </h2>
              <p className="text-[11px] text-zinc-500">
                Reads {totalCards} card{totalCards === 1 ? "" : "s"}, all links
                &amp; {session.edges.length} arrow
                {session.edges.length === 1 ? "" : "s"}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              setOpen(false);
              setCliSettingsOpen(true);
            }}
            title="Configure local AI CLI engine"
            className="inline-flex items-center gap-1 rounded-md border border-zinc-200 bg-zinc-50 px-2 py-1 text-[10.5px] font-medium text-zinc-600 transition-colors hover:bg-zinc-100 hover:text-zinc-900"
          >
            <Terminal className="h-3 w-3" />
            <span className="max-w-[150px] truncate">
              {activeProvider.providerId ? activeProvider.label : "Semantic AI"}
            </span>
          </button>
        </div>

        {/* Modes + Prompt + Capability Strip */}
        <div className="space-y-2.5 border-b border-zinc-100 bg-zinc-50/70 px-4 py-3">
          {/* Organization Mode Picker */}
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-1" role="radiogroup" aria-label="AI Organize mode">
              {AI_ORGANIZE_MODES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  role="radio"
                  aria-checked={mode === m.id}
                  onClick={() => handleSelectMode(m.id)}
                  className={cn(
                    "rounded-md px-2 py-1 text-[11px] font-medium transition-colors",
                    mode === m.id
                      ? "bg-zinc-900 text-white shadow-2xs"
                      : "bg-white text-zinc-600 ring-1 ring-zinc-200 hover:bg-zinc-100 hover:text-zinc-900"
                  )}
                >
                  {m.label}
                </button>
              ))}
            </div>
            <p className="text-[10.5px] text-zinc-500">{activeModeMeta.shortDesc}</p>
          </div>

          <div className="flex items-center gap-2">
            <input
              aria-label="AI organization instruction"
              value={instruction}
              onChange={(e) => setInstruction(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !running) {
                  e.preventDefault();
                  handleRun();
                }
              }}
              placeholder="Optional guidance (e.g. archive completed subtopics, separate mechanisms from symptoms)..."
              className="h-8 flex-1 rounded-md border border-zinc-200 bg-white px-2.5 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-400 focus:outline-none"
            />
            {!plan && (
              <Button
                size="sm"
                disabled={running}
                onClick={handleRun}
                className="h-8 gap-1.5 bg-zinc-900 px-3 text-xs text-white hover:bg-zinc-800"
              >
                {running ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                {running ? "Analyzing..." : "Analyze & Organize"}
              </Button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <CapToggle
              active={capabilities.readLinks}
              icon={<Globe className="h-3 w-3" />}
              label="Read links"
              onClick={() => toggleCap("readLinks")}
            />
            <CapToggle
              active={capabilities.allowDeleteEdges}
              icon={<Trash2 className="h-3 w-3" />}
              label="Delete arrows"
              onClick={() => toggleCap("allowDeleteEdges")}
            />
            <CapToggle
              active={capabilities.allowMoveEdges}
              icon={<ArrowLeftRight className="h-3 w-3" />}
              label="Move arrows"
              onClick={() => toggleCap("allowMoveEdges")}
            />
            <CapToggle
              active={capabilities.allowCreateEdges}
              icon={<Plus className="h-3 w-3" />}
              label="Add arrows"
              onClick={() => toggleCap("allowCreateEdges")}
            />
            <CapToggle
              active={capabilities.allowRegroup}
              icon={<Layers className="h-3 w-3" />}
              label="Sections & L→R"
              onClick={() => toggleCap("allowRegroup")}
            />
            <CapToggle
              active={capabilities.allowArchive}
              icon={<Archive className="h-3 w-3" />}
              label="Summarize into archives"
              onClick={() => toggleCap("allowArchive")}
            />
            {capabilities.allowArchive && (
              <CapToggle
                active={capabilities.chainArchives}
                icon={<ArrowRight className="h-3 w-3" />}
                label="Archive → Archive chain"
                onClick={() => toggleCap("chainArchives")}
              />
            )}
          </div>

          {hasPrepend && (
            <div className="flex items-center justify-between gap-2 rounded-md border border-zinc-200/80 bg-white px-2.5 py-1.5 text-[10.5px]">
              <button
                type="button"
                onClick={() => setUsePrepend((v) => !v)}
                className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
              >
                <span
                  className={cn(
                    "inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded border",
                    usePrepend
                      ? "border-zinc-900 bg-zinc-900 text-white"
                      : "border-zinc-300 bg-white"
                  )}
                >
                  {usePrepend && <Check className="h-2.5 w-2.5 stroke-[3]" />}
                </span>
                <span className="shrink-0 font-medium text-zinc-700">
                  Prepend:
                </span>
                <span
                  className={cn(
                    "truncate text-zinc-500",
                    !usePrepend && "line-through opacity-50"
                  )}
                >
                  {appSettings.aiOrganizePrepend}
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  setSettingsOpen(true);
                }}
                title="Edit prepend prompt in Settings"
                className="inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900"
              >
                <Settings className="h-3 w-3" />
                Edit
              </button>
            </div>
          )}
        </div>

        {/* Body: Idle / Loading / Plan Review */}
        <div className="max-h-[380px] overflow-y-auto px-4 py-3.5">
          {running ? (
            <div className="flex flex-col items-center justify-center gap-2.5 py-10 text-center">
              <Loader2 className="h-5 w-5 animate-spin text-zinc-700" />
              <p className="text-xs font-medium text-zinc-800">
                {progressText || "Reading canvas & planning organization..."}
              </p>
              <p className="text-[11px] text-zinc-400">
                Inspecting notes, highlights, flashcards, goals, and linked pages
              </p>
            </div>
          ) : !plan ? (
            <div className="space-y-2 py-4 text-xs text-zinc-600">
              <p className="leading-relaxed">
                Unlike automatic graph layout,{" "}
                <strong className="text-zinc-900">AI Organize</strong> reads the
                contents of your cards, notes, highlights, goals, flashcards,
                and web links before proposing a clean left-to-right structure.
              </p>
              <ul className="space-y-1 pl-4 text-[11.5px] text-zinc-500 list-disc">
                <li>
                  <strong className="text-zinc-700">Delete arrows</strong> that
                  are redundant, duplicate, or conceptually unrelated.
                </li>
                <li>
                  <strong className="text-zinc-700">Move arrows</strong> to
                  better targets, flip backward flows, attach to Goal items, and
                  upgrade vague labels.
                </li>
                <li>
                  <strong className="text-zinc-700">Add &amp; arrange</strong>{" "}
                  missing connections and clean reading tiers — fully undoable
                  with <kbd className="rounded bg-zinc-100 px-1 font-mono text-[10px]">⌘Z</kbd>.
                </li>
              </ul>
            </div>
          ) : (
            <div className="space-y-3.5" data-testid="ai-organize-plan-preview">
              {/* Plan Summary Card */}
              <div className="rounded-lg border border-zinc-200 bg-zinc-50/75 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-zinc-500">
                  <span className="font-medium text-zinc-700">
                    {plan.engineLabel}
                  </span>
                  <span className="font-mono">
                    Read {plan.cardsReadCount} cards · {plan.linksReadCount}{" "}
                    links
                  </span>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-zinc-800">
                  {plan.summary}
                </p>
                <div className="mt-2 flex items-center gap-1.5 text-[11px] font-medium text-zinc-600">
                  <ArrowRight className="h-3 w-3 shrink-0 text-zinc-400" />
                  <span className="truncate">{plan.readingFlow}</span>
                </div>
              </div>

              {/* PHASE 1: Sequential Topical Summarization Archives (FIRST!) */}
              {plan.archives && plan.archives.length > 0 && (
                <div className="space-y-1.5" data-testid="ai-organize-archives-list">
                  <h3 className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-amber-800">
                    <Archive className="h-3 w-3" />
                    Phase 1 · Topical Summarization Archives ({approvedArchiveCount}/
                    {plan.archives.length})
                  </h3>
                  {plan.archives.map((arch, idx) => {
                    const checked = !disabledArchiveIdxs.has(idx);
                    const memberNames = arch.memberIds
                      .map((id) => titleById.get(id) || id)
                      .join(", ");
                    const cloneNames = (arch.cloneSourceIds || [])
                      .map((id) => titleById.get(id) || id);
                    const depNames = (arch.dependsOnArchiveIds || [])
                      .map((id) => titleById.get(id) || id);
                    const countParts = [
                      `${arch.memberIds.length} archived`,
                      ...(cloneNames.length > 0 ? [`+${cloneNames.length} cloned`] : []),
                    ];
                    return (
                      <button
                        key={`${arch.title}-${idx}`}
                        type="button"
                        role="checkbox"
                        aria-checked={checked}
                        data-testid={`ai-archive-proposal-${idx}`}
                        onClick={() =>
                          toggleSetItem(setDisabledArchiveIdxs, idx)
                        }
                        className={cn(
                          "flex w-full items-start gap-2.5 rounded-lg border border-amber-200/80 bg-amber-50/45 px-2.5 py-2 text-left transition-opacity",
                          !checked && "opacity-45"
                        )}
                      >
                        <span
                          className={cn(
                            "mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors",
                            checked
                              ? "border-zinc-900 bg-zinc-900 text-white"
                              : "border-zinc-300 bg-white"
                          )}
                        >
                          {checked && <Check className="h-2.5 w-2.5 stroke-[3]" />}
                        </span>
                        <div className="min-w-0 flex-1 space-y-1.5">
                          <div className="flex flex-wrap items-center justify-between gap-1.5">
                            <p className="truncate text-xs font-semibold text-zinc-900">
                              #{idx + 1} · {arch.title}
                            </p>
                            <span className="font-mono text-[10px] text-amber-800">
                              {countParts.join(" · ")}
                            </span>
                          </div>
                          {arch.summary && (
                            <p className="rounded-md border border-amber-200/60 bg-white/80 px-2 py-1.5 text-[11px] leading-relaxed text-zinc-700">
                              {arch.summary}
                            </p>
                          )}
                          <div className="space-y-0.5 text-[10.5px] text-zinc-500">
                            <p>
                              <span className="font-medium text-zinc-700">Bundled:</span>{" "}
                              {memberNames}
                            </p>
                            {depNames.length > 0 && (
                              <p className="flex items-start gap-1 text-emerald-700">
                                <Link2 className="mt-0.5 h-3 w-3 shrink-0" />
                                <span>
                                  <span className="font-medium">Builds on earlier archive:</span>{" "}
                                  {depNames.join(", ")}
                                </span>
                              </p>
                            )}
                            {cloneNames.length > 0 && (
                              <p className="flex items-start gap-1 text-sky-700">
                                <Copy className="mt-0.5 h-3 w-3 shrink-0" />
                                <span>
                                  <span className="font-medium">Cloned from earlier archive:</span>{" "}
                                  {cloneNames.join(", ")}
                                </span>
                              </p>
                            )}
                            {arch.outputs.length > 0 && (
                              <p>
                                <span className="font-medium text-zinc-700">Outputs:</span>{" "}
                                {arch.outputs.join(" · ")}
                              </p>
                            )}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* PHASE 2: Arrow Deletions */}
              {plan.deleteEdges.length > 0 && (
                <div className="space-y-1.5">
                  <h3 className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-rose-700">
                    <Trash2 className="h-3 w-3" />
                    Delete Arrows ({approvedDeleteCount}/{plan.deleteEdges.length})
                  </h3>
                  {plan.deleteEdges.map((del) => {
                    const edge = edgeById.get(del.edgeId);
                    const checked = !disabledDeleteIds.has(del.edgeId);
                    const srcName = edge
                      ? titleById.get(edge.source) || edge.source
                      : del.edgeId;
                    const tgtName = edge
                      ? titleById.get(edge.target) || edge.target
                      : "";
                    return (
                      <PlanCheckRow
                        key={del.edgeId}
                        checked={checked}
                        tone="rose"
                        onToggle={() =>
                          toggleSetItem(setDisabledDeleteIds, del.edgeId)
                        }
                        title={`${srcName} → ${tgtName}${edge?.label ? ` (${edge.label})` : ""}`}
                        subtitle={del.reason}
                      />
                    );
                  })}
                </div>
              )}

              {/* 2. Arrow Moves / Updates */}
              {plan.moveEdges.length > 0 && (
                <div className="space-y-1.5">
                  <h3 className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-amber-700">
                    <ArrowLeftRight className="h-3 w-3" />
                    Move / Update Arrows ({approvedMoveCount}/
                    {plan.moveEdges.length})
                  </h3>
                  {plan.moveEdges.map((mv) => {
                    const edge = edgeById.get(mv.edgeId);
                    const checked = !disabledMoveIds.has(mv.edgeId);
                    const finalSrc = mv.source || edge?.source || "";
                    const finalTgt = mv.target || edge?.target || "";
                    const labelStr = mv.label ?? edge?.label ?? "";
                    return (
                      <PlanCheckRow
                        key={mv.edgeId}
                        checked={checked}
                        tone="amber"
                        onToggle={() =>
                          toggleSetItem(setDisabledMoveIds, mv.edgeId)
                        }
                        title={`${titleById.get(finalSrc) || finalSrc} → ${
                          titleById.get(finalTgt) || finalTgt
                        }${labelStr ? ` [${labelStr}]` : ""}`}
                        subtitle={mv.reason}
                      />
                    );
                  })}
                </div>
              )}

              {/* 3. New Semantic & Archive Output Arrows */}
              {plan.createEdges.length > 0 && (
                <div className="space-y-1.5">
                  <h3 className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-emerald-700">
                    <Plus className="h-3 w-3" />
                    {plan.archives && plan.archives.length > 0
                      ? "Phase 2 · Archive Chain & Semantic Arrows"
                      : "Add Semantic Arrows"}{" "}
                    ({approvedCreateCount}/{plan.createEdges.length})
                  </h3>
                  {plan.createEdges.map((cr, idx) => {
                    const checked = !disabledCreateIdxs.has(idx);
                    return (
                      <PlanCheckRow
                        key={`${cr.source}-${cr.target}-${idx}`}
                        checked={checked}
                        tone="emerald"
                        onToggle={() =>
                          toggleSetItem(setDisabledCreateIdxs, idx)
                        }
                        title={`${titleById.get(cr.source) || cr.source} → ${
                          titleById.get(cr.target) || cr.target
                        } [${cr.label}]`}
                        subtitle={cr.reason}
                      />
                    );
                  })}
                </div>
              )}

              {/* 4. Post-Archive Layout & Section Toggles */}
              <div className="space-y-1.5">
                <h3 className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-zinc-600">
                  <Layers className="h-3 w-3" />
                  {plan.archives && plan.archives.length > 0
                    ? "Phase 2 · Post-Archive Root Layout"
                    : "Spatial Structure"}
                </h3>
                <PlanCheckRow
                  checked={applyLayout}
                  tone="zinc"
                  onToggle={() => setApplyLayout((v) => !v)}
                  title={
                    plan.archives && plan.archives.length > 0
                      ? `Arrange ${plan.columns.reduce((acc, c) => acc + c.length, 0)} post-archive root items across ${plan.columns.length} L→R columns`
                      : `Arrange ${plan.cardsReadCount} cards across ${plan.columns.length} L→R reading columns`
                  }
                  subtitle={plan.readingFlow}
                />
                {plan.groups.length > 0 && (
                  <PlanCheckRow
                    checked={applyGroups}
                    tone="zinc"
                    onToggle={() => setApplyGroups((v) => !v)}
                    title={`Organize into ${plan.groups.length} thematic section frames`}
                    subtitle={plan.groups.map((g) => g.title).join(" · ")}
                  />
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        {plan && !running && (
          <div className="flex items-center justify-between border-t border-zinc-200 bg-zinc-50/90 px-4 py-2.5">
            <span className="text-[11px] text-zinc-500">
              Single undo step · press{" "}
              <kbd className="rounded bg-zinc-200/80 px-1 font-mono text-[10px] text-zinc-700">
                ⌘Z
              </kbd>{" "}
              anytime
            </span>
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={handleRun}
                className="h-8 gap-1 px-2.5 text-xs"
              >
                <RefreshCw className="h-3 w-3" />
                Re-run
              </Button>
              <Button
                size="sm"
                onClick={handleApply}
                className="h-8 gap-1.5 bg-zinc-900 px-3 text-xs text-white hover:bg-zinc-800"
              >
                <Sparkles className="h-3.5 w-3.5" />
                Apply AI Organization
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function CapToggle({
  active,
  icon,
  label,
  onClick,
}: {
  active: boolean;
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10.5px] font-medium transition-colors",
        active
          ? "border-zinc-900 bg-zinc-900 text-white"
          : "border-zinc-200 bg-white text-zinc-500 hover:text-zinc-900"
      )}
    >
      {icon}
      {label}
    </button>
  );
}

function PlanCheckRow({
  checked,
  tone,
  title,
  subtitle,
  onToggle,
}: {
  checked: boolean;
  tone: "rose" | "amber" | "emerald" | "zinc";
  title: string;
  subtitle: string;
  onToggle: () => void;
}) {
  const toneBorder =
    tone === "rose"
      ? "border-rose-200/80 bg-rose-50/40"
      : tone === "amber"
      ? "border-amber-200/80 bg-amber-50/40"
      : tone === "emerald"
      ? "border-emerald-200/80 bg-emerald-50/40"
      : "border-zinc-200 bg-white";

  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      onClick={onToggle}
      className={cn(
        "flex w-full items-start gap-2.5 rounded-lg border px-2.5 py-2 text-left transition-opacity",
        toneBorder,
        !checked && "opacity-45"
      )}
    >
      <span
        className={cn(
          "mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors",
          checked
            ? "border-zinc-900 bg-zinc-900 text-white"
            : "border-zinc-300 bg-white"
        )}
      >
        {checked && <Check className="h-2.5 w-2.5 stroke-[3]" />}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-xs font-medium text-zinc-900">{title}</p>
        <p className="mt-0.5 text-[11px] leading-snug text-zinc-500">
          {subtitle}
        </p>
      </div>
    </button>
  );
}
