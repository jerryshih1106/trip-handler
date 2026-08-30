import { z } from "zod";

/**
 * DM-04 / F8-03: every bilingual narrative field in the system uses this exact
 * shape. Produced in a single LLM call — never a second translation pass.
 */
export const localizedText = z.object({
  zhTW: z.string(),
  en: z.string(),
});
export type LocalizedText = z.infer<typeof localizedText>;

/** F1-05 pace → daily place count and daily active-hours ceiling. */
export const pace = z.enum(["relaxed", "standard", "packed"]);
export type Pace = z.infer<typeof pace>;

export const PACE_PROFILE: Record<
  Pace,
  { placesPerDay: [number, number]; activeHoursMax: number }
> = {
  relaxed: { placesPerDay: [2, 3], activeHoursMax: 6 },
  standard: { placesPerDay: [3, 4], activeHoursMax: 8 },
  packed: { placesPerDay: [5, 6], activeHoursMax: 10 },
};

export const locale = z.enum(["zh-TW", "en"]);
export type Locale = z.infer<typeof locale>;

/** ISO 3166-1 alpha-2, upper-cased. */
export const countryCode = z
  .string()
  .length(2)
  .regex(/^[A-Za-z]{2}$/)
  .transform((s) => s.toUpperCase());

/** "HH:MM" 24h. */
export const clockTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

/** RFC 9457 Problem Details — the single error envelope for every endpoint (§6). */
export const problemDetails = z.object({
  type: z.string(),
  title: z.string(),
  status: z.number().int(),
  detail: z.string().optional(),
  instance: z.string().optional(),
  errors: z
    .array(z.object({ field: z.string(), message: z.string() }))
    .optional(),
});
export type ProblemDetails = z.infer<typeof problemDetails>;

export const PROBLEM_TYPES = {
  invalidBrief: "invalid-brief",
  tripNotFound: "trip-not-found",
  generationInProgress: "generation-in-progress",
  unsupportedDestination: "unsupported-destination",
  rateLimited: "rate-limited",
  upstreamUnavailable: "upstream-unavailable",
} as const;
