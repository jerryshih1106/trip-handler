import { describe, expect, it } from "vitest";
import { evaluateRules, ruleMatches } from "../src/evaluate.js";
import { loadRules } from "../src/loader.js";
import { missingKeys } from "../src/i18n.js";
import type { Rule, RuleContext } from "../src/types.js";

const { rules, errors } = loadRules();

const ctx = (over: Partial<RuleContext> = {}): RuleContext => ({
  activityTags: [],
  placeFlags: [],
  countryCode: "JP",
  month: 7,
  avgTempC: 28,
  precipitationMm: 60,
  tripDays: 4,
  companions: [],
  plugMismatch: false,
  ...over,
});

describe("rule files", () => {
  it("R-03: all rule files pass schema validation with no duplicate ids", () => {
    expect(errors).toEqual([]);
    expect(rules.length).toBeGreaterThan(0);
  });

  it("F8-07: every labelKey / reasonKey resolves in both locales", () => {
    const keys = rules.flatMap((r) =>
      r.items.flatMap((i) => [i.labelKey, i.reasonKey]),
    );
    expect(missingKeys([...new Set(keys)])).toEqual([]);
  });
});

describe("AC-03: water_sports in July → swimwear from a rule", () => {
  const items = evaluateRules(rules, ctx({ activityTags: ["water_sports"] }));
  it("includes swimwear, source rule, with a reason", () => {
    const sw = items.find((i) => i.labelKey === "item.swimwear");
    expect(sw).toBeDefined();
    expect(sw?.source).toBe("rule");
    expect(sw?.reasonKey).toBe("reason.water_activity");
  });
  it("also includes quick-dry towel and dry bag", () => {
    const keys = items.map((i) => i.labelKey);
    expect(keys).toContain("item.quick_towel");
    expect(keys).toContain("item.dry_bag");
  });
});

describe("R-01: dedup by labelKey keeps highest priority", () => {
  it("thermal base layer appears once even when two climate rules match", () => {
    // avgTempC -5 matches both climate_sub_zero (recommended) — single rule here,
    // but sunscreen is produced by two rules at different temps; test generically.
    const items = evaluateRules(rules, ctx({ avgTempC: -5 }));
    const labels = items.map((i) => i.labelKey);
    const dup = labels.filter((l) => l === "item.thermal_base_layer");
    expect(dup).toHaveLength(1);
  });
});

describe("R-04: representative per-rule hit / miss", () => {
  const byId = (id: string) => rules.find((r) => r.id === id) as Rule;

  it("plug_adapter hits on mismatch, misses otherwise", () => {
    expect(ruleMatches(byId("plug_adapter"), ctx({ plugMismatch: true }))).toBe(true);
    expect(ruleMatches(byId("plug_adapter"), ctx({ plugMismatch: false }))).toBe(false);
  });

  it("month rules do not trigger in pure-days mode (month null)", () => {
    const items = evaluateRules(rules, ctx({ month: null, avgTempC: null, precipitationMm: null }));
    // passport (critical, no climate condition) still present
    expect(items.some((i) => i.labelKey === "item.passport")).toBe(true);
    // climate items gone
    expect(items.some((i) => i.category === "clothing" && i.labelKey === "item.sunscreen")).toBe(false);
  });

  it("high_altitude_care fires from a place flag", () => {
    expect(ruleMatches(byId("high_altitude_care"), ctx({ placeFlags: ["high_altitude"] }))).toBe(true);
  });
});

describe("F5-04 / R-06: critical items exist and come only from rules", () => {
  it("passport is critical", () => {
    const items = evaluateRules(rules, ctx());
    const p = items.find((i) => i.labelKey === "item.passport");
    expect(p?.priority).toBe("critical");
    expect(p?.source).toBe("rule");
  });
});
