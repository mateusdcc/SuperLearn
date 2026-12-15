import React, { useState } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  Link2,
  MessageSquarePlus,
  MessageSquareText,
  Plus,
  Search,
  SlidersHorizontal,
  Target,
  X,
} from "lucide-react";
import { toast } from "sonner";
import type { ArchiveNodeModel, ResearchSubgoal } from "@/types/investigation";
import type { BrokenAggregatorInfo } from "@/lib/aggregators";
import type { collectSubgoalGroups } from "@/lib/noteSubgoals";
import { useInvestigationStore } from "@/store/useInvestigationStore";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from "@/components/ui/primitives";
import { cn } from "@/lib/utils";
import { AggregatedSubgoals } from "../AggregatedSubgoals";

interface SubgoalsHudOverlayProps {
  currentArchiveObj: ArchiveNodeModel | null;
  subgoals: ResearchSubgoal[];
  completedSubgoals: number;
  totalSubgoals: number;
  answeredSubgoals: number;
  aggregatedSubgoals: ReturnType<typeof collectSubgoalGroups>;
  brokenAggregators?: BrokenAggregatorInfo[];
  onFocusNode: (nodeId: string) => void;
  onJumpToSubgoalNote: (noteId: string, sourceCaseId?: string, openInfo?: boolean) => void;
  onZoomIntoArchive: (archiveId: string) => void;
}

export function SubgoalsHudOverlay({
  currentArchiveObj,
  subgoals,
  completedSubgoals,
  totalSubgoals,
  answeredSubgoals,
  aggregatedSubgoals,
  brokenAggregators = [],
  onFocusNode,
  onJumpToSubgoalNote,
  onZoomIntoArchive,
}: SubgoalsHudOverlayProps) {
  const activeCaseId = useInvestigationStore((s) => s.activeCaseId);
  const activeArchiveId = useInvestigationStore((s) => s.activeArchiveId);
  const subgoalsHudOpen = useInvestigationStore((s) => s.subgoalsHudOpen);
  const setSubgoalsHudOpen = useInvestigationStore((s) => s.setSubgoalsHudOpen);
  const connectFromCardId = useInvestigationStore((s) => s.connectFromCardId);
  const toggleSubgoal = useInvestigationStore((s) => s.toggleSubgoal);
  const addFolderSubgoal = useInvestigationStore((s) => s.addFolderSubgoal);
  const updateFolderSubgoal = useInvestigationStore((s) => s.updateFolderSubgoal);
  const setOmnibarOpen = useInvestigationStore((s) => s.setOmnibarOpen);
  const setSelectedItem = useInvestigationStore((s) => s.setSelectedItem);
  const setRightPanelOpen = useInvestigationStore((s) => s.setRightPanelOpen);
  const createGoalNode = useInvestigationStore((s) => s.createGoalNode);

  const [expandedHudAnswerIds, setExpandedHudAnswerIds] = useState<
    Record<string, boolean>
  >({});
  const [hudNewSubgoal, setHudNewSubgoal] = useState("");

  return (
    <div
      className={cn(
        "absolute left-3.5 z-20 flex flex-col items-start gap-2",
        currentArchiveObj ? "top-14" : "top-3.5"
      )}
    >
      {!subgoalsHudOpen ? (
        <button
          type="button"
          onClick={() => setSubgoalsHudOpen(true)}
          className="inline-flex items-center gap-2 rounded-lg border border-zinc-200 bg-white/95 px-2.5 py-1.5 text-xs font-medium text-zinc-700 shadow-xs backdrop-blur transition-colors hover:text-zinc-950"
        >
          <Target className="h-3.5 w-3.5 text-zinc-500" />
          <span>
            Subgoals {completedSubgoals}/{totalSubgoals}
          </span>
          {answeredSubgoals > 0 && (
            <span className="rounded bg-emerald-50 px-1 py-0.5 font-mono text-[9.5px] text-emerald-700">
              {answeredSubgoals} ans
            </span>
          )}
          {brokenAggregators.length > 0 && (
            <span
              data-testid="hud-broken-aggregators-pill"
              title={`${brokenAggregators.length} aggregator destination${brokenAggregators.length === 1 ? "" : "s"} broken`}
              className="inline-flex items-center gap-0.5 rounded bg-red-50 px-1 py-0.5 font-mono text-[9.5px] font-medium text-red-700"
            >
              <AlertTriangle className="h-2.5 w-2.5" />
              {brokenAggregators.length}
            </span>
          )}
          <kbd className="rounded bg-zinc-100 px-1 font-mono text-[10px] text-zinc-400">
            s
          </kbd>
        </button>
      ) : (
        <div className="w-[310px] rounded-xl border border-zinc-200/90 bg-white/95 p-3 shadow-sm backdrop-blur">
          <div className="mb-2 flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-800">
              <Target className="h-3.5 w-3.5 text-zinc-500" />
              <span>
                Subgoals ({completedSubgoals}/{totalSubgoals})
              </span>
              {answeredSubgoals > 0 && (
                <span className="rounded bg-emerald-50 px-1.5 py-0.5 font-mono text-[9.5px] font-medium text-emerald-700">
                  {answeredSubgoals} answered
                </span>
              )}
            </div>
            <button
              type="button"
              title="Hide subgoals (S)"
              onClick={() => setSubgoalsHudOpen(false)}
              className="rounded p-0.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="max-h-[320px] space-y-1.5 overflow-y-auto pr-0.5">
            {totalSubgoals === 0 && (
              <p className="py-2 text-center text-[11px] text-zinc-400">
                No subgoals on this folder yet.
              </p>
            )}
            {subgoals.map((sg, idx) => {
              const hasAnswer = Boolean(sg.answer && sg.answer.trim().length > 0);
              const isAnswerOpen = Boolean(expandedHudAnswerIds[sg.id]);

              return (
                <ContextMenu key={sg.id}>
                  <ContextMenuTrigger asChild>
                    <div className="group rounded-lg px-1.5 py-1.5 hover:bg-zinc-50">
                      <div className="flex items-start gap-2">
                        <button
                          type="button"
                          aria-label={`Toggle ${sg.code}`}
                          aria-pressed={sg.completed}
                          onClick={() => toggleSubgoal(sg.id, activeArchiveId)}
                          className={cn(
                            "mt-px flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded border transition-colors",
                            sg.completed
                              ? "border-zinc-900 bg-zinc-900 text-white"
                              : "border-zinc-300 bg-white hover:border-zinc-500"
                          )}
                        >
                          {sg.completed && <Check className="h-2.5 w-2.5" />}
                        </button>

                        <div className="min-w-0 flex-1">
                          <button
                            type="button"
                            onClick={() =>
                              setOmnibarOpen(true, sg.hintQuery || sg.title)
                            }
                            className="block w-full text-left leading-4"
                            title={`Press ${idx + 1} to search Wikipedia/arXiv for this subgoal`}
                          >
                            <p
                              className={cn(
                                "text-[11.5px] font-medium leading-snug text-zinc-800",
                                sg.completed && "text-zinc-400 line-through"
                              )}
                            >
                              {sg.title}
                            </p>
                          </button>

                          <div className="mt-1 flex items-center gap-1.5">
                            <button
                              type="button"
                              aria-label={
                                hasAnswer
                                  ? `Edit HUD answer for ${sg.code}`
                                  : `Add HUD answer for ${sg.code}`
                              }
                              onClick={() =>
                                setExpandedHudAnswerIds((prev) => ({
                                  ...prev,
                                  [sg.id]: !prev[sg.id],
                                }))
                              }
                              className={cn(
                                "inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium transition-colors",
                                hasAnswer
                                  ? "bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                                  : "text-zinc-400 hover:bg-zinc-200/70 hover:text-zinc-700"
                              )}
                            >
                              {hasAnswer ? (
                                <>
                                  <MessageSquareText className="h-2.5 w-2.5" />
                                  {isAnswerOpen ? "Hide answer" : "Answered"}
                                </>
                              ) : (
                                <>
                                  <MessageSquarePlus className="h-2.5 w-2.5" />
                                  {isAnswerOpen ? "Close" : "+ Answer"}
                                </>
                              )}
                            </button>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() =>
                            setOmnibarOpen(true, sg.hintQuery || sg.title)
                          }
                          title={`Search "${sg.hintQuery || sg.title}" (key ${idx + 1})`}
                          className="inline-flex shrink-0 items-center gap-0.5 rounded px-1 py-0.5 font-mono text-[10px] text-zinc-400 opacity-60 transition-opacity hover:bg-zinc-200/70 hover:text-zinc-900 group-hover:opacity-100"
                        >
                          <Search className="h-2.5 w-2.5" />
                          {idx + 1}
                        </button>
                      </div>

                      {hasAnswer && !isAnswerOpen && (
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedHudAnswerIds((prev) => ({
                              ...prev,
                              [sg.id]: true,
                            }))
                          }
                          className="mt-1.5 ml-5 block w-[calc(100%-1.25rem)] rounded-md bg-emerald-50/70 px-2 py-1 text-left text-[10.5px] leading-snug text-zinc-700 line-clamp-2 hover:bg-emerald-50"
                        >
                          {sg.answer}
                        </button>
                      )}

                      {isAnswerOpen && (
                        <div className="mt-1.5 ml-5 space-y-1">
                          <textarea
                            aria-label={`HUD answer for ${sg.code}`}
                            rows={2}
                            value={sg.answer || ""}
                            onChange={(e) =>
                              updateFolderSubgoal(
                                sg.id,
                                { answer: e.target.value },
                                activeArchiveId
                              )
                            }
                            placeholder="Optional answer (leave blank if just an open question)..."
                            className="w-full resize-none rounded-md border border-zinc-200 bg-white px-2 py-1 text-[11px] leading-relaxed text-zinc-800 placeholder:text-zinc-400 focus:border-emerald-400 focus:outline-none"
                          />
                          {hasAnswer && (
                            <div className="flex justify-end">
                              <button
                                type="button"
                                onClick={() => {
                                  updateFolderSubgoal(
                                    sg.id,
                                    { answer: "" },
                                    activeArchiveId
                                  );
                                  setExpandedHudAnswerIds((prev) => ({
                                    ...prev,
                                    [sg.id]: false,
                                  }));
                                }}
                                className="text-[10px] text-zinc-400 hover:text-red-600"
                              >
                                Clear answer
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </ContextMenuTrigger>
                  <ContextMenuContent>
                    <ContextMenuItem
                      onSelect={() =>
                        setOmnibarOpen(true, sg.hintQuery || sg.title)
                      }
                    >
                      <Search className="h-3.5 w-3.5 text-blue-600" />
                      Search &ldquo;{sg.hintQuery || sg.title}&rdquo;
                    </ContextMenuItem>
                    <ContextMenuItem
                      onSelect={() => toggleSubgoal(sg.id, activeArchiveId)}
                    >
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                      {sg.completed ? "Mark incomplete" : "Mark completed"}
                    </ContextMenuItem>
                    <ContextMenuItem
                      onSelect={() =>
                        setExpandedHudAnswerIds((prev) => ({
                          ...prev,
                          [sg.id]: true,
                        }))
                      }
                    >
                      <MessageSquarePlus className="h-3.5 w-3.5 text-emerald-600" />
                      {hasAnswer ? "Edit answer" : "Add optional answer"}
                    </ContextMenuItem>
                    <ContextMenuItem
                      onSelect={() => {
                        const created = createGoalNode(sg.title, [
                          sg.description || sg.title,
                          `Key evidence for ${sg.code}`,
                        ]);
                        toast.success(`Created goal "${created.title}"`);
                        onFocusNode(created.id);
                      }}
                    >
                      <Target className="h-3.5 w-3.5 text-amber-600" />
                      Spawn Goal card on canvas
                    </ContextMenuItem>
                  </ContextMenuContent>
                </ContextMenu>
              );
            })}
            <AggregatedSubgoals
              group={aggregatedSubgoals}
              activeCaseId={activeCaseId}
              onJump={(id, sourceCaseId) => onJumpToSubgoalNote(id, sourceCaseId)}
              onToggleTask={(id, taskId, sourceCaseId) =>
                useInvestigationStore
                  .getState()
                  .toggleNoteSubgoal(id, taskId, sourceCaseId)
              }
              onToggleManual={toggleSubgoal}
              onJumpGroup={onZoomIntoArchive}
            />
            {brokenAggregators.length > 0 && (
              <div
                data-testid="hud-broken-aggregators-banner"
                className="mt-2 rounded-lg border border-red-200 bg-red-50/80 p-2 text-[11px] text-red-900"
              >
                <div className="mb-1 flex items-center gap-1 font-semibold text-red-800">
                  <AlertTriangle className="h-3 w-3 shrink-0" />
                  <span>
                    Broken aggregator destination
                    {brokenAggregators.length === 1 ? "" : "s"} (
                    {brokenAggregators.length})
                  </span>
                </div>
                <div className="space-y-1">
                  {brokenAggregators.map((item) => (
                    <div
                      key={`${item.sourceCaseId}:${item.noteId}:${item.kind}`}
                      className="flex items-center justify-between gap-1.5 rounded bg-white/80 px-1.5 py-1"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium text-zinc-900">
                          {item.noteTitle}
                        </p>
                        <p className="truncate text-[10px] text-red-700">
                          Missing target: {item.lastKnownTitle}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          onJumpToSubgoalNote(item.noteId, item.sourceCaseId, true)
                        }
                        className="inline-flex shrink-0 items-center gap-0.5 rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-medium text-red-800 hover:bg-red-200"
                      >
                        Fix
                        <ArrowUpRight className="h-2.5 w-2.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!hudNewSubgoal.trim()) return;
              addFolderSubgoal(hudNewSubgoal.trim(), undefined, activeArchiveId);
              setHudNewSubgoal("");
            }}
            className="mt-2 flex items-center gap-1 rounded-lg border border-dashed border-zinc-200 bg-zinc-50/60 px-2 py-1"
          >
            <Plus className="h-3 w-3 shrink-0 text-zinc-400" />
            <input
              aria-label="Add subgoal in HUD"
              value={hudNewSubgoal}
              onChange={(e) => setHudNewSubgoal(e.target.value)}
              placeholder="Add subgoal..."
              className="min-w-0 flex-1 bg-transparent text-[11px] text-zinc-800 placeholder:text-zinc-400 focus:outline-none"
            />
          </form>

          <div className="mt-2.5 flex items-center justify-between border-t border-zinc-100 pt-2">
            <button
              type="button"
              onClick={() => setOmnibarOpen(true)}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-zinc-600 hover:text-zinc-950"
            >
              <Search className="h-3 w-3" />
              Browse page
              <kbd className="ml-0.5 rounded bg-zinc-100 px-1 font-mono text-[9px] text-zinc-400">
                /
              </kbd>
            </button>

            <button
              type="button"
              onClick={() => {
                if (activeArchiveId) {
                  setSelectedItem({ type: "archive", id: activeArchiveId });
                } else {
                  setSelectedItem({ type: "folder", id: activeCaseId });
                }
                setRightPanelOpen(true);
              }}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-zinc-800 hover:text-zinc-950"
            >
              <SlidersHorizontal className="h-3 w-3" />
              Metadata
            </button>
          </div>
        </div>
      )}

      {connectFromCardId && (
        <div className="inline-flex items-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-800 shadow-xs">
          <Link2 className="h-3.5 w-3.5" />
          Click target card to link · Esc to cancel
        </div>
      )}
    </div>
  );
}
