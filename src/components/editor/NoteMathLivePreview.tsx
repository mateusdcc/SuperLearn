import { useEffect, useRef } from "react";
import { useEditorState, type Editor } from "@tiptap/react";
import { getActiveNoteMath } from "@/plugins/notes/math/noteMathExtension";
import { createNoteMathPreview, noteMathRenderer } from "@/plugins/notes/math/renderNoteMath";
import type { MathRenderer, NoteMathSettings } from "@/types/noteMath";
import { CaretMenu } from "./CaretMenu";

export function NoteMathLivePreview({ editor, settings, override, menuOpen }: {
  editor: Editor | null;
  settings: NoteMathSettings;
  override?: MathRenderer;
  menuOpen: boolean;
}) {
  const formula = useEditorState({
    editor,
    selector: ({ editor }) => {
      const active = editor && getActiveNoteMath(editor.state);
      return active ? { source: active.source, display: active.display } : null;
    },
  });
  const result = useRef<HTMLDivElement>(null);
  const renderer = noteMathRenderer(settings, override);

  useEffect(() => {
    const target = result.current;
    if (!target || !formula || menuOpen) return;
    const render = () => target.replaceChildren(createNoteMathPreview(formula.source, formula.display, settings, override));
    if (renderer === "LaTeX") {
      render();
      return;
    }
    const timer = window.setTimeout(render, 150);
    return () => window.clearTimeout(timer);
  }, [formula, menuOpen, settings, override, renderer]);

  if (!editor || !formula || menuOpen) return null;
  return (
    <CaretMenu editor={editor}>
      <div data-testid="note-live-math" role="group" aria-label="Live equation preview"
        className="note-live-math" onMouseDown={(event) => event.preventDefault()}>
        <div className="note-live-math-label">{renderer} preview</div>
        <div ref={result} className="note-live-math-result" />
      </div>
    </CaretMenu>
  );
}
