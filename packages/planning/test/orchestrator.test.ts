import { describe, expect, it } from "vitest";
import { createTripRequest } from "@wayfare/contracts";
import { contextFromEnv } from "@wayfare/integrations";
import { generate, type CityRef } from "../src/index.js";
import type { StreamEvent } from "@wayfare/contracts";

const cities: CityRef[] = [
  { placeId: "tokyo", cityId: "c-tokyo", center: { lat: 35.68, lng: 139.76 }, timezone: "Asia/Tokyo", nights: 4 },
];

const req = createTripRequest.parse({
  countryCode: "JP",
  cities: [{ placeId: "tokyo", nights: 4 }],
  dateMode: "days",
  days: 4,
  pace: "standard",
  activityTags: ["food", "history"],
  extraRequests: "想去看流冰，還有一天泡溫泉就好",
  locale: "zh-TW",
});

async function run(): Promise<StreamEvent[]> {
  const ctx = contextFromEnv({ WAYFARE_MODE: "mock", COST_CEILING_USD: "0.5" });
  const events: StreamEvent[] = [];
  for await (const e of generate(req, { ctx, tripId: "t1", cities })) events.push(e);
  return events;
}

describe("AC-01: basic generation (mock mode)", () => {
  it("streams 7 stage events, then days, checklist, done", async () => {
    const events = await run();
    const stages = events.filter((e) => e.event === "stage");
    expect(stages.length).toBe(7);

    const days = events.filter((e) => e.event === "day");
    expect(days.length).toBe(4);
    for (const d of days) {
      if (d.event !== "day") continue;
      expect(d.data.items.length).toBeGreaterThanOrEqual(3);
      expect(d.data.items.length).toBeLessThanOrEqual(6);
      for (const it of d.data.items) expect(it.placeId).toMatch(/^mock_/);
    }

    const done = events.find((e) => e.event === "done");
    expect(done).toBeDefined();
    if (done?.event === "done") {
      expect(done.data.costUsd).toBeLessThanOrEqual(0.5); // AC-08
      expect(done.data.daysOk).toBe(4);
    }
  });

  it("AC-03: water/hot-spring trip yields a swimwear-ish checklist from rules", async () => {
    const events = await run();
    const cl = events.find((e) => e.event === "checklist");
    expect(cl).toBeDefined();
    if (cl?.event === "checklist") {
      const hasSpringTowel = cl.data.items.some(
        (i) => i.source === "rule" && i.label.en.toLowerCase().includes("towel"),
      );
      const hasPassportCritical = cl.data.items.some(
        (i) => i.priority === "critical" && i.source === "rule",
      );
      expect(hasSpringTowel).toBe(true);
      expect(hasPassportCritical).toBe(true);
    }
  });
});
