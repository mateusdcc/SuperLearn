import { useEffect, useMemo, useState } from "react";
import { ArrowUpRight, Bookmark, Copy, Highlighter, Link2, Search, Trash2 } from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { TextInput, Select, SelectTrigger, SelectContent, SelectItem, SelectValue } from "@/components/ui/primitives";
import { runCommandAction } from "@/lib/commandActions";
import { kernel, emitBridgedCanvasEvent } from "@/kernel";
import { useInvestigationStore } from "@/store/useInvestigationStore";
import { navigateToVaultMention } from "@/lib/vaultMentions";
import { navigateWorkspace } from "@/lib/workspaceNavigation";
import { uid } from "@/lib/utils";
import { HL_SWATCHES } from "@/plugins/browser/sourceCardShared";
import { passageEntries, findBacklinks } from "./passageModel";
import { openPassage } from "./passageNavigation";
import { copyPassageWithToast } from "./clipboard";
import { closePassageLibrary, usePassageLibrary, openPassageLibrary, registerHighlightViewActions } from "./libraryState";
import type { HighlightViewFilters } from "@/types/passages";
import type { BacklinkEntry } from "./passageModel";

const defaultFilters: HighlightViewFilters = { query: "", kind: "all", color: "all", caseId: "", sort: "recent" };
function FilterSelect({ label, value, change, options }: {
  label: string;
  value: string;
  change: (value: string) => void;
  options: { value: string; label: string }[];
}) {
  const placeholder = "__none__";
  const available = options.some(option => option.value === value);
  return <Select value={value || placeholder} onValueChange={v => change(v === placeholder ? "" : v)}>
    <SelectTrigger aria-label={label} className="w-auto max-w-48"><SelectValue /></SelectTrigger>
    <SelectContent>
      {!available && value && <SelectItem value={value}>Unavailable</SelectItem>}
      {options.map(option => <SelectItem key={option.value || placeholder} value={option.value || placeholder}>{option.label}</SelectItem>)}
    </SelectContent>
  </Select>;
}
const buttonClass = "h-7 w-7 shrink-0";

function openBacklink(item: BacklinkEntry) {
  closePassageLibrary();
  if (item.location) {
    openPassage(item.location);
  } else if (item.kind === "source" && item.resultId) {
    navigateWorkspace({ caseId: item.caseId, archiveId: item.archiveId, mode: "canvas" }, () => {
      const store = useInvestigationStore.getState();
      const result = store.getActiveSession().sources.find(s => s.id === item.cardId)?.chat?.results?.findIndex(r => r.id === item.resultId);
      if (result !== undefined && result >= 0) store.cycleChatResult(item.cardId, result, true);
      store.setSelectedItem({ type: "source", id: item.cardId });
      store.setRightPanelOpen(true);
    });
  } else if (item.kind === "canvas") {
    navigateWorkspace({ caseId: item.caseId, archiveId: item.archiveId, mode: "canvas" }, () => {
      const store = useInvestigationStore.getState();
      store.setSelectedCanvasIds([item.cardId]);
      emitBridgedCanvasEvent(kernel.events, "canvas:focus-card", { cardId: item.cardId });
    });
  } else {
    navigateToVaultMention({ id: item.cardId, kind: item.kind, caseId: item.caseId, label: item.title });
  }
}

function Backlinks({ cardId, anchorId }: { cardId: string; anchorId?: string }) {
  const cases = useInvestigationStore(s => s.cases);
  const sessions = useInvestigationStore(s => s.sessions);
  const [query, setQuery] = useState("");
  const entries = useMemo(() => findBacklinks(cardId, cases, sessions, anchorId), [cardId, cases, sessions, anchorId]);
  const filtered = entries.filter(item => `${item.title} ${item.snippet} ${item.caseTitle} ${item.label}`.toLowerCase().includes(query.toLowerCase()));
  return <>
    <TextInput aria-label="Search backlinks" placeholder="Search incoming references…" value={query} onChange={e => setQuery(e.target.value)} />
    <div className="text-xs text-muted-foreground">{filtered.length} incoming references</div>
    <div className="min-h-0 flex-1 overflow-auto space-y-2">
      {filtered.map((item, index) => (
        <button key={`${item.cardId}-${index}`} type="button" className="w-full rounded-lg border border-border p-3 text-left hover:bg-accent"
          onClick={() => openBacklink(item)}>
          <div className="flex items-center gap-2">
            <span className="font-medium text-sm">{item.title}</span>
            <span className="text-[10px] text-zinc-500">{item.label}</span>
            <ArrowUpRight className="ml-auto h-3.5 w-3.5" />
          </div>
          <div className="mt-1 line-clamp-3 text-xs">{item.snippet}</div>
          <div className="mt-1 text-[11px] text-muted-foreground">{item.caseTitle}</div>
        </button>
      ))}
      {!filtered.length && <p className="py-12 text-center text-sm text-muted-foreground">No incoming references found.</p>}
    </div>
  </>;
}

function Highlights() {
  const cases = useInvestigationStore(s => s.cases);
  const sessions = useInvestigationStore(s => s.sessions);
  const views = useInvestigationStore(s => s.appSettings.highlightViews);
  const updateSettings = useInvestigationStore(s => s.updateAppSettings);
  const [filters, setFilters] = useState<HighlightViewFilters>(defaultFilters);
  const [viewId, setViewId] = useState("");
  const [viewName, setViewName] = useState("");
  const entries = useMemo(() => passageEntries(cases, sessions), [cases, sessions]);
  const filtered = useMemo(() => entries.filter(item =>
    (filters.kind === "all" || item.ref.kind === filters.kind) &&
    (filters.color === "all" || item.color === filters.color) &&
    (!filters.caseId || item.caseId === filters.caseId) &&
    (!filters.sourceId || item.ref.cardId === filters.sourceId) &&
    `${item.text} ${item.title} ${item.caseTitle}`.toLowerCase().includes(filters.query.trim().toLowerCase())
  ).sort((a, b) => filters.sort === "recent" ? b.createdAt.localeCompare(a.createdAt) : a.title.localeCompare(b.title)), [entries, filters]);
  const sources = useMemo(() => Array.from(new Map(entries.map(item => [item.ref.cardId, item.title])), ([id, title]) => ({ id, title })).sort((a, b) => a.title.localeCompare(b.title)), [entries]);
  const patch = (value: Partial<HighlightViewFilters>) => setFilters(current => ({ ...current, ...value }));
  const save = () => {
    const name = viewName.trim();
    if (!name) return false;
    const id = viewId || uid("view");
    updateSettings({ highlightViews: [...(views || []).filter(v => v.id !== id), { id, name, filters }] });
    setViewId(id);
    return true;
  };
  const remove = () => {
    if (!viewId) return false;
    updateSettings({ highlightViews: (views || []).filter(v => v.id !== viewId) });
    setViewId("");
    setViewName("");
    return true;
  };
  useEffect(() => registerHighlightViewActions(save, remove), [viewId, viewName, filters, views, updateSettings]);
  return <>
    <div className="flex gap-2 items-center">
      <Search className="h-4 w-4 text-muted-foreground" />
      <TextInput aria-label="Search highlights" placeholder="Find a passage, source or folder…" value={filters.query} onChange={e => patch({ query: e.target.value })} />
    </div>
    <div className="flex flex-wrap gap-2">
      <FilterSelect label="Highlight type" value={filters.kind} change={value => patch({ kind: value as HighlightViewFilters["kind"] })}
        options={[{ value: "all", label: "All types" }, { value: "note", label: "Notes" }, { value: "archive", label: "Archives" }, { value: "source", label: "Sources & chats" }, { value: "pdf", label: "PDFs" }]} />
      <FilterSelect label="Highlight color" value={filters.color} change={value => patch({ color: value as HighlightViewFilters["color"] })}
        options={[{ value: "all", label: "All colors" }, ...HL_SWATCHES.map(s => ({ value: s.color, label: s.label }))]} />
      <FilterSelect label="Highlight folder" value={filters.caseId} change={caseId => patch({ caseId })}
        options={[{ value: "", label: "All folders" }, ...cases.map(c => ({ value: c.id, label: c.title }))]} />
      <FilterSelect label="Highlight source" value={filters.sourceId || ""} change={sourceId => patch({ sourceId })}
        options={[{ value: "", label: "All sources" }, ...sources.map(s => ({ value: s.id, label: s.title }))]} />
      <FilterSelect label="Sort highlights" value={filters.sort} change={value => patch({ sort: value as HighlightViewFilters["sort"] })}
        options={[{ value: "recent", label: "Newest first" }, { value: "source", label: "By source" }]} />
    </div>
    <div className="flex flex-wrap items-center gap-2 border-b border-border pb-3">
      <FilterSelect label="Saved highlight views" value={viewId} change={id => {
        const v = views?.find(view => view.id === id);
        setViewId(v?.id || ""); setViewName(v?.name || ""); setFilters(v?.filters || defaultFilters);
      }} options={[{ value: "", label: "New view" }, ...(views || []).map(v => ({ value: v.id, label: v.name }))]} />
      <TextInput aria-label="View name" placeholder="Name this view" className="w-40" value={viewName} onChange={e => setViewName(e.target.value)} />
      <Button size="sm" variant="outline" onClick={() => runCommandAction("saveHighlightView")} disabled={!viewName.trim()}><Bookmark className="mr-1 h-3.5 w-3.5" />Save view</Button>
      {viewId && <Button size="icon" variant="ghost" title="Delete saved view" onClick={() => runCommandAction("deleteHighlightView")}><Trash2 className="h-3.5 w-3.5" /></Button>}
      <span className="ml-auto text-xs text-muted-foreground">{filtered.length} highlights</span>
    </div>
    <div className="flex-1 min-h-0 overflow-auto space-y-2">
      {filtered.map(item => (
        <div key={`${item.ref.cardId}-${item.ref.anchorId}`} className="flex items-start gap-2 rounded-lg border border-border p-3">
          <button className="min-w-0 flex-1 text-left" onClick={() => { closePassageLibrary(); openPassage(item.ref); }}>
            <div className="flex items-center gap-2 text-xs font-medium">
              <span className={`h-3 w-3 rounded-full border ${HL_SWATCHES.find(s => s.color === item.color)?.bg || "bg-amber-100"}`} />
              <span className="truncate">{item.title}</span>
              {item.ref.page && <span className="text-muted-foreground">p. {item.ref.page}</span>}
            </div>
            <div className="mt-1 text-sm leading-relaxed">{item.text}</div>
            <div className="mt-1 text-[11px] text-muted-foreground">{item.caseTitle}</div>
          </button>
          <Button size="icon" variant="ghost" className={buttonClass} title="Copy passage link" onClick={() => copyPassageWithToast(item.ref)}><Link2 className="h-3.5 w-3.5" /></Button>
          <Button size="icon" variant="ghost" className={buttonClass} title="Copy passage embed" onClick={() => copyPassageWithToast(item.ref, true)}><Copy className="h-3.5 w-3.5" /></Button>
          <Button size="icon" variant="ghost" className={buttonClass} title="Passage backlinks" onClick={() => openPassageLibrary("backlinks", item.ref.cardId, item.ref.anchorId)}><ArrowUpRight className="h-3.5 w-3.5" /></Button>
        </div>
      ))}
      {!filtered.length && <p className="py-12 text-center text-sm text-muted-foreground">No matching highlights.</p>}
    </div>
  </>;
}

export function PassageLibrary() {
  const state = usePassageLibrary();
  if (!state) return null;
  return <Dialog open onOpenChange={open => { if (!open) closePassageLibrary(); }}>
    <DialogContent className="flex h-[min(680px,85vh)] max-w-3xl flex-col gap-3 overflow-hidden p-5">
      <DialogTitle className="flex items-center gap-2 text-base">
        {state.mode === "highlights" ? <Highlighter className="h-4 w-4" /> : <Link2 className="h-4 w-4" />}
        {state.mode === "highlights" ? "Highlight library" : "Backlinks"}
      </DialogTitle>
      {state.mode === "highlights" ? <Highlights /> : <>
        <Button size="sm" variant="ghost" className="w-fit" onClick={() => openPassageLibrary("highlights")}>Open all highlights</Button>
        {state.cardId && <Backlinks key={state.cardId + (state.anchorId || "")} cardId={state.cardId} anchorId={state.anchorId} />}
      </>}
    </DialogContent>
  </Dialog>;
}
