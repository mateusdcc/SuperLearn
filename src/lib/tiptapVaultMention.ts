import { Node as TiptapNode, mergeAttributes } from "@tiptap/core";

/**
 * Atomic inline TipTap node for vault-wide `@mentions` inside Field Notes and Archive Notes.
 * Backward-compatible with legacy `span[data-archive-mention]` HTML.
 */
export const VaultMentionExtension = TiptapNode.create({
  name: "vaultMention",
  group: "inline",
  inline: true,
  atom: true,
  selectable: false,

  addAttributes() {
    return {
      id: {
        default: "",
        parseHTML: (el) =>
          el.getAttribute("data-vault-mention") ||
          el.getAttribute("data-archive-mention") ||
          "",
        renderHTML: (attrs) => ({
          "data-vault-mention": attrs.id,
          "data-archive-mention": attrs.id,
        }),
      },
      label: {
        default: "",
        parseHTML: (el) =>
          el.getAttribute("data-mention-label") ||
          (el.textContent || "").replace(/^@/, ""),
        renderHTML: (attrs) => ({ "data-mention-label": attrs.label }),
      },
      kind: {
        default: "note",
        parseHTML: (el) => el.getAttribute("data-mention-kind") || "note",
        renderHTML: (attrs) => ({ "data-mention-kind": attrs.kind }),
      },
      caseId: {
        default: "",
        parseHTML: (el) => el.getAttribute("data-mention-case-id") || "",
        renderHTML: (attrs) =>
          attrs.caseId ? { "data-mention-case-id": attrs.caseId } : {},
      },
    };
  },

  parseHTML() {
    return [
      { tag: "span[data-vault-mention]" },
      { tag: "span[data-archive-mention]" },
    ];
  },

  renderHTML({ node, HTMLAttributes }) {
    return [
      "span",
      mergeAttributes(HTMLAttributes, {
        class:
          "sl-vault-mention inline-flex items-center rounded border border-indigo-200/80 bg-indigo-50/90 px-1 py-0 text-[0.92em] font-medium text-indigo-900 cursor-pointer hover:bg-indigo-100 transition-colors",
      }),
      `@${node.attrs.label}`,
    ];
  },

  renderText({ node }) {
    return `@${node.attrs.label}`;
  },
});
