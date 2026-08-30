/**
 * F2-04: intra-day ordering. Nearest-neighbour initial tour, then 2-opt until
 * convergence or 200 iterations. F2-05: when a lodging base point exists it is
 * the fixed first and last stop of the day.
 */
export interface RouteNode {
  index: number; // index into the caller's distance matrix
  /** F2-06: anchor with a fixed position in the day's sequence. */
  fixedSeq: number | null;
}

export interface RouteOptions {
  /** matrix[i][j] = cost from node i to node j (metres or seconds). */
  matrix: number[][];
  /** matrix index of the lodging start/end node, or null (F2-05). */
  lodgingIndex: number | null;
  maxIterations?: number;
}

export function orderDay(nodes: RouteNode[], opts: RouteOptions): number[] {
  const { matrix, lodgingIndex } = opts;
  const maxIter = opts.maxIterations ?? 200;
  const movable = nodes.filter((n) => n.fixedSeq == null).map((n) => n.index);
  const fixed = nodes
    .filter((n) => n.fixedSeq != null)
    .sort((a, b) => a.fixedSeq! - b.fixedSeq!);

  // nearest-neighbour over movable nodes, starting from lodging or first node
  let start = lodgingIndex ?? movable[0] ?? nodes[0]?.index ?? 0;
  const visited = new Set<number>([start]);
  let tour: number[] = [start];
  let current = start;
  while (visited.size < movable.length + (lodgingIndex == null ? 0 : 1)) {
    let best = -1;
    let bestD = Infinity;
    for (const cand of movable) {
      if (visited.has(cand)) continue;
      const d = matrix[current]![cand]!;
      if (d < bestD) {
        bestD = d;
        best = cand;
      }
    }
    if (best < 0) break;
    visited.add(best);
    tour.push(best);
    current = best;
  }
  // drop the lodging from the interior; we re-add as endpoints below
  if (lodgingIndex != null) tour = tour.filter((x) => x !== lodgingIndex);

  // splice fixed-sequence anchors back in at their requested positions
  for (const f of fixed) {
    const pos = Math.min(Math.max(f.fixedSeq!, 0), tour.length);
    tour.splice(pos, 0, f.index);
  }

  tour = twoOpt(tour, matrix, maxIter, lodgingIndex);

  if (lodgingIndex != null) return [lodgingIndex, ...tour, lodgingIndex];
  return tour;
}

function pathCost(
  order: number[],
  m: number[][],
  lodging: number | null,
): number {
  const seq = lodging != null ? [lodging, ...order, lodging] : order;
  let c = 0;
  for (let i = 0; i < seq.length - 1; i++) c += m[seq[i]!]![seq[i + 1]!]!;
  return c;
}

function twoOpt(
  order: number[],
  m: number[][],
  maxIter: number,
  lodging: number | null,
): number[] {
  let best = order.slice();
  let bestCost = pathCost(best, m, lodging);
  let improved = true;
  let iter = 0;
  while (improved && iter < maxIter) {
    improved = false;
    for (let i = 0; i < best.length - 1; i++) {
      for (let j = i + 1; j < best.length; j++) {
        iter++;
        if (iter >= maxIter) break;
        const cand = best.slice(0, i).concat(best.slice(i, j + 1).reverse(), best.slice(j + 1));
        const cost = pathCost(cand, m, lodging);
        if (cost + 1e-6 < bestCost) {
          best = cand;
          bestCost = cost;
          improved = true;
        }
      }
    }
  }
  return best;
}
