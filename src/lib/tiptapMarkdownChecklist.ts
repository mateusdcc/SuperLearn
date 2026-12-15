import { Extension } from "@tiptap/core";
import { Fragment, type Node } from "@tiptap/pm/model";
import { Plugin, TextSelection } from "@tiptap/pm/state";

const marker = /^(?:[-*+]\s+)?\[([ xX])\][ \t]+$/;

export const MarkdownChecklist = Extension.create({
  name: "markdownChecklist",
  addProseMirrorPlugins() {
    return [new Plugin({
      props: {
        handleTextInput(view, from, to, text) {
          const { state } = view;
          const at = state.doc.resolve(from);
          if (at.parent.type.name !== "paragraph") return false;
          const match = (at.parent.textBetween(0, at.parentOffset) + text).match(marker);
          if (!match) return false;

          const { taskList, taskItem } = state.schema.nodes;
          const paragraph = at.parent.copy(at.parent.content.cut(to - at.start()));
          const listDepth = at.depth - 2;
          const container = listDepth > 0 ? at.node(listDepth) : undefined;
          const inBullet = container?.type.name === "bulletList" && at.index(-1) === 0;
          const remainingItemContent: Node[] = [paragraph];
          if (inBullet) {
            at.node(-1).forEach((block, _, index) => { if (index > 0) remainingItemContent.push(block); });
          } else if (at.depth !== 1 && at.node(-1).type.name !== "blockquote") {
            // Existing task items and other specialized lists retain their own syntax.
            return false;
          }

          const task = taskList.create(null, taskItem.create({ checked: match[1] !== " " }, remainingItemContent));
          const before: Node[] = [];
          const after: Node[] = [];
          if (inBullet && container) {
            const index = at.index(listDepth);
            container.forEach((item, _, i) => {
              if (i < index) before.push(item);
              if (i > index) after.push(item);
            });
          }
          const left = container && before.length ? container.copy(Fragment.fromArray(before)) : undefined;
          const right = container && after.length ? container.copy(Fragment.fromArray(after)) : undefined;
          const level = inBullet ? listDepth : at.depth;
          const start = at.before(level);
          const replacement = [left, task, right].filter((item): item is Node => Boolean(item));
          const transaction = state.tr.replaceWith(start, at.after(level), replacement);
          const cursor = start + (left?.nodeSize ?? 0) + 3;
          view.dispatch(transaction.setSelection(TextSelection.near(transaction.doc.resolve(cursor))).scrollIntoView());
          return true;
        },
      },
    })];
  },
});
