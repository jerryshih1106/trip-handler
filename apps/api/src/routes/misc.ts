import {
  autocompleteQuery,
  checklistStateRequest,
  exportRequest,
  shareRequest,
  upgradeRequest,
} from "@wayfare/contracts";
import type { FastifyInstance } from "fastify";
import { nanoid } from "nanoid";
import { v7 as uuidv7 } from "uuid";
import { ApiError } from "../http.js";
import type { TripRepo } from "../repo.js";
import { mustOwn } from "./trips.js";

/** F6-06 / F6-07 / F5-05 / F7-04 / places proxy — grouped for brevity. */
export function miscRoutes(app: FastifyInstance, repo: TripRepo): void {
  // POST /trips/:id/share
  app.post<{ Params: { id: string } }>("/trips/:id/share", async (req) => {
    const stored = await mustOwn(repo, req.params.id, req.identity);
    const { action } = shareRequest.parse(req.body);
    stored.trip.shareSlug = action === "create" ? nanoid(22) : null; // F6-06
    return {
      shareSlug: stored.trip.shareSlug,
      shareUrl: stored.trip.shareSlug
        ? `${process.env.WEB_PUBLIC_URL ?? ""}/${stored.trip.locale}/s/${stored.trip.shareSlug}`
        : null,
    };
  });

  // GET /shared/:slug — public, read-only, noindex (N-12)
  app.get<{ Params: { slug: string } }>("/shared/:slug", async (req, reply) => {
    const stored = await repo.getBySlug(req.params.slug);
    if (!stored?.trip.shareSlug) throw ApiError.notFound("share link not found or revoked");
    reply.header("x-robots-tag", "noindex");
    return stored.trip;
  });

  // POST /trips/:id/export — F6-07, enqueue Playwright PDF job
  app.post<{ Params: { id: string } }>("/trips/:id/export", async (req, reply) => {
    await mustOwn(repo, req.params.id, req.identity);
    const { format } = exportRequest.parse(req.body ?? {});
    const jobId = uuidv7();
    // BullMQ enqueue happens here in production; job worker renders the share
    // page with Playwright and uploads to S3 (F6-07).
    app.log.info({ jobId, format, tripId: req.params.id }, "export queued");
    return reply.code(202).send({ jobId });
  });

  // GET /jobs/:id
  app.get<{ Params: { id: string } }>("/jobs/:id", async () => ({
    id: "stub",
    state: "queued" as const,
    downloadUrl: null,
    error: null,
  }));

  // PUT /trips/:id/checklist/:itemId — F5-05, anonymous state kept
  app.put<{ Params: { id: string; itemId: string } }>(
    "/trips/:id/checklist/:itemId",
    async (req) => {
      const stored = await mustOwn(repo, req.params.id, req.identity);
      const { checked } = checklistStateRequest.parse(req.body);
      const item = stored.trip.checklist.find((c) => c.id === req.params.itemId);
      if (!item) throw ApiError.notFound("checklist item not found");
      item.checked = checked;
      return { ok: true };
    },
  );

  // POST /auth/upgrade — F7-04, idempotent guest→user merge
  app.post("/auth/upgrade", async (req, reply) => {
    const body = upgradeRequest.parse(req.body);
    if (req.identity.type !== "guest") {
      return { userId: req.identity.id, mergedTripCount: 0 }; // idempotent
    }
    // magic-link / Google token verification happens here; produces a user id.
    const userId = deriveUserId(body);
    const mergedTripCount = await repo.mergeGuest(req.identity.id, userId);
    reply.setCookie("wf_session", userId, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      signed: true,
      maxAge: 60 * 60 * 24 * 30,
    });
    return { userId, mergedTripCount };
  });

  // GET /places/autocomplete — key-hiding proxy w/ cache (§6.1)
  app.get("/places/autocomplete", async (req) => {
    const q = autocompleteQuery.parse(req.query);
    // Proxies Places Autocomplete server-side; cached in Redis. Mock response:
    return {
      predictions: [
        { placeId: `mock_${q.q}`, primary: q.q, secondary: q.countryCode ?? "" },
      ],
    };
  });
}

function deriveUserId(body: ReturnType<typeof upgradeRequest.parse>): string {
  // deterministic in mock: hash the token so repeated upgrades converge (AC-06)
  const token = body.method === "google" ? body.idToken : body.token;
  return `user_${Buffer.from(token).toString("hex").slice(0, 24)}`;
}
