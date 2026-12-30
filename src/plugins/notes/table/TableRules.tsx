import { Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue, TextInput } from "@/components/ui/primitives";
import { FILTER_OPERATORS, type NoteTableData, type TableFilter, type TableSort } from "./model";

function RuleSelect({ label, placeholder, value, choices, onChange }: {
  label: string;
  placeholder?: string;
  value: string;
  choices: ReadonlyArray<readonly [string, string]>;
  onChange: (value: string) => void;
}) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger aria-label={label} className="h-7 min-w-0 px-1.5 text-xs">
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {choices.map(([id, name]) => <SelectItem key={id} value={id}>{name}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}

export function TableRules({ table, mode, onChange }: {
  table: NoteTableData;
  mode: "sort" | "filter";
  onChange: (patch: Partial<NoteTableData>) => void;
}) {
  const { columns, sorts, filters } = table;
  const isSort = mode === "sort";
  const rules = isSort ? sorts : filters;
  const update = (index: number, rule?: TableSort | TableFilter) => {
    if (isSort) onChange({ sorts: rule ? sorts.map((current, i) => i === index ? rule as TableSort : current) : sorts.filter((_, i) => i !== index) });
    else onChange({ filters: rule ? filters.map((current, i) => i === index ? rule as TableFilter : current) : filters.filter((_, i) => i !== index) });
  };
  return (
    <div className="space-y-2">
      <h4 className="text-xs font-semibold">{isSort ? "Sort rows" : "Filter rows"}</h4>
      {!rules.length && <p className="text-xs text-muted-foreground">{isSort ? "Rows follow their manual order." : "All rows are visible."}</p>}
      {rules.map((rule, index) => {
        const column = columns.find(({ id }) => id === rule.columnId) ?? columns[0];
        const operators = Object.entries(FILTER_OPERATORS).filter(([key]) =>
          (key !== "greater" && key !== "less") || column.type === "number" || column.type === "date");
        return (
          <div key={index} className="space-y-1.5 rounded-md bg-muted/55 p-1.5">
            <div className="grid grid-cols-[1fr_1fr_auto] gap-1">
              <RuleSelect label={`${isSort ? "Sort" : "Filter"} column ${index + 1}`} value={rule.columnId}
                choices={columns.map(({ id, name }) => [id, name])}
                onChange={(columnId) => update(index, isSort ? { ...rule as TableSort, columnId }
                  : { columnId, operator: "equals", value: "" })} />
              {"direction" in rule ? (
                <RuleSelect label={`Sort direction ${index + 1}`} value={rule.direction}
                  choices={[["asc", "Ascending"], ["desc", "Descending"]]}
                  onChange={(value) => update(index, { ...rule, direction: value === "desc" ? "desc" : "asc" })} />
              ) : (
                <RuleSelect label={`Filter operator ${index + 1}`} value={rule.operator} choices={operators}
                  onChange={(value) => update(index, { ...rule, operator: value as TableFilter["operator"] })} />
              )}
              <Button variant="ghost" size="icon" className="h-7 w-7" aria-label={`Remove ${mode} ${index + 1}`} onClick={() => update(index)}>
                <X className="h-3.5 w-3.5" />
              </Button>
            </div>
            {"operator" in rule && rule.operator !== "empty" && rule.operator !== "notEmpty" && (
              column.type === "checkbox" ? (
                <RuleSelect label={`Filter value ${index + 1}`} placeholder="Choose…" value={rule.value}
                  choices={[["Checked", "Checked"], ["Unchecked", "Unchecked"]]}
                  onChange={(value) => update(index, { ...rule, value })} />
              ) : (
                <TextInput aria-label={`Filter value ${index + 1}`} placeholder="Value…" className="h-7 text-xs"
                  type={column.type === "date" || column.type === "number" ? column.type : "text"}
                  value={rule.value} onChange={(event) => update(index, { ...rule, value: event.target.value })} />
              )
            )}
          </div>
        );
      })}
      <Button variant="ghost" size="sm" className="h-7 gap-1.5" onClick={() => {
        const unused = columns.find(({ id }) => !rules.some(({ columnId }) => columnId === id)) ?? columns[0];
        if (isSort) onChange({ sorts: [...sorts, { columnId: unused.id, direction: "asc" }] });
        else onChange({ filters: [...filters, { columnId: unused.id, operator: "contains", value: "" }] });
      }}><Plus className="h-3.5 w-3.5" /> Add {mode}</Button>
    </div>
  );
}
