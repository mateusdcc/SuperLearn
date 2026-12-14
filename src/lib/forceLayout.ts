import { CanvasCardLayout, EvidenceEdge } from "@/types/investigation";

interface LayoutNode {
  id: string;
  w: number;
  h: number;
  origX: number;
  origY: number;
  groupId?: string;
}

/**
 * Sequential Left-to-Right Layered Tree Layout (Sugiyama-inspired DAG flow).
 *
 * Knowledge is read sequentially from premise (left) to derivation/branches (right):
 *  1. Partition cards into weakly connected components (primary tree first).
 *  2. Break any directed cycles safely via DFS so cyclic maps never stall.
 *  3. Assign each node its longest-path topological column from starting roots
 *     (every forward arrow flows strictly left -> right: source.x < target.x).
 *  4. Minimize crossings via forward/backward barycenter ordering and vertically
 *     center parents relative to their branches with strict zero-overlap packing.
 */
export function computeForceLayout(
  cardIds: string[],
  layouts: Record<string, CanvasCardLayout>,
  edges: EvidenceEdge[],
  options?: { repulsion?: number; springGap?: number }
): Record<string, { x: number; y: number }> {
  if (cardIds.length === 0) return {};

  const colGap = Math.max(72, Math.round(options?.springGap ?? 104));
  const rowGap = 36;
  const componentGap = 76;
  const marginX = 60;
  const marginY = 60;

  const nodes = new Map<string, LayoutNode>();
  for (const id of cardIds) {
    const l = layouts[id];
    nodes.set(id, {
      id,
      w: l?.width || 340,
      h: l?.collapsed ? 86 : l?.height || 280,
      origX: l?.x ?? 0,
      origY: l?.y ?? 0,
      groupId: l?.groupId,
    });
  }

  // Deduplicate valid directed edges between cards
  const dirEdges: { source: string; target: string }[] = [];
  const edgeKeys = new Set<string>();
  const undirected = new Map<string, Set<string>>();
  for (const id of cardIds) undirected.set(id, new Set());

  for (const e of edges) {
    if (!nodes.has(e.source) || !nodes.has(e.target) || e.source === e.target) {
      continue;
    }
    const key = `${e.source}->${e.target}`;
    if (edgeKeys.has(key)) continue;
    edgeKeys.add(key);
    dirEdges.push({ source: e.source, target: e.target });
    undirected.get(e.source)!.add(e.target);
    undirected.get(e.target)!.add(e.source);
  }

  // 1. Find Weakly Connected Components (WCCs)
  const visitedWcc = new Set<string>();
  const components: string[][] = [];
  for (const id of cardIds) {
    if (visitedWcc.has(id)) continue;
    const comp: string[] = [];
    const queue = [id];
    visitedWcc.add(id);
    while (queue.length > 0) {
      const cur = queue.shift()!;
      comp.push(cur);
      for (const nb of undirected.get(cur) || []) {
        if (!visitedWcc.has(nb)) {
          visitedWcc.add(nb);
          queue.push(nb);
        }
      }
    }
    components.push(comp);
  }

  // Separate connected trees from standalone unlinked singletons
  const linkedComponents = components
    .filter((c) => c.length > 1)
    .sort((a, b) => {
      if (b.length !== a.length) return b.length - a.length;
      const ay = Math.min(...a.map((id) => nodes.get(id)!.origY));
      const by = Math.min(...b.map((id) => nodes.get(id)!.origY));
      return ay - by;
    });

  const singletons = components
    .filter((c) => c.length === 1)
    .map((c) => c[0])
    .sort((a, b) => {
      const na = nodes.get(a)!;
      const nb = nodes.get(b)!;
      return na.origX - nb.origX || na.origY - nb.origY;
    });

  const result: Record<string, { x: number; y: number }> = {};
  let cursorCompY = marginY;

  for (const comp of linkedComponents) {
    const compSet = new Set(comp);
    const compEdges = dirEdges.filter(
      (e) => compSet.has(e.source) && compSet.has(e.target)
    );

    const outAdj = new Map<string, string[]>();
    const inDegRaw = new Map<string, number>();
    for (const id of comp) {
      outAdj.set(id, []);
      inDegRaw.set(id, 0);
    }
    for (const e of compEdges) {
      outAdj.get(e.source)!.push(e.target);
      inDegRaw.set(e.target, (inDegRaw.get(e.target) || 0) + 1);
    }

    // 2. Break any directed cycles via DFS starting from natural roots (lowest inDegree, leftmost X)
    const dfsOrder = [...comp].sort((a, b) => {
      const da = inDegRaw.get(a) || 0;
      const db = inDegRaw.get(b) || 0;
      if (da !== db) return da - db;
      const na = nodes.get(a)!;
      const nb = nodes.get(b)!;
      return na.origX - nb.origX || na.origY - nb.origY;
    });

    const color = new Map<string, 0 | 1 | 2>(); // 0=white, 1=visiting, 2=done
    const dagEdges: { source: string; target: string }[] = [];

    const dfs = (u: string) => {
      color.set(u, 1);
      const children = [...(outAdj.get(u) || [])].sort(
        (a, b) => nodes.get(a)!.origY - nodes.get(b)!.origY
      );
      for (const v of children) {
        const c = color.get(v) || 0;
        if (c === 1) {
          // Back-edge creating a cycle: skip in rank DAG so tree remains strictly left-to-right
          continue;
        }
        dagEdges.push({ source: u, target: v });
        if (c === 0) dfs(v);
      }
      color.set(u, 2);
    };

    for (const id of dfsOrder) {
      if ((color.get(id) || 0) === 0) dfs(id);
    }

    // 3. Longest-path topological column ranking (Column 0 = starting premises -> Right)
    const parents = new Map<string, string[]>();
    const children = new Map<string, string[]>();
    const inDeg = new Map<string, number>();
    for (const id of comp) {
      parents.set(id, []);
      children.set(id, []);
      inDeg.set(id, 0);
    }
    for (const e of dagEdges) {
      children.get(e.source)!.push(e.target);
      parents.get(e.target)!.push(e.source);
      inDeg.set(e.target, (inDeg.get(e.target) || 0) + 1);
    }

    const col = new Map<string, number>();
    const topoQueue: string[] = [];
    for (const id of dfsOrder) {
      if ((inDeg.get(id) || 0) === 0) {
        col.set(id, 0);
        topoQueue.push(id);
      }
    }

    const topoSorted: string[] = [];
    while (topoQueue.length > 0) {
      const u = topoQueue.shift()!;
      topoSorted.push(u);
      const uCol = col.get(u) || 0;
      for (const v of children.get(u) || []) {
        col.set(v, Math.max(col.get(v) || 0, uCol + 1));
        const nextDeg = (inDeg.get(v) || 1) - 1;
        inDeg.set(v, nextDeg);
        if (nextDeg === 0) topoQueue.push(v);
      }
    }

    for (const id of comp) {
      if (!col.has(id)) col.set(id, 0);
    }

    const maxCol = Math.max(...comp.map((id) => col.get(id) || 0));
    const columns: string[][] = Array.from({ length: maxCol + 1 }, () => []);
    for (const id of comp) {
      columns[col.get(id) || 0].push(id);
    }

    // Initial vertical ordering in each column by original Y (and group cohesion)
    for (const list of columns) {
      list.sort((a, b) => {
        const na = nodes.get(a)!;
        const nb = nodes.get(b)!;
        return na.origY - nb.origY || na.origX - nb.origX;
      });
    }

    // 4. Barycenter crossing minimization sweeps (left -> right and right -> left)
    const orderIndex = new Map<string, number>();
    const refreshOrderIndex = () => {
      for (const list of columns) {
        list.forEach((id, idx) => orderIndex.set(id, idx));
      }
    };
    refreshOrderIndex();

    for (let sweep = 0; sweep < 3; sweep++) {
      // Forward pass: order each column by mean parent index
      for (let c = 1; c <= maxCol; c++) {
        columns[c].sort((a, b) => {
          const pa = parents.get(a) || [];
          const pb = parents.get(b) || [];
          const avgA =
            pa.length > 0
              ? pa.reduce((s, p) => s + (orderIndex.get(p) ?? 0), 0) / pa.length
              : orderIndex.get(a) ?? 0;
          const avgB =
            pb.length > 0
              ? pb.reduce((s, p) => s + (orderIndex.get(p) ?? 0), 0) / pb.length
              : orderIndex.get(b) ?? 0;
          if (Math.abs(avgA - avgB) > 0.01) return avgA - avgB;
          return nodes.get(a)!.origY - nodes.get(b)!.origY;
        });
        refreshOrderIndex();
      }
      // Backward pass: order each column by mean child index
      for (let c = maxCol - 1; c >= 0; c--) {
        columns[c].sort((a, b) => {
          const ca = children.get(a) || [];
          const cb = children.get(b) || [];
          const avgA =
            ca.length > 0
              ? ca.reduce((s, ch) => s + (orderIndex.get(ch) ?? 0), 0) /
                ca.length
              : orderIndex.get(a) ?? 0;
          const avgB =
            cb.length > 0
              ? cb.reduce((s, ch) => s + (orderIndex.get(ch) ?? 0), 0) /
                cb.length
              : orderIndex.get(b) ?? 0;
          if (Math.abs(avgA - avgB) > 0.01) return avgA - avgB;
          return nodes.get(a)!.origY - nodes.get(b)!.origY;
        });
        refreshOrderIndex();
      }
    }

    // 5. Compute column X coordinates (strictly left -> right with clean reading channel)
    const colX: number[] = [];
    let curX = marginX;
    for (let c = 0; c <= maxCol; c++) {
      colX[c] = curX;
      const colMaxW = Math.max(
        300,
        ...columns[c].map((id) => nodes.get(id)!.w)
      );
      curX += colMaxW + colGap;
    }

    // 6. Compute tree-centered Y coordinates with guaranteed zero overlap per column
    const yPos = new Map<string, number>();

    const packColumn = (c: number, desiredCenter: Map<string, number>) => {
      const list = columns[c];
      if (list.length === 0) return;
      // Place each node at desired top, pushing down whenever overlapping previous sibling
      let prevBottom = -Infinity;
      for (const id of list) {
        const h = nodes.get(id)!.h;
        const center = desiredCenter.get(id);
        let top = center !== undefined ? center - h / 2 : prevBottom + rowGap;
        if (!Number.isFinite(top)) top = 0;
        if (prevBottom !== -Infinity && top < prevBottom + rowGap) {
          top = prevBottom + rowGap;
        }
        yPos.set(id, top);
        prevBottom = top + h;
      }

      // Gentle upward pull when multiple nodes got pushed below their ideal mean
      const idealShift =
        list.reduce((sum, id) => {
          const dc = desiredCenter.get(id);
          if (dc === undefined) return sum;
          const curCenter = yPos.get(id)! + nodes.get(id)!.h / 2;
          return sum + (dc - curCenter);
        }, 0) / list.length;

      if (Math.abs(idealShift) > 1 && Number.isFinite(idealShift)) {
        for (const id of list) {
          yPos.set(id, yPos.get(id)! + idealShift);
        }
      }
    };

    // Initial stack for column 0
    {
      const desired0 = new Map<string, number>();
      let cursor = 0;
      for (const id of columns[0]) {
        const h = nodes.get(id)!.h;
        desired0.set(id, cursor + h / 2);
        cursor += h + rowGap;
      }
      packColumn(0, desired0);
    }

    // Forward pass: align each child with the average vertical center of its parents
    for (let c = 1; c <= maxCol; c++) {
      const desired = new Map<string, number>();
      let fallbackCursor = 0;
      for (const id of columns[c]) {
        const ps = parents.get(id) || [];
        const h = nodes.get(id)!.h;
        if (ps.length > 0) {
          const meanParentCenter =
            ps.reduce((s, p) => s + yPos.get(p)! + nodes.get(p)!.h / 2, 0) /
            ps.length;
          desired.set(id, meanParentCenter);
        } else {
          desired.set(id, fallbackCursor + h / 2);
          fallbackCursor += h + rowGap;
        }
      }
      packColumn(c, desired);
    }

    // Backward pass: center each parent gracefully on its downstream branch of children
    for (let c = maxCol - 1; c >= 0; c--) {
      const desired = new Map<string, number>();
      for (const id of columns[c]) {
        const ch = children.get(id) || [];
        if (ch.length > 0) {
          const minTop = Math.min(...ch.map((cid) => yPos.get(cid)!));
          const maxBot = Math.max(
            ...ch.map((cid) => yPos.get(cid)! + nodes.get(cid)!.h)
          );
          desired.set(id, (minTop + maxBot) / 2);
        } else {
          desired.set(id, yPos.get(id)! + nodes.get(id)!.h / 2);
        }
      }
      packColumn(c, desired);
    }

    // Normalize this component vertically starting at cursorCompY
    const minY = Math.min(...comp.map((id) => yPos.get(id)!));
    let maxBottom = cursorCompY;
    for (let c = 0; c <= maxCol; c++) {
      for (const id of columns[c]) {
        const ny = Math.round(yPos.get(id)! - minY + cursorCompY);
        result[id] = { x: Math.round(colX[c]), y: ny };
        maxBottom = Math.max(maxBottom, ny + nodes.get(id)!.h);
      }
    }

    cursorCompY = maxBottom + componentGap;
  }

  // Place any unlinked standalone cards in a clean left-to-right row underneath
  if (singletons.length > 0) {
    let sx = marginX;
    for (const id of singletons) {
      const n = nodes.get(id)!;
      result[id] = { x: Math.round(sx), y: Math.round(cursorCompY) };
      sx += n.w + colGap;
    }
  }

  return result;
}
