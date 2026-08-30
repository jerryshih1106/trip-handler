import { z } from "zod";
import { activityTag, companion } from "./activity-tags.js";
import { clockTime, countryCode, locale, pace } from "./common.js";

/** §6.2 POST /trips request body. */
export const createTripRequest = z
  .object({
    countryCode,
    cities: z
      .array(
        z.object({
          placeId: z.string().min(1),
          nights: z.number().int().min(1).max(14),
        }),
      )
      .min(1)
      .max(4), // F1-02: 1–4 cities
    dateMode: z.enum(["days", "dates"]),
    days: z.number().int().min(1).max(14).optional(),
    startDate: z.string().date().optional(),
    endDate: z.string().date().optional(),
    pace: pace.default("standard"),
    activityTags: z.array(activityTag).default([]),
    companions: z.array(companion).default([]),
    extraRequests: z.string().max(300).default(""), // F1-04
    lodging: z
      .array(
        z.object({
          cityIndex: z.number().int().min(0),
          placeId: z.string().min(1),
        }),
      )
      .default([]),
    locale: locale.default("zh-TW"),
  })
  .superRefine((v, ctx) => {
    // F1-03: exactly one of days / (startDate,endDate) per dateMode.
    if (v.dateMode === "days" && v.days == null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["days"],
        message: "days is required when dateMode=days",
      });
    }
    if (v.dateMode === "dates" && (!v.startDate || !v.endDate)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["startDate"],
        message: "startDate and endDate are required when dateMode=dates",
      });
    }
    const totalDays = tripDaysOf(v);
    if (totalDays != null) {
      // F1-08: days must exceed cityCount * 1 — at least 1 day per city.
      if (totalDays < v.cities.length) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["days"],
          message: "每座城市至少需要 1 天 / each city needs at least 1 day",
        });
      }
      // F1-02: when multi-city, per-city nights sum must equal total days.
      if (v.cities.length > 1) {
        const sum = v.cities.reduce((a, c) => a + c.nights, 0);
        if (sum !== totalDays) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["cities"],
            message: `各城停留天數總和 (${sum}) 必須等於總天數 (${totalDays})`,
          });
        }
      }
    }
    for (const l of v.lodging) {
      if (l.cityIndex >= v.cities.length) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["lodging"],
          message: "lodging.cityIndex out of range",
        });
      }
    }
  });
export type CreateTripRequest = z.infer<typeof createTripRequest>;

/** Total trip length in days, or null if not yet determinable. */
export function tripDaysOf(v: {
  dateMode: "days" | "dates";
  days?: number;
  startDate?: string;
  endDate?: string;
}): number | null {
  if (v.dateMode === "days") return v.days ?? null;
  if (!v.startDate || !v.endDate) return null;
  const a = Date.parse(v.startDate);
  const b = Date.parse(v.endDate);
  if (Number.isNaN(a) || Number.isNaN(b) || b < a) return null;
  return Math.round((b - a) / 86_400_000) + 1; // inclusive
}

export const createTripResponse = z.object({
  tripId: z.string(),
  streamUrl: z.string(),
  estimatedSeconds: z.number().int(),
});
export type CreateTripResponse = z.infer<typeof createTripResponse>;

/**
 * §F2.1 step 1 output — the normalised, structured brief the whole pipeline
 * runs on. `brief` column of `trips` (§5.1) stores exactly this.
 */
export const tripBrief = z.object({
  countryCode,
  cities: z.array(
    z.object({
      placeId: z.string(),
      cityId: z.string().nullable(),
      nights: z.number().int().min(1),
      lodgingPlaceId: z.string().nullable(),
    }),
  ),
  totalDays: z.number().int().min(1).max(14),
  startDate: z.string().date().nullable(),
  pace,
  paceProfile: z.object({
    placesPerDay: z.tuple([z.number(), z.number()]),
    activeHoursMax: z.number(),
  }),
  dailyStartTime: clockTime.default("09:00"),
  companions: z.array(companion),
  /** F1-04: concrete places lifted out of free text → hard anchors. */
  hardAnchors: z.array(
    z.object({
      rawText: z.string(),
      nameLocal: z.string().nullable(),
      nameEn: z.string().nullable(),
      cityIndex: z.number().int().min(0),
      fixedDayIndex: z.number().int().min(0).nullable(),
    }),
  ),
  /** F1-04: soft theme weights, 0..1, keyed by activity tag. */
  themeWeights: z.record(activityTag, z.number()),
  /** Departure month 1..12 for seasonal rules (§8.2 `month`). null in days-mode. */
  month: z.number().int().min(1).max(12).nullable(),
  /** Sanitised free text after prompt-injection stripping (L-11). */
  sanitizedExtraRequests: z.string(),
  locale,
});
export type TripBrief = z.infer<typeof tripBrief>;
