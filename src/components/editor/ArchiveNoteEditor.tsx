import { ensurePassageAnchors } from "@/lib/passageAnchors";
import { runCommandAction } from "@/lib/commandActions";
import { NoteMathLivePreview } from "./NoteMathLivePreview";
import { NoteMathExtension, noteMathKey } from "@/plugins/notes/math/noteMathExtension";
import { NoteTableExtension } from "@/plugins/notes/table/noteTableExtension";
import { NoteMenus, useNoteMenus } from "./useNoteMenus";
import { MarkdownChecklist } from "@/lib/tiptapMarkdownChecklist";
import { VaultMentionExtension } from "@/lib/tiptapVaultMention";
import {
  collectVaultMentionCandidates,
  navigateToVaultMention,
} from "@/lib/vaultMentions";
import { normalizeMarkdownChecklists } from "@/lib/noteSubgoals";
import { navigateWorkspace } from "@/lib/workspaceNavigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useEditor, EditorContent, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Placeholder from "@tiptap/extension-placeholder";
import { PassageBlocks, PassageHighlight, PassageLink, toggleNotePassageHighlight, useNotePassageLocator } from "@/plugins/passages/notePassages";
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
import { NodeHiddenMetadataRow } from "@/components/research/NodeHiddenMetadataRow";
import { useInvestigationStore } from "@/store/useInvestigationStore";
import {
  ArchiveMentionCandidate,
  collectArchiveMentionCandidates,
  resolveArchiveOutputs,
} from "@/lib/archiveUtils";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface ArchiveNoteEditorProps {
  archive: ArchiveNodeModel;
  onCollapse?: () => void;
}

export function ArchiveNoteEditor({
  archive,
  onCollapse,
}: ArchiveNoteEditorProps) {
  const session = useInvestigationStore((s) => s.getActiveSession());
  const cases = useInvestigationStore((s) => s.cases);
  const sessions = useInvestigationStore((s) => s.sessions);
  const activeCaseId = useInvestigationStore((s) => s.activeCaseId);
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

  const [showMeta, setShowMeta] = useState(true);
  const [titleDraft, setTitleDraft] = useState(archive.title);
  const [newOutputDraft, setNewOutputDraft] = useState("");

  // @mention autocomplete state (vault-wide, with inside-archive items prioritized)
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

  const vaultCandidates = useMemo(
    () =>
      collectVaultMentionCandidates(
        cases,
        sessions,
        activeCaseId,
        archive.id,
        archive.id
      ),
    [cases, sessions, activeCaseId, archive.id]
  );

  const menus = useNoteMenus(vaultCandidates);
  const mathRef = useRef({ settings: appSettings.noteMath });
  mathRef.current = { settings: appSettings.noteMath };

  const resolvedOutputs = useMemo(
    () => resolveArchiveOutputs(archive.id, session.archives || [], true),
    [archive.id, session.archives]
  );

  const editor: Editor | null = useEditor({
    extensions: [
      StarterKit,
      PassageHighlight,
      PassageBlocks,
      PassageLink,
      TaskList,
      TaskItem.configure({
        nested: true,
        HTMLAttributes: { "data-type": "taskItem" },
      }),
      MarkdownChecklist,
      VaultMentionExtension,
      NoteTableExtension.configure({ editorId: archive.id }),
      NoteMathExtension.configure({ readSettings: () => mathRef.current }),
      Placeholder.configure({
        placeholder:
          "Write your full archive summary... Type @ to mention anything in your vault or / to insert a block.",
      }),
    ],
    content: normalizeMarkdownChecklists(ensurePassageAnchors(archive.html)),
    onUpdate: ({ editor: ed }) => {
      scheduleCommit({ html: ed.getHTML() });
      menus.detect(ed);
    },
    onFocus: ({ editor: ed }) => menus.detect(ed),
    onSelectionUpdate: ({ editor: ed }) => {
      menus.detect(ed);
    },
    onBlur: () => {
      menus.close();
      flushPending();
    },
    editorProps: {
      handleKeyDown: (_view, event) => menus.handleKey(editor, event),
    },
  });

  useNotePassageLocator(editor, archive.id);
  useEffect(() => {
    if (editor) return menus.register(archive.id, editor);
  }, [editor, archive.id]);
  useEffect(() => {
    if (editor && !editor.isDestroyed) editor.view.dispatch(editor.state.tr.setMeta(noteMathKey, { refresh: true }));
  }, [editor, appSettings.noteMath]);

  const insertContainedItem = (candidate: ArchiveMentionCandidate) => {
    if (!editor) return;
    menus.insertMention(editor, { ...candidate, caseId: activeCaseId });
    flushPending();
  };

  const handleAddOutput = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newOutputDraft.trim()) return;
    addArchiveOutput(archive.id, newOutputDraft.trim());
    setNewOutputDraft("");
    toast.success("Added output port");
  };

  const handleMentionClickInEditor = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = (e.target as HTMLElement | null)?.closest(
      "[data-vault-mention], [data-archive-mention]"
    ) as HTMLElement | null;
    if (!target) return;
    const id =
      target.getAttribute("data-vault-mention") ||
      target.getAttribute("data-archive-mention") ||
      "";
    const kind = target.getAttribute("data-mention-kind");
    const caseId = target.getAttribute("data-mention-case-id");
    const label = target.getAttribute("data-mention-label");
    flushPending();
    navigateToVaultMention({ id, kind, caseId, label });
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
              onClick={() => toggleNotePassageHighlight(editor)}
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

        <div className="flex gap-1 px-2 py-1 text-xs">
          <Button size="sm" variant="ghost" onMouseDown={e => e.preventDefault()} onClick={() => runCommandAction("noteCopyBlockLink")}>Copy paragraph link</Button>
          <Button size="sm" variant="ghost" onMouseDown={e => e.preventDefault()} onClick={() => runCommandAction("noteCopyBlockEmbed")}>Copy embed</Button>
          <Button size="sm" variant="ghost" onMouseDown={e => e.preventDefault()} onClick={() => runCommandAction("noteCopyHighlightLink")}>Copy highlight link</Button>
        </div>
        <NoteMenus editor={editor} menus={menus} mentionTestId="archive-mention-menu" />
        <NoteMathLivePreview editor={editor} settings={appSettings.noteMath} menuOpen={Boolean(menus.trigger)} />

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
            <NodeHiddenMetadataRow nodeId={archive.id} />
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
                      onClick={() => insertContainedItem(cand)}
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
