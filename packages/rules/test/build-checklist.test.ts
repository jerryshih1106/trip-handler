import { describe, expect, it } from "vitest";
import { buildChecklist } from "../src/build-checklist.js";
import type { RuleContext } from "../src/types.js";

const ctx: RuleContext = {
  activityTags: ["water_sports", "hot_spring"],
  placeFlags: [],
  countryCode: "JP",
  month: 7,
  avgTempC: 29,
  precipitationMm: 40,
  tripDays: 5,
  companions: ["couple"],
  plugMismatch: false,
};

describe("buildChecklist", () => {
  it("resolves bilingual label/reason for every item", () => {
    const { items } = buildChecklist(ctx);
    for (const it of items) {
      expect(it.label.zhTW).not.toMatch(/^⟨/);
      expect(it.label.en).not.toMatch(/^⟨/);
      expect(it.reason.zhTW.length).toBeGreaterThan(0);
    }
  });

  it("R-05: caps LLM supplement at 5 and drops duplicates of rule output", () => {
    const { items } = buildChecklist(ctx, [
      { category: "gear", label: { zhTW: "泳衣", en: "Swimwear" }, reason: { zhTW: "x", en: "x" }, priority: "recommended" },
      { category: "other", label: { zhTW: "折疊購物袋", en: "Foldable shopping bag" }, reason: { zhTW: "x", en: "x" }, priority: "optional" },
      { category: "other", label: { zhTW: "耳塞", en: "Earplugs" }, reason: { zhTW: "x", en: "x" }, priority: "optional" },
      { category: "other", label: { zhTW: "眼罩", en: "Eye mask" }, reason: { zhTW: "x", en: "x" }, priority: "optional" },
      { category: "other", label: { zhTW: "濕紙巾", en: "Wet wipes" }, reason: { zhTW: "x", en: "x" }, priority: "optional" },
      { category: "other", label: { zhTW: "備用夾鏈袋", en: "Zip bags" }, reason: { zhTW: "x", en: "x" }, priority: "optional" },
    ]);
    const llm = items.filter((i) => i.source === "llm");
    expect(llm.length).toBe(5);
    expect(llm.some((i) => i.label.en === "Swimwear")).toBe(false); // deduped
  });

  it("R-06: LLM 'critical' is downgraded", () => {
    const { items } = buildChecklist(ctx, [
      // @ts-expect-error deliberately malformed to prove the guard
      { category: "documents", label: { zhTW: "簽證", en: "Visa" }, reason: { zhTW: "x", en: "x" }, priority: "critical" },
    ]);
    const visa = items.find((i) => i.label.en === "Visa");
    expect(visa?.priority).not.toBe("critical");
  });
});
