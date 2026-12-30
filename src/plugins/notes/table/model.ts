import { uid } from "@/lib/utils";

export const COLUMN_TYPES = {
  text: "Text",
  number: "Number",
  select: "Select",
  multiSelect: "Multi-select",
  date: "Date",
  checkbox: "Checkbox",
  url: "URL",
  note: "Note link",
} as const;

export type ColumnType = keyof typeof COLUMN_TYPES;
export type TableCell = string | boolean | string[];
export interface TableColumn {
  id: string;
  name: string;
  type: ColumnType;
  choices?: string[];
  width?: number;
}
export interface TableRow {
  id: string;
  cells: Record<string, TableCell>;
}
export interface TableSort {
  columnId: string;
  direction: "asc" | "desc";
}
export const FILTER_OPERATORS = {
  contains: "Contains",
  equals: "Is",
  notEquals: "Is not",
  greater: "Greater than / after",
  less: "Less than / before",
  empty: "Is empty",
  notEmpty: "Is not empty",
} as const;
export interface TableFilter {
  columnId: string;
  operator: keyof typeof FILTER_OPERATORS;
  value: string;
}
export interface NoteTableData {
  columns: TableColumn[];
  rows: TableRow[];
  sorts: TableSort[];
  filters: TableFilter[];
}

export function newColumn(name: string): TableColumn {
  return { id: uid("column"), name, type: "text" };
}

export function newRow(cells: TableRow["cells"] = {}): TableRow {
  return { id: uid("row"), cells };
}

export function createNoteTable(headers = ["Name", "Column 2"], rows: string[][] = [["", ""]]): NoteTableData {
  const columns = headers.map(newColumn);
  return {
    columns,
    rows: rows.map((values) => newRow(Object.fromEntries(columns.map(({ id }, i) => [id, values[i] ?? ""])))),
    sorts: [],
    filters: [],
  };
}

export function cellText(value?: TableCell, column?: TableColumn): string {
  if (Array.isArray(value)) return column?.type === "note" ? value[1] ?? "" : value.join(", ");
  if (typeof value === "boolean") return value ? "Checked" : "Unchecked";
  return value ?? "";
}

export function convertCell(value: TableCell | undefined, column: TableColumn, type: ColumnType): TableCell {
  const text = cellText(value, column);
  if (text === "") return "";
  switch (type) {
    case "checkbox":
      return /^(checked|true|yes|1|\[x\])$/i.test(text);
    case "number":
      return text.trim() && Number.isFinite(Number(text)) ? text.trim() : "";
    case "date":
      return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : "";
    case "multiSelect":
      return Array.isArray(value) && column.type !== "note" ? value : [text];
    case "note":
      return column.type === "note" ? value ?? "" : "";
    default:
      return text;
  }
}

function compareCells(a: string, b: string, type: ColumnType) {
  if (type === "number") return Number(a) - Number(b);
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
}

function matchesFilter(row: TableRow, column: TableColumn, filter: TableFilter) {
  const cell = row.cells[column.id];
  const actual = column.type === "checkbox" ? (cell === true ? "Checked" : "Unchecked") : cellText(cell, column);
  const expected = filter.value.trim();
  if (filter.operator === "empty") return actual.trim() === "";
  if (filter.operator === "notEmpty") return actual.trim() !== "";
  if (!expected) return true;
  if (!actual) return filter.operator === "notEquals";
  if (filter.operator === "contains") return actual.toLocaleLowerCase().includes(expected.toLocaleLowerCase());
  const order = compareCells(actual, expected, column.type);
  const same = column.type === "multiSelect" && Array.isArray(cell)
    ? cell.some((entry) => compareCells(entry, expected, "text") === 0)
    : order === 0;
  switch (filter.operator) {
    case "equals": return same;
    case "notEquals": return !same;
    case "greater": return actual !== "" && order > 0;
    case "less": return actual !== "" && order < 0;
  }
}

export function visibleTableRows(table: NoteTableData): TableRow[] {
  const columns = new Map(table.columns.map((column) => [column.id, column]));
  const rows = table.rows.filter((row) => table.filters.every((filter) => {
    const column = columns.get(filter.columnId);
    return !column || matchesFilter(row, column, filter);
  }));
  if (!table.sorts.length) return rows;
  return rows.sort((a, b) => {
    for (const sort of table.sorts) {
      const column = columns.get(sort.columnId);
      if (!column) continue;
      const left = cellText(a.cells[column.id] ?? (column.type === "checkbox" ? false : ""), column);
      const right = cellText(b.cells[column.id] ?? (column.type === "checkbox" ? false : ""), column);
      if (left === right) continue;
      if (!left) return 1;
      if (!right) return -1;
      const comparison = compareCells(left, right, column.type);
      if (comparison) return sort.direction === "asc" ? comparison : -comparison;
    }
    return 0;
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isCell(value: unknown): value is TableCell {
  return typeof value === "string" || typeof value === "boolean"
    || (Array.isArray(value) && value.every((item) => typeof item === "string"));
}

export function readTableData(value: string | null): NoteTableData | null {
  if (!value) return null;
  try {
    const data: unknown = JSON.parse(value.startsWith("%") ? decodeURIComponent(value) : value);
    if (!isRecord(data) || !Array.isArray(data.columns) || !data.columns.length || !Array.isArray(data.rows)) return null;
    const columns = data.columns.filter((column): column is TableColumn =>
      isRecord(column) && typeof column.id === "string" && typeof column.name === "string"
      && typeof column.type === "string" && Object.prototype.hasOwnProperty.call(COLUMN_TYPES, column.type)
      && (column.choices === undefined || (Array.isArray(column.choices) && column.choices.every((choice) => typeof choice === "string")))
      && (column.width === undefined || (typeof column.width === "number" && column.width >= 110 && column.width <= 400)));
    if (!columns.length) return null;
    const ids = new Set(columns.map((column) => column.id));
    const rows = data.rows.filter((row): row is TableRow =>
      isRecord(row) && typeof row.id === "string" && isRecord(row.cells) && Object.values(row.cells).every(isCell));
    const sorts = Array.isArray(data.sorts) ? data.sorts.filter((sort): sort is TableSort =>
      isRecord(sort) && typeof sort.columnId === "string" && ids.has(sort.columnId)
      && (sort.direction === "asc" || sort.direction === "desc")) : [];
    const filters = Array.isArray(data.filters) ? data.filters.filter((filter): filter is TableFilter =>
      isRecord(filter) && typeof filter.columnId === "string" && ids.has(filter.columnId)
      && typeof filter.value === "string" && typeof filter.operator === "string"
      && Object.prototype.hasOwnProperty.call(FILTER_OPERATORS, filter.operator)) : [];
    return { columns, rows, sorts, filters };
  } catch {
    return null;
  }
}

export function tableFromHtml(element: HTMLElement) {
  const stored = readTableData(element.getAttribute("data-note-table"));
  if (stored) return stored;
  const [first, ...body] = Array.from(element.querySelectorAll("tr"));
  if (!first?.children.length) return null;
  const read = (row: Element) => Array.from(row.children, (cell) => cell.textContent?.trim() ?? "");
  return createNoteTable(read(first), body.map(read));
}

function splitMarkdownRow(line: string) {
  if (!line.includes("|")) return null;
  let row = line.trim().replace(/^\|/, "").replace(/(?<!\\)\|$/, "");
  const result: string[] = [];
  let cell = "";
  while (row.length) {
    if (row.startsWith("\\|")) {
      cell += "|";
      row = row.slice(2);
      continue;
    }
    if (row[0] === "|") {
      result.push(cell.trim());
      cell = "";
    } else cell += row[0];
    row = row.slice(1);
  }
  return [...result, cell.trim()];
}

export function readMarkdownTable(lines: string[]) {
  if (lines.length < 2) return null;
  const headers = splitMarkdownRow(lines[0]);
  const divider = splitMarkdownRow(lines[1]);
  if (!headers || !divider || headers.length !== divider.length || !divider.every((cell) => /^:?-{3,}:?$/.test(cell))) return null;
  const rows: string[][] = [];
  for (const line of lines.slice(2)) {
    const row = splitMarkdownRow(line);
    if (!row) return null;
    rows.push(row);
  }
  return createNoteTable(headers, rows);
}

export function safeTableUrl(value: string): string | undefined {
  try {
    const url = new URL(value);
    return ["https:", "http:", "mailto:"].includes(url.protocol) ? url.href : undefined;
  } catch {
    return undefined;
  }
}
