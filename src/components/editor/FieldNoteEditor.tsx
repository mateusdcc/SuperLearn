import { ensurePassageAnchors } from "@/lib/passageAnchors";
import { runCommandAction } from "@/lib/commandActions";
import { NoteMathLivePreview } from "./NoteMathLivePreview";
import { NoteMathExtension, noteMathKey } from "@/plugins/notes/math/noteMathExtension";
import { NoteTableExtension } from "@/plugins/notes/table/noteTableExtension";
import { isMathRenderer, MATH_RENDERERS } from "@/types/noteMath";
import { NoteMenus, useNoteMenus } from "./useNoteMenus";
import { MarkdownChecklist } from "@/lib/tiptapMarkdownChecklist";
import { VaultMentionExtension } from "@/lib/tiptapVaultMention";
import {
  collectVaultMentionCandidates,
  navigateToVaultMention,
} from "@/lib/vaultMentions";
import {
  SUBGOALS_AGGREGATOR_KIND,
  getNoteAggregators,
  getNoteBrokenAggregators,
  getVaultCanvasDestinationOptions,
  resolveAggregatorDestination,
} from "@/lib/aggregators";
import { markdownTasksToHtml, normalizeMarkdownChecklists } from "@/lib/noteSubgoals";
import { kernel } from "@/kernel";
import { DOMParser as ProseMirrorDOMParser } from "@tiptap/pm/model";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useEditor, EditorContent, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Placeholder from "@tiptap/extension-placeholder";
import { PassageBlocks, PassageHighlight, PassageLink, toggleNotePassageHighlight, useNotePassageLocator } from "@/plugins/passages/notePassages";
import TaskList from "@tiptap/extension-task-list";
import TaskItem from "@tiptap/extension-task-item";
import {
  AlertTriangle,
  AtSign,
  Bold,
  CheckSquare,
  ChevronsRight,
  Code2,
  FileText,
  Heading2,
  Highlighter,
  ImagePlus,
  Info,
  Italic,
  Link2,
  List,
  MoreHorizontal,
  Palette,
  Quote,
  Target,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { CardColor, FieldNote } from "@/types/investigation";
import { useInvestigationStore } from "@/store/useInvestigationStore";
import { VaultImageExtension } from "@/lib/tiptapVaultImage";
import { NodeHiddenMetadataRow } from "@/components/research/NodeHiddenMetadataRow";
import {
  extractImageFilesFromDataTransfer,
  ingestImageBlobToVault,
} from "@/lib/imageAssets";
import { Button } from "@/components/ui/button";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/primitives";
import { cn, escapeHtml } from "@/lib/utils";

interface FieldNoteEditorProps {
  note: FieldNote;
  onCollapse?: () => void;
}

const NOTE_COLORS: { color: CardColor; label: string; dot: string }[] = [
  { color: "white", label: "White", dot: "bg-white border-zinc-300" },
  { color: "sage", label: "Sage", dot: "bg-[#d1edd8] border-emerald-400" },
  { color: "lavender", label: "Lavender", dot: "bg-[#e3dcff] border-violet-400" },
  { color: "sky", label: "Sky", dot: "bg-[#d6e9ff] border-blue-400" },
  { color: "yellow", label: "Yellow", dot: "bg-[#fcf1b1] border-amber-400" },
  { color: "rose", label: "Rose", dot: "bg-[#ffdce0] border-rose-400" },
];

export function FieldNoteEditor({
  note,
  onCollapse,
}: FieldNoteEditorProps) {
  const session = useInvestigationStore((s) => s.getActiveSession());
  const cases = useInvestigationStore((s) => s.cases);
  const sessions = useInvestigationStore((s) => s.sessions);
  const activeCaseId = useInvestigationStore((s) => s.activeCaseId);
  const activeArchiveId = useInvestigationStore((s) => s.activeArchiveId);
  const configureNoteAggregator = useInvestigationStore(
    (s) => s.configureNoteAggregator
  );
  const noteAggregators = useMemo(() => getNoteAggregators(note), [note]);
  const brokenAggregators = useMemo(
    () => getNoteBrokenAggregators(note, activeCaseId, cases, sessions),
    [note, activeCaseId, cases, sessions]
  );
  const destinationOptions = useMemo(
    () =>
      noteAggregators.length > 0
        ? getVaultCanvasDestinationOptions(note.id, activeCaseId, cases, sessions)
        : [],
    [noteAggregators.length, note.id, activeCaseId, cases, sessions]
  );
  const registeredAggregators = kernel.aggregators.list();
  const sources = useInvestigationStore((s) => s.getActiveSession().sources);
  const subgoals = useInvestigationStore((s) => s.getActiveSession().subgoals);
  const noteColor = useInvestigationStore(
    (s) => s.getActiveSession().cardLayouts[note.id]?.color || note.color || "sage"
  );
  const activeVaultPath = useInvestigationStore((s) => s.activeVault?.path ?? null);
  const appSettings = useInvestigationStore((s) => s.appSettings);
  const updateFieldNote = useInvestigationStore((s) => s.updateFieldNote);
  const setCardColor = useInvestigationStore((s) => s.setCardColor);
  const duplicateFieldNote = useInvestigationStore((s) => s.duplicateFieldNote);
  const deleteFieldNote = useInvestigationStore((s) => s.deleteFieldNote);
  const setSelectedItem = useInvestigationStore((s) => s.setSelectedItem);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const infoSectionRef = useRef<HTMLDivElement>(null);

  const [showInfo, setShowInfo] = useState(
    () => appSettings.showNoteInfoByDefault || noteAggregators.length > 0
  );
  const mentionCandidates = useMemo(
    () =>
      collectVaultMentionCandidates(
        cases,
        sessions,
        activeCaseId,
        activeArchiveId,
        note.id
      ),
    [cases, sessions, activeCaseId, activeArchiveId, note.id]
  );

  const menus = useNoteMenus(mentionCandidates);
  const mathRef = useRef({ settings: appSettings.noteMath, override: note.mathRenderer });
  mathRef.current = { settings: appSettings.noteMath, override: note.mathRenderer };
  useEffect(() => {
    const openInfo = (event: Event) => {
      if ((event as CustomEvent<string>).detail === note.id) setShowInfo(true);
    };
    window.addEventListener("superlearn:note-info", openInfo);
    return () => window.removeEventListener("superlearn:note-info", openInfo);
  }, [note.id]);
  // Local draft title so typing NEVER triggers full canvas/store re-renders per keystroke!
  const [titleDraft, setTitleDraft] = useState(note.title);
  const [wordCount, setWordCount] = useState(
    () => note.plainText.split(/\s+/).filter(Boolean).length
  );

  // Sync external renames (e.g. from canvas card title input or Undo)
  const lastCommittedTitleRef = useRef(note.title);
  useEffect(() => {
    if (note.title !== lastCommittedTitleRef.current) {
      setTitleDraft(note.title);
      lastCommittedTitleRef.current = note.title;
    }
  }, [note.title]);

  const pendingPatchRef = useRef<{ title?: string; html?: string } | null>(null);
  const flushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const debounceMsRef = useRef(appSettings.autosaveDebounceMs || 320);
  debounceMsRef.current = appSettings.autosaveDebounceMs || 320;

  const flushPendingChanges = useCallback(() => {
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
    updateFieldNote(note.id, patch);
  }, [note.id, updateFieldNote]);

  const scheduleCommit = useCallback(
    (patch: { title?: string; html?: string }) => {
      pendingPatchRef.current = { ...(pendingPatchRef.current || {}), ...patch };
      if (flushTimerRef.current) clearTimeout(flushTimerRef.current);
      flushTimerRef.current = setTimeout(
        flushPendingChanges,
        debounceMsRef.current
      );
    },
    [flushPendingChanges]
  );

  // Always flush pending edits before unmount or window unload so zero keystrokes are ever lost
  useEffect(() => {
    window.addEventListener("beforeunload", flushPendingChanges);
    return () => {
      window.removeEventListener("beforeunload", flushPendingChanges);
      flushPendingChanges();
    };
  }, [flushPendingChanges]);

  const vaultPathRef = useRef<string | null>(activeVaultPath);
  vaultPathRef.current = activeVaultPath;

  const editor: Editor | null = useEditor(
    {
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
        VaultImageExtension,
        NoteTableExtension.configure({ editorId: note.id }),
        NoteMathExtension.configure({ readSettings: () => mathRef.current }),
        Placeholder.configure({
          placeholder:
            "Write your synthesis, proofs, and counterexamples... Type @ to mention anything in your vault or / to insert a block.",
        }),
      ],
      content: normalizeMarkdownChecklists(ensurePassageAnchors(note.html)),
      editorProps: {
        handleKeyDown: (_view, event) => menus.handleKey(editor, event),
        handlePaste: (_view, event): boolean => {
          const files = extractImageFilesFromDataTransfer(event.clipboardData);
          if (files.length === 0) {
            const taskHtml = markdownTasksToHtml(event.clipboardData?.getData("text/plain") ?? "", escapeHtml);
            if (!taskHtml) return false;
            event.preventDefault();
            const container = document.createElement("div");
            container.innerHTML = taskHtml;
            const content = ProseMirrorDOMParser.fromSchema(_view.state.schema).parseSlice(container);
            _view.dispatch(_view.state.tr.replaceSelection(content).scrollIntoView());
            return true;
          }
          event.preventDefault();
          void (async () => {
            for (const file of files) {
              try {
                const saved = await ingestImageBlobToVault(file, vaultPathRef.current);
                editor?.chain().focus().setVaultImage({ src: saved.src, alt: saved.title }).run();
              } catch {
                toast.error("Could not paste image");
              }
            }
          })();
          return true;
        },
        handleDrop: (_view, event) => {
          const files = extractImageFilesFromDataTransfer(event.dataTransfer);
          if (files.length === 0) return false;
          event.preventDefault();
          void (async () => {
            for (const file of files) {
              try {
                const saved = await ingestImageBlobToVault(file, vaultPathRef.current);
                editor?.chain().focus().setVaultImage({ src: saved.src, alt: saved.title }).run();
              } catch {
                toast.error("Could not insert dropped image");
              }
            }
          })();
          return true;
        },
      },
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
        flushPendingChanges();
        const text = editor?.getText() || "";
        setWordCount(text.split(/\s+/).filter(Boolean).length);
      },
    },
    []
  );

  useNotePassageLocator(editor, note.id);
  useEffect(() => {
    if (editor) return menus.register(note.id, editor);
  }, [editor, note.id]);
  useEffect(() => {
    if (editor && !editor.isDestroyed) editor.view.dispatch(editor.state.tr.setMeta(noteMathKey, { refresh: true }));
  }, [editor, appSettings.noteMath, note.mathRenderer]);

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
    flushPendingChanges();
    navigateToVaultMention({ id, kind, caseId, label });
  };

  useEffect(() => {
    if (!editor || pendingPatchRef.current?.html) return;
    const normalized = normalizeMarkdownChecklists(ensurePassageAnchors(note.html));
    if (editor.getHTML() !== normalized) {
      editor.commands.setContent(normalized, { emitUpdate: false });
    }
  }, [editor, note.html]);

  const handleInsertImageFiles = async (files: FileList | null) => {
    if (!files || files.length === 0 || !editor) return;
    for (const file of Array.from(files)) {
      if (!file.type.startsWith("image/") && !/\.(png|jpe?g|gif|webp|svg|bmp)$/i.test(file.name)) {
        continue;
      }
      try {
        const saved = await ingestImageBlobToVault(file, activeVaultPath);
        editor.chain().focus().setVaultImage({ src: saved.src, alt: saved.title }).run();
      } catch {
        toast.error(`Could not add "${file.name}"`);
      }
    }
    if (imageInputRef.current) imageInputRef.current.value = "";
  };

  const handlePickNoteColor = (color: CardColor) => {
    setCardColor(note.id, color);
    updateFieldNote(note.id, { color });
  };

  const toggleSourceCitation = (srcId: string) => {
    const exists = note.citedSourceIds.includes(srcId);
    const next = exists
      ? note.citedSourceIds.filter((id) => id !== srcId)
      : [...note.citedSourceIds, srcId];
    updateFieldNote(note.id, { citedSourceIds: next });
  };

  const citedSources = sources.filter((s) =>
    note.citedSourceIds.includes(s.id)
  );
  const linkedSubgoal = subgoals.find((sg) => sg.id === note.linkedSubgoalId);

  const editorFontClass =
    appSettings.editorFontFamily === "serif"
      ? "font-serif"
      : appSettings.editorFontFamily === "mono"
      ? "font-mono"
      : "font-sans";

  return (
    <div className="flex h-full flex-col bg-white">
      {/* Heptabase-inspired clean note header bar */}
      <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-border px-2.5">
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

        <div className="flex min-w-0 max-w-[200px] items-center gap-1.5 rounded-md bg-zinc-100/90 px-2.5 py-1 text-[11px] font-medium text-zinc-700">
          <FileText className="h-3 w-3 shrink-0 text-zinc-500" />
          <span className="truncate">{titleDraft || "Untitled note"}</span>
        </div>

        <div className="flex items-center gap-0.5">
          <Popover>
            <PopoverTrigger asChild>
              <button
                type="button"
                aria-label="Note color"
                title="Change note color"
                className="inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-[11px] text-zinc-600 transition-colors hover:bg-zinc-100 hover:text-zinc-900"
              >
                <span
                  className={cn(
                    "h-3 w-3 rounded-full border",
                    NOTE_COLORS.find((c) => c.color === noteColor)?.dot ||
                      "bg-[#d1edd8] border-emerald-400"
                  )}
                />
              </button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-auto p-2">
              <p className="mb-1.5 text-[10px] font-medium text-zinc-400">
                Note color
              </p>
              <div className="flex items-center gap-1.5">
                {NOTE_COLORS.map((c) => (
                  <button
                    key={c.color}
                    type="button"
                    aria-label={`Set note color ${c.label}`}
                    title={c.label}
                    onClick={() => handlePickNoteColor(c.color)}
                    className={cn(
                      "h-5 w-5 rounded-full border transition-transform hover:scale-110",
                      c.dot,
                      noteColor === c.color && "ring-2 ring-zinc-900 ring-offset-1"
                    )}
                  />
                ))}
              </div>
            </PopoverContent>
          </Popover>

          <Button
            size="sm"
            variant="ghost"
            className={cn(
              "h-7 px-2 text-[11px]",
              showInfo && "bg-zinc-100 text-foreground"
            )}
            onClick={() => setShowInfo((v) => !v)}
          >
            Info
          </Button>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="icon" variant="ghost">
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuItem
                onSelect={() => {
                  const clone = duplicateFieldNote(note.id);
                  if (clone) toast.success(`Duplicated "${clone.title}"`);
                }}
              >
                <span className="flex items-center gap-2">
                  <FileText className="h-3.5 w-3.5 text-zinc-500" />
                  Duplicate note
                </span>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                className="text-red-600 focus:text-red-700"
                onSelect={() => {
                  deleteFieldNote(note.id);
                  toast.info("Deleted note");
                }}
              >
                <span className="flex items-center gap-2">
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete note
                </span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {/* Generous Heptabase-style document canvas */}
      <div className="flex-1 overflow-y-auto px-6 py-5">
        {brokenAggregators.length > 0 && (
          <div
            data-testid="note-broken-aggregator-banner"
            role="alert"
            className="mb-3 flex items-start justify-between gap-2 rounded-xl border border-red-200 bg-red-50/90 px-3 py-2 text-xs text-red-900"
          >
            <div className="flex min-w-0 items-start gap-2">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-600" />
              <div className="min-w-0">
                <p className="font-semibold text-red-900">
                  Aggregator destination broken
                </p>
                <p className="mt-0.5 text-[11px] text-red-800">
                  {brokenAggregators
                    .map(
                      (b) =>
                        `${b.extensionLabel} target "${b.lastKnownTitle}" was deleted or removed.`
                    )
                    .join(" ")}
                </p>
              </div>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                setShowInfo(true);
                requestAnimationFrame(() =>
                  infoSectionRef.current?.scrollIntoView({ behavior: "smooth" })
                );
              }}
              className="h-6 shrink-0 border-red-300 bg-white px-2 text-[10.5px] text-red-800 hover:bg-red-100"
            >
              Fix destination
            </Button>
          </div>
        )}

        <textarea
          rows={1}
          value={titleDraft}
          onChange={(e) => {
            e.target.style.height = "auto";
            e.target.style.height = `${e.target.scrollHeight}px`;
            const val = e.target.value;
            setTitleDraft(val);
            scheduleCommit({ title: val });
          }}
          onBlur={flushPendingChanges}
          placeholder="Untitled note"
          className="mb-3 w-full resize-none overflow-hidden bg-transparent text-2xl font-bold leading-tight tracking-tight text-zinc-950 placeholder:text-zinc-300 focus:outline-none"
        />

        {/* Quiet inline formatting strip */}
        {editor && appSettings.showEditorToolbar && (
          <div className="mb-4 flex items-center gap-0.5 border-b border-zinc-100 pb-2">
            <ToolIcon
              active={editor.isActive("bold")}
              onClick={() => editor.chain().focus().toggleBold().run()}
              title="Bold"
            >
              <Bold className="h-3.5 w-3.5" />
            </ToolIcon>
            <ToolIcon
              active={editor.isActive("italic")}
              onClick={() => editor.chain().focus().toggleItalic().run()}
              title="Italic"
            >
              <Italic className="h-3.5 w-3.5" />
            </ToolIcon>
            <ToolIcon
              active={editor.isActive("highlight")}
              onClick={() => toggleNotePassageHighlight(editor)}
              title="Highlight"
            >
              <Highlighter className="h-3.5 w-3.5" />
            </ToolIcon>
            <ToolIcon
              active={editor.isActive("heading", { level: 2 })}
              onClick={() =>
                editor.chain().focus().toggleHeading({ level: 2 }).run()
              }
              title="Section heading"
            >
              <Heading2 className="h-3.5 w-3.5" />
            </ToolIcon>
            <ToolIcon
              active={editor.isActive("bulletList")}
              onClick={() => editor.chain().focus().toggleBulletList().run()}
              title="List"
            >
              <List className="h-3.5 w-3.5" />
            </ToolIcon>
            <ToolIcon
              active={editor.isActive("taskList")}
              onClick={() => editor.chain().focus().toggleTaskList().run()}
              title="Checklist"
            >
              <CheckSquare className="h-3.5 w-3.5" />
            </ToolIcon>
            <ToolIcon
              active={editor.isActive("blockquote")}
              onClick={() => editor.chain().focus().toggleBlockquote().run()}
              title="Quote"
            >
              <Quote className="h-3.5 w-3.5" />
            </ToolIcon>
            <ToolIcon
              active={editor.isActive("codeBlock")}
              onClick={() => editor.chain().focus().toggleCodeBlock().run()}
              title="Code / formula block"
            >
              <Code2 className="h-3.5 w-3.5" />
            </ToolIcon>
            <ToolIcon
              active={false}
              onClick={() => imageInputRef.current?.click()}
              title="Insert image (or paste / drop)"
            >
              <ImagePlus className="h-3.5 w-3.5" />
            </ToolIcon>
            <div className="mx-1 h-4 w-px bg-zinc-200" />
            <button
              type="button"
              onClick={() => {
                editor.chain().focus().insertContent("@").run();
              }}
              title="Mention any canvas, note, source, PDF, or card in vault (@)"
              className="inline-flex items-center gap-1 rounded px-1.5 py-1 text-[11px] font-medium text-indigo-700 hover:bg-indigo-50"
            >
              <AtSign className="h-3.5 w-3.5" />
              Mention
            </button>
          </div>
        )}

        <NoteMenus editor={editor} menus={menus} mentionTestId="note-vault-mention-menu" />
        <NoteMathLivePreview editor={editor} settings={appSettings.noteMath} override={note.mathRenderer} menuOpen={Boolean(menus.trigger)} />

        <input
          ref={imageInputRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(e) => void handleInsertImageFiles(e.target.files)}
        />

        <ContextMenu>
          <ContextMenuTrigger asChild>
            <div
              onClick={handleMentionClickInEditor}
              onContextMenu={event => {
                if (!editor) return;
                const position = editor.view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos;
                const { from, to } = editor.state.selection;
                if (position !== undefined && (from === to || position < from || position > to)) {
                  editor.commands.setTextSelection(position);
                }
              }}
              className={cn("tiptap-editor min-h-[220px]", editorFontClass)}
              style={{
                fontSize: `${appSettings.editorFontSize}px`,
                lineHeight: appSettings.editorLineHeight,
              }}
            >
              <EditorContent editor={editor} />
            </div>
          </ContextMenuTrigger>
          <ContextMenuContent>
            <ContextMenuItem onSelect={() => runCommandAction("noteCopyBlockLink")}>Copy paragraph link</ContextMenuItem>
            <ContextMenuItem onSelect={() => runCommandAction("noteCopyBlockEmbed")}>Copy paragraph embed</ContextMenuItem>
            <ContextMenuItem onSelect={() => runCommandAction("noteCopyHighlightLink")}>Copy highlight link</ContextMenuItem>
            <ContextMenuItem
              onSelect={() => editor && toggleNotePassageHighlight(editor)}
            >
              <Highlighter className="h-3.5 w-3.5 text-amber-600" />
              Highlight selection
            </ContextMenuItem>
            <ContextMenuItem
              onSelect={() => editor?.chain().focus().toggleTaskList().run()}
            >
              <CheckSquare className="h-3.5 w-3.5 text-zinc-500" />
              Toggle checklist
            </ContextMenuItem>
            <ContextMenuItem
              onSelect={() => editor?.chain().focus().toggleBlockquote().run()}
            >
              <Quote className="h-3.5 w-3.5 text-zinc-500" />
              Toggle quote
            </ContextMenuItem>
            <ContextMenuItem
              onSelect={() => editor?.chain().focus().toggleCodeBlock().run()}
            >
              <Code2 className="h-3.5 w-3.5 text-zinc-500" />
              Toggle code / formula block
            </ContextMenuItem>
            <ContextMenuItem
              onSelect={() => imageInputRef.current?.click()}
            >
              <ImagePlus className="h-3.5 w-3.5 text-emerald-600" />
              Insert image…
            </ContextMenuItem>
            <ContextMenuItem
              onSelect={() => {
                const clone = duplicateFieldNote(note.id);
                if (clone) toast.success(`Duplicated "${clone.title}"`);
              }}
            >
              <FileText className="h-3.5 w-3.5 text-zinc-500" />
              Duplicate note
            </ContextMenuItem>
          </ContextMenuContent>
        </ContextMenu>

        {/* Collapsible Heptabase-style Info / Metadata section */}
        {showInfo && (
          <div ref={infoSectionRef} className="mt-8 border-t border-zinc-100 pt-5">
            <div className="mb-3 flex items-center gap-1.5 text-xs font-medium text-zinc-500">
              <Info className="h-3.5 w-3.5" />
              <span>Info</span>
            </div>

            <div className="space-y-3 text-xs">
              <NodeHiddenMetadataRow nodeId={note.id} />
              <div className="flex items-center justify-between gap-2">
                <label htmlFor={`note-math-renderer-${note.id}`} className="font-medium">Math Renderer</label>
                <Select value={isMathRenderer(note.mathRenderer) ? note.mathRenderer : "default"} onValueChange={(value) => {
                  flushPendingChanges();
                  updateFieldNote(note.id, { mathRenderer: isMathRenderer(value) ? value : undefined });
                }}>
                  <SelectTrigger id={`note-math-renderer-${note.id}`} className="h-8 w-36 text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="default">Default ({appSettings.noteMath.renderer})</SelectItem>
                    {MATH_RENDERERS.map((renderer) => <SelectItem value={renderer} key={renderer}>{renderer}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={session.cardLayouts[note.id]?.hideStackOutput ?? false}
                  onChange={(event) => useInvestigationStore.getState().setStackOutputHidden(note.id, event.target.checked)} />
                Hide output
              </label>

              {/* Extensible Canvas Aggregators Section */}
              {registeredAggregators.length > 0 && (
                <div className="space-y-2 rounded-xl border border-zinc-200/80 bg-zinc-50/70 p-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-zinc-700">
                      <Target className="h-3 w-3 text-zinc-500" />
                      Canvas Aggregators
                    </span>
                    <span className="font-mono text-[9.5px] text-zinc-400">
                      UID-linked
                    </span>
                  </div>

                  {registeredAggregators.map((ext) => {
                    const attachment = noteAggregators.find(
                      (a) => a.kind === ext.id
                    );
                    const resolved = attachment
                      ? resolveAggregatorDestination(
                          attachment,
                          note.id,
                          activeCaseId,
                          cases,
                          sessions
                        )
                      : null;
                    const isBroken = resolved?.status === "broken";
                    const selectValue = !attachment
                      ? "current"
                      : attachment.targetCanvasUid
                      ? attachment.targetCanvasUid
                      : attachment.options?.legacyRootTarget
                      ? activeCaseId
                      : "current";
                    const nearbyOpts = destinationOptions.filter(
                      (o) => o.group === "nearby"
                    );
                    const vaultOpts = destinationOptions.filter(
                      (o) => o.group === "vault"
                    );
                    const isSubgoals = ext.id === SUBGOALS_AGGREGATOR_KIND;

                    return (
                      <div
                        key={ext.id}
                        className={cn(
                          "space-y-2 rounded-lg border bg-white p-2",
                          isBroken ? "border-red-300 bg-red-50/40" : "border-zinc-200/80"
                        )}
                      >
                        <label className="flex items-center justify-between gap-2">
                          <span className="flex items-center gap-2 font-medium text-zinc-800">
                            <input
                              type="checkbox"
                              checked={Boolean(attachment)}
                              onChange={(event) =>
                                configureNoteAggregator(
                                  note.id,
                                  ext.id,
                                  event.target.checked
                                    ? { options: { ...(ext.defaultOptions || {}) } }
                                    : undefined
                                )
                              }
                            />
                            {ext.label}
                          </span>
                          {attachment && (
                            <span className="font-mono text-[9.5px] text-zinc-400">
                              {ext.countItems(note, attachment)} items
                            </span>
                          )}
                        </label>

                        {attachment && (
                          <div className="space-y-1.5 pl-5">
                            <label className="flex flex-col gap-1 text-[11px] text-zinc-600">
                              <span>
                                {isSubgoals
                                  ? "Subgoal destination"
                                  : `${ext.shortLabel} destination`}
                              </span>
                              <select
                                aria-label={
                                  isSubgoals
                                    ? "Subgoal destination"
                                    : `${ext.shortLabel} destination`
                                }
                                className={cn(
                                  "min-w-0 rounded-md border bg-white px-2 py-1 text-xs text-zinc-900 focus:outline-none",
                                  isBroken
                                    ? "border-red-400 bg-red-50 text-red-900"
                                    : "border-zinc-200"
                                )}
                                value={selectValue}
                                onChange={(event) => {
                                  const val = event.target.value;
                                  configureNoteAggregator(note.id, ext.id, {
                                    targetCanvasUid:
                                      val === "current" ? undefined : val,
                                    options: {
                                      ...(attachment.options || {}),
                                      legacyRootTarget: undefined,
                                    },
                                  });
                                }}
                              >
                                <option value="current">Current canvas</option>
                                {nearbyOpts.length > 0 && (
                                  <optgroup label="Nearby canvases">
                                    {nearbyOpts.map((opt) => (
                                      <option
                                        key={opt.canvasUid}
                                        value={opt.canvasUid}
                                      >
                                        {opt.label}
                                      </option>
                                    ))}
                                  </optgroup>
                                )}
                                {vaultOpts.length > 0 && (
                                  <optgroup label="All vault canvases">
                                    {vaultOpts.map((opt) => (
                                      <option
                                        key={opt.canvasUid}
                                        value={opt.canvasUid}
                                      >
                                        {opt.label}
                                      </option>
                                    ))}
                                  </optgroup>
                                )}
                                {isBroken && resolved.status === "broken" && (
                                  <option value={resolved.missingCanvasUid}>
                                    ⚠ Missing: {resolved.lastKnownTitle}
                                  </option>
                                )}
                              </select>
                            </label>

                            {isBroken && resolved.status === "broken" && (
                              <p
                                data-testid="aggregator-broken-status"
                                className="flex items-center gap-1 text-[10.5px] font-medium text-red-700"
                              >
                                <AlertTriangle className="h-3 w-3 shrink-0" />
                                Destination &ldquo;{resolved.lastKnownTitle}&rdquo; was
                                deleted. Pick another canvas above.
                              </p>
                            )}

                            {isSubgoals && (
                              <label className="flex items-center gap-2 text-[11px] text-zinc-600">
                                <input
                                  type="checkbox"
                                  checked={attachment.options?.collapsible !== false}
                                  onChange={(event) =>
                                    configureNoteAggregator(note.id, ext.id, {
                                      targetCanvasUid: attachment.targetCanvasUid,
                                      targetLastKnownTitle:
                                        attachment.targetLastKnownTitle,
                                      options: {
                                        ...(attachment.options || {}),
                                        collapsible: event.target.checked,
                                      },
                                    })
                                  }
                                />
                                Collapsible subgoals
                              </label>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
              {/* Note Color Metadata */}
              <div className="flex items-center gap-3">
                <span className="inline-flex w-24 shrink-0 items-center gap-1.5 text-zinc-400">
                  <Palette className="h-3 w-3" />
                  Color
                </span>
                <div className="flex flex-1 flex-wrap items-center gap-1.5">
                  {NOTE_COLORS.map((c) => (
                    <button
                      key={c.color}
                      type="button"
                      aria-label={`Color ${c.label}`}
                      title={c.label}
                      onClick={() => handlePickNoteColor(c.color)}
                      className={cn(
                        "h-4.5 w-4.5 rounded-full border transition-transform hover:scale-110",
                        c.dot,
                        noteColor === c.color &&
                          "ring-2 ring-zinc-900 ring-offset-1"
                      )}
                      style={{ width: "18px", height: "18px" }}
                    />
                  ))}
                  <span className="ml-1 font-mono text-[10px] capitalize text-zinc-400">
                    {noteColor}
                  </span>
                </div>
              </div>

              {/* Linked Sources (Heptabase backlinks/sources feel) */}
              <div className="flex items-start justify-between gap-3">
                <span className="w-24 shrink-0 text-zinc-400">Sources</span>
                <div className="flex flex-1 flex-wrap items-center gap-1.5">
                  {citedSources.map((src) => (
                    <button
                      key={src.id}
                      type="button"
                      onClick={() =>
                        setSelectedItem({ type: "source", id: src.id })
                      }
                      className="max-w-[180px] truncate rounded bg-violet-100/80 px-2 py-0.5 text-[11px] font-medium text-violet-900 hover:bg-violet-200/70"
                    >
                      {src.title}
                    </button>
                  ))}

                  <Popover>
                    <PopoverTrigger asChild>
                      <button
                        type="button"
                        className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
                      >
                        <Link2 className="h-3 w-3" />
                        Link
                      </button>
                    </PopoverTrigger>
                    <PopoverContent align="end" className="w-64 p-2">
                      {sources.length === 0 ? (
                        <p className="p-2 text-[11px] text-muted-foreground">
                          Clip a web source first.
                        </p>
                      ) : (
                        <div className="max-h-48 space-y-1 overflow-y-auto">
                          {sources.map((src) => {
                            const active = note.citedSourceIds.includes(src.id);
                            return (
                              <button
                                key={src.id}
                                type="button"
                                onClick={() => toggleSourceCitation(src.id)}
                                className={cn(
                                  "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors",
                                  active
                                    ? "bg-zinc-100 font-medium text-zinc-900"
                                    : "text-zinc-600 hover:bg-zinc-50"
                                )}
                              >
                                <span className="w-3 text-[11px]">
                                  {active ? "✓" : ""}
                                </span>
                                <span className="truncate">{src.title}</span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </PopoverContent>
                  </Popover>
                </div>
              </div>

              {/* Linked Subgoal */}
              <div className="flex items-center gap-3">
                <span className="w-24 shrink-0 text-zinc-400">Subgoal</span>
                <div className="flex-1">
                  <Select
                    value={note.linkedSubgoalId || "none"}
                    onValueChange={(v) =>
                      updateFieldNote(note.id, {
                        linkedSubgoalId: v === "none" ? undefined : v,
                      })
                    }
                  >
                    <SelectTrigger className="h-7 border-transparent bg-zinc-50 text-[11px] hover:bg-zinc-100 [&>span]:truncate">
                      <SelectValue placeholder="None" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">None</SelectItem>
                      {subgoals.map((sg) => (
                        <SelectItem key={sg.id} value={sg.id}>
                          {sg.code} · {sg.title}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {linkedSubgoal && (
                <div className="flex items-center gap-3">
                  <span className="w-24 shrink-0 text-zinc-400">Status</span>
                  <span className="text-[11px] text-zinc-500">
                    {wordCount} words · autosaved
                  </span>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function ToolIcon({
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
        "rounded p-1.5 text-zinc-400 transition-colors hover:bg-zinc-100 hover:text-zinc-900",
        active && "bg-zinc-100 text-zinc-900"
      )}
    >
      {children}
    </button>
  );
}
