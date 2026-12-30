import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { Editor } from "@tiptap/react";

export function CaretMenu({ editor, children }: { editor: Editor; children: ReactNode }) {
  const surface = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ left: number; top: number; maxHeight: number }>();
  useLayoutEffect(() => {
    let frame = 0;
    const update = () => {
      if (editor.isDestroyed || !surface.current) return;
      const caret = editor.view.coordsAtPos(editor.state.selection.head);
      const viewport = window.visualViewport;
      const width = viewport?.width ?? window.innerWidth;
      const height = viewport?.height ?? window.innerHeight;
      const gap = 6;
      const below = height - caret.bottom - gap * 2;
      const above = caret.top - gap * 2;
      const menuWidth = surface.current.offsetWidth;
      const menuHeight = surface.current.firstElementChild?.getBoundingClientRect().height ?? 0;
      const useAbove = below < Math.min(280, menuHeight) && above > below;
      const maxHeight = Math.max(0, useAbove ? above : below);
      setPosition({
        left: Math.max(gap, Math.min(caret.left, width - menuWidth - gap)),
        top: useAbove ? Math.max(gap, caret.top - Math.min(maxHeight, menuHeight) - gap) : caret.bottom + gap,
        maxHeight,
      });
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(update);
    };
    update();
    editor.on("transaction", schedule);
    window.addEventListener("scroll", schedule, true);
    window.addEventListener("resize", schedule);
    window.visualViewport?.addEventListener("resize", schedule);
    const observer = new ResizeObserver(schedule);
    if (surface.current?.firstElementChild) observer.observe(surface.current.firstElementChild);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      editor.off("transaction", schedule);
      window.removeEventListener("scroll", schedule, true);
      window.removeEventListener("resize", schedule);
      window.visualViewport?.removeEventListener("resize", schedule);
    };
  }, [editor]);

  return createPortal(
    <div ref={surface} data-note-caret-menu="" className="fixed z-[110] w-[min(19rem,calc(100vw-12px))] overflow-auto rounded-xl shadow-xl"
      style={{ ...position, visibility: position ? "visible" : "hidden" }}>
      {children}
    </div>,
    document.body,
  );
}
