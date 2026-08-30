import type { TravelMode } from "@wayfare/contracts";

export interface PlacesTextSearchInput {
  query: string;
  /** F8-05 */
  languageCode: string;
  regionCode: string;
  /** F2.1 step 3: bias toward the target city. */
  locationBias: { center: { lat: number; lng: number }; radiusM: number };
}

export interface ResolvedPlace {
  googlePlaceId: string;
  displayName: string; // displayName.text — native value (F8-05)
  location: { lat: number; lng: number };
  rating: number | null;
  userRatingCount: number | null;
  priceLevel: number | null;
  types: string[];
  regularOpeningHours: Array<{ day: number; open: string; close: string }> | null;
  photoRef: string | null;
  googleMapsUri: string | null;
}

export interface RoutesInput {
  origin: { placeId: string; location?: { lat: number; lng: number } };
  destination: { placeId: string; location?: { lat: number; lng: number } };
  travelMode: Exclude<TravelMode, "INTERCITY">;
  /** F4-03: the estimated arrival clock at this leg, not "now". */
  departureTime: string; // ISO
  languageCode: string;
}

export interface RoutesResult {
  durationSec: number;
  distanceM: number;
  polyline: string | null;
  fare: { currency: string; amount: number } | null; // F4-04: null if absent
  transit: Array<{
    line: string;
    headsign: string;
    from: string;
    to: string;
    numStops: number;
    departureTime: string | null;
    headwayMinutes: number | null;
    color: string | null;
  }>;
}

export interface StaticMapInput {
  size: { width: number; height: number };
  markers: Array<{ lat: number; lng: number; label: string; color: string }>;
  path?: Array<{ lat: number; lng: number }>;
  scale: 1 | 2;
}
