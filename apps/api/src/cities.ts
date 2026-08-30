import { hash01 } from "@wayfare/integrations";
import type { CityRef } from "@wayfare/planning";

/** A few known city centres for `mock` mode / local dev. */
const KNOWN: Record<string, Omit<CityRef, "placeId" | "nights">> = {
  // center + timezone per known city; nights comes from the request
  tokyo: { cityId: "c-tokyo", center: { lat: 35.6762, lng: 139.6503 }, timezone: "Asia/Tokyo" },
  sapporo: { cityId: "c-sapporo", center: { lat: 43.0618, lng: 141.3545 }, timezone: "Asia/Tokyo" },
  furano: { cityId: "c-furano", center: { lat: 43.3423, lng: 142.3831 }, timezone: "Asia/Tokyo" },
  taipei: { cityId: "c-taipei", center: { lat: 25.033, lng: 121.5654 }, timezone: "Asia/Taipei" },
  seoul: { cityId: "c-seoul", center: { lat: 37.5665, lng: 126.978 }, timezone: "Asia/Seoul" },
  bangkok: { cityId: "c-bangkok", center: { lat: 13.7563, lng: 100.5018 }, timezone: "Asia/Bangkok" },
};

/**
 * Resolve requested city placeIds to CityRefs. Production: look up the `cities`
 * table, falling back to Places Details for supported=false destinations.
 */
export async function resolveCities(
  cities: { placeId: string; nights: number }[],
): Promise<CityRef[]> {
  return cities.map((c) => {
    const known = KNOWN[c.placeId.toLowerCase()];
    if (known) return { placeId: c.placeId, nights: c.nights, ...known };
    // deterministic synthetic centre so mock mode still works for any input
    const r = (s: string) => (hash01(s) - 0.5) * 20;
    return {
      placeId: c.placeId,
      nights: c.nights,
      cityId: null,
      center: { lat: 35 + r(c.placeId), lng: 135 + r(`lng${c.placeId}`) },
      timezone: "UTC",
    };
  });
}
