import { MemoryCache, type Cache } from "./cache.js";
import { CostLedger } from "./cost.js";
import type { TraceHooks } from "./call.js";

export type RunMode = "live" | "mock";
export type LlmProvider = "anthropic" | "gemini";

export interface IntegrationKeys {
  anthropicApiKey?: string;
  geminiApiKey?: string;
  googleMapsServerKey?: string;
}

export interface IntegrationContext {
  mode: RunMode;
  /** Which LLM backend the pipeline uses (env LLM_PROVIDER). Spec default: anthropic (D-01). */
  llmProvider: LlmProvider;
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
  const llmProvider: LlmProvider =
    env.LLM_PROVIDER === "gemini" ? "gemini" : "anthropic";
  return {
    mode,
    llmProvider: over.llmProvider ?? llmProvider,
    cache: over.cache ?? new MemoryCache(),
    ledger:
      over.ledger ??
      new CostLedger(Number(env.COST_CEILING_USD ?? "0.5") || 0.5),
    keys: {
      anthropicApiKey: env.ANTHROPIC_API_KEY,
      geminiApiKey: env.GEMINI_API_KEY,
      googleMapsServerKey: env.GOOGLE_MAPS_SERVER_KEY,
      ...over.keys,
    },
    trace: over.trace ?? {},
  };
}
