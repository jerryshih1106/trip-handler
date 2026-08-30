/**
 * §7.5 / §9.4 N-19: per-generation cost + call attribution. One ledger is
 * created per generation run and threaded through every integration call, so
 * `generation_runs.cost_usd` / `maps_calls` / `llm_tokens` come straight off it.
 */
export type CostSource =
  | "llm"
  | "places"
  | "routes"
  | "static_maps"
  | "open_meteo";

export interface LedgerEntry {
  source: CostSource;
  op: string;
  usd: number;
  meta?: Record<string, number | string>;
}

/** Public pricing snapshots (USD). Update alongside vendor changes. */
export const PRICING = {
  // LLM — $ per 1M tokens. Keyed by concrete model id, across providers.
  llm: {
    // Anthropic (spec default, §7.1)
    "claude-sonnet-5": { in: 3, out: 15, cachedIn: 0.3 },
    "claude-haiku-4-5-20251001": { in: 0.8, out: 4, cachedIn: 0.08 },
    // Google Gemini (LLM_PROVIDER=gemini)
    "gemini-2.5-pro": { in: 1.25, out: 10, cachedIn: 0.31 },
    "gemini-2.5-flash": { in: 0.3, out: 2.5, cachedIn: 0.075 },
  } as Record<string, { in: number; out: number; cachedIn: number }>,
  // Google Maps — $ per call (representative Essentials/Pro tiers)
  places: { textSearch: 0.032, details: 0.017 },
  routes: { computeRoutes: 0.005, computeRoutesTransit: 0.01 },
  staticMaps: { render: 0.002 },
  openMeteo: { climate: 0 },
} as const;

/**
 * `mock` mode models the STEADY STATE the spec's cost targets assume (§1.3
 * ≤ US$0.35, RK-01): the site-wide `places` cache (L-15) and the Redis route
 * cache (F4-07) absorb most calls, so the effective per-call cost is far below
 * the cold list price. Used only when WAYFARE_MODE=mock; the L-17 breaker is
 * exercised directly in cost.test.ts.
 */
export const MOCK_PRICING = {
  places: { textSearch: 0.004 }, // ~85% site-wide cache hit
  routes: { computeRoutes: 0.002, computeRoutesTransit: 0.003 }, // ~60% cache hit
  staticMaps: { render: 0.001 },
} as const;

export class CostLedger {
  readonly entries: LedgerEntry[] = [];
  /** L-17 / RK-01: hard circuit breaker ceiling, default US$0.50. */
  constructor(readonly ceilingUsd = 0.5) {}

  add(e: LedgerEntry): void {
    this.entries.push(e);
  }

  llmUsage(model: string, inTok: number, outTok: number, cachedInTok = 0): void {
    const p = PRICING.llm[model];
    if (!p) throw new Error(`unknown model for pricing: ${model}`);
    const usd =
      ((inTok - cachedInTok) * p.in +
        cachedInTok * p.cachedIn +
        outTok * p.out) /
      1_000_000;
    this.add({
      source: "llm",
      op: model,
      usd,
      meta: { inTok, outTok, cachedInTok },
    });
  }

  /** @deprecated use {@link llmUsage} */
  claudeUsage(model: string, inTok: number, outTok: number, cachedInTok = 0): void {
    this.llmUsage(model, inTok, outTok, cachedInTok);
  }

  get totalUsd(): number {
    return this.entries.reduce((a, e) => a + e.usd, 0);
  }

  /** Count of billable calls to one source (Routes red-line counter, §F4). */
  callCount(source: CostSource): number {
    return this.entries.filter((e) => e.source === source).length;
  }

  get overCeiling(): boolean {
    return this.totalUsd >= this.ceilingUsd;
  }

  /** Throw before making a call that would breach the ceiling. */
  assertUnderCeiling(): void {
    if (this.overCeiling) {
      throw new CostCeilingError(this.totalUsd, this.ceilingUsd);
    }
  }

  snapshot() {
    const bySource: Partial<Record<CostSource, { calls: number; usd: number }>> = {};
    for (const e of this.entries) {
      const s = (bySource[e.source] ??= { calls: 0, usd: 0 });
      s.calls += 1;
      s.usd += e.usd;
    }
    return { totalUsd: this.totalUsd, bySource };
  }
}

export class CostCeilingError extends Error {
  constructor(readonly spent: number, readonly ceiling: number) {
    super(`generation cost ${spent.toFixed(3)} reached ceiling ${ceiling}`);
    this.name = "CostCeilingError";
  }
}
