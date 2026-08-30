import { describe, expect, it } from "vitest";
import { createTripRequest, tripDaysOf } from "../src/brief.js";

const base = {
  countryCode: "JP",
  cities: [{ placeId: "c0", nights: 4 }],
  dateMode: "days" as const,
  days: 4,
};

describe("createTripRequest", () => {
  it("accepts a well-formed single-city brief", () => {
    const r = createTripRequest.safeParse(base);
    expect(r.success).toBe(true);
  });

  it("F1-08: rejects when days < city count", () => {
    const r = createTripRequest.safeParse({
      ...base,
      cities: [
        { placeId: "a", nights: 1 },
        { placeId: "b", nights: 1 },
        { placeId: "c", nights: 1 },
        { placeId: "d", nights: 1 },
      ],
      days: 3,
    });
    expect(r.success).toBe(false);
  });

  it("F1-02: multi-city nights must sum to total days", () => {
    const r = createTripRequest.safeParse({
      ...base,
      cities: [
        { placeId: "a", nights: 3 },
        { placeId: "b", nights: 3 },
      ],
      days: 5,
    });
    expect(r.success).toBe(false);
  });

  it("uppercases country code and defaults pace", () => {
    const r = createTripRequest.parse({ ...base, countryCode: "jp" });
    expect(r.countryCode).toBe("JP");
    expect(r.pace).toBe("standard");
  });

  it("dates mode computes inclusive day count", () => {
    expect(
      tripDaysOf({
        dateMode: "dates",
        startDate: "2027-02-10",
        endDate: "2027-02-14",
      }),
    ).toBe(5);
  });
});
