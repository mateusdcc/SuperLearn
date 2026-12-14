import { navigateWorkspace } from "@/lib/workspaceNavigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useEditor, EditorContent } from "@tiptap/react";
import { Node as TiptapNode, mergeAttributes } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import Placeholder from "@tiptap/extension-placeholder";
import Highlight from "@tiptap/extension-highlight";
import TaskList from "@tiptap/extension-task-list";
import TaskItem from "@tiptap/extension-task-item";
import {
  Archive,
  ArrowUpRight,
  AtSign,
  Bold,
  ChevronsRight,
  Eye,
  EyeOff,
  FileText,
  FolderOpen,
  Globe,
  Heading2,
  Highlighter,
  Italic,
  Layers,
  List,
  Plus,
  Quote,
  Target,
  Ungroup,
  X,
} from "lucide-react";
import { toast } from "sonner";
import type { ArchiveNodeModel } from "@/types/investigation";
import { FolderMetadataFields } from "@/components/research/FolderMetadataInspector";
import { useInvestigationStore } from "@/store/useInvestigationStore";
import {
  ArchiveMentionCandidate,
  collectArchiveMentionCandidates,
  resolveArchiveOutputs,
} from "@/lib/archiveUtils";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** Custom atomic TipTap inline node for @mentions inside Archive Summarization Notes */
const ArchiveMentionExtension = TiptapNode.create({
  name: "archiveMention",
  group: "inline",
  inline: true,
  atom: true,
  selectable: false,

  addAttributes() {
    return {
      id: {
        default: "",
        parseHTML: (el) => el.getAttribute("data-archive-mention") || "",
        renderHTML: (attrs) => ({ "data-archive-mention": attrs.id }),
      },
      label: {
        default: "",
        parseHTML: (el) =>
          el.getAttribute("data-mention-label") ||
          (el.textContent || "").replace(/^@/, ""),
        renderHTML: (attrs) => ({ "data-mention-label": attrs.label }),
      },
      kind: {
        default: "note",
        parseHTML: (el) => el.getAttribute("data-mention-kind") || "note",
        renderHTML: (attrs) => ({ "data-mention-kind": attrs.kind }),
      },
    };
  },

  parseHTML() {
    return [{ tag: "span[data-archive-mention]" }];
  },

  renderHTML({ node, HTMLAttributes }) {
    return [
      "span",
      mergeAttributes(HTMLAttributes, {
        class:
          "inline-flex items-center rounded bg-amber-100 px-1 py-0 text-[0.92em] font-medium text-amber-900 cursor-pointer",
      }),
      `@${node.attrs.label}`,
    ];
  },

  renderText({ node }) {
    return `@${node.attrs.label}`;
  },
});

interface ArchiveNoteEditorProps {
  archive: ArchiveNodeModel;
  onCollapse?: () => void;
}

export function ArchiveNoteEditor({
  archive,
  onCollapse,
}: ArchiveNoteEditorProps) {
  const session = useInvestigationStore((s) => s.getActiveSession());
  const appSettings = useInvestigationStore((s) => s.appSettings);
  const updateArchiveNode = useInvestigationStore((s) => s.updateArchiveNode);
  const addArchiveOutput = useInvestigationStore((s) => s.addArchiveOutput);
  const updateArchiveOutput = useInvestigationStore(
    (s) => s.updateArchiveOutput
  );
  const deleteArchiveOutput = useInvestigationStore(
    (s) => s.deleteArchiveOutput
  );
  const pushNoteFromArchiveOutput = useInvestigationStore(
    (s) => s.pushNoteFromArchiveOutput
  );
  const unarchiveNode = useInvestigationStore((s) => s.unarchiveNode);
  const setSelectedItem = useInvestigationStore((s) => s.setSelectedItem);

  const [showMeta, setShowMeta] = useState(true);
  const [titleDraft, setTitleDraft] = useState(archive.title);
  const [newOutputDraft, setNewOutputDraft] = useState("");

  // @mention autocomplete state
  const [mentionState, setMentionState] = useState<{
    query: string;
    from: number;
    to: number;
  } | null>(null);
  const [mentionIdx, setMentionIdx] = useState(0);

  const lastCommittedTitleRef = useRef(archive.title);
  useEffect(() => {
    if (archive.title !== lastCommittedTitleRef.current) {
      setTitleDraft(archive.title);
      lastCommittedTitleRef.current = archive.title;
    }
  }, [archive.title]);

  const pendingPatchRef = useRef<{ title?: string; html?: string } | null>(null);
  const flushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const debounceMsRef = useRef(appSettings.autosaveDebounceMs || 280);
  debounceMsRef.current = appSettings.autosaveDebounceMs || 280;

  const flushPending = useCallback(() => {
    if (flushTimerRef.current) {
      clearTimeout(flushTimerRef.current);
      flushTimerRef.current = null;
    }
    const patch = pendingPatchRef.current;
    if (!patch) return;
    pendingPatchRef.current = null;
    if (patch.title !== undefined) {
      lastCommittedTitleRef.current = patch.title;
    }
    updateArchiveNode(archive.id, patch);
  }, [archive.id, updateArchiveNode]);

  const scheduleCommit = useCallback(
    (patch: { title?: string; html?: string }) => {
      pendingPatchRef.current = { ...(pendingPatchRef.current || {}), ...patch };
      if (flushTimerRef.current) clearTimeout(flushTimerRef.current);
      flushTimerRef.current = setTimeout(flushPending, debounceMsRef.current);
    },
    [flushPending]
  );

  useEffect(() => () => flushPending(), [flushPending]);

  const candidates = useMemo(
    () => collectArchiveMentionCandidates(archive.id, session),
    [archive.id, session]
  );

  const filteredCandidates = useMemo(() => {
    if (!mentionState) return [];
    const q = mentionState.query.trim().toLowerCase();
    if (!q) return candidates.slice(0, 8);
    return candidates
      .filter((c) => c.title.toLowerCase().includes(q))
      .slice(0, 8);
  }, [candidates, mentionState]);

  const resolvedOutputs = useMemo(
    () => resolveArchiveOutputs(archive.id, session.archives || [], true),
    [archive.id, session.archives]
  );

  // Refs for TipTap handleKeyDown so zero stale closures
  const mentionStateRef = useRef(mentionState);
  mentionStateRef.current = mentionState;
  const filteredRef = useRef(filteredCandidates);
  filteredRef.current = filteredCandidates;
  const mentionIdxRef = useRef(mentionIdx);
  mentionIdxRef.current = mentionIdx;
  const insertMentionRef = useRef<(cand: ArchiveMentionCandidate) => void>(
    () => {}
  );

  const detectMentionTrigger = useCallback(
    (ed: NonNullable<ReturnType<typeof useEditor>>) => {
      const { from, empty } = ed.state.selection;
      if (!empty) {
        setMentionState(null);
        return;
      }
      const lookbackStart = Math.max(0, from - 48);
      const textBefore = ed.state.doc.textBetween(
        lookbackStart,
        from,
        "\n",
        "\0"
      );
      const match = textBefore.match(/(?:^|\s)@([^\s@\0]{0,30})$/);
      if (match) {
        const query = match[1];
        const triggerFrom = from - query.length - 1;
        setMentionState({ query, from: triggerFrom, to: from });
        setMentionIdx(0);
      } else {
        setMentionState(null);
      }
    },
    []
  );

  const editor = useEditor({
    extensions: [
      StarterKit,
      Highlight,
      TaskList,
      TaskItem.configure({ nested: true }),
      ArchiveMentionExtension,
      Placeholder.configure({
        placeholder:
          "Write your full archive summary... Type @ to mention any card inside this archive.",
      }),
    ],
    content: archive.html,
    onUpdate: ({ editor: ed }) => {
      scheduleCommit({ html: ed.getHTML() });
      detectMentionTrigger(ed);
    },
    onSelectionUpdate: ({ editor: ed }) => {
      detectMentionTrigger(ed);
    },
    onBlur: () => {
      flushPending();
    },
    editorProps: {
      handleKeyDown: (_view, event) => {
        const ms = mentionStateRef.current;
        const list = filteredRef.current;
        if (!ms || list.length === 0) return false;

        if (event.key === "ArrowDown") {
          event.preventDefault();
          setMentionIdx((i) => (i + 1) % list.length);
          return true;
        }
        if (event.key === "ArrowUp") {
          event.preventDefault();
          setMentionIdx((i) => (i - 1 + list.length) % list.length);
          return true;
        }
        if (event.key === "Enter" || event.key === "Tab") {
          event.preventDefault();
          const chosen = list[mentionIdxRef.current] || list[0];
          if (chosen) insertMentionRef.current(chosen);
          return true;
        }
        if (event.key === "Escape") {
          event.preventDefault();
          setMentionState(null);
          return true;
        }
        return false;
      },
    },
  });

  const insertMention = useCallback(
    (cand: ArchiveMentionCandidate) => {
      if (!editor) return;
      const ms = mentionStateRef.current;
      const chain = editor.chain().focus();
      if (ms) {
        chain.deleteRange({ from: ms.from, to: ms.to });
      }
      chain
        .insertContent([
          {
            type: "archiveMention",
            attrs: { id: cand.id, label: cand.title, kind: cand.kind },
          },
          { type: "text", text: " " },
        ])
        .run();
      setMentionState(null);
      flushPending();
    },
    [editor, flushPending]
  );
  insertMentionRef.current = insertMention;

  const handleAddOutput = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newOutputDraft.trim()) return;
    addArchiveOutput(archive.id, newOutputDraft.trim());
    setNewOutputDraft("");
    toast.success("Added output port");
  };

  const handleMentionClickInEditor = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = (e.target as HTMLElement | null)?.closest(
      "[data-archive-mention]"
    ) as HTMLElement | null;
    if (!target) return;
    const id = target.getAttribute("data-archive-mention");
    const kind = target.getAttribute("data-mention-kind");
    if (!id) return;
    if (kind === "source") {
      setSelectedItem({ type: "source", id });
    } else if (kind === "note") {
      setSelectedItem({ type: "note", id });
    } else if (kind === "archive") {
      setSelectedItem({ type: "archive", id });
    } else {
      navigateWorkspace({ archiveId: archive.id, mode: "canvas" });
    }
  };

  const renderKindIcon = (kind: ArchiveMentionCandidate["kind"]) => {
    switch (kind) {
      case "source":
        return <Globe className="h-3 w-3 shrink-0 text-blue-600" />;
      case "note":
        return <FileText className="h-3 w-3 shrink-0 text-emerald-600" />;
      case "goal":
        return <Target className="h-3 w-3 shrink-0 text-amber-600" />;
      case "flashcard":
        return <Layers className="h-3 w-3 shrink-0 text-violet-600" />;
      case "archive":
        return <Archive className="h-3 w-3 shrink-0 text-amber-800" />;
    }
  };

  return (
    <div
      data-testid="archive-note-editor"
      className="flex h-full flex-col bg-[#fdfcf8]"
    >
      {/* Top Bar */}
      <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-[#e5dbc6] bg-[#f8f2e6]/80 px-2.5">
        <div className="flex items-center gap-1">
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
        </div>

        <div className="flex min-w-0 max-w-[180px] items-center gap-1.5 rounded-md bg-[#efe5d1] px-2.5 py-1 text-[11px] font-semibold text-[#68502c]">
          <Archive className="h-3 w-3 shrink-0" />
          <span className="truncate">{titleDraft || "Archive"}</span>
        </div>

        <div className="flex items-center gap-1">
          <Button
            size="sm"
            variant="default"
            className="h-7 gap-1 bg-zinc-900 px-2 text-[11px] text-white hover:bg-zinc-800"
            onClick={() => {
              flushPending();
              navigateWorkspace({ archiveId: archive.id, mode: "canvas" });
            }}
          >
            <FolderOpen className="h-3 w-3" />
            Zoom in
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className={cn(
              "h-7 px-2 text-[11px]",
              showMeta && "bg-black/5 text-zinc-900"
            )}
            onClick={() => setShowMeta((v) => !v)}
          >
            Meta
          </Button>
        </div>
      </div>

      {/* Scrollable Editor + Metadata */}
      <div className="flex-1 overflow-y-auto px-5 py-4">
        {/* Editable Archive Title */}
        <input
          aria-label="Archive summary title"
          value={titleDraft}
          onChange={(e) => {
            setTitleDraft(e.target.value);
            scheduleCommit({ title: e.target.value });
          }}
          onBlur={flushPending}
          placeholder="Archive title..."
          className="w-full bg-transparent text-lg font-bold tracking-tight text-zinc-950 placeholder:text-zinc-400 focus:outline-none"
        />

        {/* Minimal Format & @Mention Toolbar */}
        {editor && (
          <div className="mt-2.5 flex flex-wrap items-center gap-0.5 border-y border-[#ebe2cf] py-1.5">
            <ToolBtn
              active={editor.isActive("bold")}
              onClick={() => editor.chain().focus().toggleBold().run()}
              title="Bold"
            >
              <Bold className="h-3.5 w-3.5" />
            </ToolBtn>
            <ToolBtn
              active={editor.isActive("italic")}
              onClick={() => editor.chain().focus().toggleItalic().run()}
              title="Italic"
            >
              <Italic className="h-3.5 w-3.5" />
            </ToolBtn>
            <ToolBtn
              active={editor.isActive("heading", { level: 2 })}
              onClick={() =>
                editor.chain().focus().toggleHeading({ level: 2 }).run()
              }
              title="Heading"
            >
              <Heading2 className="h-3.5 w-3.5" />
            </ToolBtn>
            <ToolBtn
              active={editor.isActive("bulletList")}
              onClick={() => editor.chain().focus().toggleBulletList().run()}
              title="Bullet list"
            >
              <List className="h-3.5 w-3.5" />
            </ToolBtn>
            <ToolBtn
              active={editor.isActive("blockquote")}
              onClick={() => editor.chain().focus().toggleBlockquote().run()}
              title="Quote"
            >
              <Quote className="h-3.5 w-3.5" />
            </ToolBtn>
            <ToolBtn
              active={editor.isActive("highlight")}
              onClick={() => editor.chain().focus().toggleHighlight().run()}
              title="Highlight"
            >
              <Highlighter className="h-3.5 w-3.5" />
            </ToolBtn>

            <div className="mx-1 h-4 w-px bg-[#e5dbc6]" />

            <button
              type="button"
              onClick={() => {
                editor.chain().focus().insertContent("@").run();
              }}
              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-amber-900 hover:bg-amber-100"
            >
              <AtSign className="h-3 w-3" />
              Mention inside
            </button>
          </div>
        )}

        {/* @-Mention Auto-Complete Dropdown */}
        {mentionState && (
          <div
            role="listbox"
            data-testid="archive-mention-menu"
            className="mt-2 rounded-xl border border-amber-300/80 bg-white p-1.5 shadow-lg"
          >
            <div className="flex items-center justify-between px-2 py-1 text-[10px] font-medium text-zinc-400">
              <span>
                Mention item inside archive
                {mentionState.query ? ` · "@${mentionState.query}"` : ""}
              </span>
              <span className="font-mono">↑↓ · ↵ insert</span>
            </div>
            {filteredCandidates.length === 0 ? (
              <p className="px-2 py-2 text-xs text-zinc-400">
                No matching cards inside this archive.
              </p>
            ) : (
              <div className="space-y-0.5">
                {filteredCandidates.map((cand, idx) => (
                  <button
                    key={cand.id}
                    type="button"
                    role="option"
                    aria-selected={idx === mentionIdx}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      insertMention(cand);
                    }}
                    className={cn(
                      "flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition-colors",
                      idx === mentionIdx
                        ? "bg-amber-50 text-zinc-950"
                        : "text-zinc-700 hover:bg-zinc-50"
                    )}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      {renderKindIcon(cand.kind)}
                      <span className="truncate font-medium">{cand.title}</span>
                    </span>
                    <span className="shrink-0 font-mono text-[9.5px] uppercase text-zinc-400">
                      {cand.viaArchiveTitle
                        ? `↳ ${cand.viaArchiveTitle}`
                        : cand.kind}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TipTap Summarization Surface */}
        <div
          onClick={handleMentionClickInEditor}
          className="tiptap-editor mt-3 min-h-[160px] text-[13.5px] leading-relaxed"
        >
          <EditorContent editor={editor} />
        </div>

        {/* Archive Metadata Panel: Output Points (Own + Inherited) + Contents */}
        {showMeta && (
          <div className="mt-5 space-y-4 border-t border-[#e5dbc6] pt-4">
            {/* Output Points Metadata */}
            <div className="rounded-xl border border-[#e5dbc6] bg-[#f8f3e8]/75 p-3">
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="font-mono text-[10px] font-semibold uppercase tracking-wide text-[#725b37]">
                  Output Points ({resolvedOutputs.own.length} own
                  {resolvedOutputs.inherited.length > 0
                    ? ` · ${resolvedOutputs.inherited.length} inherited`
                    : ""}
                  )
                </span>

                {resolvedOutputs.inherited.length > 0 && (
                  <button
                    type="button"
                    aria-label="Toggle inherited outputs visibility"
                    aria-pressed={archive.showInheritedOutputs}
                    onClick={() =>
                      updateArchiveNode(archive.id, {
                        showInheritedOutputs: !archive.showInheritedOutputs,
                      })
                    }
                    className={cn(
                      "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium transition-colors",
                      archive.showInheritedOutputs
                        ? "border-amber-300 bg-amber-100 text-amber-900"
                        : "border-zinc-300 bg-white text-zinc-500"
                    )}
                  >
                    {archive.showInheritedOutputs ? (
                      <Eye className="h-2.5 w-2.5" />
                    ) : (
                      <EyeOff className="h-2.5 w-2.5" />
                    )}
                    {archive.showInheritedOutputs
                      ? "Showing inherited"
                      : "Inherited hidden"}
                  </button>
                )}
              </div>

              <div className="space-y-1.5">
                {resolvedOutputs.own.map((out) => (
                  <div
                    key={out.id}
                    className="flex items-center gap-1.5 rounded-lg border border-[#e6dcc8] bg-white px-2.5 py-1.5"
                  >
                    <span className="h-2 w-2 shrink-0 rounded-full bg-amber-600" />
                    <input
                      value={out.label}
                      onChange={(e) =>
                        updateArchiveOutput(archive.id, out.id, e.target.value)
                      }
                      className="min-w-0 flex-1 bg-transparent text-xs font-medium text-zinc-800 focus:outline-none"
                    />
                    <button
                      type="button"
                      title="Branch linked note from this output"
                      onClick={() => {
                        pushNoteFromArchiveOutput(archive.id, out.id);
                        toast.success(`Branched note from "${out.label}"`);
                      }}
                      className="rounded px-1.5 py-0.5 text-[10px] font-medium text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900"
                    >
                      <ArrowUpRight className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      title="Delete output point"
                      onClick={() => deleteArchiveOutput(archive.id, out.id)}
                      className="rounded p-0.5 text-zinc-400 hover:bg-red-50 hover:text-red-600"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                ))}

                {resolvedOutputs.inherited.length > 0 && (
                  <div
                    className={cn(
                      "space-y-1 pt-1",
                      !archive.showInheritedOutputs && "opacity-50"
                    )}
                  >
                    {resolvedOutputs.inherited.map((out) => (
                      <div
                        key={`${out.fromArchiveId}-${out.id}`}
                        className="flex items-center justify-between gap-2 rounded-lg border border-sky-200/70 bg-sky-50/50 px-2.5 py-1.5 text-xs"
                      >
                        <div className="flex min-w-0 items-center gap-1.5">
                          <span className="h-2 w-2 shrink-0 rounded-full bg-sky-500" />
                          <span className="truncate font-medium text-zinc-800">
                            {out.label}
                          </span>
                          <span className="shrink-0 rounded bg-sky-100 px-1 py-0 font-mono text-[9px] text-sky-800">
                            ↳ {out.fromArchiveTitle}
                          </span>
                        </div>
                        <button
                          type="button"
                          title="Branch linked note from inherited output"
                          onClick={() => {
                            pushNoteFromArchiveOutput(archive.id, out.id);
                            toast.success(`Branched note from "${out.label}"`);
                          }}
                          className="rounded p-0.5 text-sky-700 hover:bg-sky-100"
                        >
                          <ArrowUpRight className="h-3 w-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <form
                  onSubmit={handleAddOutput}
                  className="flex items-center gap-1.5 pt-1"
                >
                  <input
                    aria-label="New metadata output point"
                    value={newOutputDraft}
                    onChange={(e) => setNewOutputDraft(e.target.value)}
                    placeholder="Add output point (e.g. biology of bipolarity)..."
                    className="h-7 flex-1 rounded-md border border-[#dfd3bc] bg-white px-2 text-xs text-zinc-800 placeholder:text-zinc-400 focus:border-amber-500 focus:outline-none"
                  />
                  <Button
                    type="submit"
                    size="sm"
                    variant="outline"
                    className="h-7 gap-1 px-2 text-[11px]"
                  >
                    <Plus className="h-3 w-3" />
                    Add
                  </Button>
                </form>
              </div>
            </div>

            {/* Contained Items Quick-Mention & Navigation List */}
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <span className="font-mono text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
                  Inside this Archive ({candidates.length})
                </span>
                <button
                  type="button"
                  onClick={() => {
                    unarchiveNode(archive.id);
                    toast.info(`Unarchived "${archive.title}"`);
                  }}
                  className="inline-flex items-center gap-1 text-[10.5px] font-medium text-zinc-500 hover:text-zinc-900"
                >
                  <Ungroup className="h-3 w-3" />
                  Unarchive
                </button>
              </div>

              <div className="space-y-1">
                {candidates.map((cand) => (
                  <div
                    key={cand.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-zinc-200/80 bg-white px-2.5 py-1.5 text-xs"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      {renderKindIcon(cand.kind)}
                      <span className="truncate font-medium text-zinc-800">
                        {cand.title}
                      </span>
                      {cand.viaArchiveTitle && (
                        <span className="shrink-0 font-mono text-[9.5px] text-zinc-400">
                          in {cand.viaArchiveTitle}
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      title={`Insert @${cand.title} mention`}
                      onClick={() => insertMention(cand)}
                      className="shrink-0 rounded bg-amber-50 px-1.5 py-0.5 font-mono text-[10px] font-medium text-amber-900 hover:bg-amber-100"
                    >
                      @mention
                    </button>
                  </div>
                ))}
              </div>
            </div>

            {/* Folder Metadata & Subgoals (with optional answers) for this nested folder */}
            <div className="border-t border-[#ebe2cf] pt-4">
              <FolderMetadataFields archiveId={archive.id} />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function ToolBtn({
  active,
  onClick,
  title,
  children,
}: {
  active: boolean;
  onClick: () => void;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      className={cn(
        "rounded p-1 text-zinc-600 transition-colors hover:bg-black/5 hover:text-zinc-950",
        active && "bg-zinc-900 text-white hover:bg-zinc-800 hover:text-white"
      )}
    >
      {children}
    </button>
  );
}
