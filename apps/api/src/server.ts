import cookie from "@fastify/cookie";
import Fastify, { type FastifyInstance } from "fastify";
import { GenerationHub } from "./generation.js";
import { sendProblem } from "./http.js";
import identityPlugin from "./plugins/identity.js";
import rateLimitPlugin from "./plugins/rate-limit.js";
import { MemoryTripRepo, type TripRepo } from "./repo.js";
import { miscRoutes } from "./routes/misc.js";
import { tripRoutes } from "./routes/trips.js";

export interface ServerOptions {
  repo?: TripRepo;
  logger?: boolean;
}

export async function createServer(opts: ServerOptions = {}): Promise<FastifyInstance> {
  const app = Fastify({
    logger: opts.logger ?? { level: process.env.LOG_LEVEL ?? "info" },
    trustProxy: true,
    genReqId: () => crypto.randomUUID(),
  });

  const repo = opts.repo ?? new MemoryTripRepo();
  const hub = new GenerationHub(repo);

  await app.register(cookie, {
    secret: process.env.SESSION_SECRET ?? "dev-only-change-me",
  });
  await app.register(identityPlugin);
  await app.register(rateLimitPlugin);

  app.setErrorHandler((err, _req, reply) => sendProblem(reply, err));
  app.get("/healthz", async () => ({ ok: true, mode: process.env.WAYFARE_MODE ?? "mock" }));

  await app.register(
    async (v1) => {
      tripRoutes(v1, repo, hub);
      miscRoutes(v1, repo);
    },
    { prefix: "/api/v1" },
  );

  return app;
}
