import { navigateWorkspace } from "@/lib/workspaceNavigation";
import { useEffect, useRef, useState } from "react";
import {
  Check,
  ChevronsRight,
  FolderOpen,
  ChevronDown,
  MessageSquarePlus,
  MessageSquareText,
  Plus,
  Search,
  Tag,
  Target,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { useInvestigationStore } from "@/store/useInvestigationStore";
import { FolderMetadata, ResearchSubgoal } from "@/types/investigation";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const EMPTY_SUBGOALS: ResearchSubgoal[] = [];
const EMPTY_META: FolderMetadata = {
  description: "",
  tags: [],
  properties: [],
};

/**
 * Reusable Obsidian-style Folder Metadata + Subgoals (with Optional Answers) section.
 * Works identically for root Vault folders (`archiveId = null`) and nested sub-folder Archives (`archiveId = arch.id`).
 */
export function FolderMetadataFields({
  archiveId = null,
}: {
  archiveId?: string | null;
}) {
  const subgoals = useInvestigationStore((s) => {
    const sess = s.getActiveSession();
    if (archiveId) {
      return (
        sess.archives.find((a) => a.id === archiveId)?.subgoals ??
        EMPTY_SUBGOALS
      );
    }
    return sess.subgoals ?? EMPTY_SUBGOALS;
  });

  const metadata = useInvestigationStore((s) => {
    const sess = s.getActiveSession();
    if (archiveId) {
      return (
        sess.archives.find((a) => a.id === archiveId)?.metadata ?? EMPTY_META
      );
    }
    return sess.folderMetadata ?? EMPTY_META;
  });

  const toggleSubgoal = useInvestigationStore((s) => s.toggleSubgoal);
  const addFolderSubgoal = useInvestigationStore((s) => s.addFolderSubgoal);
  const updateFolderSubgoal = useInvestigationStore(
    (s) => s.updateFolderSubgoal
  );
  const deleteFolderSubgoal = useInvestigationStore(
    (s) => s.deleteFolderSubgoal
  );
  const updateFolderMetadata = useInvestigationStore(
    (s) => s.updateFolderMetadata
  );
  const addFolderProperty = useInvestigationStore((s) => s.addFolderProperty);
  const updateFolderProperty = useInvestigationStore(
    (s) => s.updateFolderProperty
  );
  const deleteFolderProperty = useInvestigationStore(
    (s) => s.deleteFolderProperty
  );
  const setOmnibarOpen = useInvestigationStore((s) => s.setOmnibarOpen);

  const [newSubgoalTitle, setNewSubgoalTitle] = useState("");
  const [newSubgoalAnswer, setNewSubgoalAnswer] = useState("");
  const [showNewAnswerBox, setShowNewAnswerBox] = useState(false);
  const [expandedAnswerIds, setExpandedAnswerIds] = useState<
    Record<string, boolean>
  >({});

  const [newTagDraft, setNewTagDraft] = useState("");
  const [newPropKey, setNewPropKey] = useState("");
  const [newPropVal, setNewPropVal] = useState("");

  const answeredCount = subgoals.filter(
    (sg) => sg.answer && sg.answer.trim().length > 0
  ).length;
  const completedCount = subgoals.filter((sg) => sg.completed).length;

  const handleAddSubgoal = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSubgoalTitle.trim()) return;
    const created = addFolderSubgoal(
      newSubgoalTitle.trim(),
      {
        answer: showNewAnswerBox ? newSubgoalAnswer.trim() : undefined,
      },
      archiveId
    );
    if (showNewAnswerBox && newSubgoalAnswer.trim()) {
      setExpandedAnswerIds((prev) => ({ ...prev, [created.id]: true }));
    }
    setNewSubgoalTitle("");
    setNewSubgoalAnswer("");
    setShowNewAnswerBox(false);
    toast.success("Added subgoal");
  };

  const handleAddTag = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newTagDraft.trim().replace(/^#/, "");
    if (!clean) return;
    if (!metadata.tags.includes(clean)) {
      updateFolderMetadata({ tags: [...metadata.tags, clean] }, archiveId);
    }
    setNewTagDraft("");
  };

  const handleRemoveTag = (tag: string) => {
    updateFolderMetadata(
      { tags: metadata.tags.filter((t) => t !== tag) },
      archiveId
    );
  };

  const handleAddProperty = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPropKey.trim()) return;
    addFolderProperty(newPropKey.trim(), newPropVal.trim(), archiveId);
    setNewPropKey("");
    setNewPropVal("");
  };

  const toggleAnswerEditor = (id: string) => {
    setExpandedAnswerIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <div className="space-y-5">
      {/* Description */}
      <div>
        <label className="mb-1.5 block font-mono text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
          Description
        </label>
        <FolderDescription
          value={metadata.description}
          onChange={(description) => updateFolderMetadata({ description }, archiveId)}
        />
      </div>

      {/* Tags */}
      <div>
        <div className="mb-1.5 flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
          <Tag className="h-3 w-3" />
          Tags
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {metadata.tags.map((tag) => (
            <span
              key={tag}
              className="inline-flex items-center gap-1 rounded-full border border-zinc-200 bg-zinc-100/80 px-2 py-0.5 text-[11px] font-medium text-zinc-700"
            >
              #{tag}
              <button
                type="button"
                aria-label={`Remove tag ${tag}`}
                onClick={() => handleRemoveTag(tag)}
                className="text-zinc-400 hover:text-zinc-900"
              >
                <X className="h-2.5 w-2.5" />
              </button>
            </span>
          ))}
          <form onSubmit={handleAddTag} className="inline-flex items-center">
            <input
              aria-label="Add folder tag"
              value={newTagDraft}
              onChange={(e) => setNewTagDraft(e.target.value)}
              placeholder="+ tag"
              className="w-24 rounded-full border border-dashed border-zinc-300 bg-white px-2 py-0.5 text-[11px] text-zinc-700 placeholder:text-zinc-400 focus:border-zinc-500 focus:outline-none"
            />
          </form>
        </div>
      </div>

      {/* Custom Obsidian-like Frontmatter Properties */}
      <div>
        <span className="mb-1.5 block font-mono text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
          Properties ({metadata.properties.length})
        </span>
        <div className="space-y-1.5">
          {metadata.properties.map((prop) => (
            <div
              key={prop.id}
              className="group flex items-center gap-1.5 rounded-lg border border-zinc-200/80 bg-zinc-50/50 px-2 py-1"
            >
              <input
                aria-label={`Property key ${prop.key}`}
                value={prop.key}
                onChange={(e) =>
                  updateFolderProperty(
                    prop.id,
                    { key: e.target.value },
                    archiveId
                  )
                }
                className="w-24 shrink-0 bg-transparent font-mono text-[11px] font-medium text-zinc-500 focus:text-zinc-900 focus:outline-none"
              />
              <span className="text-zinc-300">:</span>
              <PropertyValue
                label={`Property value for ${prop.key}`}
                value={prop.value}
                onChange={(value) => updateFolderProperty(prop.id, { value }, archiveId)}
              />
              <button
                type="button"
                aria-label={`Delete property ${prop.key}`}
                onClick={() => deleteFolderProperty(prop.id, archiveId)}
                className="rounded p-0.5 text-zinc-300 opacity-0 transition-opacity hover:text-red-600 group-hover:opacity-100"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          ))}

          <form
            onSubmit={handleAddProperty}
            className="flex items-center gap-1.5 pt-0.5"
          >
            <input
              aria-label="New property key"
              value={newPropKey}
              onChange={(e) => setNewPropKey(e.target.value)}
              placeholder="property"
              className="w-24 rounded-md border border-zinc-200 bg-white px-2 py-1 font-mono text-[11px] text-zinc-700 placeholder:text-zinc-400 focus:border-zinc-400 focus:outline-none"
            />
            <input
              aria-label="New property value"
              value={newPropVal}
              onChange={(e) => setNewPropVal(e.target.value)}
              placeholder="value..."
              className="min-w-0 flex-1 rounded-md border border-zinc-200 bg-white px-2 py-1 text-xs text-zinc-800 placeholder:text-zinc-400 focus:border-zinc-400 focus:outline-none"
            />
            <Button
              type="submit"
              size="sm"
              variant="outline"
              className="h-7 px-2 text-[11px]"
            >
              <Plus className="h-3 w-3" />
            </Button>
          </form>
        </div>
      </div>

      {/* Folder Subgoals with Optional Answers */}
      <div>
        <div className="mb-2 flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
            <Target className="h-3 w-3" />
            Subgoals ({subgoals.length})
          </span>
          <span className="font-mono text-[10px] text-zinc-400">
            {completedCount} done · {answeredCount} answered
          </span>
        </div>

        <div className="space-y-2">
          {subgoals.map((sg) => {
            const hasAnswer = Boolean(sg.answer && sg.answer.trim().length > 0);
            const isAnswerOpen = Boolean(expandedAnswerIds[sg.id]);

            return (
              <div
                key={sg.id}
                data-testid={`metadata-subgoal-${sg.id}`}
                className="rounded-xl border border-zinc-200/90 bg-white p-2.5 shadow-2xs"
              >
                <div className="flex items-start gap-2">
                  <button
                    type="button"
                    aria-label={`Toggle ${sg.code}`}
                    aria-pressed={sg.completed}
                    onClick={() => toggleSubgoal(sg.id, archiveId)}
                    className={cn(
                      "flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors",
                      sg.completed
                        ? "border-zinc-900 bg-zinc-900 text-white"
                        : "border-zinc-300 bg-white hover:border-zinc-500"
                    )}
                  >
                    {sg.completed && <Check className="h-2.5 w-2.5" />}
                  </button>

                  <div className="min-w-0 flex-1">
                    <input
                      aria-label={`Subgoal title ${sg.code}`}
                      value={sg.title}
                      onChange={(e) =>
                        updateFolderSubgoal(
                          sg.id,
                          { title: e.target.value },
                          archiveId
                        )
                      }
                      className={cn(
                        "block h-4 w-full bg-transparent text-xs font-medium leading-4 text-zinc-900 focus:outline-none",
                        sg.completed && "text-zinc-400 line-through"
                      )}
                    />

                    {/* Optional Answer toggle + quick actions */}
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        aria-label={
                          hasAnswer
                            ? `Edit answer for ${sg.title}`
                            : `Add answer for ${sg.title}`
                        }
                        onClick={() => toggleAnswerEditor(sg.id)}
                        className={cn(
                          "inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10.5px] font-medium transition-colors",
                          hasAnswer
                            ? "bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                            : "bg-zinc-100 text-zinc-600 hover:bg-zinc-200/80 hover:text-zinc-900"
                        )}
                      >
                        {hasAnswer ? (
                          <>
                            <MessageSquareText className="h-3 w-3" />
                            {isAnswerOpen ? "Hide answer" : "Answered"}
                          </>
                        ) : (
                          <>
                            <MessageSquarePlus className="h-3 w-3" />
                            {isAnswerOpen ? "Close answer" : "Add answer"}
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        title={`Search "${sg.hintQuery || sg.title}"`}
                        onClick={() => {
                          navigateWorkspace({ mode: "canvas" }, () =>
                            setOmnibarOpen(true, sg.hintQuery || sg.title)
                          );
                        }}
                        className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10.5px] text-zinc-400 hover:bg-zinc-100 hover:text-zinc-800"
                      >
                        <Search className="h-2.5 w-2.5" />
                        Search
                      </button>

                      <button
                        type="button"
                        aria-label={`Delete subgoal ${sg.title}`}
                        onClick={() => deleteFolderSubgoal(sg.id, archiveId)}
                        className="ml-auto rounded p-0.5 text-zinc-300 hover:bg-red-50 hover:text-red-600"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                </div>

                {/* Preview when answered and collapsed */}
                {hasAnswer && !isAnswerOpen && (
                  <button
                    type="button"
                    onClick={() => toggleAnswerEditor(sg.id)}
                    className="mt-2 block w-full rounded-lg bg-emerald-50/60 px-2.5 py-1.5 text-left text-[11.5px] leading-relaxed text-zinc-700 hover:bg-emerald-50"
                  >
                    {sg.answer}
                  </button>
                )}

                {/* Optional Answer Editor */}
                {isAnswerOpen && (
                  <div className="mt-2 space-y-1.5 border-t border-zinc-100 pt-2">
                    <textarea
                      aria-label={`Answer for ${sg.title}`}
                      rows={3}
                      value={sg.answer || ""}
                      onChange={(e) =>
                        updateFolderSubgoal(
                          sg.id,
                          { answer: e.target.value },
                          archiveId
                        )
                      }
                      placeholder="Optional answer or synthesis (leave empty to keep as an open question)..."
                      className="w-full resize-none rounded-lg border border-zinc-200 bg-zinc-50/70 px-2.5 py-1.5 text-xs leading-relaxed text-zinc-800 placeholder:text-zinc-400 focus:border-emerald-400 focus:bg-white focus:outline-none"
                    />
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] text-zinc-400">
                        Optional — saved automatically
                      </span>
                      {hasAnswer && (
                        <button
                          type="button"
                          onClick={() => {
                            updateFolderSubgoal(
                              sg.id,
                              { answer: "" },
                              archiveId
                            );
                            setExpandedAnswerIds((prev) => ({
                              ...prev,
                              [sg.id]: false,
                            }));
                          }}
                          className="text-[10.5px] font-medium text-zinc-400 hover:text-red-600"
                        >
                          Clear answer
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Add New Subgoal (with optional initial answer) */}
        <form
          onSubmit={handleAddSubgoal}
          className="mt-2.5 space-y-1.5 rounded-xl border border-dashed border-zinc-300 bg-zinc-50/50 p-2"
        >
          <div className="flex items-center gap-1.5">
            <input
              aria-label="New folder subgoal"
              value={newSubgoalTitle}
              onChange={(e) => setNewSubgoalTitle(e.target.value)}
              placeholder="Add subgoal or research question..."
              className="min-w-0 flex-1 bg-transparent px-1 text-xs text-zinc-800 placeholder:text-zinc-400 focus:outline-none"
            />
            <button
              type="button"
              title="Optionally attach an answer now"
              onClick={() => setShowNewAnswerBox((v) => !v)}
              className={cn(
                "rounded px-1.5 py-0.5 text-[10px] font-medium transition-colors",
                showNewAnswerBox
                  ? "bg-emerald-100 text-emerald-800"
                  : "text-zinc-400 hover:bg-zinc-200/70 hover:text-zinc-700"
              )}
            >
              + Answer
            </button>
            <Button
              type="submit"
              size="sm"
              variant="default"
              className="h-6 px-2 text-[10.5px]"
            >
              Add
            </Button>
          </div>
          {showNewAnswerBox && (
            <textarea
              aria-label="Optional answer for new subgoal"
              rows={2}
              value={newSubgoalAnswer}
              onChange={(e) => setNewSubgoalAnswer(e.target.value)}
              placeholder="Optional answer..."
              className="w-full resize-none rounded-md border border-zinc-200 bg-white px-2 py-1 text-xs text-zinc-800 placeholder:text-zinc-400 focus:border-emerald-400 focus:outline-none"
            />
          )}
        </form>
      </div>
    </div>
  );
}

function OverflowPreview({ text }: { text: string }) {
  const viewportRef = useRef<HTMLSpanElement>(null);
  const textRef = useRef<HTMLSpanElement>(null);
  const revealEnd = useRef(false);
  const [overflows, setOverflows] = useState(false);

  function scrollPreview(viewport: HTMLSpanElement, toEnd: boolean) {
    viewport.scrollTo({
      left: toEnd ? viewport.scrollWidth : 0,
      behavior: document.documentElement.classList.contains("reduce-motion") ? "instant" : "smooth",
    });
  }

  useEffect(() => {
    const viewport = viewportRef.current;
    const content = textRef.current;
    if (!viewport || !content) return;
    const measure = () => {
      const overflowing = viewport.scrollWidth > viewport.clientWidth + 1;
      setOverflows(overflowing);
      if (overflowing && revealEnd.current) scrollPreview(viewport, true);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(viewport);
    observer.observe(content);
    measure();

    const scrollText = (event: WheelEvent) => {
      revealEnd.current = false;
      if (event.deltaX || !event.deltaY) return;
      const limit = viewport.scrollWidth - viewport.clientWidth;
      const current = viewport.scrollLeft;
      const next = Math.min(limit, Math.max(0, current + event.deltaY));
      if (next === current) return;
      event.preventDefault();
      viewport.scrollLeft = next;
    };
    viewport.addEventListener("wheel", scrollText, { passive: false });
    return () => {
      observer.disconnect();
      viewport.removeEventListener("wheel", scrollText);
    };
  }, []);

  const scroll = (toEnd: boolean) => {
    revealEnd.current = toEnd;
    const viewport = viewportRef.current;
    if (viewport && viewport.scrollWidth > viewport.clientWidth) scrollPreview(viewport, toEnd);
  };

  return (
    <span className="group/preview relative block min-w-0 flex-1">
      <span
        ref={viewportRef}
        className="block overflow-x-auto whitespace-nowrap [scrollbar-width:none]"
        onMouseEnter={() => scroll(true)}
        onMouseLeave={() => scroll(false)}
      >
        <span ref={textRef} className="inline-block">{text}</span>
      </span>
      {overflows && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 right-0 bg-white pl-0.5 group-hover/preview:invisible"
        >
          …
        </span>
      )}
    </span>
  );
}

function FolderDescription({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const [mode, setMode] = useState<"preview" | "expanded" | "edit">("preview");
  const fieldRef = useRef<HTMLDivElement>(null);
  const expandedRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (mode === "preview") return;
    if (mode === "expanded") expandedRef.current?.focus({ preventScroll: true });
    const collapseOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !fieldRef.current?.contains(event.target)) setMode("preview");
    };
    document.addEventListener("pointerdown", collapseOutside);
    return () => document.removeEventListener("pointerdown", collapseOutside);
  }, [mode]);

  return (
    <div
      ref={fieldRef}
      className="rounded-lg border border-zinc-200 bg-white text-xs leading-relaxed text-zinc-800"
      onBlur={(event) => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setMode("preview");
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.stopPropagation();
        setMode("preview");
      }}
    >
      {mode === "preview" && (
        <button
          type="button"
          aria-label="Folder description"
          aria-expanded={false}
          className="flex w-full items-center gap-2 px-2.5 py-2 text-left"
          onClick={() => setMode("expanded")}
        >
          <OverflowPreview text={value || "Add a description"} />
          <ChevronDown className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
        </button>
      )}
      {mode === "expanded" && (
        <button
          ref={expandedRef}
          type="button"
          aria-label="Edit folder description"
          className="block max-h-36 w-full overflow-y-auto whitespace-pre-wrap break-words px-2.5 py-2 text-left"
          onClick={() => setMode("edit")}
        >
          {value || "Add a description"}
        </button>
      )}
      {mode === "edit" && (
        <textarea
          autoFocus
          aria-label="Folder description"
          rows={4}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onBlur={() => setMode("preview")}
          placeholder="What is this folder about?"
          className="block w-full resize-none rounded-lg bg-white px-2.5 py-2 outline-none focus:ring-1 focus:ring-zinc-400"
        />
      )}
    </div>
  );
}

function PropertyValue({ label, value, onChange }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  return editing ? (
    <input
      autoFocus
      aria-label={label}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      onBlur={() => setEditing(false)}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === "Escape") {
          event.stopPropagation();
          event.currentTarget.blur();
        }
      }}
      className="min-w-0 flex-1 bg-transparent text-xs text-zinc-800 focus:outline-none"
    />
  ) : (
    <button
      type="button"
      aria-label={label}
      className="min-w-0 flex-1 rounded bg-white text-left text-xs text-zinc-800"
      onClick={() => setEditing(true)}
    >
      <OverflowPreview text={value || "Empty"} />
    </button>
  );
}

/**
 * Right Inspector view when a Root Vault Folder's Metadata is selected.
 */
export function FolderMetadataInspector({
  onCollapse,
}: {
  onCollapse?: () => void;
}) {
  const activeFolder = useInvestigationStore((s) => s.getActiveCase());
  const renameVaultFolder = useInvestigationStore((s) => s.renameVaultFolder);
  const [titleDraft, setTitleDraft] = useState(activeFolder.title);

  return (
    <div
      data-testid="folder-metadata-inspector"
      className="flex h-full flex-col bg-white"
    >
      <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-border px-2.5">
        {onCollapse && (
          <Button
            size="icon"
            variant="ghost"
            onClick={onCollapse}
            title="Collapse panel"
          >
            <ChevronsRight className="h-4 w-4" />
          </Button>
        )}

        <div className="flex min-w-0 items-center gap-1.5 rounded-md bg-zinc-100/90 px-2.5 py-1 text-[11px] font-medium text-zinc-700">
          <FolderOpen className="h-3 w-3 shrink-0 text-zinc-500" />
          <span className="truncate">Folder Metadata</span>
        </div>

        <div className="w-7" />
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="space-y-5 px-5 py-4">
          <div>
            <label className="mb-1 block font-mono text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
              Folder / Canvas Name
            </label>
            <input
              aria-label="Folder name"
              value={titleDraft}
              onChange={(e) => {
                setTitleDraft(e.target.value);
                if (e.target.value.trim()) {
                  renameVaultFolder(activeFolder.id, e.target.value);
                }
              }}
              className="w-full bg-transparent text-lg font-bold tracking-tight text-zinc-950 focus:outline-none"
            />
          </div>

          <FolderMetadataFields archiveId={null} />
        </div>
      </div>
    </div>
  );
}
