import { Extension, Node, mergeAttributes, type Editor } from "@tiptap/core";
import Highlight from "@tiptap/extension-highlight";
import { ReactNodeViewRenderer, NodeViewWrapper, type NodeViewProps } from "@tiptap/react";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { Fragment, Slice, type Node as ProseMirrorNode } from "@tiptap/pm/model";
import { useEffect } from "react";
import { useInvestigationStore } from "@/store/useInvestigationStore";
import { uid } from "@/lib/utils";
import { toast } from "sonner";
import type { PassageReference } from "@/types/passages";
import { parsePassageLink, passageLabel, resolvePassageText } from "./passageModel";
import { copyPassageWithToast } from "./clipboard";
import { openPassage, usePassageArrival } from "./passageNavigation";

const blockTypes = ["paragraph", "heading", "codeBlock"];
const locatorKey = new PluginKey<PassageReference | null>("passageLocator");

export function useNotePassageLocator(editor: Editor | null, cardId: string) {
  const arrival = usePassageArrival();
  useEffect(() => {
    if (!editor || editor.isDestroyed || !arrival || arrival.ref.cardId !== cardId) return;
    editor.view.dispatch(editor.state.tr.setMeta(locatorKey, arrival.ref));
    const frame = requestAnimationFrame(() => {
      editor.view.dom.querySelector('[data-passage-located="true"]')?.scrollIntoView({ block: "center", inline: "nearest" });
    });
    return () => cancelAnimationFrame(frame);
  }, [arrival, editor, cardId]);
}
export const PassageBlocks = Extension.create({
  name: "passageBlocks",
  addGlobalAttributes() {
    return [{
      types: blockTypes,
      attributes: {
        passageBlock: {
          default: null,
          parseHTML: el => el.getAttribute("data-passage-block"),
          renderHTML: attrs => attrs.passageBlock ? { "data-passage-block": attrs.passageBlock } : {},
        },
      },
    }];
  },
  addProseMirrorPlugins() {
    return [new Plugin({
      key: locatorKey,
      state: {
        init: () => null,
        apply: (tr, value) => tr.getMeta(locatorKey) ?? value,
      },
      props: {
        handlePaste(view, _event, slice) {
          // A pasted copy must get fresh anchors so links continue to resolve to the original.
          let changed = false;
          const markIds = new Map<string, string>();
          const duplicate = (node: ProseMirrorNode): ProseMirrorNode => {
            const marks = node.marks.map(mark => {
              const id = mark.attrs.passageId;
              if (!id) return mark;
              changed = true;
              if (!markIds.has(id)) markIds.set(id, uid("hl"));
              return mark.type.create({ ...mark.attrs, passageId: markIds.get(id) });
            });
            if (node.isText) return node.mark(marks);
            const attrs = { ...node.attrs };
            if (attrs.passageBlock) { changed = true; attrs.passageBlock = uid("block"); }
            const children: ProseMirrorNode[] = [];
            node.content.forEach(child => children.push(duplicate(child)));
            return node.type.create(attrs, Fragment.fromArray(children), marks);
          };
          const children: ProseMirrorNode[] = [];
          slice.content.forEach(node => children.push(duplicate(node)));
          if (!changed) return false;
          const pasted = new Slice(Fragment.fromArray(children), slice.openStart, slice.openEnd);
          view.dispatch(view.state.tr.replaceSelection(pasted).setMeta("paste", true).setMeta("uiEvent", "paste").scrollIntoView());
          return true;
        },
        decorations(state) {
          const ref = locatorKey.getState(state);
          if (!ref) return DecorationSet.empty;
          const decorations: Decoration[] = [];
          state.doc.descendants((node, pos) => {
            if (ref.type === "block" && node.attrs.passageBlock === ref.anchorId) {
              decorations.push(Decoration.node(pos, pos + node.nodeSize, { "data-passage-located": "true" }));
            }
            if (ref.type === "highlight" && node.isText && node.marks.some(mark => mark.attrs.passageId === ref.anchorId)) {
              decorations.push(Decoration.inline(pos, pos + node.nodeSize, { "data-passage-located": "true" }));
            }
          });
          return DecorationSet.create(state.doc, decorations);
        },
      },
      appendTransaction(transactions, _oldState, state) {
        if (!transactions.some(tr => tr.docChanged)) return null;
        const tr = state.tr;
        const seen = new Set<string>();
        state.doc.descendants((node, pos) => {
          if (!blockTypes.includes(node.type.name)) return;
          let id = node.attrs.passageBlock as string | null;
          if (!id || seen.has(id)) {
            id = uid("block");
            tr.setNodeMarkup(pos, undefined, { ...node.attrs, passageBlock: id });
          }
          seen.add(id);
        });
        return tr.docChanged ? tr : null;
      },
    })];
  },
});

export const PassageHighlight = Highlight.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      passageId: {
        default: null,
        parseHTML: el => el.getAttribute("data-passage-highlight"),
        renderHTML: attrs => attrs.passageId ? { "data-passage-highlight": attrs.passageId } : {},
      },
      passageCreated: {
        default: null,
        parseHTML: el => el.getAttribute("data-passage-created"),
        renderHTML: attrs => attrs.passageCreated ? { "data-passage-created": attrs.passageCreated } : {},
      },
    };
  },
});

function PassageNodeView({ node }: NodeViewProps) {
  const ref = parsePassageLink(node.attrs.href);
  const current = useInvestigationStore(state => ref ? resolvePassageText(ref, state.cases, state.sessions) : undefined);
  const embed = Boolean(node.attrs.embed);
  if (!ref) return <NodeViewWrapper as="span">Invalid passage link</NodeViewWrapper>;
  return (
    <NodeViewWrapper as="span" className={embed ? "sl-passage-embed" : "sl-passage-link"} contentEditable={false}
      data-passage-link={node.attrs.href} data-passage-embed={String(embed)}>
      <button type="button" title={current === undefined ? "Passage unavailable" : "Open original passage"}
        onMouseDown={event => event.preventDefault()} onClick={event => { event.stopPropagation(); openPassage(ref); }}
        className="text-left underline decoration-dotted underline-offset-2">
        {current === undefined ? "⚠ " : ""}{embed ? current || passageLabel(ref) : `↗ ${current || passageLabel(ref)}`}
      </button>
    </NodeViewWrapper>
  );
}

export const PassageLink = Node.create({
  name: "passageReference",
  group: "inline",
  inline: true,
  atom: true,
  addAttributes() {
    return {
      href: {
        default: "",
        parseHTML: el => el.getAttribute("data-passage-link"),
        renderHTML: attrs => ({ "data-passage-link": attrs.href }),
      },
      embed: {
        default: false,
        parseHTML: el => el.getAttribute("data-passage-embed") === "true",
        renderHTML: attrs => ({ "data-passage-embed": String(attrs.embed) }),
      },
    };
  },
  parseHTML() { return [{ tag: "span[data-passage-link]" }]; },
  renderHTML({ node, HTMLAttributes }) {
    const ref = parsePassageLink(node.attrs.href);
    return ["span", mergeAttributes(HTMLAttributes, { class: node.attrs.embed ? "sl-passage-embed" : "sl-passage-link" }),
      ref ? passageLabel(ref) : "Unavailable passage"];
  },
  renderText({ node }) {
    const ref = parsePassageLink(node.attrs.href);
    return ref ? passageLabel(ref) : "Unavailable passage";
  },
  addNodeView() { return ReactNodeViewRenderer(PassageNodeView); },
  addProseMirrorPlugins() {
    return [new Plugin({
      props: {
        handlePaste(view, event) {
          const value = event.clipboardData?.getData("text/plain").trim() || "";
          const embed = value.startsWith("!");
          const href = embed ? value.slice(1) : value;
          if (!parsePassageLink(href)) return false;
          const node = view.state.schema.nodes.passageReference.create({ href, embed });
          view.dispatch(view.state.tr.replaceSelectionWith(node).scrollIntoView());
          return true;
        },
      },
    })];
  },
});

function noteKind(id: string): "note" | "archive" {
  return useInvestigationStore.getState().getActiveSession().archives.some(a => a.id === id) ? "archive" : "note";
}

export function toggleNotePassageHighlight(editor: Editor) {
  if (editor.isActive("highlight")) return editor.chain().focus().unsetHighlight().run();
  return editor.chain().focus().setMark("highlight", { passageId: uid("hl"), passageCreated: new Date().toISOString() }).run();
}

export function copyNoteBlock(editor: Editor, cardId: string, embed = false) {
  const { $from } = editor.state.selection;
  for (let depth = $from.depth; depth > 0; depth--) {
    const node = $from.node(depth);
    if (!blockTypes.includes(node.type.name)) continue;
    const id = node.attrs.passageBlock || uid("block");
    if (!node.attrs.passageBlock) editor.view.dispatch(editor.state.tr.setNodeMarkup($from.before(depth), undefined, { ...node.attrs, passageBlock: id }));
    copyPassageWithToast({ kind: noteKind(cardId), cardId, anchorId: id, type: "block", quote: node.textContent }, embed);
    return true;
  }
  toast.info("Place the cursor inside a note paragraph.");
  return false;
}

export function copyNoteHighlight(editor: Editor, cardId: string) {
  const { from, to, empty, $from } = editor.state.selection;
  const markType = editor.state.schema.marks.highlight;
  let mark = $from.marks().find(m => m.type === markType);
  if (!mark && !empty) {
    editor.state.doc.nodesBetween(from, to, node => {
      if (!mark) mark = node.marks.find(m => m.type === markType);
    });
  }
  let id = mark?.attrs.passageId as string | undefined;
  if (!id) {
    if (empty) {
      toast.info("Select text to link as a highlight.");
      return false;
    }
    id = uid("hl");
    editor.view.dispatch(editor.state.tr.addMark(from, to, markType.create({ passageId: id, passageCreated: new Date().toISOString() })));
  }
  const text: string[] = [];
  editor.state.doc.descendants(node => {
    if (node.isText && node.marks.some(m => m.type === markType && m.attrs.passageId === id)) text.push(node.text || "");
  });
  const ref: PassageReference = { kind: noteKind(cardId), cardId, anchorId: id, type: "highlight", quote: text.join("") };
  copyPassageWithToast(ref);
  return true;
}
