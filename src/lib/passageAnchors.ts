const textBlocks = "p,h1,h2,h3,h4,h5,h6,pre";

/** Assign stable IDs to pre-reference notes on load, preserving all existing IDs. */
export function ensurePassageAnchors(html: string): string {
  if (!html || typeof DOMParser === "undefined") return html;
  const root = new DOMParser().parseFromString(html, "text/html").body;
  let changed = false;
  const assign = (selector: string, attr: string, prefix: string) => {
    const elements = Array.from(root.querySelectorAll(selector));
    const used = new Set(elements.map(el => el.getAttribute(attr)).filter(Boolean));
    elements.forEach((el, index) => {
      if (el.hasAttribute(attr)) return;
      let id = `${prefix}-${index}`;
      while (used.has(id)) id += "-";
      el.setAttribute(attr, id);
      used.add(id);
      changed = true;
    });
  };
  assign(textBlocks, "data-passage-block", "legacy-block");
  assign("mark", "data-passage-highlight", "legacy-hl");
  return changed ? root.innerHTML : html;
}
