import type {
  CreateTripRequest,
  CreateTripResponse,
  Trip,
} from "@wayfare/contracts";

const base = "/api/v1";

async function json<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const problem = await res.json().catch(() => ({ title: res.statusText }));
    throw new ApiClientError(res.status, problem);
  }
  return res.json() as Promise<T>;
}

export class ApiClientError extends Error {
  constructor(readonly status: number, readonly problem: { type?: string; title?: string; detail?: string }) {
    super(problem.title ?? "request failed");
  }
}

export async function createTrip(body: CreateTripRequest): Promise<CreateTripResponse> {
  return json(
    await fetch(`${base}/trips`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      credentials: "include",
    }),
  );
}

export async function getTrip(id: string): Promise<Trip> {
  return json(await fetch(`${base}/trips/${id}`, { credentials: "include" }));
}

export async function shareTrip(id: string, action: "create" | "revoke") {
  return json<{ shareSlug: string | null; shareUrl: string | null }>(
    await fetch(`${base}/trips/${id}/share`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action }),
      credentials: "include",
    }),
  );
}

export async function patchDay(
  id: string,
  dayIndex: number,
  ops: unknown[],
) {
  return json(
    await fetch(`${base}/trips/${id}/days/${dayIndex}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ops }),
      credentials: "include",
    }),
  );
}

export function streamUrl(id: string): string {
  return `${base}/trips/${id}/stream`;
}
