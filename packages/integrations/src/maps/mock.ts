import type { ResolvedPlace, RoutesInput, RoutesResult } from "./types.js";

/** Deterministic hash → [0,1). Keeps `mock` mode reproducible (F2-01 spirit). */
export function hash01(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 100000) / 100000;
}

export function mockResolvePlace(
  query: string,
  center: { lat: number; lng: number },
): ResolvedPlace | null {
  const r = hash01(query);
  // ~8% of names "don't exist" so the resolution/backfill path (AC-04) runs.
  if (hash01(`exists:${query}`) < 0.08) return null;
  const jitter = (seed: string) => (hash01(seed) - 0.5) * 0.03; // ~±1.6km
  return {
    googlePlaceId: `mock_${Buffer.from(query).toString("hex").slice(0, 16)}`,
    displayName: query,
    location: { lat: center.lat + jitter(query), lng: center.lng + jitter(`lng${query}`) },
    rating: 3.4 + r * 1.5,
    userRatingCount: Math.floor(40 + r * 4000),
    priceLevel: Math.floor(hash01(`price${query}`) * 4),
    types: ["tourist_attraction", "point_of_interest"],
    regularOpeningHours: Array.from({ length: 7 }, (_, day) => ({
      day,
      open: "09:00",
      // a minority close early enough to create real schedule pressure (step 6)
      close: hash01(`closes${query}`) < 0.1 ? "17:00" : "19:00",
    })),
    photoRef: `mockphoto_${query}`,
    googleMapsUri: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`,
  };
}

export function mockRoute(input: RoutesInput): RoutesResult {
  const seed = `${input.origin.placeId}|${input.destination.placeId}|${input.travelMode}`;
  const r = hash01(seed);
  const base =
    input.travelMode === "WALK"
      ? 600 + r * 900
      : input.travelMode === "DRIVE"
        ? 700 + r * 1600
        : 900 + r * 2400;
  const durationSec = Math.round(base);
  const speedMps = input.travelMode === "WALK" ? 1.3 : 8;
  return {
    durationSec,
    distanceM: Math.round(durationSec * speedMps),
    polyline: null,
    fare:
      input.travelMode === "TRANSIT" && hash01(`fare${seed}`) > 0.2
        ? { currency: "JPY", amount: 210 + Math.floor(hash01(`amt${seed}`) * 6) * 40 }
        : null,
    transit:
      input.travelMode === "TRANSIT"
        ? [
            {
              line: hash01(`line${seed}`) > 0.5 ? "JR函館本線" : "地下鉄南北線",
              headsign: hash01(`hs${seed}`) > 0.5 ? "小樽" : "麻生",
              from: "A駅",
              to: "B駅",
              numStops: 2 + Math.floor(hash01(`stops${seed}`) * 6),
              departureTime: null,
              headwayMinutes: 5 + Math.floor(hash01(`hw${seed}`) * 10),
              color: "#0072bc",
            },
          ]
        : [],
  };
}
