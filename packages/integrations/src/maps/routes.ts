import { POLICY, guardedCall } from "../base/call.js";
import type { IntegrationContext } from "../base/context.js";
import { MOCK_PRICING, PRICING } from "../base/cost.js";
import { mockRoute } from "./mock.js";
import type { RoutesInput, RoutesResult } from "./types.js";

const ROUTES_URL = "https://routes.googleapis.com/directions/v2:computeRoutes";

const FIELD_MASK = [
  "routes.duration",
  "routes.distanceMeters",
  "routes.polyline.encodedPolyline",
  "routes.travelAdvisory.transitFare",
  "routes.legs.steps.transitDetails",
].join(",");

const GOOGLE_MODE: Record<RoutesInput["travelMode"], string> = {
  WALK: "WALK",
  TRANSIT: "TRANSIT",
  DRIVE: "DRIVE",
};

export class RoutesClient {
  constructor(private ctx: IntegrationContext) {}

  /**
   * F4-01 / F4-07: computeRoutes for one adjacent pair. Cache key is
   * (origin, dest, mode, departure hour) with a 24h TTL.
   */
  async computeRoute(input: RoutesInput): Promise<RoutesResult> {
    const hour = new Date(input.departureTime).getHours();
    const cacheKey = `routes:v1:${input.origin.placeId}:${input.destination.placeId}:${input.travelMode}:${hour}`;
    const cached = await this.ctx.cache.get<RoutesResult>(cacheKey);
    if (cached) return cached;

    this.ctx.ledger.assertUnderCeiling();
    let result: RoutesResult;

    if (this.ctx.mode === "mock") {
      result = mockRoute(input);
    } else {
      const key = this.ctx.keys.googleMapsServerKey;
      if (!key) throw new Error("GOOGLE_MAPS_SERVER_KEY missing in live mode");
      const json = await guardedCall(
        "routes.computeRoutes",
        POLICY.maps,
        async (signal) => {
          const res = await fetch(ROUTES_URL, {
            method: "POST",
            signal,
            headers: {
              "content-type": "application/json",
              "X-Goog-Api-Key": key,
              "X-Goog-FieldMask": FIELD_MASK,
            },
            body: JSON.stringify({
              origin: { placeId: input.origin.placeId },
              destination: { placeId: input.destination.placeId },
              travelMode: GOOGLE_MODE[input.travelMode],
              departureTime: input.departureTime,
              languageCode: input.languageCode,
              ...(input.travelMode === "TRANSIT"
                ? { transitPreferences: { routingPreference: "LESS_WALKING" } }
                : {}),
            }),
          });
          if (!res.ok) throw new Error(`routes ${res.status}: ${await res.text()}`);
          return (await res.json()) as RawRoutes;
        },
        this.ctx.trace,
      );
      result = normalize(json);
    }

    this.ctx.ledger.add({
      source: "routes",
      op: "computeRoutes",
      usd:
        this.ctx.mode === "mock"
          ? input.travelMode === "TRANSIT"
            ? MOCK_PRICING.routes.computeRoutesTransit
            : MOCK_PRICING.routes.computeRoutes
          : input.travelMode === "TRANSIT"
            ? PRICING.routes.computeRoutesTransit
            : PRICING.routes.computeRoutes,
    });
    await this.ctx.cache.set(cacheKey, result, 60 * 60 * 24); // 24h
    return result;
  }
}

interface RawRoutes {
  routes?: Array<{
    duration?: string; // "1234s"
    distanceMeters?: number;
    polyline?: { encodedPolyline?: string };
    travelAdvisory?: { transitFare?: { currencyCode: string; units?: string; nanos?: number } };
    legs?: Array<{
      steps?: Array<{
        transitDetails?: {
          transitLine?: { nameShort?: string; name?: string; color?: string };
          headsign?: string;
          stopDetails?: {
            departureStop?: { name?: string };
            arrivalStop?: { name?: string };
          };
          stopCount?: number;
          localizedValues?: { departureTime?: { time?: { text?: string } } };
        };
      }>;
    }>;
  }>;
}

function normalize(j: RawRoutes): RoutesResult {
  const r = j.routes?.[0];
  const durationSec = r?.duration ? parseInt(r.duration.replace("s", ""), 10) : 0;
  const fareRaw = r?.travelAdvisory?.transitFare;
  const transit: RoutesResult["transit"] = [];
  for (const leg of r?.legs ?? []) {
    for (const step of leg.steps ?? []) {
      const td = step.transitDetails;
      if (!td) continue;
      transit.push({
        line: td.transitLine?.nameShort ?? td.transitLine?.name ?? "",
        headsign: td.headsign ?? "",
        from: td.stopDetails?.departureStop?.name ?? "",
        to: td.stopDetails?.arrivalStop?.name ?? "",
        numStops: td.stopCount ?? 0,
        departureTime: td.localizedValues?.departureTime?.time?.text ?? null,
        headwayMinutes: null,
        color: td.transitLine?.color ?? null,
      });
    }
  }
  return {
    durationSec,
    distanceM: r?.distanceMeters ?? 0,
    polyline: r?.polyline?.encodedPolyline ?? null,
    fare: fareRaw
      ? {
          currency: fareRaw.currencyCode,
          amount:
            Number(fareRaw.units ?? 0) + Number(fareRaw.nanos ?? 0) / 1e9,
        }
      : null, // F4-04
    transit,
  };
}
