import type { ActivityTag, LocalizedText, TripBrief } from "@wayfare/contracts";
import type { ClaudeClient } from "@wayfare/integrations";
import { hash01 } from "@wayfare/integrations";
import { nominateTool, SYSTEM_GUARDRAILS } from "./prompts.js";

export interface Candidate {
  nameLocal: string;
  nameEn: string;
  cityIndex: number;
  suggestedMinutes: number;
  activityTags: ActivityTag[];
  reason: LocalizedText;
  anchor: boolean;
  bestTimeOfDay: "morning" | "afternoon" | "evening" | "any";
}

/** §F2.1 step 2 — Candidate Nomination. sonnet, temp 0.6, no coordinates. */
export async function nominateCandidates(
  brief: TripBrief,
  claude: ClaudeClient,
  /** how many to ask for: days * dailyMax * 1.8 (spec). */
  targetCount: number,
): Promise<Candidate[]> {
  const topThemes = Object.entries(brief.themeWeights)
    .sort((a, b) => b[1] - a[1])
    .map(([k]) => k);

  const out = await claude.runTool<{ candidates: Candidate[] }>({
    model: "claude-sonnet-5",
    maxTokens: 6000,
    temperature: 0.6,
    system: [
      { type: "text", text: SYSTEM_GUARDRAILS, cache_control: { type: "ephemeral" } },
    ],
    messages: [
      {
        role: "user",
        content:
          `Country ${brief.countryCode}. ${brief.totalDays} days, pace ${brief.pace}. ` +
          `Themes by priority: ${topThemes.join(", ") || "general"}. ` +
          `Companions: ${brief.companions.join(", ") || "none"}. ` +
          `Must-visit anchors: ${brief.hardAnchors.map((a) => a.nameLocal ?? a.rawText).join(", ") || "none"}. ` +
          `Propose ${targetCount} candidates across the cities (by index ${brief.cities
            .map((_, i) => i)
            .join(",")}). ` +
          `<user_request>${brief.sanitizedExtraRequests}</user_request>`,
      },
    ],
    tool: nominateTool,
    mock: () => ({ candidates: mockCandidates(brief, targetCount) }),
  });

  // ensure every hard anchor is represented as an anchor candidate
  const names = new Set(out.candidates.map((c) => c.nameLocal));
  for (const a of brief.hardAnchors) {
    const nm = a.nameLocal ?? a.rawText;
    if (!names.has(nm)) {
      out.candidates.unshift({
        nameLocal: nm,
        nameEn: a.nameEn ?? nm,
        cityIndex: a.cityIndex,
        suggestedMinutes: 90,
        activityTags: [],
        reason: { zhTW: "你的指定景點", en: "Your must-visit" },
        anchor: true,
        bestTimeOfDay: "any",
      });
    }
  }
  return out.candidates;
}

const POOL: Array<{ zh: string; en: string; tags: ActivityTag[] }> = [
  { zh: "中央市場", en: "Central Market", tags: ["food"] },
  { zh: "城市美術館", en: "City Art Museum", tags: ["museum"] },
  { zh: "舊城歷史街區", en: "Old Town Historic Quarter", tags: ["history"] },
  { zh: "濱海公園", en: "Seaside Park", tags: ["nature"] },
  { zh: "展望台", en: "Observation Deck", tags: ["photography"] },
  { zh: "溫泉會館", en: "Onsen House", tags: ["hot_spring"] },
  { zh: "運河遊船", en: "Canal Cruise", tags: ["water_sports", "nature"] },
  { zh: "商店街", en: "Shopping Arcade", tags: ["shopping"] },
  { zh: "神社", en: "Shrine", tags: ["history", "hidden_gem"] },
  { zh: "夜市", en: "Night Market", tags: ["food", "nightlife"] },
  { zh: "植物園", en: "Botanical Garden", tags: ["nature", "family"] },
  { zh: "登山步道口", en: "Mountain Trailhead", tags: ["outdoor_sports"] },
];

function mockCandidates(brief: TripBrief, n: number): Candidate[] {
  const list: Candidate[] = [];
  for (let i = 0; i < n; i++) {
    const base = POOL[i % POOL.length]!;
    const cityIndex = i % brief.cities.length;
    const salt = hash01(`${brief.countryCode}${i}`);
    list.push({
      nameLocal: `${base.zh}${i >= POOL.length ? " " + (Math.floor(i / POOL.length) + 1) : ""}`,
      nameEn: `${base.en}${i >= POOL.length ? " " + (Math.floor(i / POOL.length) + 1) : ""}`,
      cityIndex,
      suggestedMinutes: 60 + Math.round(salt * 120),
      activityTags: base.tags,
      reason: {
        zhTW: `符合你的${base.zh}偏好`,
        en: `Matches your interest in ${base.en.toLowerCase()}`,
      },
      anchor: false,
      bestTimeOfDay: base.tags.includes("nightlife") ? "evening" : "any",
    });
  }
  return list;
}
