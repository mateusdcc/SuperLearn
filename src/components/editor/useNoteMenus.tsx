import { copyNoteBlock, copyNoteHighlight } from "@/plugins/passages/notePassages";
import { useEffect, useRef, useState } from "react";
import type { Editor } from "@tiptap/react";
import {
  Braces, CheckSquare, Heading1, Heading2, Heading3, List, ListOrdered, Minus,
  Quote, Radical, Sigma, Table2, Type,
} from "lucide-react";
import { cn } from "@/lib/utils";
import {
  detectMentionTriggerInEditor, filterVaultMentionCandidates, type MentionTriggerMatch, type VaultMentionCandidate,
} from "@/lib/vaultMentions";
import {
  NOTE_INSERT_ACTIONS, registerNoteCommandTarget, runNoteTableCommand, type NoteInsertActionId,
} from "@/plugins/notes/noteCommands";
import { createNoteTable } from "@/plugins/notes/table/model";
import { CaretMenu } from "./CaretMenu";
import { VaultMentionMenu } from "./VaultMentionMenu";

type Trigger = MentionTriggerMatch & { kind: "mention" | "slash"; forced?: boolean };
type InsertAction = typeof NOTE_INSERT_ACTIONS[number];

const ACTION_ICONS = {
  noteParagraph: Type, noteHeadingOne: Heading1, noteHeadingTwo: Heading2, noteHeadingThree: Heading3,
  noteBulletList: List, noteOrderedList: ListOrdered, noteChecklist: CheckSquare, noteQuote: Quote,
  noteCodeBlock: Braces, noteDivider: Minus, noteInlineMath: Radical, noteDisplayMath: Sigma, noteInsertTable: Table2,
};

function findTrigger(editor: Editor): Trigger | null {
  const { $from, empty } = editor.state.selection;
  if (!empty || !$from.parent.isTextblock || $from.parent.type.spec.code
    || ($from.marks().some((mark) => mark.type.spec.code))) return null;
  const mention = detectMentionTriggerInEditor(editor);
  if (mention) return { ...mention, kind: "mention" };
  const text = $from.parent.textBetween(0, $from.parentOffset, "\n", "\0");
  const slash = text.match(/(?:^|\n)[ \t]*\/([\p{L}\d $-]{0,40})$/u);
  return slash ? { kind: "slash", from: $from.pos - slash[1].length - 1, to: $from.pos, query: slash[1] } : null;
}

function insertBlock(editor: Editor, action: NoteInsertActionId, trigger?: Trigger | null) {
  const chain = editor.chain().focus();
  if (trigger?.kind === "slash" && !trigger.forced) chain.deleteRange(trigger);
  switch (action) {
    case "noteParagraph": return chain.setParagraph().run();
    case "noteHeadingOne": return chain.setHeading({ level: 1 }).run();
    case "noteHeadingTwo": return chain.setHeading({ level: 2 }).run();
    case "noteHeadingThree": return chain.setHeading({ level: 3 }).run();
    case "noteBulletList": return chain.toggleBulletList().run();
    case "noteOrderedList": return chain.toggleOrderedList().run();
    case "noteChecklist": return chain.toggleTaskList().run();
    case "noteQuote": return chain.toggleBlockquote().run();
    case "noteCodeBlock": return chain.setCodeBlock().run();
    case "noteDivider": return chain.setHorizontalRule().run();
    case "noteInlineMath":
      return chain.command(({ tr, commands }) => {
        const from = tr.selection.from;
        tr.insertText("$$", from, tr.selection.to);
        return commands.setTextSelection(from + 1);
      }).run();
    case "noteDisplayMath":
      return chain.command(({ tr, commands }) => {
        const { $from } = tr.selection;
        if (!$from.parent.isTextblock) return false;
        const paragraph = tr.doc.type.schema.nodes.paragraph;
        const delimiter = paragraph.create(null, tr.doc.type.schema.text("$$"));
        const replaceEmpty = $from.parent.type === paragraph && !$from.parent.content.size;
        const start = replaceEmpty ? $from.before() : $from.after();
        tr.replaceWith(start, $from.after(), [delimiter, paragraph.create(), delimiter, paragraph.create()]);
        return commands.setTextSelection(start + delimiter.nodeSize + 1);
      }).run();
    case "noteInsertTable":
      return chain.insertContent({ type: "noteTable", attrs: { table: createNoteTable() } }).run();
  }
}

export function useNoteMenus(candidates: VaultMentionCandidate[]) {
  const [trigger, setTriggerState] = useState<Trigger | null>(null);
  const [index, setIndexState] = useState(0);
  const triggerRef = useRef<Trigger | null>(null);
  const indexRef = useRef(0);
  const dismissed = useRef<Trigger | null>(null);
  const changeIndex = (next: number) => {
    indexRef.current = next;
    setIndexState(next);
  };
  const changeTrigger = (next: Trigger | null) => {
    if (JSON.stringify(next) === JSON.stringify(triggerRef.current)) return;
    triggerRef.current = next;
    setTriggerState(next);
    changeIndex(0);
  };
  const detect = (editor: Editor) => {
    if (triggerRef.current?.forced && editor.state.selection.head === triggerRef.current.to) return;
    const next = findTrigger(editor);
    if (next && JSON.stringify(next) === JSON.stringify(dismissed.current)) return;
    dismissed.current = null;
    changeTrigger(next);
  };
  const close = () => changeTrigger(null);

  const mentions = trigger?.kind === "mention"
    ? filterVaultMentionCandidates(candidates, trigger.query, 12) : [];
  const blocks = trigger?.kind === "slash" ? NOTE_INSERT_ACTIONS.filter(({ label, keywords }) =>
    `${label} ${keywords}`.toLowerCase().includes(trigger.query.trim().toLowerCase())) : [];
  const results = useRef({ mentions, blocks });
  results.current = { mentions, blocks };

  const insertMention = (editor: Editor, candidate: Pick<VaultMentionCandidate, "id" | "title" | "kind" | "caseId">) => {
    const match = triggerRef.current;
    const chain = editor.chain().focus();
    if (match?.kind === "mention") chain.deleteRange(match);
    chain.insertContent([
      {
        type: "vaultMention",
        attrs: { id: candidate.id, label: candidate.title, kind: candidate.kind, caseId: candidate.caseId },
      },
      { type: "text", text: " " },
    ]).run();
    close();
  };

  const insert = (editor: Editor, action: NoteInsertActionId) => {
    const result = insertBlock(editor, action, triggerRef.current);
    close();
    return result;
  };

  const handleKey = (editor: Editor | null, event: KeyboardEvent) => {
    const current = triggerRef.current;
    if (!editor || !current || event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return false;
    if (event.key === "Escape") {
      event.preventDefault();
      dismissed.current = current;
      close();
      return true;
    }
    const list = current.kind === "mention" ? results.current.mentions : results.current.blocks;
    if (!list.length) return false;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      changeIndex((indexRef.current + (event.key === "ArrowDown" ? 1 : -1) + list.length) % list.length);
      return true;
    }
    if (event.key === "Enter" || event.key === "Tab") {
      event.preventDefault();
      const option = list[indexRef.current] ?? list[0];
      if ("caseId" in option) insertMention(editor, option);
      else insert(editor, option.id);
      return true;
    }
    return false;
  };

  const register = (id: string, editor: Editor) => registerNoteCommandTarget(id, (action) => {
    if (runNoteTableCommand(id, action)) return true;
    if (action === "noteCopyBlockLink") return copyNoteBlock(editor, id);
    if (action === "noteCopyBlockEmbed") return copyNoteBlock(editor, id, true);
    if (action === "noteCopyHighlightLink") return copyNoteHighlight(editor, id);
    if (action === "noteSlashMenu") {
      editor.commands.focus();
      const { from, to } = editor.state.selection;
      changeTrigger({ kind: "slash", from, to, query: "", forced: true });
      return true;
    }
    if (action === "noteMention") {
      dismissed.current = null;
      return editor.chain().focus().insertContent("@").run();
    }
    if (NOTE_INSERT_ACTIONS.some(({ id }) => id === action)) return insert(editor, action as NoteInsertActionId);
    return false;
  });

  return { trigger, index, mentions, blocks, close, register, detect, handleKey, changeIndex, insertMention, insert };
}

export function NoteMenus({ editor, menus, mentionTestId }: {
  editor: Editor | null;
  menus: ReturnType<typeof useNoteMenus>;
  mentionTestId: string;
}) {
  const { trigger, index, blocks, mentions } = menus;
  useEffect(() => {
    const selected = document.querySelector('[data-note-caret-menu] [aria-selected="true"]');
    selected?.scrollIntoView({ block: "nearest" });
  }, [index, trigger?.query]);
  if (!editor || !trigger) return null;
  return (
    <CaretMenu editor={editor}>
      {trigger.kind === "mention" ? (
        <VaultMentionMenu query={trigger.query} candidates={mentions} activeIdx={index}
          testId={mentionTestId} onHoverIdx={menus.changeIndex}
          onSelect={(candidate) => menus.insertMention(editor, candidate)} />
      ) : (
        <div role="listbox" aria-label="Insert in note" data-testid="note-slash-menu" className="rounded-xl border border-border bg-popover p-1.5">
          <div className="flex items-center justify-between gap-2 px-2 py-1 text-[10px] text-muted-foreground">
            <span>Insert in note</span><span className="font-mono">↑↓ · ↵ insert · Esc</span>
          </div>
          <div className="max-h-60 space-y-0.5 overflow-y-auto">
            {blocks.map((action: InsertAction, itemIndex) => {
              const Icon = ACTION_ICONS[action.id];
              return (
                <button type="button" role="option" aria-selected={itemIndex === index} key={action.id}
                  className={cn("flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs hover:bg-accent",
                    itemIndex === index && "bg-accent")}
                  onPointerMove={(event) => {
                    if (event.movementX || event.movementY) menus.changeIndex(itemIndex);
                  }}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => menus.insert(editor, action.id)}>
                  <Icon className="h-3.5 w-3.5 text-muted-foreground" />{action.label}
                </button>
              );
            })}
            {blocks.length === 0 && <p className="px-2 py-2 text-xs text-muted-foreground">No matching blocks</p>}
          </div>
        </div>
      )}
    </CaretMenu>
  );
}
