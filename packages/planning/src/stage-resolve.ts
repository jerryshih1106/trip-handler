import type { Place, TripBrief } from "@wayfare/contracts";
import type { PlacesClient, ResolvedPlace } from "@wayfare/integrations";
import type { CityRef } from "./stage-intent.js";
import { haversine } from "./geo.js";
import type { Candidate } from "./stage-nominate.js";

export interface ResolvedCandidate {
  candidate: Candidate;
  place: Place;
}

export interface ResolveOutcome {
  resolved: ResolvedCandidate[];
  failures: string[];
  successRate: number;
}

/** L-06: accept a Places hit only if it falls within 60 km of the city centre. */
const CITY_RADIUS_M = 60_000;

/** F2.1 step 3 — Entity Resolution. Everything factual comes from here (L-04). */
export async function resolveEntities(
  candidates: Candidate[],
  brief: TripBrief,
  cities: CityRef[],
  places: PlacesClient,
): Promise<ResolveOutcome> {
  const resolved: ResolvedCandidate[] = [];
  const failures: string[] = [];
  let attempts = 0;

  for (const cand of candidates) {
    attempts++;
    const city = cities[cand.cityIndex];
    if (!city) {
      failures.push(cand.nameLocal);
      continue;
    }
    const hit = await places.textSearchTop({
      query: cand.nameLocal,
      languageCode: destLanguage(brief.countryCode),
      regionCode: brief.countryCode,
      locationBias: { center: city.center, radiusM: 20_000 },
    });

    if (!hit || !passesQuality(hit) || !withinCity(hit, city.center)) {
      failures.push(cand.nameLocal);
      continue;
    }
    resolved.push({ candidate: cand, place: toPlace(hit, cand, city.cityId) });
  }

  const successRate = attempts === 0 ? 0 : resolved.length / attempts;
  return { resolved, failures, successRate };
}

/** L-04 rating gate: drop `rating < 3.5 && userRatingCount < 50`. */
function passesQuality(p: ResolvedPlace): boolean {
  if (p.rating == null || p.userRatingCount == null) return true;
  return !(p.rating < 3.5 && p.userRatingCount < 50);
}

function withinCity(p: ResolvedPlace, center: { lat: number; lng: number }): boolean {
  return haversine(p.location, center) <= CITY_RADIUS_M;
}

function toPlace(
  hit: ResolvedPlace,
  cand: Candidate,
  cityId: string | null,
): Place {
  return {
    id: hit.googlePlaceId,
    googlePlaceId: hit.googlePlaceId,
    nameLocal: hit.displayName || cand.nameLocal,
    nameZhTw: cand.nameLocal,
    nameEn: cand.nameEn,
    location: hit.location,
    cityId,
    rating: hit.rating,
    userRatingCount: hit.userRatingCount,
    priceLevel: hit.priceLevel,
    openingHours: hit.regularOpeningHours,
    activityTags: cand.activityTags,
    placeFlags: derivePlaceFlags(hit, cand),
    photoRef: hit.photoRef,
    googleMapsUri: hit.googleMapsUri,
  };
}

function derivePlaceFlags(hit: ResolvedPlace, cand: Candidate): Place["placeFlags"] {
  const flags: Place["placeFlags"] = [];
  if (hit.types.some((t) => ["church", "hindu_temple", "mosque", "synagogue", "place_of_worship"].includes(t)))
    flags.push("religious_site");
  if (cand.activityTags.includes("water_sports")) flags.push("outdoor_exposed");
  return [...new Set(flags)];
}

function destLanguage(country: string): string {
  const map: Record<string, string> = { JP: "ja", KR: "ko", TW: "zh-TW", TH: "th", CN: "zh-CN" };
  return map[country] ?? "en";
}

export { destLanguage };
