import { useEffect, useMemo, useRef, useState, type ClipboardEvent } from "react";
import { NodeViewWrapper, type NodeViewProps } from "@tiptap/react";
import {
  ArrowDown, ArrowDownUp, ArrowLeft, ArrowRight, ArrowUp, CalendarDays, CheckSquare,
  ChevronDown, Copy, Ellipsis, Filter, Hash, Link2, List, Plus, StickyNote, Tag, Trash2, Type,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, TextInput } from "@/components/ui/primitives";
import { useInvestigationStore } from "@/store/useInvestigationStore";
import { collectVaultMentionCandidates } from "@/lib/vaultMentions";
import { cn } from "@/lib/utils";
import { activateNoteTable, deactivateNoteTable, type NoteTableActionId } from "../noteCommands";
import {
  COLUMN_TYPES, convertCell, newColumn, newRow, visibleTableRows,
  type ColumnType, type NoteTableData, type TableCell, type TableColumn, type TableRow,
} from "./model";
import { TableCellEditor } from "./TableCellEditor";
import { TableRules } from "./TableRules";

const ICONS = {
  text: Type, number: Hash, select: Tag, multiSelect: List,
  checkbox: CheckSquare, date: CalendarDays, url: Link2, note: StickyNote,
};

const miniButton = "h-7 gap-1.5 px-2 text-xs font-medium";
type TablePanel = "sort" | "filter" | `column:${string}` | `row:${string}` | "table";

function moveItem<T>(list: T[], index: number, step: number) {
  const result = [...list];
  const target = index + step;
  if (index >= 0 && target >= 0 && target < result.length) {
    [result[index], result[target]] = [result[target], result[index]];
  }
  return result;
}

export function NoteTableView(props: NodeViewProps) {
  const table = props.node.attrs.table as NoteTableData;
  const editorId = props.extension.options.editorId as string;
  const wrapper = useRef<HTMLDivElement>(null);
  const [panel, setPanel] = useState<TablePanel | null>(null);
  const [target, setTarget] = useState<{ rowId?: string; columnId?: string }>({});
  const cases = useInvestigationStore((s) => s.cases);
  const sessions = useInvestigationStore((s) => s.sessions);
  const caseId = useInvestigationStore((s) => s.activeCaseId);
  const archiveId = useInvestigationStore((s) => s.activeArchiveId);
  const hasNoteLinks = table.columns.some(({ type }) => type === "note");
  const notes = useMemo(() => hasNoteLinks
    ? collectVaultMentionCandidates(cases, sessions, caseId, archiveId, editorId).filter(({ kind }) => kind === "note")
    : [], [hasNoteLinks, cases, sessions, caseId, archiveId, editorId]);
  const rows = useMemo(() => visibleTableRows(table), [table]);

  const patch = (changes: Partial<NoteTableData> | ((current: NoteTableData) => Partial<NoteTableData>)) => {
    const pos = props.getPos();
    if (typeof pos !== "number") return;
    const current = props.editor.state.doc.nodeAt(pos)?.attrs.table as NoteTableData | undefined;
    if (current) props.updateAttributes({ table: { ...current, ...(typeof changes === "function" ? changes(current) : changes) } });
  };
  const open = (next: TablePanel) => setPanel(next);
  const toggle = (next: TablePanel, value: boolean) => setPanel((current) => value ? next : current === next ? null : current);
  const addRow = () => {
    const row = newRow();
    patch({ rows: [...table.rows, row] });
    requestAnimationFrame(() => wrapper.current?.querySelector<HTMLElement>(`[data-row-id="${row.id}"] td input, [data-row-id="${row.id}"] td button`)?.focus());
  };
  const addColumn = () => {
    const column = newColumn(`Column ${table.columns.length + 1}`);
    patch({ columns: [...table.columns, column] });
    open(`column:${column.id}`);
    requestAnimationFrame(() => wrapper.current?.querySelector(`[data-column-id="${column.id}"]`)?.scrollIntoView({ block: "nearest", inline: "nearest" }));
  };

  const onTableAction = (id: NoteTableActionId) => {
    const row = rows.find(({ id }) => id === target.rowId) ?? rows[0];
    const column = table.columns.find(({ id }) => id === target.columnId) ?? table.columns[0];
    switch (id) {
      case "noteTableAddRow": addRow(); return true;
      case "noteTableAddColumn": addColumn(); return true;
      case "noteTableSort": open("sort"); return true;
      case "noteTableFilter": open("filter"); return true;
      case "noteTableEditColumn": open(`column:${column.id}`); return true;
      case "noteTableEditRow":
        if (!row) return false;
        open(`row:${row.id}`);
        return true;
      case "noteTableMoveRowUp": return row ? moveRow(row, -1) : false;
      case "noteTableMoveRowDown": return row ? moveRow(row, 1) : false;
      case "noteTableDuplicateRow":
        if (!row) return false;
        duplicateRow(row);
        return true;
      case "noteTableDeleteRow":
        if (!row) return false;
        deleteRow(row);
        return true;
      case "noteTableMoveColumnLeft": return moveColumn(column, -1);
      case "noteTableMoveColumnRight": return moveColumn(column, 1);
      case "noteTableDeleteColumn":
        if (table.columns.length < 2) return false;
        deleteColumn(column.id);
        return true;
      case "noteTableDelete": props.deleteNode(); return true;
    }
  };
  const actionRef = useRef(onTableAction);
  actionRef.current = onTableAction;
  const tableContext = useMemo(() => ({ editorId, run: (id: NoteTableActionId) => actionRef.current(id) }), [editorId]);
  useEffect(() => () => deactivateNoteTable(tableContext), [tableContext]);

  const activate = (element: EventTarget) => {
    activateNoteTable(tableContext);
    if (!(element instanceof Element)) return;
    const rowId = element.closest<HTMLElement>("[data-row-id]")?.dataset.rowId;
    const columnId = element.closest<HTMLElement>("[data-column-id]")?.dataset.columnId;
    if (rowId || columnId) setTarget({ rowId, columnId });
  };

  const moveRow = (row: TableRow, step: number) => {
    const index = table.rows.indexOf(row);
    if (table.sorts.length || index + step < 0 || index + step >= table.rows.length) return false;
    patch({ rows: moveItem(table.rows, index, step) });
    return true;
  };

  const duplicateRow = (row: TableRow) => {
    const index = table.rows.indexOf(row);
    patch({ rows: [...table.rows.slice(0, index + 1), newRow({ ...row.cells }), ...table.rows.slice(index + 1)] });
    setPanel(null);
  };

  const deleteRow = (row: TableRow) => {
    patch({ rows: table.rows.filter(({ id }) => id !== row.id) });
    setTarget({});
    setPanel(null);
  };

  const moveColumn = (column: TableColumn, step: number) => {
    const index = table.columns.indexOf(column);
    if (index + step < 0 || index + step >= table.columns.length) return false;
    patch({ columns: moveItem(table.columns, index, step) });
    return true;
  };

  const updateColumn = (column: TableColumn, next: Partial<TableColumn>) =>
    patch((current) => ({ columns: current.columns.map((item) => item.id === column.id ? { ...item, ...next } : item) }));

  const changeType = (column: TableColumn, type: ColumnType) => patch((current) => {
    const rows = current.rows.map((row) => ({
      ...row, cells: { ...row.cells, [column.id]: convertCell(row.cells[column.id], column, type) },
    }));
    const choices = type === "select" || type === "multiSelect"
      ? Array.from(new Set(rows.flatMap(({ cells }) => {
        const cell = cells[column.id];
        return Array.isArray(cell) ? cell : typeof cell === "string" && cell ? [cell] : [];
      }))) : undefined;
    return {
      rows,
      columns: current.columns.map((item) => item.id === column.id ? { ...item, type, choices } : item),
      filters: current.filters.filter((filter) => filter.columnId !== column.id),
    };
  });

  const deleteColumn = (columnId: string) => {
    patch({
      columns: table.columns.filter(({ id }) => id !== columnId),
      rows: table.rows.map((row) => ({ ...row, cells: Object.fromEntries(Object.entries(row.cells).filter(([id]) => id !== columnId)) })),
      sorts: table.sorts.filter((rule) => rule.columnId !== columnId),
      filters: table.filters.filter((rule) => rule.columnId !== columnId),
    });
    setTarget({});
    setPanel(null);
  };

  const updateCell = (row: TableRow, column: TableColumn, value: TableCell, newChoice?: string) => {
    patch((current) => ({
      rows: current.rows.map((item) => item.id === row.id ? { ...item, cells: { ...item.cells, [column.id]: value } } : item),
      ...(newChoice ? { columns: current.columns.map((item) => item.id === column.id
        ? { ...item, choices: Array.from(new Set([...(item.choices ?? []), newChoice])) } : item) } : {}),
    }));
  };

  const removeChoice = (column: TableColumn, choice: string) => {
    patch({
      columns: table.columns.map((item) => item.id === column.id ? { ...item, choices: item.choices?.filter((value) => value !== choice) } : item),
      rows: table.rows.map((row) => {
        const value = row.cells[column.id];
        return { ...row, cells: { ...row.cells, [column.id]: Array.isArray(value)
          ? value.filter((item) => item !== choice) : value === choice ? "" : value ?? "" } };
      }),
    });
  };

  const pasteGrid = (event: ClipboardEvent) => {
    const text = event.clipboardData.getData("text/plain");
    const cell = event.target instanceof Element && event.target.closest<HTMLElement>("td[data-column-id]");
    if (!cell || !text.includes("\t")) return;
    const rowId = cell.closest<HTMLElement>("[data-row-id]")?.dataset.rowId;
    const startRow = table.rows.findIndex(({ id }) => id === rowId);
    const startColumn = table.columns.findIndex(({ id }) => id === cell.dataset.columnId);
    if (startRow < 0 || startColumn < 0) return;
    event.preventDefault();
    const grid = text.replace(/\r\n?/g, "\n").replace(/\n$/, "").split("\n").map((line) => line.split("\t"));
    const columns = [...table.columns];
    const columnCount = startColumn + Math.max(...grid.map((line) => line.length));
    while (columns.length < columnCount) columns.push(newColumn(`Column ${columns.length + 1}`));
    const rows = [...table.rows];
    grid.forEach((line, y) => {
      const row = rows[startRow + y] ?? newRow();
      const cells = { ...row.cells };
      line.forEach((value, x) => {
        const column = columns[startColumn + x];
        cells[column.id] = convertCell(value, { ...column, type: "text" }, column.type);
        if ((column.type === "select" || column.type === "multiSelect") && value.trim() && !column.choices?.includes(value)) {
          columns[startColumn + x] = { ...column, choices: [...(column.choices ?? []), value] };
        }
      });
      rows[startRow + y] = { ...row, cells };
    });
    patch({ columns, rows });
  };

  return (
    <NodeViewWrapper ref={wrapper} contentEditable={false} data-testid="note-table" className="note-table-shell"
      onFocusCapture={(event: React.FocusEvent) => activate(event.target)}
      onPointerDownCapture={(event: React.PointerEvent) => activate(event.target)}
      onPaste={pasteGrid}>
      <div className="flex flex-wrap items-center gap-1 border-b border-border bg-muted/40 p-1">
        {(["sort", "filter"] as const).map((mode) => {
          const Icon = mode === "sort" ? ArrowDownUp : Filter;
          const count = mode === "sort" ? table.sorts.length : table.filters.length;
          return (
            <Popover key={mode} open={panel === mode} onOpenChange={(value) => toggle(mode, value)}>
              <PopoverTrigger asChild>
                <Button variant="ghost" size="sm" className={cn(miniButton, count && "text-indigo-700")}>
                  <Icon className="h-3.5 w-3.5" />{mode === "sort" ? "Sort" : "Filter"}{count > 0 && <span aria-label={`${count} active`}>{count}</span>}
                </Button>
              </PopoverTrigger>
              <PopoverContent align="start" className="w-[min(20rem,calc(100vw-1rem))] p-2">
                <TableRules table={table} mode={mode} onChange={patch} />
              </PopoverContent>
            </Popover>
          );
        })}
        <div className="ml-auto flex items-center gap-1">
          <Button variant="ghost" size="sm" className={miniButton} onClick={addColumn}><Plus className="h-3.5 w-3.5" /> Column</Button>
          <Popover open={panel === "table"} onOpenChange={(value) => toggle("table", value)}>
            <PopoverTrigger asChild>
              <Button variant="ghost" size="icon" className="h-7 w-7" aria-label="Table options"><Ellipsis className="h-4 w-4" /></Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-44 p-1">
              <Button variant="ghost" size="sm" className={`${miniButton} w-full justify-start text-red-700`}
                onClick={props.deleteNode}><Trash2 className="h-3.5 w-3.5" /> Delete table</Button>
            </PopoverContent>
          </Popover>
        </div>
      </div>
      <div className="overflow-x-auto">
        <table aria-label="Note table" className="note-table-grid">
          <thead>
            <tr><th aria-label="Row controls" className="w-8" />
              {table.columns.map((column, index) => {
                const Icon = ICONS[column.type];
                const key = `column:${column.id}` as const;
                const width = column.width ?? (column.type === "checkbox" ? 116 : 152);
                return (
                  <th key={column.id} scope="col" data-column-id={column.id} style={{ minWidth: width, width, maxWidth: width }}>
                    <Popover open={panel === key} onOpenChange={(value) => toggle(key, value)}>
                      <PopoverTrigger asChild>
                        <button type="button" aria-label={`Edit ${column.name} column`} className="note-table-cell-button font-semibold">
                          <Icon className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                          <span className="min-w-0 flex-1 truncate text-left">{column.name}</span>
                          <ChevronDown className="h-3 w-3 shrink-0 text-muted-foreground" />
                        </button>
                      </PopoverTrigger>
                      <PopoverContent align="start" className="w-56 space-y-2 p-2">
                        <label className="block space-y-1 text-xs">Column name
                          <TextInput aria-label="Column name" value={column.name} className="h-8 text-xs"
                            onChange={(event) => updateColumn(column, { name: event.target.value })}
                            onBlur={(event) => {
                              const name = event.target.value.trim() || `Column ${index + 1}`;
                              if (name !== column.name) updateColumn(column, { name });
                            }}
                            onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }} />
                        </label>
                        <label className="block space-y-1 text-xs">Column type
                          <Select value={column.type} onValueChange={(value) => changeType(column, value as ColumnType)}>
                            <SelectTrigger aria-label="Column type" className="h-8 text-xs"><SelectValue /></SelectTrigger>
                            <SelectContent>
                              {Object.entries(COLUMN_TYPES).map(([type, label]) => <SelectItem key={type} value={type}>{label}</SelectItem>)}
                            </SelectContent>
                          </Select>
                        </label>
                        <label className="block space-y-1 text-xs">Column width
                          <TextInput aria-label="Column width" type="number" min={110} max={400} defaultValue={width}
                            className="h-8 text-xs" onBlur={(event) => {
                              const next = event.target.valueAsNumber;
                              const clamped = Number.isFinite(next) ? Math.min(400, Math.max(110, next)) : width;
                              event.target.value = String(clamped);
                              if (clamped !== width) updateColumn(column, { width: clamped });
                            }} />
                        </label>
                        {(column.choices ?? []).length > 0 && (
                          <div className="max-h-28 space-y-1 overflow-auto text-xs">
                            <p>Options</p>
                            {column.choices!.map((choice) => <div key={choice} className="flex items-center justify-between gap-2 rounded bg-muted px-2 py-0.5">
                              <span className="truncate">{choice}</span>
                              <button type="button" aria-label={`Remove option ${choice}`} onClick={() => removeChoice(column, choice)}><Trash2 className="h-3 w-3" /></button>
                            </div>)}
                          </div>
                        )}
                        <div className="flex justify-between gap-1 border-t border-border pt-1">
                          <Button variant="ghost" size="icon" className="h-7 w-7" aria-label="Move column left" disabled={index === 0}
                            onClick={() => moveColumn(column, -1)}><ArrowLeft className="h-3.5 w-3.5" /></Button>
                          <Button variant="ghost" size="icon" className="h-7 w-7" aria-label="Move column right" disabled={index === table.columns.length - 1}
                            onClick={() => moveColumn(column, 1)}><ArrowRight className="h-3.5 w-3.5" /></Button>
                          <Button variant="ghost" size="icon" className="h-7 w-7 text-red-700" aria-label="Delete column" disabled={table.columns.length === 1}
                            onClick={() => deleteColumn(column.id)}><Trash2 className="h-3.5 w-3.5" /></Button>
                        </div>
                      </PopoverContent>
                    </Popover>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, visibleIndex) => {
              const index = table.rows.indexOf(row);
              const key = `row:${row.id}` as const;
              return (
                <tr key={row.id} data-row-id={row.id}>
                  <td className="w-8 text-center">
                    <Popover open={panel === key} onOpenChange={(value) => toggle(key, value)}>
                      <PopoverTrigger asChild>
                        <Button variant="ghost" size="icon" className="h-7 w-7" aria-label={`Manage row ${visibleIndex + 1}`}><Ellipsis className="h-3.5 w-3.5" /></Button>
                      </PopoverTrigger>
                      <PopoverContent align="start" className="flex w-40 flex-col items-stretch p-1">
                        <Button variant="ghost" size="sm" className={`${miniButton} justify-start`} disabled={index === 0 || table.sorts.length > 0}
                          onClick={() => moveRow(row, -1)}><ArrowUp className="h-3.5 w-3.5" /> Move up</Button>
                        <Button variant="ghost" size="sm" className={`${miniButton} justify-start`} disabled={index === table.rows.length - 1 || table.sorts.length > 0}
                          onClick={() => moveRow(row, 1)}><ArrowDown className="h-3.5 w-3.5" /> Move down</Button>
                        <Button variant="ghost" size="sm" className={`${miniButton} justify-start`}
                          onClick={() => duplicateRow(row)}><Copy className="h-3.5 w-3.5" /> Duplicate row</Button>
                        <Button variant="ghost" size="sm" className={`${miniButton} justify-start text-red-700`}
                          onClick={() => deleteRow(row)}><Trash2 className="h-3.5 w-3.5" /> Delete row</Button>
                      </PopoverContent>
                    </Popover>
                  </td>
                  {table.columns.map((column) => (
                    <td key={column.id} data-column-id={column.id} style={{ maxWidth: column.width ?? 152 }}>
                      <TableCellEditor column={column} value={row.cells[column.id]} notes={notes}
                        label={`${column.name}, row ${visibleIndex + 1}`} onChange={(value, choice) => updateCell(row, column, value, choice)} />
                    </td>
                  ))}
                </tr>
              );
            })}
            {rows.length === 0 && <tr><td colSpan={table.columns.length + 1} className="p-2 text-xs text-muted-foreground">{table.rows.length ? "No rows match the filters." : "No rows yet."}</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="flex items-center justify-between gap-2 px-1 py-0.5">
        <Button variant="ghost" size="sm" className={miniButton} onClick={addRow}><Plus className="h-3.5 w-3.5" /> Add row</Button>
        <span className="px-1.5 text-[11px] tabular-nums text-muted-foreground">{rows.length === table.rows.length ? rows.length : `${rows.length} of ${table.rows.length}`} {table.rows.length === 1 ? "row" : "rows"}</span>
      </div>
    </NodeViewWrapper>
  );
}
