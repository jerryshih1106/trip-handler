import type { IntegrationContext } from "../base/context.js";
import { AnthropicClient } from "./anthropic.js";
import { GeminiClient } from "./gemini.js";
import type { LlmClient } from "./types.js";

/** Pick the LLM client from `ctx.llmProvider` (env `LLM_PROVIDER`). */
export function createLlmClient(ctx: IntegrationContext): LlmClient {
  return ctx.llmProvider === "gemini"
    ? new GeminiClient(ctx)
    : new AnthropicClient(ctx);
}
