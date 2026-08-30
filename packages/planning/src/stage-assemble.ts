import type { TripBrief, TripDay, TripItem, TripLeg } from "@wayfare/contracts";
import type { RoutesClient } from "@wayfare/integrations";
import { clusterByDay, type ClusterPoint } from "./cluster.js";
import { distanceMatrix } from "./geo.js";
import { orderDay, type RouteNode } from "./route.js";
import { seedFrom } from "./rng.js";
import { fitSchedule } from "./schedule.js";
import type { CityRef } from "./stage-intent.js";
import type { ResolvedCandidate } from "./stage-resolve.js";
import { destLanguage } from "./stage-resolve.js";
import {
  decideMode,
  estimateLeg,
  INTRACITY_HOP_LIMIT_SEC,
  isMovementHeavy,
  RoutesBudget,
} from "./transit.js";

export interface AssembleDeps {
  routes: RoutesClient;
  budget: RoutesBudget;
  tripId: string;
}

export interface AssembleResult {
  days: TripDay[];
  /** ids demoted to standby by schedule fitting (step 6). */
  standby: string[];
}

/**
 * §F2.1 steps 4–6 for one city: cluster → route → transit → schedule-fit.
 * Returns fully-formed TripDay objects ready to stream (F2-08 `day` event).
 */
export async function assembleCity(
  resolved: ResolvedCandidate[],
  city: CityRef,
  brief: TripBrief,
  dayOffset: number,
  firstWeekday: number | null,
  anchors: TripBrief["hardAnchors"],
  deps: AssembleDeps,
): Promise<AssembleResult> {
  const k = city.nights;
  const points: ClusterPoint[] = resolved.map((r) => ({
    id: r.place.googlePlaceId,
    loc: r.place.location,
    closedWeekdays: closedWeekdays(r),
    fixedDay: anchorFixedDay(r, anchors),
  }));

  const { days: grouped } = clusterByDay(
    points,
    k,
    seedFrom(`${deps.tripId}:${city.placeId}`),
    firstWeekday,
  );

  const byId = new Map(resolved.map((r) => [r.place.googlePlaceId, r]));
  // NOTE: lodging base-point (F2-05) is threaded in once the lodging place is
  // resolved upstream; when present it becomes orderDay's fixed lodgingIndex.

  const out: TripDay[] = [];
  const standby: string[] = [];

  for (let d = 0; d < grouped.length; d++) {
    const ids = grouped[d]!;
    const cands = ids.map((id) => byId.get(id)!).filter(Boolean);
    const locs = cands.map((c) => c.place.location);
    const matrix = distanceMatrix(locs);

    const nodes: RouteNode[] = cands.map((_, i) => ({ index: i, fixedSeq: null }));
    const order = cands.length ? orderDay(nodes, { matrix, lodgingIndex: null }) : [];

    const legs: TripLeg[] = [];
    let totalTransitSec = 0;
    for (let i = 0; i < order.length - 1; i++) {
      const from = cands[order[i]!]!;
      const to = cands[order[i + 1]!]!;
      const { mode } = decideMode(from.place.location, to.place.location);
      let leg: TripLeg;

      if (mode !== "WALK" && deps.budget.tryConsume()) {
        try {
          const r = await deps.routes.computeRoute({
            origin: { placeId: from.place.googlePlaceId },
            destination: { placeId: to.place.googlePlaceId },
            travelMode: mode === "INTERCITY" ? "TRANSIT" : mode,
            departureTime: new Date().toISOString(),
            languageCode: destLanguage(brief.countryCode),
          });
          leg = {
            fromSeq: i,
            toSeq: i + 1,
            mode,
            durationSec: r.durationSec,
            distanceM: r.distanceM,
            fare: r.fare,
            polyline: r.polyline,
            transit: r.transit,
            isEstimated: false,
            warning: null,
          };
        } catch {
          leg = estimatedLeg(from, to, i);
        }
      } else if (mode === "WALK") {
        const est = estimateLeg(from.place.location, to.place.location);
        leg = { ...baseLeg(i), mode: "WALK", durationSec: est.durationSec, distanceM: est.distanceM, isEstimated: true };
      } else {
        leg = estimatedLeg(from, to, i);
      }

      // F4-05: over-limit intra-city hop → flag (a full rearrange would re-run
      // orderDay with a penalty; flagged here for the day summary).
      if (!leg.isEstimated && leg.mode !== "INTERCITY" && leg.durationSec > INTRACITY_HOP_LIMIT_SEC) {
        leg.warning = { zhTW: "此段交通偏長", en: "This hop is unusually long" };
      }
      totalTransitSec += leg.durationSec;
      legs.push(leg);
    }

    const weekday = firstWeekday == null ? null : (firstWeekday + dayOffset + d) % 7;
    const fit = fitSchedule(
      order.map((oi) => ({
        placeId: cands[oi]!.place.googlePlaceId,
        durationMin: cands[oi]!.candidate.suggestedMinutes,
        windows: windowsForWeekday(cands[oi]!, weekday),
      })),
      legs.map((l) => ({ durationSec: l.durationSec })),
      brief.dailyStartTime,
      brief.paceProfile.activeHoursMax,
    );
    standby.push(...fit.standby);

    const items: TripItem[] = order.map((oi, seq) => {
      const c = cands[oi]!;
      const f = fit.items[seq]!;
      return {
        seq,
        kind: "place",
        placeId: c.place.googlePlaceId,
        place: c.place,
        name: { zhTW: c.place.nameZhTw, en: c.place.nameEn },
        nameLocal: c.place.nameLocal,
        startTime: f.startTime,
        durationMin: f.durationMin,
        locked: false,
        isAnchor: c.candidate.anchor,
        reason: c.candidate.reason,
        openingWarning: f.openingWarning,
      };
    });

    out.push({
      dayIndex: dayOffset + d,
      date: dateFor(brief.startDate, dayOffset + d),
      cityId: city.cityId,
      theme: { zhTW: "", en: "" }, // filled by narrative stage
      items: items.filter((it) => !fit.items[it.seq]!.demoted),
      legs,
      status: "ok",
      movementHeavy: isMovementHeavy(totalTransitSec, brief.paceProfile.activeHoursMax),
    });
  }

  return { days: out, standby };

  function estimatedLeg(from: ResolvedCandidate, to: ResolvedCandidate, i: number): TripLeg {
    const est = estimateLeg(from.place.location, to.place.location);
    return {
      ...baseLeg(i),
      mode: est.mode,
      durationSec: est.durationSec,
      distanceM: est.distanceM,
      isEstimated: true,
      warning: { zhTW: "時間為估算", en: "Time is estimated" },
    };
  }
}

function baseLeg(i: number): TripLeg {
  return {
    fromSeq: i,
    toSeq: i + 1,
    mode: "WALK",
    durationSec: 0,
    distanceM: 0,
    fare: null,
    polyline: null,
    transit: [],
    isEstimated: false,
    warning: null,
  };
}

function closedWeekdays(r: ResolvedCandidate): number[] {
  const oh = r.place.openingHours;
  if (!oh) return [];
  const open = new Set(oh.map((w) => w.day));
  return [0, 1, 2, 3, 4, 5, 6].filter((d) => !open.has(d));
}

function windowsForWeekday(
  r: ResolvedCandidate,
  weekday: number | null,
): Array<{ open: string; close: string }> | null {
  if (weekday == null || !r.place.openingHours) return null;
  const w = r.place.openingHours.filter((h) => h.day === weekday);
  return w.length ? w.map((h) => ({ open: h.open, close: h.close })) : [{ open: "00:00", close: "00:00" }];
}

function anchorFixedDay(
  r: ResolvedCandidate,
  anchors: TripBrief["hardAnchors"],
): number | null {
  const a = anchors.find(
    (x) => (x.nameLocal ?? x.rawText) === r.candidate.nameLocal,
  );
  return a?.fixedDayIndex ?? null;
}

function dateFor(start: string | null, dayIndex: number): string | null {
  if (!start) return null;
  const d = new Date(start);
  d.setUTCDate(d.getUTCDate() + dayIndex);
  return d.toISOString().slice(0, 10);
}
