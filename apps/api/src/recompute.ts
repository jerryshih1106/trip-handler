import type { PatchDayRequest, TripDay, TripLeg } from "@wayfare/contracts";
import { decideMode, estimateLeg } from "@wayfare/planning";

/**
 * F6-03: apply remove / lock / reorder ops to one day and re-derive the legs
 * locally — no full-trip re-run. Locked items (F6-04) keep their position.
 * Transit is re-estimated cheaply here; a background job upgrades to Routes.
 */
export async function recomputeDay(
  day: TripDay,
  ops: PatchDayRequest["ops"],
): Promise<TripDay> {
  let items = [...day.items];

  for (const op of ops) {
    if (op.op === "remove") {
      items = items.filter((it) => it.seq !== op.seq);
    } else if (op.op === "lock") {
      items = items.map((it) =>
        it.seq === op.seq ? { ...it, locked: op.locked } : it,
      );
    } else if (op.op === "reorder") {
      const bySeq = new Map(items.map((it) => [it.seq, it]));
      const locked = items.filter((it) => it.locked);
      const reordered = op.order
        .map((s) => bySeq.get(s))
        .filter((x): x is (typeof items)[number] => !!x);
      // keep locked items pinned to their original index
      for (const l of locked) {
        const idx = items.findIndex((it) => it.seq === l.seq);
        const cur = reordered.findIndex((it) => it.seq === l.seq);
        if (cur >= 0) reordered.splice(cur, 1);
        reordered.splice(Math.min(idx, reordered.length), 0, l);
      }
      items = reordered;
    }
  }

  items = items.map((it, i) => ({ ...it, seq: i }));

  const legs: TripLeg[] = [];
  for (let i = 0; i < items.length - 1; i++) {
    const a = items[i]!.place?.location;
    const b = items[i + 1]!.place?.location;
    if (!a || !b) continue;
    const { mode } = decideMode(a, b);
    const est = estimateLeg(a, b);
    legs.push({
      fromSeq: i,
      toSeq: i + 1,
      mode,
      durationSec: est.durationSec,
      distanceM: est.distanceM,
      fare: null,
      polyline: null,
      transit: [],
      isEstimated: true,
      warning: { zhTW: "重排後交通為估算，稍後更新", en: "Estimated after edit; will refresh" },
    });
  }

  return { ...day, items, legs };
}
