export const NOTE_INSERT_ACTIONS = [
  { id: "noteParagraph", label: "Text", keywords: "paragraph plain" },
  { id: "noteHeadingOne", label: "Heading 1", keywords: "header h1 title" },
  { id: "noteHeadingTwo", label: "Heading 2", keywords: "header h2 subtitle" },
  { id: "noteHeadingThree", label: "Heading 3", keywords: "header h3 subsection" },
  { id: "noteBulletList", label: "Bulleted list", keywords: "unordered markdown" },
  { id: "noteOrderedList", label: "Numbered list", keywords: "ordered markdown" },
  { id: "noteChecklist", label: "Checklist", keywords: "task checkbox todo" },
  { id: "noteQuote", label: "Quote", keywords: "blockquote citation" },
  { id: "noteCodeBlock", label: "Code block", keywords: "fenced markdown" },
  { id: "noteDivider", label: "Divider", keywords: "horizontal rule separator" },
  { id: "noteInlineMath", label: "Inline equation", keywords: "math formula latex typst $" },
  { id: "noteDisplayMath", label: "Display equation", keywords: "math formula latex typst block $$" },
  { id: "noteInsertTable", label: "Table", keywords: "database spreadsheet grid columns rows" },
] as const;

export const NOTE_TABLE_ACTIONS = [
  { id: "noteTableAddRow", label: "Add table row" },
  { id: "noteTableAddColumn", label: "Add table column" },
  { id: "noteTableSort", label: "Sort note table" },
  { id: "noteTableFilter", label: "Filter note table" },
  { id: "noteTableEditColumn", label: "Edit table column" },
  { id: "noteTableEditRow", label: "Manage table row" },
  { id: "noteTableMoveRowUp", label: "Move table row up" },
  { id: "noteTableMoveRowDown", label: "Move table row down" },
  { id: "noteTableDuplicateRow", label: "Duplicate table row" },
  { id: "noteTableDeleteRow", label: "Delete table row" },
  { id: "noteTableMoveColumnLeft", label: "Move table column left" },
  { id: "noteTableMoveColumnRight", label: "Move table column right" },
  { id: "noteTableDeleteColumn", label: "Delete table column" },
  { id: "noteTableDelete", label: "Delete note table" },
] as const;

export type NoteInsertActionId = typeof NOTE_INSERT_ACTIONS[number]["id"];
export type NoteTableActionId = typeof NOTE_TABLE_ACTIONS[number]["id"];
export type NoteCommandId = NoteInsertActionId | NoteTableActionId | "noteSlashMenu" | "noteMention" | "noteCopyBlockLink" | "noteCopyBlockEmbed" | "noteCopyHighlightLink";

type NoteCommandTarget = (id: NoteCommandId) => boolean;
const targets = new Map<string, NoteCommandTarget>();

export function registerNoteCommandTarget(noteId: string, target: NoteCommandTarget) {
  targets.set(noteId, target);
  return () => {
    if (targets.get(noteId) === target) targets.delete(noteId);
  };
}

export function runNoteCommand(noteId: string | undefined, id: NoteCommandId) {
  return noteId ? targets.get(noteId)?.(id) ?? false : false;
}

let activeTable: { editorId: string; run: (id: NoteTableActionId) => boolean } | undefined;

export function activateNoteTable(target: NonNullable<typeof activeTable>) {
  activeTable = target;
}

export function deactivateNoteTable(target: NonNullable<typeof activeTable>) {
  if (activeTable === target) activeTable = undefined;
}

export function runNoteTableCommand(editorId: string, id: NoteCommandId) {
  const action = NOTE_TABLE_ACTIONS.find((item) => item.id === id);
  return action && activeTable?.editorId === editorId ? activeTable.run(action.id) : false;
}
