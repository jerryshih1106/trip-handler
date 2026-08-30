import type { CreateTripRequest, TripBrief, TripDay } from "@wayfare/contracts";
import { PIPELINE_STAGES, STAGE_LABEL, type StreamEvent } from "@wayfare/contracts";
import {
  ClaudeClient,
  CostCeilingError,
  PlacesClient,
  RoutesClient,
  WeatherClient,
  type IntegrationContext,
} from "@wayfare/integrations";
import {
  buildChecklist,
  buildRuleContext,
  type LlmSupplementItem,
} from "@wayfare/rules";
import { assembleCity } from "./stage-assemble.js";
import { parseIntent, type CityRef } from "./stage-intent.js";
import { nominateCandidates } from "./stage-nominate.js";
import { resolveEntities } from "./stage-resolve.js";
import { writeNarrative } from "./stage-narrative.js";
import { checklistTool, SYSTEM_GUARDRAILS } from "./prompts.js";
import { routesCallBudget, RoutesBudget } from "./transit.js";

export interface OrchestratorDeps {
  ctx: IntegrationContext;
  tripId: string;
  /** city refs aligned to req.cities order (center, timezone, cityId). */
  cities: CityRef[];
}

const stageEvent = (stage: (typeof PIPELINE_STAGES)[number]): StreamEvent => ({
  event: "stage",
  data: {
    stage,
    index: PIPELINE_STAGES.indexOf(stage) + 1,
    total: 7,
    label: STAGE_LABEL[stage],
  },
});

/**
 * §F2 生成管線. Async generator of SSE events. Partial success (F2-09): a city
 * that throws yields `degraded` days, never a whole-batch failure. Cost breaker
 * (L-17): a CostCeilingError stops external calls and finishes with what exists.
 */
export async function* generate(
  req: CreateTripRequest,
  deps: OrchestratorDeps,
): AsyncGenerator<StreamEvent, void, unknown> {
  const { ctx, cities, tripId } = deps;
  const claude = new ClaudeClient(ctx);
  const places = new PlacesClient(ctx);
  const routes = new RoutesClient(ctx);
  const weather = new WeatherClient(ctx);

  // ---- stage 1: parse ----------------------------------------------------
  yield stageEvent("parsing");
  const { brief } = await parseIntent(req, cities, claude);

  // ---- stage 2: nominate ----------------------------------------------
  yield stageEvent("nominating");
  const [dailyMin, dailyMax] = brief.paceProfile.placesPerDay;
  const needed = brief.totalDays * dailyMax;
  const target = Math.ceil(needed * 1.8); // §F2.1 step 2 candidate pool size
  const candidates = await nominateCandidates(brief, claude, target);

  // ---- stage 3: resolve --------------------------------------------------
  // Resolve incrementally rather than the whole ×1.8 pool up-front: the pool is
  // headroom, not a work list. Anchors first, then best-guess order; top up from
  // the pool only if quality filtering leaves us short (RK-01 cost control).
  yield stageEvent("resolving");
  const ordered = [...candidates].sort(
    (a, b) => Number(b.anchor) - Number(a.anchor),
  );
  const firstBatch = Math.ceil(needed * 1.2); // ~20% > 8% expected failure rate
  let cursor = 0;
  let resolveOut = await resolveEntities(
    ordered.slice(cursor, (cursor += firstBatch)),
    brief,
    cities,
    places,
  );
  while (
    resolveOut.resolved.length < needed &&
    resolveOut.successRate >= 0.7 &&
    cursor < ordered.length
  ) {
    const batch = ordered.slice(cursor, (cursor += Math.ceil(needed * 0.3)));
    const extra = await resolveEntities(batch, brief, cities, places);
    resolveOut = mergeResolve(resolveOut, extra);
  }
  // pool exhausted and still short → one backfill nomination round
  if (resolveOut.resolved.length < brief.totalDays * dailyMin && resolveOut.successRate >= 0.7) {
    const known = new Set(candidates.map((c) => c.nameLocal));
    const more = (await nominateCandidates(brief, claude, target)).filter(
      (c) => !known.has(c.nameLocal),
    );
    resolveOut = mergeResolve(
      resolveOut,
      await resolveEntities(more, brief, cities, places),
    );
  }

  // L-07: coverage too thin → do not fake an itinerary.
  if (resolveOut.successRate < 0.7 || resolveOut.resolved.length < brief.totalDays) {
    yield {
      event: "error",
      data: {
        type: "unsupported-destination",
        message: {
          zhTW: "此目的地目前資料涵蓋不足，無法產生可靠行程。",
          en: "Data coverage for this destination is currently insufficient.",
        },
        retryable: false,
        dayIndex: null,
      },
    };
    return;
  }

  // Trim to the pace budget: the ×1.8 over-nomination (step 2) was headroom for
  // resolution failures. Keep the best `days × dailyMax` per city by rating;
  // hard anchors (F1-04) and meal-time picks are always kept.
  resolveOut = { ...resolveOut, resolved: trimToPace(resolveOut.resolved, cities, dailyMax) };

  // ---- stage 4–6: assemble each city --------------------------------
  yield stageEvent("clustering");
  const budget = new RoutesBudget(
    routesCallBudget(resolveOut.resolved.length, brief.totalDays),
  );
  const firstWeekday = brief.startDate ? new Date(brief.startDate).getUTCDay() : null;

  let allDays: TripDay[] = [];
  let dayOffset = 0;
  let costBroke = false;

  yield stageEvent("transit");
  yield stageEvent("fitting");

  for (let ci = 0; ci < cities.length; ci++) {
    const city = cities[ci]!;
    const cityResolved = resolveOut.resolved.filter((r) => r.candidate.cityIndex === ci);
    const anchors = brief.hardAnchors.filter((a) => a.cityIndex === ci);
    try {
      if (costBroke) throw new CostCeilingError(ctx.ledger.totalUsd, ctx.ledger.ceilingUsd);
      const { days } = await assembleCity(
        cityResolved,
        city,
        brief,
        dayOffset,
        firstWeekday,
        anchors,
        { routes, budget, tripId },
      );
      allDays.push(...days);
    } catch (e) {
      if (e instanceof CostCeilingError) costBroke = true;
      allDays.push(...degradedDays(city, dayOffset));
    }
    dayOffset += city.nights;
  }
  allDays.sort((a, b) => a.dayIndex - b.dayIndex);

  // ---- stage 7: narrative + checklist (parallel) ---------------------
  yield stageEvent("narrating");

  const climateSample = await safeClimate(weather, cities, brief);
  const ruleCtx = buildRuleContext(
    brief,
    resolveOut.resolved.map((r) => r.place),
    climateSample,
  );

  const [narr, llmSupp] = await Promise.all([
    writeNarrative(brief, allDays.filter((d) => d.status === "ok"), claude).catch(
      () => ({ days: allDays, notices: [] }),
    ),
    supplementChecklist(brief, ruleCtx, claude).catch(() => [] as LlmSupplementItem[]),
  ]);

  const merged = mergeNarrative(allDays, narr.days);
  const { items: checklist } = buildChecklist(ruleCtx, llmSupp, brief.locale);

  for (const day of merged) {
    yield { event: "day", data: day };
  }
  yield { event: "checklist", data: { notices: narr.notices, items: checklist } };

  const daysOk = merged.filter((d) => d.status === "ok").length;
  yield {
    event: "done",
    data: {
      tripId,
      daysOk,
      daysDegraded: merged.length - daysOk,
      costUsd: Math.round(ctx.ledger.totalUsd * 1000) / 1000,
    },
  };
}

/* ------------------------------- helpers -------------------------------- */

function mergeResolve(
  a: Awaited<ReturnType<typeof resolveEntities>>,
  b: Awaited<ReturnType<typeof resolveEntities>>,
): Awaited<ReturnType<typeof resolveEntities>> {
  const total = a.resolved.length + a.failures.length + b.resolved.length + b.failures.length;
  return {
    resolved: [...a.resolved, ...b.resolved],
    failures: [...a.failures, ...b.failures],
    successRate: total === 0 ? 0 : (a.resolved.length + b.resolved.length) / total,
  };
}

function trimToPace(
  resolved: Awaited<ReturnType<typeof resolveEntities>>["resolved"],
  cities: CityRef[],
  dailyMax: number,
): typeof resolved {
  const out: typeof resolved = [];
  for (let ci = 0; ci < cities.length; ci++) {
    const cap = cities[ci]!.nights * dailyMax;
    const inCity = resolved.filter((r) => r.candidate.cityIndex === ci);
    const anchors = inCity.filter((r) => r.candidate.anchor);
    const rest = inCity
      .filter((r) => !r.candidate.anchor)
      .sort(
        (a, b) =>
          (b.place.rating ?? 0) - (a.place.rating ?? 0) ||
          (b.place.userRatingCount ?? 0) - (a.place.userRatingCount ?? 0),
      );
    out.push(...anchors, ...rest.slice(0, Math.max(0, cap - anchors.length)));
  }
  return out;
}

function degradedDays(city: CityRef, offset: number): TripDay[] {
  return Array.from({ length: city.nights }, (_, i) => ({
    dayIndex: offset + i,
    date: null,
    cityId: city.cityId,
    theme: { zhTW: "此日待重新產生", en: "This day needs regeneration" },
    items: [],
    legs: [],
    status: "degraded" as const,
    movementHeavy: false,
  }));
}

function mergeNarrative(days: TripDay[], narrated: TripDay[]): TripDay[] {
  const byIndex = new Map(narrated.map((d) => [d.dayIndex, d]));
  return days.map((d) => byIndex.get(d.dayIndex) ?? d);
}

async function safeClimate(
  weather: WeatherClient,
  cities: CityRef[],
  brief: TripBrief,
): Promise<{ avgTempC: number | null; precipitationMm: number | null }> {
  if (brief.month == null || !cities[0]) {
    return { avgTempC: null, precipitationMm: null };
  }
  try {
    const c = await weather.monthlyNormal(cities[0].center.lat, cities[0].center.lng, brief.month);
    return { avgTempC: c.avgTempC, precipitationMm: c.precipitationMm };
  } catch {
    return { avgTempC: null, precipitationMm: null };
  }
}

async function supplementChecklist(
  brief: TripBrief,
  ruleCtx: ReturnType<typeof buildRuleContext>,
  claude: ClaudeClient,
): Promise<LlmSupplementItem[]> {
  const out = await claude.runTool<{ items: LlmSupplementItem[] }>({
    model: "claude-haiku-4-5-20251001",
    maxTokens: 1200,
    temperature: 0.3,
    system: [{ type: "text", text: SYSTEM_GUARDRAILS, cache_control: { type: "ephemeral" } }],
    messages: [
      {
        role: "user",
        content:
          `Trip context: ${JSON.stringify({
            country: brief.countryCode,
            days: brief.totalDays,
            month: brief.month,
            tags: ruleCtx.activityTags,
            companions: ruleCtx.companions,
          })}. Suggest up to 5 extra packing items not already covered by standard rules.`,
      },
    ],
    tool: checklistTool,
    mock: () => ({ items: [] }),
  });
  return out.items ?? [];
}
