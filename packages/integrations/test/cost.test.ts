import { describe, expect, it } from "vitest";
import { CostCeilingError, CostLedger } from "../src/base/cost.js";
import { guardedCall, POLICY, UpstreamError } from "../src/base/call.js";

describe("CostLedger", () => {
  it("L-17: circuit breaker trips at the ceiling", () => {
    const l = new CostLedger(0.5);
    l.claudeUsage("claude-sonnet-5", 100_000, 20_000);
    expect(l.overCeiling).toBe(true);
    expect(() => l.assertUnderCeiling()).toThrow(CostCeilingError);
  });

  it("counts calls per source for the Routes red-line", () => {
    const l = new CostLedger();
    l.add({ source: "routes", op: "computeRoutes", usd: 0.005 });
    l.add({ source: "routes", op: "computeRoutes", usd: 0.005 });
    expect(l.callCount("routes")).toBe(2);
  });
});

describe("guardedCall", () => {
  it("retries then succeeds", async () => {
    let n = 0;
    const out = await guardedCall("t", { ...POLICY.fast, baseDelayMs: 1 }, async () => {
      n++;
      if (n < 2) throw new Error("transient");
      return "ok";
    });
    expect(out).toBe("ok");
    expect(n).toBe(2);
  });

  it("wraps exhausted retries in UpstreamError", async () => {
    await expect(
      guardedCall("t", { timeoutMs: 50, retries: 1, baseDelayMs: 1 }, async () => {
        throw new Error("always");
      }),
    ).rejects.toBeInstanceOf(UpstreamError);
  });
});
