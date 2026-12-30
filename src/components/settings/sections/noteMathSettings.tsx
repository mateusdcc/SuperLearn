import { useEffect, useRef } from "react";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue, TextArea,
} from "@/components/ui/primitives";
import { createNoteMathPreview } from "@/plugins/notes/math/renderNoteMath";
import { isMathRenderer, MATH_RENDERERS, type MathRenderer, type NoteMathSettings } from "@/types/noteMath";
import { SettingRow } from "../primitives";
import type { SettingSearchEntry, SettingsBuilderContext } from "../types";

function MathExample({ settings, renderer }: { settings: NoteMathSettings; renderer: MathRenderer }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const source = renderer === "LaTeX" ? "\\frac{1}{2} + x^2" : "frac(1, 2) + x^2";
    const target = ref.current;
    if (!target) return;
    const timer = window.setTimeout(() => target.replaceChildren(createNoteMathPreview(source, true, settings, renderer)), 300);
    return () => clearTimeout(timer);
  }, [settings, renderer]);
  return <div ref={ref} aria-label={`${renderer} preview`} className="min-h-12 rounded-md border border-border bg-background px-2 py-1" />;
}

export function buildNoteMathSettings({ appSettings, updateAppSettings }: SettingsBuilderContext): SettingSearchEntry[] {
  const settings = appSettings.noteMath;
  const entries: SettingSearchEntry[] = [{
    id: "note-math-renderer",
    section: "editor",
    title: "Default math renderer",
    description: "Render $inline$ and $$display$$ equations. Each note can override this in Info.",
    keywords: "math equation formula katex latex typst",
    render: () => (
      <SettingRow key="note-math-renderer" title="Default math renderer"
        description="Render $inline$ and $$display$$ equations. Each note can override this in Info.">
        <Select value={settings.renderer} onValueChange={(value) => {
          if (isMathRenderer(value)) updateAppSettings({ noteMath: { ...settings, renderer: value } });
        }}>
          <SelectTrigger aria-label="Default math renderer" className="w-36"><SelectValue /></SelectTrigger>
          <SelectContent>{MATH_RENDERERS.map((renderer) => <SelectItem key={renderer} value={renderer}>{renderer}</SelectItem>)}</SelectContent>
        </Select>
      </SettingRow>
    ),
  }];

  for (const renderer of MATH_RENDERERS) {
    const key = renderer === "LaTeX" ? "latex" : "typst";
    const current = settings[key];
    const title = `${renderer} configuration`;
    const description = renderer === "LaTeX"
      ? "Add KaTeX-compatible definitions, such as \\newcommand{\\R}{\\mathbb{R}}."
      : "Add Typst declarations, such as #let half = $frac(1, 2)$.";
    const apply = (patch: Partial<NoteMathSettings["latex"] & NoteMathSettings["typst"]>) =>
      updateAppSettings({ noteMath: { ...settings, [key]: { ...current, ...patch } } });
    entries.push({
      id: `note-math-${key}`,
      section: "editor",
      title,
      description,
      keywords: `${renderer} preamble macros math font alignment equation numbering`,
      render: () => (
        <div key={key} className="space-y-3 border-t border-border px-1 py-4">
          <div>
            <h3 className="text-sm font-semibold">{title}</h3>
            <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>
          </div>
          <label className="block space-y-1 text-xs font-medium">
            <span>{renderer} preamble</span>
            <TextArea value={current.preamble} rows={4} spellCheck={false}
              className="font-mono text-xs" onChange={(event) => apply({ preamble: event.target.value })} />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block space-y-1 text-xs font-medium">
              <span>Display alignment</span>
              <Select value={current.equationAlignment} onValueChange={(value) => apply({ equationAlignment: value === "left" ? "left" : "center" })}>
                <SelectTrigger aria-label={`${renderer} display alignment`}><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="center">Centered</SelectItem><SelectItem value="left">Left</SelectItem></SelectContent>
              </Select>
            </label>
            {renderer === "LaTeX" ? (
              <label className="block space-y-1 text-xs font-medium">
                <span>Equation tag side</span>
                <Select value={settings.latex.equationNumberSide} onValueChange={(value) => apply({ equationNumberSide: value === "left" ? "left" : "right" })}>
                  <SelectTrigger aria-label="LaTeX equation tag side"><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="right">Right</SelectItem><SelectItem value="left">Left</SelectItem></SelectContent>
                </Select>
              </label>
            ) : (
              <label className="block space-y-1 text-xs font-medium">
                <span>Typst font size</span>
                <Select value={String(settings.typst.fontSizePt)} onValueChange={(value) => apply({ fontSizePt: Number(value) })}>
                  <SelectTrigger aria-label="Typst font size"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {Array.from({ length: 17 }, (_, index) => index + 8).map((size) => (
                      <SelectItem key={size} value={String(size)}>{size} pt</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </label>
            )}
          </div>
          <MathExample settings={settings} renderer={renderer} />
        </div>
      ),
    });
  }
  return entries;
}
