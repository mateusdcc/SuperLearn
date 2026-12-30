import { ChartColumn, ChartBar, ChartLine, ChartArea, ChartPie, ChartScatter, List, Plus, X, ChevronsRight, Trash2 } from "lucide-react";
import { useInvestigationStore } from "@/store/useInvestigationStore";
import { dispatchResearchCanvasAction } from "@/lib/commandActions";
import { Button } from "@/components/ui/button";
import { SwitchToggle, TextInput } from "@/components/ui/primitives";
import type { GraphNodeModel } from "@/types/investigation";
import { DebouncedInlineInput } from "@/components/spatial/nodes/shared";
import { GRAPH_CHART_TYPES, GRAPH_DISPLAY_TOGGLES, graphDisplayEnabled } from "./chartActions";
import { cn } from "@/lib/utils";

const icons = [ChartColumn, ChartBar, ChartLine, ChartArea, ChartPie, ChartScatter, List];

export function StatsInspectorView({ entityId }: { entityId: string }) {
  const graph = useInvestigationStore(s => s.getActiveSession().graphs.find(item => item.id === entityId));
  const update = useInvestigationStore(s => s.updateGraphNode);
  const updateRow = useInvestigationStore(s => s.updateGraphRow);
  const close = useInvestigationStore(s => s.setRightPanelOpen);
  if (!graph) return null;
  const scatter = graph.chartType === "scatter";
  const list = graph.chartType === "list";
  const donut = graph.chartType === "donut";
  const presentation = graph.presentation || {};
  const updateDisplay = (patch: Partial<NonNullable<GraphNodeModel["presentation"]>>) => update(entityId, { presentation: { ...presentation, ...patch } });
  const action = (id: Parameters<typeof dispatchResearchCanvasAction>[0], rowId?: string) =>
    dispatchResearchCanvasAction(id, entityId, undefined, rowId);
  return <div data-testid="stats-inspector" className="flex h-full min-h-0 flex-col bg-white">
    <header className="flex h-10 shrink-0 items-center gap-2 border-b border-border px-2.5">
      <Button variant="ghost" size="icon" title="Collapse panel" onClick={() => close(false)}><ChevronsRight className="h-4 w-4" /></Button>
      <ChartColumn className="h-4 w-4 text-indigo-600" />
      <span className="flex-1 text-xs font-medium">Stats</span>
      <Button variant="ghost" size="icon" title="Delete Stats node" onClick={() => action("graphDelete")}><Trash2 className="h-3.5 w-3.5 text-zinc-400" /></Button>
    </header>
    <div className="min-h-0 flex-1 space-y-5 overflow-auto p-4">
      <DebouncedInlineInput value={graph.title} onCommit={title => update(entityId, { title })} aria-label="Stats title"
        className="w-full border-b border-zinc-100 bg-transparent pb-2 text-base font-semibold outline-none" />
      <section className="space-y-2">
        <h3 className="text-xs font-medium text-zinc-700">Visualization</h3>
        <div className="grid grid-cols-3 gap-1.5">
          {GRAPH_CHART_TYPES.map((choice, index) => {
            const Icon = icons[index];
            return <Button key={choice.id} size="sm" variant="outline" aria-pressed={graph.chartType === choice.type}
              aria-label={choice.type === "list" ? "List visualization" : choice.label + " chart"} onClick={() => action(choice.id)}
              className={cn("justify-start gap-1.5 text-[11px]", graph.chartType === choice.type && "border-indigo-300 bg-indigo-50 text-indigo-700")}>
              <Icon className="h-3.5 w-3.5" />{choice.label}
            </Button>;
          })}
        </div>
      </section>
      <section className="space-y-2">
        <div className="flex items-center justify-between"><h3 className="text-xs font-medium text-zinc-700">Data</h3><span className="text-[11px] text-zinc-400">{graph.rows.length} rows</span></div>
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,.65fr)_24px] gap-1.5 text-[11px] text-zinc-500"><span>{scatter ? "X" : "Label"}</span><span>{scatter ? "Y" : "Value"}</span><span /></div>
        {graph.rows.map((row, index) => <div key={row.id} className="grid grid-cols-[minmax(0,1fr)_minmax(0,.65fr)_24px] items-center gap-1.5">
          <TextInput aria-label={`Stats row ${index + 1} ${scatter ? "X" : "label"}`} value={row.label} placeholder={scatter ? "0" : `Item ${index + 1}`} onChange={e => updateRow(entityId, row.id, { label: e.target.value })} />
          <TextInput aria-label={`Stats row ${index + 1} ${scatter ? "Y" : "value"}`} value={row.value} inputMode={graph.chartType === "list" ? undefined : "decimal"} onChange={e => updateRow(entityId, row.id, { value: e.target.value })} />
          <Button variant="ghost" size="icon" className="h-6 w-6 text-zinc-400" aria-label={`Remove stats row ${index + 1}`} onClick={() => action("graphRemoveRow", row.id)}><X className="h-3.5 w-3.5" /></Button>
        </div>)}
        <Button variant="outline" size="sm" className="w-full border-dashed" onClick={() => action("graphAddRow")}><Plus className="mr-1 h-3.5 w-3.5" />Add row</Button>
      </section>
      <section className="space-y-3 border-t border-zinc-100 pt-4">
        <h3 className="text-xs font-medium text-zinc-700">Labels & appearance</h3>
        {!donut && <div className="grid grid-cols-2 gap-2">
          <label className="min-w-0 space-y-1 text-[11px] text-zinc-500">
            <span>{list ? "Label column" : "X-axis label"}</span>
            <TextInput value={presentation.xAxisLabel || ""} placeholder={list ? "Label" : "X axis"} onChange={e => updateDisplay({ xAxisLabel: e.target.value })} />
          </label>
          <label className="min-w-0 space-y-1 text-[11px] text-zinc-500">
            <span>{list ? "Value column" : "Y-axis label"}</span>
            <TextInput value={presentation.yAxisLabel || ""} placeholder={list ? "Value" : "Y axis"} onChange={e => updateDisplay({ yAxisLabel: e.target.value })} />
          </label>
        </div>}
        {!list && <label className="block space-y-1 text-[11px] text-zinc-500">
          <span>Series name</span>
          <TextInput value={presentation.seriesLabel || ""} placeholder={scatter ? "Point" : "Value"} onChange={e => updateDisplay({ seriesLabel: e.target.value })} />
        </label>}
        <label className="block space-y-1 text-[11px] text-zinc-500">
          <span>Value unit</span>
          <TextInput value={presentation.valueUnit || ""} placeholder="e.g. kg, %, hours" onChange={e => updateDisplay({ valueUnit: e.target.value })} />
        </label>
        {!list && !donut && <label className="flex items-center justify-between gap-2 text-xs text-zinc-600">
          Chart color
          <TextInput type="color" value={presentation.color || "#6366f1"} onChange={e => updateDisplay({ color: e.target.value })} className="!h-7 !w-10 cursor-pointer !p-0.5" />
        </label>}
        {!list && GRAPH_DISPLAY_TOGGLES.filter(choice => !donut || choice.field !== "showGrid").map(choice => <label key={choice.id} className="flex items-center justify-between gap-2 text-xs text-zinc-600">
          {choice.label}
          <SwitchToggle aria-label={choice.label} checked={graphDisplayEnabled(graph, choice.field)} onCheckedChange={() => action(choice.id)} />
        </label>)}
      </section>
    </div>
  </div>;
}
