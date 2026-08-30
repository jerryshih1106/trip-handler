import { z } from "zod";
import { activityTag, placeFlag } from "./activity-tags.js";
import { clockTime, localizedText } from "./common.js";

export const latLng = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});
export type LatLng = z.infer<typeof latLng>;

/**
 * A resolved place. Every fact here comes from Google Places (New) — never from
 * the LLM (L-04). Cached site-wide in the `places` table (§5.1) keyed by
 * google_place_id to amortise Places cost across trips.
 */
export const place = z.object({
  id: z.string(),
  googlePlaceId: z.string(),
  nameLocal: z.string(), // F8-04: local-language name, always shown as subtitle
  nameZhTw: z.string(),
  nameEn: z.string(),
  location: latLng,
  cityId: z.string().nullable(),
  rating: z.number().min(0).max(5).nullable(),
  userRatingCount: z.number().int().min(0).nullable(),
  priceLevel: z.number().int().min(0).max(4).nullable(),
  openingHours: z
    .array(
      z.object({
        // 0=Sunday … 6=Saturday
        day: z.number().int().min(0).max(6),
        open: clockTime,
        close: clockTime,
      }),
    )
    .nullable(),
  activityTags: z.array(activityTag),
  placeFlags: z.array(placeFlag),
  photoRef: z.string().nullable(),
  googleMapsUri: z.string().nullable(), // F3-08 deep link
});
export type Place = z.infer<typeof place>;

export const travelMode = z.enum(["WALK", "TRANSIT", "DRIVE", "INTERCITY"]);
export type TravelMode = z.infer<typeof travelMode>;

export const fare = z.object({
  currency: z.string().length(3),
  amount: z.number().min(0),
});

/** F4-02: per-boarding transit detail. */
export const transitStep = z.object({
  line: z.string(),
  headsign: z.string(),
  from: z.string(),
  to: z.string(),
  numStops: z.number().int().min(0),
  departureTime: clockTime.nullable(),
  headwayMinutes: z.number().int().nullable(),
  color: z.string().nullable(), // official line colour (F3-03)
});

/** trip_legs (§5.1) — one adjacent-pair hop. */
export const tripLeg = z.object({
  fromSeq: z.number().int(),
  toSeq: z.number().int(),
  mode: travelMode,
  durationSec: z.number().int().min(0),
  distanceM: z.number().int().min(0),
  fare: fare.nullable(), // F4-04: null → UI shows "票價未提供", never LLM-filled
  polyline: z.string().nullable(),
  transit: z.array(transitStep).default([]),
  isEstimated: z.boolean(), // F2-11 / AC-05
  warning: localizedText.nullable(), // F4-05 over-threshold hop
});
export type TripLeg = z.infer<typeof tripLeg>;

export const itemKind = z.enum(["place", "meal", "transfer"]);

/** trip_items (§5.1). */
export const tripItem = z.object({
  seq: z.number().int().min(0),
  kind: itemKind,
  placeId: z.string(),
  place: place.optional(),
  name: localizedText, // resolved display name by locale
  nameLocal: z.string(),
  startTime: clockTime,
  durationMin: z.number().int().min(0),
  locked: z.boolean().default(false), // F6-04
  isAnchor: z.boolean().default(false), // AC-02 「你的指定」
  reason: localizedText, // recommendation rationale
  openingWarning: localizedText.nullable(), // F2.1 step 6 unresolved conflict
});
export type TripItem = z.infer<typeof tripItem>;

export const dayStatus = z.enum(["ok", "degraded"]); // trip_days.status

export const tripDay = z.object({
  dayIndex: z.number().int().min(0),
  date: z.string().date().nullable(),
  cityId: z.string().nullable(),
  theme: localizedText,
  items: z.array(tripItem),
  legs: z.array(tripLeg),
  status: dayStatus,
  movementHeavy: z.boolean().default(false), // F4-06
});
export type TripDay = z.infer<typeof tripDay>;

/* ------------------------------- checklist -------------------------------- */

export const checklistCategory = z.enum([
  "documents", // 證件與金錢
  "clothing", // 衣物
  "electronics", // 電子與電力
  "health", // 藥品與健康
  "gear", // 活動專用裝備
  "other", // 其他
]);
export type ChecklistCategory = z.infer<typeof checklistCategory>;

export const checklistPriority = z.enum(["critical", "recommended", "optional"]);
export type ChecklistPriority = z.infer<typeof checklistPriority>;

export const checklistSource = z.enum(["rule", "llm"]); // F5-03

export const checklistItem = z.object({
  id: z.string(),
  category: checklistCategory,
  label: localizedText,
  reason: localizedText, // F5-03: every item carries a reason
  priority: checklistPriority,
  source: checklistSource,
  ruleId: z.string().nullable(),
  checked: z.boolean().default(false), // trip_checklist_state
});
export type ChecklistItem = z.infer<typeof checklistItem>;

export const noticeScope = z.enum(["trip", "day", "item"]);
export const noticeSeverity = z.enum(["info", "warn", "critical"]);

export const tripNotice = z.object({
  id: z.string(),
  scope: noticeScope,
  scopeId: z.string().nullable(),
  severity: noticeSeverity,
  text: localizedText,
  source: checklistSource,
});
export type TripNotice = z.infer<typeof tripNotice>;

export const tripStatus = z.enum([
  "generating",
  "ready",
  "partial", // some days degraded
  "failed",
]);

/** GET /trips/:id — the whole itinerary (§6.1). */
export const trip = z.object({
  id: z.string(),
  ownerType: z.enum(["user", "guest"]),
  title: localizedText,
  status: tripStatus,
  locale: z.enum(["zh-TW", "en"]),
  countryCode: z.string().length(2),
  startDate: z.string().date().nullable(),
  days: z.array(tripDay),
  checklist: z.array(checklistItem),
  notices: z.array(tripNotice),
  shareSlug: z.string().nullable(),
  expiresAt: z.string().datetime().nullable(),
  costUsd: z.number().nullable(),
});
export type Trip = z.infer<typeof trip>;
