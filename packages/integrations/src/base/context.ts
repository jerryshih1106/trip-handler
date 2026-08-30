import { MemoryCache, type Cache } from "./cache.js";
import { CostLedger } from "./cost.js";
import type { TraceHooks } from "./call.js";

export type RunMode = "live" | "mock";

export interface IntegrationKeys {
  anthropicApiKey?: string;
  googleMapsServerKey?: string;
}

export interface IntegrationContext {
  mode: RunMode;
  cache: Cache;
  ledger: CostLedger;
  keys: IntegrationKeys;
  trace: TraceHooks;
}

export function contextFromEnv(
  env: NodeJS.ProcessEnv = process.env,
  over: Partial<IntegrationContext> = {},
): IntegrationContext {
  const mode: RunMode = env.WAYFARE_MODE === "live" ? "live" : "mock";
  return {
    mode,
    cache: over.cache ?? new MemoryCache(),
    ledger:
      over.ledger ??
      new CostLedger(Number(env.COST_CEILING_USD ?? "0.5") || 0.5),
    keys: {
      anthropicApiKey: env.ANTHROPIC_API_KEY,
      googleMapsServerKey: env.GOOGLE_MAPS_SERVER_KEY,
      ...over.keys,
    },
    trace: over.trace ?? {},
  };
}
