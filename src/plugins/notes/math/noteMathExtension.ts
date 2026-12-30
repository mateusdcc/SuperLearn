import { Extension } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { Plugin, PluginKey, TextSelection, type EditorState } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import type { MathRenderer, NoteMathSettings } from "@/types/noteMath";
import { findNoteMath, type NoteMathMatch } from "./findNoteMath";
import { createNoteMathPreview } from "./renderNoteMath";

interface Line {
  pos: number;
  node: ProseMirrorNode;
  text: string;
}

interface Formula extends NoteMathMatch {
  from: number;
  to: number;
  hiddenLines: Line[];
}

function readMathSource(doc: ProseMirrorNode) {
  const formulas: Formula[] = [];
  const paragraphs = new Map<number, { lines: Line[]; index: number }>();
  let group: Line[] = [];

  const flush = () => {
    group.forEach((line, index) => paragraphs.set(line.pos, { lines: group, index }));
    for (const match of findNoteMath(group.map((line) => line.text))) {
      const first = group[match.startLine];
      const last = group[match.endLine];
      formulas.push({
        ...match,
        from: first.pos + 1 + match.start,
        to: last.pos + 1 + match.end,
        hiddenLines: group.slice(match.startLine + 1, match.endLine + 1),
      });
    }
    group = [];
  };

  doc.descendants((node, pos) => {
    if (!node.isTextblock) return;
    if (node.type.spec.code) {
      flush();
      return false;
    }
    const last = group[group.length - 1];
    if (last && (last.pos + last.node.nodeSize !== pos || last.node.type.name !== "paragraph" || node.type.name !== "paragraph")) {
      flush();
    }
    let text = "";
    node.forEach((child) => {
      if (child.isText) {
        text += child.marks.some((mark) => mark.type.spec.code)
          ? "\0".repeat(child.nodeSize)
          : child.text;
      } else {
        text += child.type.name === "hardBreak" ? "\n" : "\0".repeat(child.nodeSize);
      }
    });
    group.push({ pos, node, text });
    return false;
  });
  flush();
  return { formulas, paragraphs };
}

interface MathOptions {
  readSettings: () => { settings: NoteMathSettings; override?: MathRenderer };
}
interface MathState {
  focused: boolean;
  content: ReturnType<typeof readMathSource>;
  revision: number;
}

export const noteMathKey = new PluginKey<MathState>("noteMath");

function isEditingFormula(formula: Formula, { from, to, empty }: EditorState["selection"]) {
  if (!empty) return from < formula.to && to > formula.from;
  // Keep the opening and closing paragraphs visible while they hold the caret.
  return formula.display
    ? from >= formula.from && from <= formula.to
    : from > formula.from && from < formula.to;
}

export function getActiveNoteMath(state: EditorState) {
  const data = noteMathKey.getState(state);
  if (!data?.focused || !(state.selection instanceof TextSelection) || !state.selection.empty) return;
  const formula = data.content.formulas.find((item) => isEditingFormula(item, state.selection));
  if (formula) return formula;

  const { $head } = state.selection;
  if (!$head.depth) return;
  const paragraph = data.content.paragraphs.get($head.before());
  if (!paragraph) return;
  const { lines, index } = paragraph;
  const preceding = lines.slice(0, index).map((line) => line.text);
  preceding.push(lines[index].text.slice(0, $head.parentOffset));
  return findNoteMath(preceding, true).find(({ draft }) => draft);
}

export const NoteMathExtension = Extension.create<MathOptions>({
  name: "noteMath",
  addProseMirrorPlugins() {
    const { readSettings } = this.options;
    return [new Plugin({
      key: noteMathKey,
      state: {
        init: (_, state) => ({ focused: false, content: readMathSource(state.doc), revision: 0 }),
        apply(tr, value) {
          const meta = tr.getMeta(noteMathKey);
          return {
            focused: meta?.focused ?? value.focused,
            content: tr.docChanged ? readMathSource(tr.doc) : value.content,
            revision: meta?.refresh ? value.revision + 1 : value.revision,
          };
        },
      },
      props: {
        handleDOMEvents: {
          focus(view) {
            view.dispatch(view.state.tr.setMeta(noteMathKey, { focused: true }));
            return false;
          },
          blur(view) {
            view.dispatch(view.state.tr.setMeta(noteMathKey, { focused: false }));
            return false;
          },
        },
        decorations(state) {
          const data = noteMathKey.getState(state);
          if (!data) return null;
          const { settings, override } = readSettings();
          const decorations: Decoration[] = [];
          for (const formula of data.content.formulas) {
            const { from, to, source, display, hiddenLines } = formula;
            if (data.focused && isEditingFormula(formula, state.selection)) continue;
            const firstEnd = hiddenLines.length ? state.doc.resolve(from).end() : to;
            if (firstEnd > from) decorations.push(Decoration.inline(from, firstEnd, { class: "note-math-source" }));
            for (const line of hiddenLines) {
              decorations.push(Decoration.node(line.pos, line.pos + line.node.nodeSize, { class: "note-math-source" }));
            }
            decorations.push(Decoration.widget(from, (view, getPos) => {
              const preview = createNoteMathPreview(source, display, settings, override);
              const reveal = (event: Event) => {
                const pos = getPos();
                if (pos === undefined) return;
                event.preventDefault();
                view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, pos + 1)));
                view.focus();
              };
              preview.setAttribute("role", "button");
              preview.tabIndex = 0;
              preview.setAttribute("aria-label", `Edit equation: ${source}`);
              preview.addEventListener("mousedown", reveal);
              preview.addEventListener("keydown", (event) => {
                if (event.key === "Enter" || event.key === " ") reveal(event);
              });
              return preview;
            }, {
              key: JSON.stringify([data.revision, display, source]),
              stopEvent: () => true,
              side: 1,
            }));
          }
          return decorations.length ? DecorationSet.create(state.doc, decorations) : null;
        },
      },
    })];
  },
});
