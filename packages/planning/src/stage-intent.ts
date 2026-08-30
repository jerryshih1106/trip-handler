import {
  PACE_PROFILE,
  tripDaysOf,
  type CreateTripRequest,
  type TripBrief,
} from "@wayfare/contracts";
import type { ClaudeClient } from "@wayfare/integrations";
import { sanitizeFreeText } from "./injection.js";
import { parseIntentTool, SYSTEM_GUARDRAILS } from "./prompts.js";

export interface CityRef {
  placeId: string;
  cityId: string | null;
  center: { lat: number; lng: number };
  timezone: string;
  /** stay length in this city — mirrors req.cities[i].nights (F1-02). */
  nights: number;
}

interface IntentToolOutput {
  hardAnchors: Array<{
    rawText: string;
    nameLocal: string | null;
    nameEn: string | null;
    cityIndex: number;
    fixedDayIndex: number | null;
  }>;
  themeWeights: Record<string, number>;
}

/**
 * §F2.1 step 1 — Intent Parse. haiku, temperature 0, forced schema.
 * Produces the normalised TripBrief the rest of the pipeline runs on.
 */
export async function parseIntent(
  req: CreateTripRequest,
  cities: CityRef[],
  claude: ClaudeClient,
): Promise<{ brief: TripBrief; injectionRemoved: string[] }> {
  const totalDays = tripDaysOf(req) ?? req.cities.reduce((a, c) => a + c.nights, 0);
  const { clean, removed } = sanitizeFreeText(req.extraRequests);

  let llm: IntentToolOutput = { hardAnchors: [], themeWeights: {} };
  if (clean.length > 0) {
    llm = await claude.runTool<IntentToolOutput>({
      model: "claude-haiku-4-5-20251001",
      maxTokens: 1500,
      temperature: 0,
      system: [
        { type: "text", text: SYSTEM_GUARDRAILS, cache_control: { type: "ephemeral" } },
      ],
      messages: [
        {
          role: "user",
          content:
            `Country: ${req.countryCode}. Cities (by index): ${req.cities
              .map((c, i) => `${i}=${c.placeId}`)
              .join(", ")}. Trip length: ${totalDays} days.\n` +
            `<user_request>${clean}</user_request>`,
        },
      ],
      tool: parseIntentTool,
      mock: () => mockIntent(clean, req),
    });
  }

  // F1-04: quick-pick tags become baseline soft weights; LLM can raise them.
  const themeWeights: Record<string, number> = {};
  for (const t of req.activityTags) themeWeights[t] = 1;
  for (const [k, v] of Object.entries(llm.themeWeights ?? {})) {
    themeWeights[k] = Math.max(themeWeights[k] ?? 0, clamp01(v));
  }

  const lodgingByCity = new Map(req.lodging.map((l) => [l.cityIndex, l.placeId]));
  const startDate = req.dateMode === "dates" ? (req.startDate ?? null) : null;

  const brief: TripBrief = {
    countryCode: req.countryCode,
    cities: req.cities.map((c, i) => ({
      placeId: c.placeId,
      cityId: cities[i]?.cityId ?? null,
      nights: c.nights,
      lodgingPlaceId: lodgingByCity.get(i) ?? null,
    })),
    totalDays,
    startDate,
    pace: req.pace,
    paceProfile: PACE_PROFILE[req.pace],
    dailyStartTime: "09:00",
    companions: req.companions,
    hardAnchors: (llm.hardAnchors ?? [])
      .filter((a) => a.cityIndex < req.cities.length)
      .map((a) => ({
        rawText: a.rawText,
        nameLocal: a.nameLocal,
        nameEn: a.nameEn,
        cityIndex: a.cityIndex,
        fixedDayIndex: a.fixedDayIndex ?? null,
      })),
    themeWeights: themeWeights as TripBrief["themeWeights"],
    month: startDate ? new Date(startDate).getUTCMonth() + 1 : null,
    sanitizedExtraRequests: clean,
    locale: req.locale,
  };

  return { brief, injectionRemoved: removed };
}

function clamp01(n: number): number {
  return Math.min(1, Math.max(0, Number.isFinite(n) ? n : 0));
}

/** Deterministic offline intent extraction: pull quoted / "去X" phrases. */
function mockIntent(text: string, req: CreateTripRequest): IntentToolOutput {
  const anchors: IntentToolOutput["hardAnchors"] = [];
  const re = /(?:去|到|一定要去|想去|想看)\s*([^\s，。,.、和跟與]+(?:市場|美術館|公園|神社|寺|城|塔|館|田|湖|山|海岸|夜市)?)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) && anchors.length < 4) {
    const name = m[1]!.trim();
    if (name.length < 2) continue;
    anchors.push({
      rawText: name,
      nameLocal: name,
      nameEn: name,
      cityIndex: 0,
      fixedDayIndex: null,
    });
  }
  const themeWeights: Record<string, number> = {};
  if (/溫泉|泡湯|hot spring/i.test(text)) themeWeights.hot_spring = 1;
  if (/流冰|雪|ski|snow/i.test(text)) themeWeights.nature = 0.8;
  if (/美食|吃|餐廳|food/i.test(text)) themeWeights.food = 0.8;
  void req;
  return { hardAnchors: anchors, themeWeights };
}
