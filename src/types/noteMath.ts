export type MathRenderer = "LaTeX" | "Typst";

export interface NoteMathSettings {
  renderer: MathRenderer;
  latex: {
    preamble: string;
    equationAlignment: "center" | "left";
    equationNumberSide: "right" | "left";
  };
  typst: {
    preamble: string;
    fontSizePt: number;
    equationAlignment: "center" | "left";
  };
}

export const MATH_RENDERERS: readonly MathRenderer[] = ["LaTeX", "Typst"];

export function isMathRenderer(value: unknown): value is MathRenderer {
  return value === "LaTeX" || value === "Typst";
}

export const DEFAULT_NOTE_MATH: NoteMathSettings = {
  renderer: "LaTeX",
  latex: { preamble: "", equationAlignment: "center", equationNumberSide: "right" },
  typst: { preamble: "", fontSizePt: 12, equationAlignment: "center" },
};

export function resolveNoteMathSettings(settings?: Partial<NoteMathSettings>): NoteMathSettings {
  return {
    renderer: isMathRenderer(settings?.renderer) ? settings.renderer : DEFAULT_NOTE_MATH.renderer,
    latex: { ...DEFAULT_NOTE_MATH.latex, ...settings?.latex },
    typst: { ...DEFAULT_NOTE_MATH.typst, ...settings?.typst },
  };
}
