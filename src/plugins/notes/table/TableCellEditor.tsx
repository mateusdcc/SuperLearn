import { useState } from "react";
import { ArrowUpRight, ChevronDown, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger, TextInput } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";
import { navigateToVaultMention, type VaultMentionCandidate } from "@/lib/vaultMentions";
import { cellText, safeTableUrl, type TableCell, type TableColumn } from "./model";

const COLOR_STYLES = [
  "bg-indigo-100 text-indigo-800", "bg-emerald-100 text-emerald-800",
  "bg-amber-100 text-amber-900", "bg-sky-100 text-sky-800", "bg-rose-100 text-rose-800",
];

function ChoiceChip({ label }: { label: string }) {
  const hash = Array.from(label).reduce((sum, char) => sum + char.charCodeAt(0), 0);
  return <span className={cn("max-w-full truncate rounded px-1.5 py-0.5 text-[11px]", COLOR_STYLES[hash % COLOR_STYLES.length])}>{label}</span>;
}

interface Props {
  column: TableColumn;
  value?: TableCell;
  label: string;
  notes: VaultMentionCandidate[];
  onChange: (value: TableCell, newChoice?: string) => void;
}

function ChoiceCell({ column, value, label, onChange }: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const multiple = column.type === "multiSelect";
  const selected = Array.isArray(value) ? value : typeof value === "string" && value ? [value] : [];
  const allChoices = Array.from(new Set([...(column.choices ?? []), ...selected]));
  const input = query.trim();
  const choices = allChoices.filter((choice) => choice.toLowerCase().includes(input.toLowerCase()));
  const pick = (choice: string, create = false) => {
    if (multiple) onChange(selected.includes(choice) ? selected.filter((item) => item !== choice) : [...selected, choice], create ? choice : undefined);
    else {
      onChange(selected.includes(choice) ? "" : choice, create ? choice : undefined);
      setOpen(false);
    }
    setQuery("");
  };
  return (
    <Popover open={open} onOpenChange={(next) => { setOpen(next); setQuery(""); }}>
      <PopoverTrigger asChild>
        <button type="button" aria-label={label} className="note-table-cell-button">
          <span className="flex min-w-0 flex-wrap gap-1">
            {selected.map((choice) => <ChoiceChip key={choice} label={choice} />)}
            {!selected.length && <span className="text-muted-foreground">Select…</span>}
          </span>
          <ChevronDown className="h-3 w-3 shrink-0 text-muted-foreground" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-56 space-y-2 p-2" onCloseAutoFocus={(event) => event.preventDefault()}>
        <TextInput aria-label="Find or create an option" placeholder="Find or create…" value={query} onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && input) {
              event.preventDefault();
              const existing = allChoices.find((item) => item.toLowerCase() === input.toLowerCase());
              pick(existing ?? input, !existing);
            }
          }} />
        <div className="max-h-44 space-y-1 overflow-auto">
          {choices.map((choice) => (
            <button type="button" key={choice} aria-pressed={selected.includes(choice)}
              className="flex w-full items-center gap-2 rounded px-2 py-1 text-left hover:bg-accent"
              onClick={() => pick(choice)}>
              <ChoiceChip label={choice} />
              {selected.includes(choice) && <span className="ml-auto text-[10px] text-muted-foreground">Selected</span>}
            </button>
          ))}
        </div>
        {input && !allChoices.some((choice) => choice.toLowerCase() === input.toLowerCase()) && (
          <Button type="button" size="sm" variant="ghost" className="h-7 w-full justify-start" onClick={() => pick(input, true)}>
            <Plus className="h-3 w-3" /> Create {input}
          </Button>
        )}
      </PopoverContent>
    </Popover>
  );
}

function NoteLinkCell({ value, onChange, label, notes }: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [id, savedTitle, caseId] = Array.isArray(value) ? value : [];
  const title = notes.find((note) => note.id === id)?.title ?? savedTitle;
  const matches = notes.filter((note) => `${note.title} ${note.locationLabel}`.toLowerCase().includes(query.trim().toLowerCase())).slice(0, 25);
  return (
    <div className="flex items-center">
      <Popover open={open} onOpenChange={(next) => { setOpen(next); setQuery(""); }}>
        <PopoverTrigger asChild>
          <button type="button" aria-label={label} className="note-table-cell-button">
            <span className={cn("truncate", id ? "text-foreground" : "text-muted-foreground")}>{title || "Link note…"}</span>
            <ChevronDown className="h-3 w-3 shrink-0 text-muted-foreground" />
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-64 space-y-2 p-2" onCloseAutoFocus={(event) => event.preventDefault()}>
          <TextInput aria-label="Search notes" placeholder="Search notes…" value={query} onChange={(event) => setQuery(event.target.value)} />
          {id && <Button variant="ghost" size="sm" className="h-7" onClick={() => { onChange(""); setOpen(false); }}><X className="h-3 w-3" /> Clear link</Button>}
          <div className="max-h-48 space-y-0.5 overflow-auto">
            {matches.map((note) => (
              <button type="button" key={note.id} className="block w-full truncate rounded px-2 py-1 text-left text-xs hover:bg-accent"
                onClick={() => { onChange([note.id, note.title, note.caseId]); setOpen(false); }}>
                <span className="block truncate">{note.title}</span>
                <span className="block truncate text-[10px] text-muted-foreground">{note.locationLabel}</span>
              </button>
            ))}
            {!matches.length && <p className="px-2 py-1 text-xs text-muted-foreground">No matching notes</p>}
          </div>
        </PopoverContent>
      </Popover>
      {id && <button type="button" className="shrink-0 px-1.5 text-sky-700" aria-label={`Open ${title}`}
        onClick={() => navigateToVaultMention({ id, kind: "note", caseId, label: title })}><ArrowUpRight className="h-3.5 w-3.5" /></button>}
    </div>
  );
}

function TextCell({ column, value, label, onChange }: Props) {
  const saved = cellText(value, column);
  const [draft, setDraft] = useState<string | null>(null);
  const url = column.type === "url" ? safeTableUrl(saved) : undefined;
  return (
    <div className="flex items-center">
      <TextInput aria-label={label} type={column.type === "number" || column.type === "date" ? column.type : "text"}
        value={draft ?? saved} step={column.type === "number" ? "any" : undefined}
        className="!h-8 min-w-0 !rounded-none !border-0 !bg-transparent !px-2 !text-xs !shadow-none focus-visible:!ring-1 focus-visible:!ring-inset"
        onChange={(event) => {
          const text = event.target.value;
          if (column.type === "date") onChange(text);
          else setDraft(text);
        }}
        onBlur={() => { if (draft !== null && draft !== saved) onChange(draft); setDraft(null); }}
        onKeyDown={(event) => {
          if (event.key === "Enter") { event.preventDefault(); event.currentTarget.blur(); }
        }} />
      {url && <a href={url} target="_blank" rel="noreferrer" aria-label="Open URL" className="shrink-0 px-1.5 text-sky-700"><ArrowUpRight className="h-3.5 w-3.5" /></a>}
    </div>
  );
}

export function TableCellEditor(props: Props) {
  const { column, value, label, onChange } = props;
  switch (column.type) {
    case "checkbox":
      return <label className="flex h-8 items-center justify-center">
        <input type="checkbox" aria-label={label} checked={value === true}
          onChange={(event) => onChange(event.target.checked)} className="accent-indigo-600" />
      </label>;
    case "select":
    case "multiSelect":
      return <ChoiceCell {...props} />;
    case "note":
      return <NoteLinkCell {...props} />;
    default:
      return <TextCell {...props} />;
  }
}
