import { mergeAttributes, Node } from "@tiptap/core";
import { resolveVaultAssetUrl } from "@/services/tauriBridge";

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    vaultImage: {
      setVaultImage: (options: {
        src: string;
        alt?: string;
        title?: string;
      }) => ReturnType;
    };
  }
}

export const VaultImageExtension = Node.create({
  name: "vaultImage",
  group: "block",
  draggable: true,
  atom: true,

  addAttributes() {
    return {
      src: {
        default: null,
        parseHTML: (element) =>
          element.getAttribute("data-vault-src") || element.getAttribute("src"),
      },
      alt: {
        default: null,
      },
      title: {
        default: null,
      },
    };
  },

  parseHTML() {
    return [{ tag: "img[src]" }];
  },

  renderHTML({ HTMLAttributes }) {
    const rawSrc = typeof HTMLAttributes.src === "string" ? HTMLAttributes.src : "";
    const resolvedSrc = resolveVaultAssetUrl(rawSrc);
    return [
      "img",
      mergeAttributes(HTMLAttributes, {
        src: resolvedSrc,
        "data-vault-src": rawSrc,
        class: "sl-note-image",
      }),
    ];
  },

  addCommands() {
    return {
      setVaultImage:
        (options) =>
        ({ commands }) => {
          return commands.insertContent({
            type: this.name,
            attrs: options,
          });
        },
    };
  },
});
