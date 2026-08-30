import { z } from "zod";
import { locale } from "./common.js";
import { trip } from "./domain.js";

/** PATCH /trips/:id/days/:dayIndex — F6-03/04/05. Triggers local recompute. */
export const patchDayRequest = z.object({
  ops: z
    .array(
      z.discriminatedUnion("op", [
        z.object({ op: z.literal("remove"), seq: z.number().int().min(0) }),
        z.object({
          op: z.literal("lock"),
          seq: z.number().int().min(0),
          locked: z.boolean(),
        }),
        z.object({
          op: z.literal("reorder"),
          order: z.array(z.number().int().min(0)),
        }),
      ]),
    )
    .min(1),
});
export type PatchDayRequest = z.infer<typeof patchDayRequest>;

export const listTripsQuery = z.object({
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
export const listTripsResponse = z.object({
  trips: z.array(
    trip.pick({
      id: true,
      title: true,
      status: true,
      countryCode: true,
      startDate: true,
    }),
  ),
  nextCursor: z.string().nullable(),
});

/** POST /trips/:id/share — F6-06. */
export const shareRequest = z.object({ action: z.enum(["create", "revoke"]) });
export const shareResponse = z.object({
  shareSlug: z.string().nullable(),
  shareUrl: z.string().nullable(),
});

/** POST /trips/:id/export — F6-07. */
export const exportRequest = z.object({
  format: z.enum(["pdf", "ics"]).default("pdf"),
});
export const exportResponse = z.object({ jobId: z.string() });

export const jobStatusResponse = z.object({
  id: z.string(),
  state: z.enum(["queued", "active", "completed", "failed"]),
  downloadUrl: z.string().nullable(),
  error: z.string().nullable(),
});

/** PUT /trips/:id/checklist/:itemId — F5-05. */
export const checklistStateRequest = z.object({ checked: z.boolean() });

/** POST /auth/upgrade — F7-04. Idempotent, single transaction. */
export const upgradeRequest = z.discriminatedUnion("method", [
  z.object({ method: z.literal("magic_link"), token: z.string().min(1) }),
  z.object({ method: z.literal("google"), idToken: z.string().min(1) }),
]);
export const upgradeResponse = z.object({
  userId: z.string(),
  mergedTripCount: z.number().int().min(0),
});

/** GET /places/autocomplete — proxy that hides the key and caches (§6.1). */
export const autocompleteQuery = z.object({
  q: z.string().min(1).max(200),
  countryCode: z.string().length(2).optional(),
  kind: z.enum(["city", "lodging"]).default("city"),
  locale: locale.default("zh-TW"),
});
export const autocompleteResponse = z.object({
  predictions: z.array(
    z.object({
      placeId: z.string(),
      primary: z.string(),
      secondary: z.string(),
    }),
  ),
});
