import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { createServer } from "../src/server.js";

process.env.WAYFARE_MODE = "mock";

let app: FastifyInstance;
beforeAll(async () => {
  app = await createServer({ logger: false });
});
afterAll(async () => {
  await app.close();
});

const validBody = {
  countryCode: "JP",
  cities: [{ placeId: "tokyo", nights: 4 }],
  dateMode: "days",
  days: 4,
  pace: "standard",
  activityTags: ["food", "hot_spring"],
  extraRequests: "想去看流冰，一天泡溫泉就好",
  locale: "zh-TW",
};

describe("POST /api/v1/trips", () => {
  it("AC-01: creates a trip and streams to completion", async () => {
    const create = await app.inject({
      method: "POST",
      url: "/api/v1/trips",
      payload: validBody,
    });
    expect(create.statusCode).toBe(201);
    const { tripId, streamUrl } = create.json();
    const cookie = create.headers["set-cookie"];

    const stream = await app.inject({
      method: "GET",
      url: streamUrl,
      headers: { cookie: Array.isArray(cookie) ? cookie.join("; ") : String(cookie) },
    });
    expect(stream.statusCode).toBe(200);
    expect(stream.body).toContain("event: stage");
    expect(stream.body).toContain("event: done");

    const get = await app.inject({
      method: "GET",
      url: `/api/v1/trips/${tripId}`,
      headers: { cookie: Array.isArray(cookie) ? cookie.join("; ") : String(cookie) },
    });
    const trip = get.json();
    expect(["ready", "partial"]).toContain(trip.status);
    expect(trip.days.length).toBe(4);
    expect(trip.costUsd).toBeLessThanOrEqual(0.5);
  });

  it("400 invalid-brief on contradictory days/cities", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/v1/trips",
      payload: { ...validBody, cities: [{ placeId: "a", nights: 1 }, { placeId: "b", nights: 1 }], days: 1 },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().type).toBe("invalid-brief");
  });

  it("F7-06: 6th anonymous generation in a day is rate-limited", async () => {
    const fresh = await createServer({ logger: false });
    let last = 0;
    for (let i = 0; i < 6; i++) {
      const r = await fresh.inject({ method: "POST", url: "/api/v1/trips", payload: validBody });
      last = r.statusCode;
    }
    expect(last).toBe(429);
    await fresh.close();
  });
});

describe("AC-06: guest → user merge", () => {
  it("moves trips and is idempotent", async () => {
    const c1 = await app.inject({ method: "POST", url: "/api/v1/trips", payload: validBody });
    const cookie = String(c1.headers["set-cookie"]);
    const hdr = { cookie };

    const up1 = await app.inject({
      method: "POST",
      url: "/api/v1/auth/upgrade",
      headers: hdr,
      payload: { method: "google", idToken: "tok-abc" },
    });
    expect(up1.json().mergedTripCount).toBeGreaterThanOrEqual(1);

    const up2 = await app.inject({
      method: "POST",
      url: "/api/v1/auth/upgrade",
      headers: hdr,
      payload: { method: "google", idToken: "tok-abc" },
    });
    expect(up2.json().mergedTripCount).toBe(0); // idempotent
  });
});
