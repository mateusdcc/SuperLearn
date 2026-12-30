import type { GraphNodeModel } from "@/types/investigation";
import { graphDisplayEnabled } from "./chartActions";

const palette = ["#6366f1", "#06b6d4", "#14b8a6", "#f59e0b", "#ec4899", "#8b5cf6", "#3b82f6", "#84cc16"];
export const graphColor = (index: number) => palette[index % palette.length];
const finite = (value: string) => value.trim() !== "" && Number.isFinite(Number(value));

export function buildGraphOptions(graph: GraphNodeModel) {
  const scatter = graph.chartType === "scatter";
  const donut = graph.chartType === "donut";
  const horizontal = graph.chartType === "horizontal";
  const { xAxisLabel, yAxisLabel, seriesLabel, valueUnit, color } = graph.presentation || {};
  const name = seriesLabel?.trim() || (scatter ? "Point" : "Value");
  const accent = color && /^#[0-9a-f]{6}$/i.test(color) ? color : palette[0];
  const showLegend = graphDisplayEnabled(graph, "showLegend");
  const showValues = graphDisplayEnabled(graph, "showValueLabels");
  const formatValue = (value: number | string) => `${value}${valueUnit?.trim() ? ` ${valueUnit.trim()}` : ""}`;
  const filled = graph.rows.filter((row) => row.label.trim() || row.value.trim());
  const points = graph.rows.flatMap((row, index) => finite(row.value) && (!scatter || finite(row.label))
    ? [{ name: row.label.trim() || String(index + 1), value: Number(row.value), color: graphColor(index) }]
    : []);
  const invalid = filled.length - points.length;
  const message = donut && points.some((point) => point.value < 0)
    ? "Donut charts require non-negative values."
    : donut && points.length > 0 && points.every((point) => point.value === 0)
      ? "Add a positive value to show proportions."
    : !points.length ? scatter ? "Enter numeric X and Y values to plot points." : "Enter values in the Stats inspector to plot your graph." : "";
  const base = {
    animationDuration: 360,
    animationDurationUpdate: 220,
    color: donut ? palette : [accent],
    textStyle: { fontFamily: "Inter, system-ui, sans-serif", color: "#52525b", fontSize: 11 },
    tooltip: { trigger: donut || scatter ? "item" : "axis", renderMode: "richText", confine: true, backgroundColor: "#18181b",
      borderWidth: 0, textStyle: { color: "#fff", fontSize: 11 },
      valueFormatter: (value: number | string | (number | string)[]) => Array.isArray(value) ? `${value[0]}, ${formatValue(value[1])}` : formatValue(value),
      axisPointer: { type: graph.chartType === "bar" || horizontal ? "shadow" : "line" } },
    legend: { show: showLegend, type: "scroll", top: 5, left: 8, right: 8, textStyle: { fontSize: 10, color: "#52525b" } },
    aria: { enabled: true },
  };
  if (donut) {
    return { message, invalid, count: points.length, option: {
      ...base, series: [{ type: "pie", name, radius: ["44%", "69%"], center: ["50%", showLegend ? "56%" : "50%"],
        minAngle: 0, stillShowZeroSum: false, avoidLabelOverlap: true,
        itemStyle: { borderColor: "#fff", borderWidth: 3, borderRadius: 5 },
        label: { show: showValues, position: "outer", alignTo: "edge", edgeDistance: 8, color: "#52525b", formatter: "{b}\n{d}%", fontSize: 10 },
        labelLayout: { hideOverlap: true },
        emphasis: { scaleSize: 5 },
        data: points.map((p) => ({ name: p.name, value: p.value, itemStyle: { color: p.color } })) }],
    } };
  }
  const category = { type: "category", data: points.map((p) => p.name),
    axisTick: { show: false }, axisLine: { lineStyle: { color: "#e4e4e7" } },
    axisLabel: { color: "#71717a", overflow: "truncate", width: horizontal ? 66 : 64, interval: "auto", hideOverlap: true } };
  const valueAxis = { type: "value", axisLine: { show: false }, axisLabel: { color: "#71717a" },
    splitLine: { show: graphDisplayEnabled(graph, "showGrid"), lineStyle: { color: "#e4e4e7", type: "dashed" } }, axisTick: { show: false } };
  const namedAxis = (axis: typeof category | typeof valueAxis, title: string | undefined, gap: number, unit = false) => ({
    ...axis, name: title || "", nameLocation: "middle", nameGap: gap,
    nameTextStyle: { color: "#52525b", fontSize: 11, fontWeight: 500 },
    nameTruncate: { maxWidth: 180 },
    ...(unit && valueUnit?.trim() ? { axisLabel: { ...axis.axisLabel, formatter: formatValue } } : {}),
  });
  const label = { show: showValues, position: horizontal ? "right" : "top", color: "#52525b", fontSize: 10,
    formatter: (params: { value: number | number[] }) => formatValue(Array.isArray(params.value) ? params.value[1] : params.value) };
  const line = graph.chartType === "line" || graph.chartType === "area";
  const barColor = { type: "linear", x: 0, y: 0, x2: horizontal ? 1 : 0, y2: horizontal ? 0 : 1,
    colorStops: [{ offset: 0, color: `${accent}b3` }, { offset: 1, color: accent }] };
  return { message, invalid, count: points.length, option: {
    ...base, grid: { left: yAxisLabel ? 28 : 12, top: showLegend ? 43 : showValues ? 26 : 16,
      right: horizontal && showValues ? 42 : 18, bottom: xAxisLabel ? 38 : 12, containLabel: true },
    xAxis: scatter || horizontal ? namedAxis(valueAxis, xAxisLabel, 30, horizontal) : { ...namedAxis(category, xAxisLabel, 30), boundaryGap: !line },
    yAxis: horizontal ? { ...namedAxis(category, yAxisLabel, 76), inverse: true } : namedAxis(valueAxis, yAxisLabel, valueUnit ? 52 : 38, true),
    series: scatter ? [{ type: "scatter", name, label, labelLayout: { hideOverlap: true }, symbolSize: 11, itemStyle: { color: accent, opacity: 0.85 },
      data: points.map((p) => [Number(p.name), p.value]) }]
      : line ? [{ type: "line", name, label, labelLayout: { hideOverlap: true }, data: points.map((p) => p.value), symbol: "circle", symbolSize: 7,
        lineStyle: { width: 2.5 }, itemStyle: { color: accent },
        ...(graph.chartType === "area" ? { areaStyle: { color: { type: "linear", x: 0, y: 0, x2: 0, y2: 1,
          colorStops: [{ offset: 0, color: `${accent}5c` }, { offset: 1, color: `${accent}08` }] } } } : {}) }]
      : [{ type: "bar", name, label, labelLayout: { hideOverlap: true }, barMaxWidth: 52,
        data: points.map((p) => ({ value: p.value, itemStyle: { borderRadius: horizontal
          ? p.value >= 0 ? [0, 5, 5, 0] : [5, 0, 0, 5]
          : p.value >= 0 ? [5, 5, 0, 0] : [0, 0, 5, 5] } })), itemStyle: { color: barColor },
        emphasis: { itemStyle: { color: accent } } }],
  } };
}
