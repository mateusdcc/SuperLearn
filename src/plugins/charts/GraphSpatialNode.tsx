import { memo, useEffect, useMemo, useRef, useState } from "react";
import { Handle, NodeResizer, Position, type Node, type NodeProps } from "@xyflow/react";
import { ChartColumn, SlidersHorizontal, List } from "lucide-react";

import { cn } from "@/lib/utils";
import type { GraphNodeModel, CardColor } from "@/types/investigation";
import { CARD_PALETTES, NodeAction } from "@/components/spatial/nodes/shared";
import { dispatchResearchCanvasAction } from "@/lib/commandActions";

import { buildGraphOptions } from "./graphOptions";
import { loadECharts, type ChartInstance } from "./echarts";

export interface GraphNodeData extends Record<string, unknown> {
  graph: GraphNodeModel;
  color: CardColor;
  isConnectSource?: boolean;
}


export function GraphPreview({ graph }: { graph: GraphNodeModel }) {
  const host = useRef<HTMLDivElement>(null);
  const chart = useRef<ChartInstance | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState(false);
  const { option, message, invalid, count } = useMemo(() => buildGraphOptions(graph), [graph]);
  useEffect(() => {
    let cancelled = false;
    let observer: ResizeObserver | undefined;
    loadECharts().then((api) => {
      if (cancelled || !host.current) return;
      chart.current = api.init(host.current, null, { renderer: "canvas" });
      observer = new ResizeObserver(() => chart.current?.resize());
      observer.observe(host.current);
      setReady(true);
    }).catch(() => { if (!cancelled) setError(true); });
    return () => {
      cancelled = true;
      observer?.disconnect();
      chart.current?.dispose();
      chart.current = null;
    };
  }, []);
  useEffect(() => {
    if (ready) chart.current?.setOption(message ? { series: [], xAxis: [], yAxis: [] } : option, { notMerge: true });
  }, [ready, option, message]);
  return (
    <div className="nodrag nowheel flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      <div className="relative min-h-0 min-w-0 flex-1">
        <div ref={host} data-testid="graph-plot" data-chart-type={graph.chartType} data-point-count={count}
          className="absolute inset-0 h-full w-full min-w-0" aria-label={`${graph.title}: ${graph.chartType} graph`} />
        {(message || error || !ready) && (
          <div className="pointer-events-none absolute inset-0 flex min-w-0 flex-col items-center justify-center gap-2 px-4 text-center">
            <ChartColumn className="h-9 w-9 shrink-0 text-zinc-300" strokeWidth={1.25} />
            <p className="w-full max-w-[250px] break-words text-xs leading-relaxed text-zinc-500">{error ? "Chart library could not load." : message || "Loading chart…"}</p>
          </div>
        )}
      </div>
      {invalid > 0 && !message && <div role="status" className="shrink-0 px-4 pb-2 text-[10px] text-amber-700">{invalid} incomplete or invalid {invalid === 1 ? "row" : "rows"} not plotted</div>}
    </div>
  );
}

function StatsList({ graph }: { graph: GraphNodeModel }) {
  const rows = graph.rows.filter(row => row.label.trim() || row.value.trim());
  const { xAxisLabel, yAxisLabel, valueUnit } = graph.presentation || {};
  return <div data-testid="stats-list" className="nodrag nowheel flex min-h-0 min-w-0 flex-1 flex-col overflow-auto px-4 py-2">
    {rows.length > 0 && (xAxisLabel || yAxisLabel) && <div className="flex items-center justify-between gap-3 border-b border-zinc-200 py-2 text-[11px] font-medium text-zinc-500">
      <span className="min-w-0 flex-1 break-words">{xAxisLabel || "Label"}</span><span className="min-w-0 max-w-[50%] break-words text-right">{yAxisLabel || "Value"}</span>
    </div>}
    {rows.length ? rows.map((row, index) => (
      <div key={row.id} className="flex items-center justify-between gap-4 border-b border-zinc-100 py-2.5 text-xs last:border-0">
        <span className="min-w-0 flex-1 whitespace-pre-wrap break-words text-zinc-600">{row.label || `Item ${index + 1}`}</span>
        <span className="min-w-0 max-w-[50%] whitespace-pre-wrap break-words text-right font-semibold tabular-nums text-zinc-900">{row.value ? `${row.value}${valueUnit ? ` ${valueUnit}` : ""}` : "—"}</span>
      </div>
    )) : <div className="flex flex-1 flex-col items-center justify-center gap-2 text-center text-xs text-zinc-400"><List className="h-8 w-8 shrink-0" strokeWidth={1.25} />Add data in the Stats inspector.</div>}
  </div>;
}

export const GraphSpatialNode = memo(function GraphSpatialNode({ data, selected }: NodeProps<Node<GraphNodeData>>) {
  const { graph } = data;
  const palette = CARD_PALETTES[data.color] || CARD_PALETTES.white;
  const open = () => dispatchResearchCanvasAction("graphToggleData", graph.id);
  return (
    <div data-testid="graph-node" onDoubleClick={open} className={cn("group flex h-full w-full flex-col rounded-xl border shadow-xs", palette.card,
      selected && "ring-2 ring-zinc-900/20 shadow-md", data.isConnectSource && "ring-2 ring-blue-500")}>
      <NodeResizer minWidth={260} minHeight={180} isVisible={selected} lineClassName="!border-zinc-400"
        handleClassName="!h-2.5 !w-2.5 !rounded-xs !border !border-white !bg-zinc-700" />
      {[Position.Left, Position.Right, Position.Top, Position.Bottom].map(position => (
        <Handle key={position} type="source" id={position} position={position} className="!h-2 !w-2 !border !border-white !bg-indigo-500" />
      ))}
      <header data-node-header className="flex shrink-0 cursor-grab items-center gap-2 border-b border-zinc-200/80 px-3 py-2.5 active:cursor-grabbing">
        <ChartColumn className="h-4 w-4 shrink-0 text-indigo-600" />
        <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-zinc-900">{graph.title}</span>
        <NodeAction className="nodrag rounded p-1 text-zinc-500 hover:bg-zinc-100" title="Open Stats inspector" aria-label="Open Stats inspector" onClick={event => { event.stopPropagation(); open(); }}>
          <SlidersHorizontal className="h-3.5 w-3.5" />
        </NodeAction>
      </header>
      <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden rounded-b-xl bg-white">
        {graph.chartType === "list" ? <StatsList graph={graph} /> : <GraphPreview graph={graph} />}
      </div>
    </div>
  );
});
