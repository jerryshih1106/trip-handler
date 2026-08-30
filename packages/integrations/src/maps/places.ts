import { POLICY, guardedCall } from "../base/call.js";
import type { IntegrationContext } from "../base/context.js";
import { MOCK_PRICING, PRICING } from "../base/cost.js";
import { mockResolvePlace } from "./mock.js";
import type { PlacesTextSearchInput, ResolvedPlace } from "./types.js";

const TEXT_SEARCH_URL = "https://places.googleapis.com/v1/places:searchText";

/**
 * L-16: field mask restricted to what the pipeline needs, to stay out of the
 * high-tier Places billing SKU.
 */
const FIELD_MASK = [
  "places.id",
  "places.displayName",
  "places.location",
  "places.rating",
  "places.userRatingCount",
  "places.priceLevel",
  "places.types",
  "places.regularOpeningHours",
  "places.photos",
  "places.googleMapsUri",
].join(",");

export class PlacesClient {
  constructor(private ctx: IntegrationContext) {}

  /** F2.1 step 3 — Text Search with locationBias. Cached site-wide (L-15). */
  async textSearchTop(input: PlacesTextSearchInput): Promise<ResolvedPlace | null> {
    const cacheKey = `places:v1:${input.languageCode}:${input.regionCode}:${input.query.toLowerCase()}`;
    const cached = await this.ctx.cache.get<ResolvedPlace | null>(cacheKey);
    if (cached !== null) return cached;

    this.ctx.ledger.assertUnderCeiling();
    let result: ResolvedPlace | null;

    if (this.ctx.mode === "mock") {
      result = mockResolvePlace(input.query, input.locationBias.center);
    } else {
      const key = this.ctx.keys.googleMapsServerKey;
      if (!key) throw new Error("GOOGLE_MAPS_SERVER_KEY missing in live mode");
      const json = await guardedCall(
        "places.searchText",
        POLICY.maps,
        async (signal) => {
          const res = await fetch(TEXT_SEARCH_URL, {
            method: "POST",
            signal,
            headers: {
              "content-type": "application/json",
              "X-Goog-Api-Key": key,
              "X-Goog-FieldMask": FIELD_MASK,
            },
            body: JSON.stringify({
              textQuery: input.query,
              languageCode: input.languageCode,
              regionCode: input.regionCode,
              locationBias: {
                circle: {
                  center: {
                    latitude: input.locationBias.center.lat,
                    longitude: input.locationBias.center.lng,
                  },
                  radius: input.locationBias.radiusM,
                },
              },
              pageSize: 1,
            }),
          });
          if (!res.ok) throw new Error(`places ${res.status}: ${await res.text()}`);
          return (await res.json()) as { places?: RawPlace[] };
        },
        this.ctx.trace,
      );
      result = json.places?.[0] ? normalize(json.places[0]) : null;
    }

    this.ctx.ledger.add({
      source: "places",
      op: "textSearch",
      usd:
        this.ctx.mode === "mock"
          ? MOCK_PRICING.places.textSearch
          : PRICING.places.textSearch,
      meta: { query: input.query },
    });
    await this.ctx.cache.set(cacheKey, result, 60 * 60 * 24 * 30); // DM-01: 30d
    return result;
  }
}

interface RawPlace {
  id: string;
  displayName?: { text: string };
  location?: { latitude: number; longitude: number };
  rating?: number;
  userRatingCount?: number;
  priceLevel?: string;
  types?: string[];
  regularOpeningHours?: {
    periods?: Array<{
      open: { day: number; hour: number; minute: number };
      close?: { day: number; hour: number; minute: number };
    }>;
  };
  photos?: Array<{ name: string }>;
  googleMapsUri?: string;
}

const PRICE_LEVEL: Record<string, number> = {
  PRICE_LEVEL_FREE: 0,
  PRICE_LEVEL_INEXPENSIVE: 1,
  PRICE_LEVEL_MODERATE: 2,
  PRICE_LEVEL_EXPENSIVE: 3,
  PRICE_LEVEL_VERY_EXPENSIVE: 4,
};

function hhmm(h: number, m: number): string {
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

function normalize(p: RawPlace): ResolvedPlace {
  return {
    googlePlaceId: p.id,
    displayName: p.displayName?.text ?? "",
    location: {
      lat: p.location?.latitude ?? 0,
      lng: p.location?.longitude ?? 0,
    },
    rating: p.rating ?? null,
    userRatingCount: p.userRatingCount ?? null,
    priceLevel: p.priceLevel ? PRICE_LEVEL[p.priceLevel] ?? null : null,
    types: p.types ?? [],
    regularOpeningHours:
      p.regularOpeningHours?.periods?.map((per) => ({
        day: per.open.day,
        open: hhmm(per.open.hour, per.open.minute),
        close: per.close ? hhmm(per.close.hour, per.close.minute) : "23:59",
      })) ?? null,
    photoRef: p.photos?.[0]?.name ?? null,
    googleMapsUri: p.googleMapsUri ?? null,
  };
}
