// Vendored upstream Apache ECharts 6.1.0 (Apache-2.0). Loaded only when a graph is rendered.
export interface ChartInstance {
  setOption(option: Record<string, unknown>, opts?: { notMerge?: boolean }): void;
  resize(): void;
  dispose(): void;
}
interface EChartsApi {
  init(element: HTMLElement, theme?: string | null, opts?: { renderer: "canvas" }): ChartInstance;
}
declare global {
  interface Window { echarts?: EChartsApi }
}

let loading: Promise<EChartsApi> | undefined;
export function loadECharts(): Promise<EChartsApi> {
  if (window.echarts) return Promise.resolve(window.echarts);
  if (!loading) {
    loading = new Promise<EChartsApi>((resolve, reject) => {
      const script = document.createElement("script");
      script.src = import.meta.env.BASE_URL + "vendor/echarts/echarts.min.js";
      script.onload = () => window.echarts ? resolve(window.echarts) : reject(new Error("Chart library unavailable"));
      script.onerror = () => reject(new Error("Unable to load chart library"));
      document.head.appendChild(script);
    }).catch((error) => { loading = undefined; throw error; });
  }
  return loading;
}
