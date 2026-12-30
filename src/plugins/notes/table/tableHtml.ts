import { parsePassageLink, passageReferenceHtml } from "@/plugins/passages/passageModel";
import { DOMSerializer, type DOMOutputSpec } from "@tiptap/pm/model";
import { escapeHtml } from "@/lib/utils";
import { cellText, safeTableUrl, readMarkdownTable, tableFromHtml, type NoteTableData } from "./model";

export function tableDomSpec(table: NoteTableData): DOMOutputSpec {
  return ["table", { "data-note-table": encodeURIComponent(JSON.stringify(table)), class: "note-table-preview" },
    ["thead", ["tr", ...table.columns.map(({ name }): DOMOutputSpec => ["th", { scope: "col" }, name])]],
    ["tbody", ...table.rows.map((row): DOMOutputSpec => ["tr", ...table.columns.map((column): DOMOutputSpec => {
      const value = row.cells[column.id];
      const text = cellText(value ?? (column.type === "checkbox" ? false : ""), column);
      const url = column.type === "url" ? safeTableUrl(text) : undefined;
      if (url) return ["td", ["a", { href: url, target: "_blank", rel: "noreferrer" }, text]];
      if (column.type === "note" && Array.isArray(value) && value[0]) {
        return ["td", ["span", {
          "data-vault-mention": value[0],
          "data-mention-kind": "note",
          "data-mention-label": text,
          "data-mention-case-id": value[2] ?? "",
        }, text]];
      }
      return ["td", text];
    })])],
  ];
}

export function importNoteMarkdown(markdown: string) {
  const chunks = markdown.split(/(<table data-note-table="[\s\S]*?<\/table>)/g);
  return chunks.map((chunk) => {
    if (chunk.startsWith("<table data-note-table=")) {
      const parsed = new DOMParser().parseFromString(chunk, "text/html");
      const element = parsed.querySelector<HTMLElement>("table");
      const table = element ? tableFromHtml(element) : null;
      if (table) return (DOMSerializer.renderSpec(document, tableDomSpec(table)).dom as HTMLElement).outerHTML;
    }
    return chunk.trim().split(/\n{2,}/).filter(Boolean).map((block) => {
      const table = readMarkdownTable(block.split("\n"));
      if (table) return (DOMSerializer.renderSpec(document, tableDomSpec(table)).dom as HTMLElement).outerHTML;
      const anchor = block.match(/^<!--sl:block:([a-zA-Z0-9_-]+)-->/);
      const content = anchor ? block.slice(anchor[0].length).trimStart() : block;
      const pattern = /<!--sl:highlight:([a-zA-Z0-9_-]+)-->==([\s\S]*?)==|(!?)\[((?:\\.|[^\]])*)\]\((superlearn:\/\/passage\?[^)]+)\)/g;
      let html = "";
      let end = 0;
      for (const match of content.matchAll(pattern)) {
        const index = match.index!;
        html += escapeHtml(content.slice(end, index));
        if (match[1]) {
          html += `<mark data-passage-highlight="${escapeHtml(match[1])}">${escapeHtml(match[2])}</mark>`;
        } else {
          const ref = parsePassageLink(match[5]);
          html += ref ? passageReferenceHtml(ref, match[3] === "!") : escapeHtml(match[0]);
        }
        end = index + match[0].length;
      }
      html += escapeHtml(content.slice(end));
      return `<p${anchor ? ` data-passage-block="${escapeHtml(anchor[1])}"` : ""}>${html.replace(/\n/g, "<br/>")}</p>`;
    }).join("");
  }).join("") || "<p></p>";
}
