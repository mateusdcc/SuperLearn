export type CardinalSide = "left" | "right" | "top" | "bottom";

export interface BoxRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface AnchorPoint {
  id: string;
  x: number;
  y: number;
  nx: number; // outward unit normal x
  ny: number; // outward unit normal y
}

function getCardinalAnchors(rect: BoxRect): AnchorPoint[] {
  const cx = rect.x + rect.width / 2;
  const cy = rect.y + rect.height / 2;
  return [
    { id: "left", x: rect.x, y: cy, nx: -1, ny: 0 },
    { id: "right", x: rect.x + rect.width, y: cy, nx: 1, ny: 0 },
    { id: "top", x: cx, y: rect.y, nx: 0, ny: -1 },
    { id: "bottom", x: cx, y: rect.y + rect.height, nx: 0, ny: 1 },
  ];
}

function getRowPortAnchors(
  rect: BoxRect,
  prefix: "item" | "out",
  itemId: string,
  rowFraction = 0.5
): AnchorPoint[] {
  const y = rect.y + rect.height * rowFraction;
  return [
    { id: `${prefix}-left-${itemId}`, x: rect.x, y, nx: -1, ny: 0 },
    { id: `${prefix}-right-${itemId}`, x: rect.x + rect.width, y, nx: 1, ny: 0 },
  ];
}

function extractRowPort(
  handleId?: string
): { prefix: "item" | "out"; id: string } | null {
  if (!handleId) return null;
  const m = handleId.match(/^(item|out)-(?:left|right)-(.+)$/);
  return m ? { prefix: m[1] as "item" | "out", id: m[2] } : null;
}

/**
 * Picks the exact (sourceHandle, targetHandle) pair so the arrow travels the
 * shortest possible distance between two cards without crossing back through
 * its own card body. Supports cardinal handles (left/right/top/bottom),
 * per-item Goal handles (item-left-X / item-right-X), and Archive output
 * ports (out-left-X / out-right-X).
 */
export function computeShortestHandles(
  sourceRect: BoxRect,
  targetRect: BoxRect,
  existingSourceHandle?: string,
  existingTargetHandle?: string
): { sourceHandle: string; targetHandle: string; distance: number } {
  const srcPort = extractRowPort(existingSourceHandle);
  const tgtPort = extractRowPort(existingTargetHandle);

  const srcAnchors = srcPort
    ? getRowPortAnchors(sourceRect, srcPort.prefix, srcPort.id)
    : getCardinalAnchors(sourceRect);

  const tgtAnchors = tgtPort
    ? getRowPortAnchors(targetRect, tgtPort.prefix, tgtPort.id)
    : getCardinalAnchors(targetRect);

  let bestSrc = srcAnchors[0].id;
  let bestTgt = tgtAnchors[0].id;
  let bestScore = Infinity;
  let bestDist = Infinity;

  for (const s of srcAnchors) {
    for (const t of tgtAnchors) {
      const dx = t.x - s.x;
      const dy = t.y - s.y;
      const dist = Math.hypot(dx, dy);

      // Penalize handles that exit/enter facing AWAY from the target/source
      // so the bezier curve doesn't fold backwards across its own card
      let penalty = 0;
      if (dist > 1) {
        const ux = dx / dist;
        const uy = dy / dist;
        const srcDot = s.nx * ux + s.ny * uy; // +1 means pointing directly toward target
        const tgtDot = t.nx * -ux + t.ny * -uy; // +1 means facing directly toward source
        if (srcDot < 0) penalty += (1 - srcDot) * 45;
        if (tgtDot < 0) penalty += (1 - tgtDot) * 45;
      }

      const score = dist + penalty;
      if (score < bestScore) {
        bestScore = score;
        bestDist = dist;
        bestSrc = s.id;
        bestTgt = t.id;
      }
    }
  }

  return {
    sourceHandle: bestSrc,
    targetHandle: bestTgt,
    distance: bestDist,
  };
}
