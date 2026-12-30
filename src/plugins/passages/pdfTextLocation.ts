import type { PassageReference } from "@/types/passages";

/** Match the same whitespace-normalized text stream used by PDF search. */
export function locatePdfText(page: HTMLElement, ref: PassageReference): HTMLElement[] {
  if (ref.offset === undefined || !ref.length) return [];
  const layer = page.querySelector<HTMLElement>('[data-testid="pdf-text-layer"]');
  if (!layer) return [];
  const positions: ({ node: Text; offset: number } | null)[] = [];
  let whitespace = true;
  for (const span of Array.from(layer.querySelectorAll("span"))) {
    const node = span.firstChild;
    if (!(node instanceof Text)) continue;
    // The search joins text items with one space.
    if (!whitespace) { positions.push(null); whitespace = true; }
    for (let offset = 0; offset < node.length; offset++) {
      if (/\s/.test(node.data[offset])) {
        if (!whitespace) { positions.push({ node, offset }); whitespace = true; }
      } else {
        positions.push({ node, offset });
        whitespace = false;
      }
    }
  }
  const matches = positions.slice(ref.offset, ref.offset + ref.length);
  const ranges = new Map<Text, { start: number; end: number }>();
  for (const match of matches) {
    if (!match) continue;
    const existing = ranges.get(match.node);
    if (existing) existing.end = match.offset + 1;
    else ranges.set(match.node, { start: match.offset, end: match.offset + 1 });
  }
  const layerBounds = layer.getBoundingClientRect();
  if (!layerBounds.width || !layerBounds.height) return [];
  const markers: HTMLElement[] = [];
  for (const [node, offsets] of ranges) {
    const range = document.createRange();
    range.setStart(node, offsets.start);
    range.setEnd(node, offsets.end);
    for (const rect of Array.from(range.getClientRects())) {
      const marker = document.createElement("div");
      marker.dataset.passageLocated = "true";
      marker.className = "pointer-events-none absolute bg-indigo-300/30";
      Object.assign(marker.style, {
        left: `${(rect.left - layerBounds.left) / layerBounds.width * 100}%`,
        top: `${(rect.top - layerBounds.top) / layerBounds.height * 100}%`,
        width: `${rect.width / layerBounds.width * 100}%`,
        height: `${rect.height / layerBounds.height * 100}%`,
      });
      layer.append(marker);
      markers.push(marker);
    }
  }
  return markers;
}
