import { $typst } from "@myriaddreamin/typst.ts";
import { TypstSnippet } from "@myriaddreamin/typst.ts/contrib/snippet";
import compilerUrl from "@myriaddreamin/typst-ts-web-compiler/wasm?url";
import rendererUrl from "@myriaddreamin/typst-ts-renderer/wasm?url";
import mathFont from "./fonts/NewCMMath-Regular.otf?url";
import textFont from "./fonts/LibertinusSerif-Regular.otf?url";
import type { NoteMathSettings } from "@/types/noteMath";

$typst.setCompilerInitOptions({ getModule: () => compilerUrl });
$typst.setRendererInitOptions({ getModule: () => rendererUrl });
$typst.use(TypstSnippet.disableDefaultFontAssets(), TypstSnippet.preloadFonts([mathFont, textFont]));

self.onmessage = async (event: MessageEvent<{
  source: string;
  display: boolean;
  settings: NoteMathSettings["typst"];
}>) => {
  const { source, display, settings } = event.data;
  const fontSize = Number.isFinite(settings.fontSizePt) ? Math.min(24, Math.max(8, settings.fontSizePt)) : 12;
  try {
    const svg = await $typst.svg({
      data_selection: { body: true, defs: true, css: true, js: false },
      mainContent: [
        "#set page(width: auto, height: auto, margin: 1pt)",
        `#set text(size: ${fontSize}pt)`,
        settings.preamble,
        display ? `$ ${source} $` : `$${source}$`,
      ].filter(Boolean).join("\n"),
    });
    self.postMessage({ svg });
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : String(error) });
  }
};
