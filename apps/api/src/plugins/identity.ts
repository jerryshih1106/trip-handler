import fp from "fastify-plugin";
import { v7 as uuidv7 } from "uuid";
import type { FastifyReply, FastifyRequest } from "fastify";

const GUEST_COOKIE = "wf_guest";

export interface Identity {
  type: "guest" | "user";
  id: string;
  ip: string;
}

declare module "fastify" {
  interface FastifyRequest {
    identity: Identity;
  }
}

/**
 * F7-01: every visitor gets a `guest_id` (uuidv7) in an httpOnly, SameSite=Lax,
 * 365-day cookie. A signed session cookie (set by /auth/upgrade) upgrades to a
 * user identity.
 */
export default fp(async (app) => {
  app.decorateRequest("identity", null);

  app.addHook("onRequest", async (req: FastifyRequest, reply: FastifyReply) => {
    const ip = req.ip;
    const userId = readUserSession(req);
    if (userId) {
      req.identity = { type: "user", id: userId, ip };
      return;
    }
    let guestId = req.cookies[GUEST_COOKIE];
    if (!guestId) {
      guestId = uuidv7();
      reply.setCookie(GUEST_COOKIE, guestId, {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        maxAge: 60 * 60 * 24 * 365,
        secure: process.env.NODE_ENV === "production",
      });
    }
    req.identity = { type: "guest", id: guestId, ip };
  });
});

function readUserSession(req: FastifyRequest): string | null {
  const raw = req.cookies["wf_session"];
  if (!raw) return null;
  const unsigned = req.unsignCookie(raw);
  return unsigned.valid ? unsigned.value : null;
}
