import { centroid, haversine, type Pt } from "./geo.js";
import { makeRng } from "./rng.js";

export interface ClusterPoint {
  id: string;
  loc: Pt;
  /** Weekdays (0=Sun..6=Sat) this place is closed — for F2-03. */
  closedWeekdays: number[];
  /** F2-06: user pinned this anchor to a specific day index, else null. */
  fixedDay: number | null;
}

export interface ClusterResult {
  /** point ids grouped by day index (length k). */
  days: string[][];
}

/**
 * F2-01..F2-03 / F2-06: geo clustering into `k` day-groups.
 *  - k-means++ init with a fixed seed (reproducible)
 *  - balance: no group larger than ceil(n/k)+1 (F2-02)
 *  - anchors with a fixed day seed that day's centroid (F2-06)
 *  - cluster→day assignment avoids putting Monday-heavy-closure groups on the
 *    weekday that hurts most (F2-03)
 */
export function clusterByDay(
  points: ClusterPoint[],
  k: number,
  seed: number,
  startWeekday: number | null,
): ClusterResult {
  const n = points.length;
  if (k <= 1 || n <= k) {
    // trivial: spread round-robin
    const days: string[][] = Array.from({ length: Math.max(k, 1) }, () => []);
    points.forEach((p, i) => days[p.fixedDay ?? i % days.length]!.push(p.id));
    return { days };
  }

  const rng = makeRng(seed);
  const locs = points.map((p) => p.loc);

  // --- centroids: fixed-day anchors first, then k-means++ for the rest -------
  const centroids: (Pt | null)[] = new Array(k).fill(null);
  for (const p of points) {
    if (p.fixedDay != null && p.fixedDay < k) centroids[p.fixedDay] = { ...p.loc };
  }
  const freeIdx = centroids
    .map((c, i) => (c == null ? i : -1))
    .filter((i) => i >= 0);
  const chosen: Pt[] = centroids.filter((c): c is Pt => c != null);
  // k-means++ seeding for the free slots
  for (const slot of freeIdx) {
    let pick: Pt;
    if (chosen.length === 0) {
      pick = { ...locs[Math.floor(rng() * n)]! };
    } else {
      const d2 = locs.map((l) => {
        const nearest = Math.min(...chosen.map((c) => haversine(l, c)));
        return nearest * nearest;
      });
      const total = d2.reduce((a, b) => a + b, 0) || 1;
      let r = rng() * total;
      let idx = 0;
      while (idx < n - 1 && (r -= d2[idx]!) > 0) idx++;
      pick = { ...locs[idx]! };
    }
    centroids[slot] = pick;
    chosen.push(pick);
  }

  // --- Lloyd iterations with balancing -------------------------------------
  const maxSize = Math.ceil(n / k) + 1; // F2-02
  let assign = new Array<number>(n).fill(0);
  for (let iter = 0; iter < 50; iter++) {
    const next = assignBalanced(points, centroids as Pt[], maxSize);
    const changed = next.some((v, i) => v !== assign[i]);
    assign = next;
    for (let c = 0; c < k; c++) {
      const members = locs.filter((_, i) => assign[i] === c);
      if (members.length) centroids[c] = centroid(members);
    }
    // honour F2-06 anchors: keep their centroid pinned to the anchor
    for (const p of points) {
      if (p.fixedDay != null && p.fixedDay < k) centroids[p.fixedDay] = { ...p.loc };
    }
    if (!changed && iter > 0) break;
  }

  // --- cluster → day-index assignment, weekday aware (F2-03) ---------------
  const clusterMembers: number[][] = Array.from({ length: k }, () => []);
  assign.forEach((c, i) => clusterMembers[c]!.push(i));

  const dayOrder = weekdayAwareOrder(
    clusterMembers.map((members) =>
      closureProfile(members.map((i) => points[i]!.closedWeekdays)),
    ),
    startWeekday,
    k,
    points,
    assign,
  );

  const days: string[][] = Array.from({ length: k }, () => []);
  dayOrder.forEach((clusterId, dayIndex) => {
    days[dayIndex] = clusterMembers[clusterId]!.map((i) => points[i]!.id);
  });

  // if any anchor ended up on the wrong day, hard-move it
  for (const p of points) {
    if (p.fixedDay == null || p.fixedDay >= k) continue;
    for (let d = 0; d < k; d++) {
      const at = days[d]!.indexOf(p.id);
      if (at >= 0 && d !== p.fixedDay) {
        days[d]!.splice(at, 1);
        days[p.fixedDay]!.push(p.id);
      }
    }
  }
  return { days };
}

/**
 * Balanced assignment: F2-02 caps group size at `maxSize` (= ceil(n/k)+1), but a
 * day with 1–2 stops is a bad itinerary, so we also target *even* sizes. Points
 * are placed nearest-first under a soft cap of ceil(n/k); the cap is raised one
 * seat at a time only when every remaining candidate cluster is full.
 */
function assignBalanced(pts: ClusterPoint[], centroids: Pt[], maxSize: number): number[] {
  const k = centroids.length;
  const counts = new Array<number>(k).fill(0);
  const assign = new Array<number>(pts.length).fill(-1);

  // fixed-day anchors first — they bypass the cap (F2-06)
  const free: number[] = [];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]!;
    if (p.fixedDay != null && p.fixedDay < k) {
      assign[i] = p.fixedDay;
      counts[p.fixedDay]!++;
    } else {
      free.push(i);
    }
  }

  // most-confident points (largest gap to 2nd-nearest centroid) placed first
  free.sort(
    (a, b) => sureness(pts[b]!.loc, centroids) - sureness(pts[a]!.loc, centroids),
  );
  // floor target: fill every cluster to the floor before anyone gets an extra,
  // which keeps the smallest day within 1 of the largest.
  const softCap = Math.max(1, Math.floor(free.length / k));

  for (const i of free) {
    const ranked = centroids
      .map((c, ci) => ({ ci, d: haversine(pts[i]!.loc, c) }))
      .sort((x, y) => x.d - y.d);
    let target =
      ranked.find((r) => counts[r.ci]! < softCap) ??
      ranked.find((r) => counts[r.ci]! < maxSize) ??
      ranked[0]!;
    assign[i] = target.ci;
    counts[target.ci]!++;
  }
  return assign;
}

function sureness(p: Pt, centroids: Pt[]): number {
  const ds = centroids.map((c) => haversine(p, c)).sort((a, b) => a - b);
  return (ds[1] ?? ds[0]!) - ds[0]!;
}

/** fraction of a group's places closed, per weekday. */
function closureProfile(closed: number[][]): number[] {
  const prof = new Array<number>(7).fill(0);
  if (!closed.length) return prof;
  for (const wds of closed) for (const wd of wds) prof[wd]! += 1 / closed.length;
  return prof;
}

/**
 * Greedy: for each day index (→ weekday), pick the remaining cluster with the
 * least closure penalty on that weekday.
 */
function weekdayAwareOrder(
  profiles: number[][],
  startWeekday: number | null,
  k: number,
  _points: ClusterPoint[],
  _assign: number[],
): number[] {
  const remaining = new Set(profiles.map((_, i) => i));
  const order: number[] = [];
  for (let day = 0; day < k; day++) {
    const weekday = startWeekday == null ? null : (startWeekday + day) % 7;
    let best = -1;
    let bestPenalty = Infinity;
    for (const c of remaining) {
      const penalty = weekday == null ? 0 : profiles[c]![weekday]!;
      if (penalty < bestPenalty) {
        bestPenalty = penalty;
        best = c;
      }
    }
    order.push(best);
    remaining.delete(best);
  }
  return order;
}
