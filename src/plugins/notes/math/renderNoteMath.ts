import katex from "katex";
import { DEFAULT_NOTE_MATH, isMathRenderer, type MathRenderer, type NoteMathSettings } from "@/types/noteMath";

export function noteMathRenderer(settings: NoteMathSettings | undefined, override?: MathRenderer) {
  return isMathRenderer(override) ? override : settings?.renderer ?? DEFAULT_NOTE_MATH.renderer;
}

let worker: Worker | undefined;
let queue: Promise<unknown> = Promise.resolve();
const typstCache = new Map<string, Promise<string>>();

function compileTypst(source: string, display: boolean, settings: NoteMathSettings["typst"]) {
  const key = JSON.stringify([source, display, settings]);
  const cached = typstCache.get(key);
  if (cached) return cached;

  // A single worker owns Typst's virtual filesystem. Queue compiles and recover from timeouts.
  const result = queue.then(() => new Promise<string>((resolve, reject) => {
    const active = worker ??= new Worker(new URL("./typst.worker.ts", import.meta.url), { type: "module" });
    const finish = (svg?: string, error?: string, restart = false) => {
      clearTimeout(timer);
      active.onmessage = null;
      active.onerror = null;
      if (restart) {
        active.terminate();
        worker = undefined;
      }
      if (svg?.includes("<svg")) resolve(svg);
      else reject(new Error(error || "Typst could not render this equation"));
    };
    const timer = window.setTimeout(() => finish(undefined, "Typst equation timed out", true), 12_000);
    active.onmessage = ({ data }) => finish(data.svg, data.error);
    active.onerror = ({ message }) => finish(undefined, message, true);
    active.postMessage({ source, display, settings });
  }));
  queue = result.catch(() => {});
  if (typstCache.size >= 128) typstCache.delete(typstCache.keys().next().value!);
  typstCache.set(key, result);
  // A temporary initialization failure should not be cached as an equation error.
  void result.catch(() => {
    if (typstCache.get(key) === result) typstCache.delete(key);
  });
  return result;
}

export function createNoteMathPreview(
  source: string,
  display: boolean,
  settings = DEFAULT_NOTE_MATH,
  override?: MathRenderer,
) {
  const renderer = noteMathRenderer(settings, override);
  const options = renderer === "Typst" ? settings.typst : settings.latex;
  const element = document.createElement("span");
  element.className = display ? "note-math-preview note-math-display" : "note-math-preview";
  element.dataset.mathRenderer = renderer;
  element.dataset.mathDisplay = String(display);
  element.style.textAlign = options.equationAlignment;
  const fallback = (error?: unknown) => {
    element.textContent = display ? `$$\n${source}\n$$` : `$${source}$`;
    if (error) {
      element.dataset.mathError = "true";
      element.title = error instanceof Error ? error.message : String(error);
    }
  };

  if (renderer === "LaTeX") {
    try {
      // Preambles run per equation so definitions in one note can't leak to another.
      katex.render(`${settings.latex.preamble}\n${source}`, element, {
        displayMode: display,
        fleqn: display && settings.latex.equationAlignment === "left",
        leqno: settings.latex.equationNumberSide === "left",
        trust: false,
        maxExpand: 1000,
        maxSize: 20,
        strict: "ignore",
      });
    } catch (error) {
      fallback(error);
    }
  } else {
    fallback();
    void compileTypst(source, display, settings.typst).then((svg) => {
      const image = new Image();
      image.alt = source;
      image.onload = () => element.replaceChildren(image);
      image.onerror = () => fallback("Typst returned an unreadable equation image");
      image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    }).catch(fallback);
  }
  return element;
}
