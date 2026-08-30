import type { TravelMode } from "@wayfare/contracts";
import { haversine, type Pt } from "./geo.js";

/** F4.1 交通模式決策 — chosen from straight-line distance. */
export function decideMode(fromLoc: Pt, toLoc: Pt): {
  mode: TravelMode;
  intercity: boolean;
  quotaCost: number; // F4.1: long moves consume place-slots
} {
  const km = haversine(fromLoc, toLoc) / 1000;
  if (km < 1.0) return { mode: "WALK", intercity: false, quotaCost: 0 };
  if (km <= 25) return { mode: "TRANSIT", intercity: false, quotaCost: 0 };
  if (km <= 120) return { mode: "TRANSIT", intercity: false, quotaCost: 2 };
  return { mode: "INTERCITY", intercity: true, quotaCost: 2 };
}

/** Fallback mode-average speeds for the F2-11 Haversine estimate. */
const AVG_SPEED_MPS: Record<Exclude<TravelMode, "INTERCITY">, number> = {
  WALK: 1.25,
  TRANSIT: 7.5, // ~27 km/h door-to-door incl. waiting
  DRIVE: 9.0,
};

export interface EstimatedLeg {
  mode: TravelMode;
  durationSec: number;
  distanceM: number;
  isEstimated: true;
}

/** F2-11 / AC-05: degrade to distance ÷ average speed when Routes is unavailable. */
export function estimateLeg(fromLoc: Pt, toLoc: Pt): EstimatedLeg {
  const { mode } = decideMode(fromLoc, toLoc);
  const distanceM = haversine(fromLoc, toLoc);
  const speed = mode === "INTERCITY" ? 25 : AVG_SPEED_MPS[mode as Exclude<TravelMode, "INTERCITY">];
  return {
    mode,
    distanceM: Math.round(distanceM),
    durationSec: Math.round((distanceM / speed) * 1.25), // +25% for indirect routing
    isEstimated: true,
  };
}

/**
 * §F4 API 成本紅線: hard cap on Routes calls for one generation.
 *   ceiling = totalPlaces - days + days*2   (the +days*2 covers lodging round-trips)
 */
export function routesCallBudget(totalPlaces: number, days: number): number {
  return Math.max(0, totalPlaces - days + days * 2);
}

export class RoutesBudget {
  private used = 0;
  constructor(private readonly ceiling: number) {}
  get remaining(): number {
    return this.ceiling - this.used;
  }
  /** returns true if a real call is allowed; false → caller must estimate. */
  tryConsume(): boolean {
    if (this.used >= this.ceiling) return false;
    this.used++;
    return true;
  }
}

/** F4-05: intra-city single hop over 75 min → trigger a local rearrange. */
export const INTRACITY_HOP_LIMIT_SEC = 75 * 60;

/** F4-06: a day whose transit time exceeds 35% of its active-hours ceiling. */
export function isMovementHeavy(totalTransitSec: number, activeHoursMax: number): boolean {
  return totalTransitSec > activeHoursMax * 3600 * 0.35;
}
