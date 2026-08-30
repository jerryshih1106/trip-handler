import { POLICY, guardedCall } from "../base/call.js";
import { BaseLlmClient } from "./base.js";
import type { LlmTier, LlmUsage, RunToolOptions } from "./types.js";

const API_URL = "https://api.anthropic.com/v1/messages";
const API_VERSION = "2023-06-01";

const MODEL: Record<LlmTier, string> = {
  fast: "claude-haiku-4-5-20251001", // §7.1: intent parse, checklist supplement
  smart: "claude-sonnet-5", // §7.1: nomination, narrative
};

/** §7.1 — the spec's default provider. Forced tool use for structured output. */
export class AnthropicClient extends BaseLlmClient {
  override modelFor(tier: LlmTier): string {
    return MODEL[tier];
  }

  protected override async invoke<I>(
    opts: RunToolOptions<I>,
  ): Promise<{ input: I; usage: LlmUsage }> {
    const key = this.ctx.keys.anthropicApiKey;
    if (!key) throw new Error("ANTHROPIC_API_KEY missing in live mode");

    const body = {
      model: this.modelFor(opts.tier),
      max_tokens: opts.maxTokens,
      temperature: opts.temperature,
      system: opts.system, // L-02: cache_control hints pass straight through
      tools: [opts.tool],
      tool_choice: { type: "tool", name: opts.tool.name },
      messages: opts.messages,
    };

    const json = await guardedCall(
      `anthropic.${opts.tool.name}`,
      POLICY.llm,
      async (signal) => {
        const res = await fetch(API_URL, {
          method: "POST",
          signal,
          headers: {
            "content-type": "application/json",
            "x-api-key": key,
            "anthropic-version": API_VERSION,
          },
          body: JSON.stringify(body),
        });
        if (!res.ok) throw new Error(`anthropic ${res.status}: ${await res.text()}`);
        return (await res.json()) as AnthropicResponse;
      },
      this.ctx.trace,
    );

    const toolUse = json.content.find(
      (c): c is ToolUseBlock => c.type === "tool_use" && c.name === opts.tool.name,
    );
    if (!toolUse) throw new Error(`anthropic returned no tool_use for ${opts.tool.name}`);

    const u = json.usage ?? { input_tokens: 0, output_tokens: 0 };
    return {
      input: toolUse.input as I,
      usage: {
        inputTokens: u.input_tokens,
        outputTokens: u.output_tokens,
        cachedInputTokens: u.cache_read_input_tokens ?? 0,
      },
    };
  }
}

interface AnthropicResponse {
  content: Array<ToolUseBlock | { type: string }>;
  usage?: {
    input_tokens: number;
    output_tokens: number;
    cache_read_input_tokens?: number;
  };
}
interface ToolUseBlock {
  type: "tool_use";
  name: string;
  input: unknown;
}
