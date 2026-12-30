import type { GraphChartType, GraphNodeModel } from "@/types/investigation";

export const GRAPH_CHART_TYPES = [
  { id: "graphBar", type: "bar", label: "Column" },
  { id: "graphHorizontal", type: "horizontal", label: "Bar" },
  { id: "graphLine", type: "line", label: "Line" },
  { id: "graphArea", type: "area", label: "Area" },
  { id: "graphDonut", type: "donut", label: "Donut" },
  { id: "graphScatter", type: "scatter", label: "Scatter" },
  { id: "graphList", type: "list", label: "List" },
] as const satisfies readonly { id: string; type: GraphChartType; label: string }[];

export const GRAPH_DISPLAY_TOGGLES = [
  { id: "graphToggleValueLabels", field: "showValueLabels", label: "Value labels" },
  { id: "graphToggleLegend", field: "showLegend", label: "Legend" },
  { id: "graphToggleGrid", field: "showGrid", label: "Grid lines" },
] as const;

export function graphDisplayEnabled(graph: GraphNodeModel, field: typeof GRAPH_DISPLAY_TOGGLES[number]["field"]) {
  return graph.presentation?.[field] ?? (field === "showGrid" || (field === "showValueLabels" && graph.chartType === "donut"));
}

export type GraphActionId = typeof GRAPH_CHART_TYPES[number]["id"] | typeof GRAPH_DISPLAY_TOGGLES[number]["id"] | "graphAddRow" | "graphRemoveRow" | "graphDelete" | "graphToggleData";
export const GRAPH_WIDTH = 680;
export const GRAPH_HEIGHT = 390;
