import { Node } from "@tiptap/core";
import { Plugin } from "@tiptap/pm/state";
import { ReactNodeViewRenderer } from "@tiptap/react";
import { cellText, readMarkdownTable, tableFromHtml, type NoteTableData } from "./model";
import { NoteTableView } from "./NoteTableView";

import { tableDomSpec } from "./tableHtml";

export const NoteTableExtension = Node.create<{ editorId: string }>({
  name: "noteTable",
  group: "block",
  atom: true,
  selectable: true,
  draggable: true,
  addOptions: () => ({ editorId: "" }),
  addAttributes: () => ({
    table: {
      default: null,
      rendered: false,
      parseHTML: (element) => tableFromHtml(element),
    },
  }),
  parseHTML: () => [{ tag: "table", getAttrs: (element) => tableFromHtml(element) ? null : false }],
  renderHTML: ({ node }) => tableDomSpec(node.attrs.table),
  renderText: ({ node }) => {
    const table = node.attrs.table as NoteTableData;
    return [
      table.columns.map(({ name }) => name).join("\t"),
      ...table.rows.map((row) => table.columns.map((column) => cellText(row.cells[column.id], column)).join("\t")),
    ].join("\n");
  },
  addNodeView: () => ReactNodeViewRenderer(NoteTableView),
  addProseMirrorPlugins() {
    return [new Plugin({
      props: {
        handlePaste(view, event) {
          if (view.state.selection.$from.parent.type.spec.code) return false;
          const table = readMarkdownTable((event.clipboardData?.getData("text/plain") ?? "").trim().split(/\r?\n/));
          if (!table) return false;
          event.preventDefault();
          view.dispatch(view.state.tr.replaceSelectionWith(view.state.schema.nodes.noteTable.create({ table })).scrollIntoView());
          return true;
        },
      },
    })];
  },
});
