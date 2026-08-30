import {
  createTripRequest,
  listTripsQuery,
  patchDayRequest,
  type Trip,
} from "@wayfare/contracts";
import type { FastifyInstance } from "fastify";
import { v7 as uuidv7 } from "uuid";
import { resolveCities } from "../cities.js";
import type { GenerationHub } from "../generation.js";
import { ApiError } from "../http.js";
import { recomputeDay } from "../recompute.js";
import type { TripRepo } from "../repo.js";

const GUEST_TRIP_TTL_DAYS = 30; // F7-03 / Q-02

export function tripRoutes(
  app: FastifyInstance,
  repo: TripRepo,
  hub: GenerationHub,
): void {
  // POST /trips — create + kick off generation (§6.2)
  app.post("/trips", async (req, reply) => {
    const body = createTripRequest.parse(req.body);
    app.consumeGeneration(req.identity); // F7-06

    const tripId = uuidv7();
    const now = Date.now();
    const trip: Trip = {
      id: tripId,
      ownerType: req.identity.type,
      title: { zhTW: "產生中的行程", en: "Trip in progress" },
      status: "generating",
      locale: body.locale,
      countryCode: body.countryCode,
      startDate: body.dateMode === "dates" ? (body.startDate ?? null) : null,
      days: [],
      checklist: [],
      notices: [],
      shareSlug: null,
      expiresAt:
        req.identity.type === "guest"
          ? new Date(now + GUEST_TRIP_TTL_DAYS * 86_400_000).toISOString()
          : null,
      costUsd: null,
    };
    await repo.create({ trip, guestOrUser: req.identity });

    const cities = await resolveCities(body.cities);
    hub.start(tripId, body, cities);

    return reply.code(201).send({
      tripId,
      streamUrl: `/api/v1/trips/${tripId}/stream`,
      estimatedSeconds: 22,
    });
  });

  // GET /trips/:id/stream — SSE (§6.3)
  app.get<{ Params: { id: string } }>("/trips/:id/stream", async (req, reply) => {
    const stored = await mustOwn(repo, req.params.id, req.identity);
    reply.hijack();
    reply.raw.writeHead(200, {
      "content-type": "text/event-stream",
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
    });
    reply.raw.write(": connected\n\n");
    const keepAlive = setInterval(() => reply.raw.write(": ping\n\n"), 15_000);
    try {
      for await (const frame of hub.stream(stored.trip.id)) {
        reply.raw.write(frame);
      }
    } finally {
      clearInterval(keepAlive);
      reply.raw.end();
    }
  });

  // GET /trips/:id
  app.get<{ Params: { id: string } }>("/trips/:id", async (req) => {
    const stored = await mustOwn(repo, req.params.id, req.identity);
    return stored.trip;
  });

  // GET /trips
  app.get("/trips", async (req) => {
    const q = listTripsQuery.parse(req.query);
    const trips = await repo.list(req.identity, q.limit);
    return {
      trips: trips.map((t) => ({
        id: t.id,
        title: t.title,
        status: t.status,
        countryCode: t.countryCode,
        startDate: t.startDate,
      })),
      nextCursor: null,
    };
  });

  // PATCH /trips/:id/days/:dayIndex — F6-03/04/05, local recompute only
  app.patch<{ Params: { id: string; dayIndex: string } }>(
    "/trips/:id/days/:dayIndex",
    async (req) => {
      const stored = await mustOwn(repo, req.params.id, req.identity);
      const body = patchDayRequest.parse(req.body);
      const dayIndex = Number(req.params.dayIndex);
      const day = stored.trip.days.find((d) => d.dayIndex === dayIndex);
      if (!day) throw ApiError.notFound("day not found");

      const updated = await recomputeDay(day, body.ops);
      stored.trip.days = stored.trip.days.map((d) =>
        d.dayIndex === dayIndex ? updated : d,
      );
      await repo.setDays(stored.trip.id, stored.trip.days);
      return updated;
    },
  );

  // POST /trips/:id/days/:dayIndex/regenerate — degraded retry (AC-05)
  app.post<{ Params: { id: string; dayIndex: string } }>(
    "/trips/:id/days/:dayIndex/regenerate",
    async (req, reply) => {
      const stored = await mustOwn(repo, req.params.id, req.identity);
      if (hub.isRunning(stored.trip.id)) {
        throw ApiError.conflict("generation-in-progress", "already generating");
      }
      // A full single-day regen re-runs stages 3–7 scoped to one day; wired to
      // the orchestrator in M2. For now mark it queued.
      return reply.code(202).send({ status: "queued", dayIndex: Number(req.params.dayIndex) });
    },
  );
}

export async function mustOwn(
  repo: TripRepo,
  id: string,
  identity: { type: "guest" | "user"; id: string },
) {
  const stored = await repo.get(id);
  if (!stored) throw ApiError.notFound("trip not found or expired");
  const sameOwner =
    stored.guestOrUser.type === identity.type && stored.guestOrUser.id === identity.id;
  if (!sameOwner) throw ApiError.forbidden();
  return stored;
}
