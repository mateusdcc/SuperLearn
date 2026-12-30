export interface SourceSelection {
  text: string;
  occurrence?: number;
  stackEntryId?: string;
}

/** Resolve the occurrence from the rendered reader, including repeated text. */
export function readSourceSelection(): SourceSelection {
  const selection = window.getSelection();
  const text = selection?.toString().trim().slice(0, 600) || "";
  if (!text || !selection?.rangeCount) return { text };
  const range = selection.getRangeAt(0);
  const parent = range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement;
  const stackEntryId = parent?.closest("[data-passage-stack-entry]")?.getAttribute("data-passage-stack-entry") || undefined;
  const root = parent?.closest("[data-passage-source-text]");
  if (!root) return { text, stackEntryId };
  const preceding = document.createRange();
  preceding.selectNodeContents(root);
  preceding.setEnd(range.startContainer, range.startOffset);
  const needle = text.replace(/\s+/g, " ").toLowerCase();
  const before = preceding.toString().replace(/\s+/g, " ").toLowerCase();
  return { text, occurrence: before.split(needle).length - 1, stackEntryId };
}
