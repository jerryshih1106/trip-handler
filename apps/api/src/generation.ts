import {
  serializeSse,
  type CreateTripRequest,
  type StreamEvent,
  type Trip,
} from "@wayfare/contracts";
import { contextFromEnv, MemoryCache } from "@wayfare/integrations";
import { generate, type CityRef } from "@wayfare/planning";
import type { TripRepo } from "./repo.js";

interface Run {
  events: StreamEvent[];
  done: boolean;
  subscribers: Set<(e: StreamEvent) => void>;
}

/**
 * Runs the §F2 pipeline in the background after POST /trips, buffering SSE
 * events so GET /trips/:id/stream can attach late and replay (F2-08). One
 * shared Cache instance gives the site-wide `places` reuse (L-15).
 */
export class GenerationHub {
  private runs = new Map<string, Run>();
  private sharedCache = new MemoryCache();

  constructor(private repo: TripRepo) {}

  isRunning(tripId: string): boolean {
    const r = this.runs.get(tripId);
    return !!r && !r.done;
  }

  start(tripId: string, req: CreateTripRequest, cities: CityRef[]): void {
    if (this.runs.has(tripId)) return;
    const run: Run = { events: [], done: false, subscribers: new Set() };
    this.runs.set(tripId, run);
    void this.execute(tripId, req, cities, run);
  }

  private async execute(
    tripId: string,
    req: CreateTripRequest,
    cities: CityRef[],
    run: Run,
  ): Promise<void> {
    const ctx = contextFromEnv(process.env, { cache: this.sharedCache });
    const collectedDays: Trip["days"] = [];
    let checklist: Trip["checklist"] = [];
    let notices: Trip["notices"] = [];
    try {
      for await (const e of generate(req, { ctx, tripId, cities })) {
        run.events.push(e);
        for (const s of run.subscribers) s(e);
        if (e.event === "day") collectedDays.push(e.data);
        if (e.event === "checklist") {
          checklist = e.data.items;
          notices = e.data.notices;
        }
        if (e.event === "error" && e.data.dayIndex == null) {
          await this.repo.patch(tripId, (t) => (t.status = "failed"));
        }
      }
      await this.repo.setDays(tripId, collectedDays);
      await this.repo.setChecklist(tripId, checklist, notices);
      await this.repo.patch(tripId, (t) => {
        t.days = collectedDays;
        t.checklist = checklist;
        t.notices = notices;
        t.costUsd = ctx.ledger.totalUsd;
        t.status = collectedDays.some((d) => d.status === "degraded")
          ? "partial"
          : collectedDays.length
            ? "ready"
            : "failed";
      });
    } catch (err) {
      const ev: StreamEvent = {
        event: "error",
        data: {
          type: "upstream-unavailable",
          message: { zhTW: "產生行程時發生錯誤", en: "Generation failed" },
          retryable: true,
          dayIndex: null,
        },
      };
      run.events.push(ev);
      for (const s of run.subscribers) s(ev);
      await this.repo.patch(tripId, (t) => (t.status = "failed"));
    } finally {
      run.done = true;
    }
  }

  /** Async iterator of SSE-framed strings for one trip. */
  async *stream(tripId: string): AsyncGenerator<string> {
    const run = this.runs.get(tripId);
    if (!run) return;
    for (const e of run.events) yield serializeSse(e);
    if (run.done) return;

    const queue: StreamEvent[] = [];
    let notify: (() => void) | null = null;
    const push = (e: StreamEvent) => {
      queue.push(e);
      notify?.();
    };
    run.subscribers.add(push);
    try {
      while (!run.done || queue.length) {
        if (!queue.length) {
          await new Promise<void>((r) => (notify = r));
          notify = null;
        }
        while (queue.length) yield serializeSse(queue.shift()!);
      }
    } finally {
      run.subscribers.delete(push);
    }
  }
}
