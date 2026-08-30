import fp from "fastify-plugin";
import { ApiError } from "../http.js";
import type { Identity } from "./identity.js";

/** F7-06: anonymous 5 generations/day/IP, registered 30/day/account. */
const LIMITS = { guest: 5, user: 30 };

interface Bucket {
  count: number;
  resetAt: number;
}

declare module "fastify" {
  interface FastifyInstance {
    consumeGeneration(id: Identity): void;
  }
}

/**
 * In-memory token buckets keyed by ip (guest) / user id. Production uses Redis
 * (§4.2) with the same key scheme; this keeps the limit enforceable in tests.
 */
export default fp(async (app) => {
  const buckets = new Map<string, Bucket>();

  app.decorate("consumeGeneration", (id: Identity) => {
    const key = id.type === "user" ? `user:${id.id}` : `ip:${id.ip}`;
    const limit = LIMITS[id.type];
    const now = Date.now();
    let b = buckets.get(key);
    if (!b || b.resetAt <= now) {
      b = { count: 0, resetAt: endOfUtcDay(now) };
      buckets.set(key, b);
    }
    if (b.count >= limit) {
      throw ApiError.rateLimited(
        `daily limit of ${limit} reached; resets at ${new Date(b.resetAt).toISOString()}`,
      );
    }
    b.count += 1;
  });
});

function endOfUtcDay(now: number): number {
  const d = new Date(now);
  d.setUTCHours(24, 0, 0, 0);
  return d.getTime();
}
