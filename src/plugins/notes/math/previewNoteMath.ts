import type { MathRenderer, NoteMathSettings } from "@/types/noteMath";
import { findNoteMath } from "./findNoteMath";
import { createNoteMathPreview } from "./renderNoteMath";

function readLine(element: Element) {
  let text = "";
  const parts: { node: Node; start: number; end: number }[] = [];
  const walk = (node: Node) => {
    if (node instanceof Text) {
      parts.push({ node, start: text.length, end: text.length + node.length });
      text += node.data;
    } else if (node instanceof Element) {
      if (node.matches("br")) text += "\n";
      else if (node.matches("code, img, [data-vault-mention], [data-archive-mention]")) text += "\0";
      else Array.from(node.childNodes).forEach(walk);
    }
  };
  walk(element);
  return { text, parts };
}

/** Applies the same dollar-delimiter rules to the canvas reader without altering saved HTML. */
export function previewNoteMath(root: HTMLElement, settings: NoteMathSettings, override?: MathRenderer) {
  const visit = (parent: Element) => {
    const children = Array.from(parent.children);
    for (let i = 0; i < children.length; i++) {
      const element = children[i];
      if (element.matches("pre, code, table, [data-note-table]")) continue;
      if (!element.matches("p, h1, h2, h3, h4, h5, h6")) {
        visit(element);
        continue;
      }
      const group = [element];
      if (element.matches("p")) {
        while (children[i + 1]?.matches("p")) group.push(children[++i]);
      }
      const lines = group.map(readLine);
      const matches = findNoteMath(lines.map((line) => line.text));
      for (const match of matches.reverse()) {
        const preview = createNoteMathPreview(match.source, match.display, settings, override);
        if (match.display) {
          group[match.startLine].replaceChildren(preview);
          group.slice(match.startLine + 1, match.endLine + 1).forEach((line) => line.remove());
          continue;
        }
        const { parts } = lines[match.startLine];
        const first = parts.find((part) => part.start <= match.start && match.start < part.end);
        const last = parts.find((part) => part.start < match.end && match.end <= part.end);
        if (!first || !last) continue;
        const range = document.createRange();
        range.setStart(first.node, match.start - first.start);
        range.setEnd(last.node, match.end - last.start);
        range.deleteContents();
        range.insertNode(preview);
      }
    }
  };
  visit(root);
}
