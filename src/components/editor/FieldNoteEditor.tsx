import { useCallback, useEffect, useRef, useState } from "react";
import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Placeholder from "@tiptap/extension-placeholder";
import Highlight from "@tiptap/extension-highlight";
import TaskList from "@tiptap/extension-task-list";
import TaskItem from "@tiptap/extension-task-item";
import {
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
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { CardColor, FieldNote } from "@/types/investigation";
import { useInvestigationStore } from "@/store/useInvestigationStore";
import { VaultImageExtension } from "@/lib/tiptapVaultImage";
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
import { cn } from "@/lib/utils";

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

  const [showInfo, setShowInfo] = useState(
    () => appSettings.showNoteInfoByDefault
  );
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

  const editor = useEditor(
    {
      extensions: [
        StarterKit,
        Highlight,
        TaskList,
        TaskItem.configure({ nested: true }),
        VaultImageExtension,
        Placeholder.configure({
          placeholder:
            "Write your synthesis, proofs, and counterexamples in your own words...",
        }),
      ],
      content: note.html,
      editorProps: {
        handlePaste: (_view, event) => {
          const files = extractImageFilesFromDataTransfer(event.clipboardData);
          if (files.length === 0) return false;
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
      },
      onBlur: () => {
        flushPendingChanges();
        const text = editor?.getText() || "";
        setWordCount(text.split(/\s+/).filter(Boolean).length);
      },
    },
    []
  );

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
              onClick={() => editor.chain().focus().toggleHighlight().run()}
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
          </div>
        )}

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
            <ContextMenuItem
              onSelect={() => editor?.chain().focus().toggleHighlight().run()}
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
          <div className="mt-8 border-t border-zinc-100 pt-5">
            <div className="mb-3 flex items-center gap-1.5 text-xs font-medium text-zinc-500">
              <Info className="h-3.5 w-3.5" />
              <span>Info</span>
            </div>

            <div className="space-y-3 text-xs">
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
