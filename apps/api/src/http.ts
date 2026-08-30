import type { FastifyReply } from "fastify";
import { ZodError } from "zod";
import type { ProblemDetails } from "@wayfare/contracts";

/** §6: every error response is RFC 9457 Problem Details. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly type: string,
    readonly title: string,
    readonly detail?: string,
    readonly errors?: ProblemDetails["errors"],
  ) {
    super(title);
  }
  static notFound(detail?: string) {
    return new ApiError(404, "trip-not-found", "Not found", detail);
  }
  static rateLimited(detail: string) {
    return new ApiError(429, "rate-limited", "Rate limit exceeded", detail);
  }
  static forbidden(detail = "not the owner") {
    return new ApiError(403, "forbidden", "Forbidden", detail);
  }
  static conflict(type: string, detail: string) {
    return new ApiError(409, type, "Conflict", detail);
  }
}

export function sendProblem(reply: FastifyReply, err: unknown): void {
  if (err instanceof ApiError) {
    reply.code(err.status).type("application/problem+json").send({
      type: err.type,
      title: err.title,
      status: err.status,
      detail: err.detail,
      errors: err.errors,
    } satisfies ProblemDetails);
    return;
  }
  if (err instanceof ZodError) {
    reply.code(400).type("application/problem+json").send({
      type: "invalid-brief",
      title: "Request validation failed",
      status: 400,
      errors: err.issues.map((i) => ({
        field: i.path.join("."),
        message: i.message,
      })),
    } satisfies ProblemDetails);
    return;
  }
  reply.log.error({ err }, "unhandled");
  reply.code(500).type("application/problem+json").send({
    type: "internal",
    title: "Internal Server Error",
    status: 500,
  } satisfies ProblemDetails);
}
