import type { LocalizedText, TripBrief, TripDay, TripNotice } from "@wayfare/contracts";
import type { ClaudeClient } from "@wayfare/integrations";
import { narrativeTool, SYSTEM_GUARDRAILS } from "./prompts.js";

interface NarrativeOut {
  days: Array<{
    dayIndex: number;
    theme: LocalizedText;
    items: Array<{ placeId: string; description: LocalizedText }>;
  }>;
  notices: Array<{
    scope: "trip" | "day" | "item";
    scopeId: string | null;
    severity: "info" | "warn" | "critical";
    text: LocalizedText;
  }>;
}

/**
 * §F2.1 step 7 — Narrative. sonnet, temp 0.4. Prompt is fed ONLY resolved facts
 * (L-08); model is told not to mention places not in the list.
 */
export async function writeNarrative(
  brief: TripBrief,
  days: TripDay[],
  claude: ClaudeClient,
): Promise<{ days: TripDay[]; notices: TripNotice[] }> {
  const facts = days.map((d) => ({
    dayIndex: d.dayIndex,
    city: d.cityId,
    places: d.items.map((it) => ({
      placeId: it.placeId,
      name: it.nameLocal,
      rating: it.place?.rating ?? null,
      tags: it.place?.activityTags ?? [],
      startTime: it.startTime,
    })),
  }));

  const out = await claude.runTool<NarrativeOut>({
    model: "claude-sonnet-5",
    maxTokens: 8000,
    temperature: 0.4,
    system: [
      { type: "text", text: SYSTEM_GUARDRAILS, cache_control: { type: "ephemeral" } },
      {
        type: "text",
        text:
          "Only describe the exact places in the provided data. Do not invent " +
          "facilities, hours, prices or nearby places. Visa/entry/legal notices " +
          "are out of scope here — they come from country_profiles (L-09).",
      },
    ],
    messages: [
      {
        role: "user",
        content: `Trip: ${brief.countryCode}, ${brief.totalDays} days, pace ${brief.pace}.\nFACTS:\n${JSON.stringify(facts)}`,
      },
    ],
    tool: narrativeTool,
    mock: () => mockNarrative(days),
  });

  const descByPlace = new Map<string, LocalizedText>();
  const themeByDay = new Map<number, LocalizedText>();
  for (const d of out.days) {
    themeByDay.set(d.dayIndex, d.theme);
    for (const it of d.items) descByPlace.set(it.placeId, it.description);
  }

  const merged = days.map((d) => ({
    ...d,
    theme: themeByDay.get(d.dayIndex) ?? d.theme,
    items: d.items.map((it) => ({
      ...it,
      reason: descByPlace.get(it.placeId) ?? it.reason,
    })),
  }));

  const notices: TripNotice[] = out.notices.map((n, i) => ({
    id: `n_${i}`,
    scope: n.scope,
    scopeId: n.scopeId,
    severity: n.severity,
    text: n.text,
    source: "llm",
  }));

  return { days: merged, notices };
}

function mockNarrative(days: TripDay[]): NarrativeOut {
  return {
    days: days.map((d) => ({
      dayIndex: d.dayIndex,
      theme: {
        zhTW: `第 ${d.dayIndex + 1} 天：城市探索`,
        en: `Day ${d.dayIndex + 1}: City exploration`,
      },
      items: d.items.map((it) => ({
        placeId: it.placeId,
        description: {
          zhTW: `${it.nameLocal}，建議停留 ${it.durationMin} 分鐘。`,
          en: `${it.nameLocal}, suggested stay ${it.durationMin} min.`,
        },
      })),
    })),
    notices: [
      {
        scope: "trip",
        scopeId: null,
        severity: "info",
        text: {
          zhTW: "簽證與入境規定請以官方公告為準。",
          en: "Please confirm visa and entry rules with official sources.",
        },
      },
    ],
  };
}
