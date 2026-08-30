import { POLICY, guardedCall } from "../base/call.js";
import type { IntegrationContext } from "../base/context.js";

const API_URL = "https://api.anthropic.com/v1/messages";
const API_VERSION = "2023-06-01";

export type ClaudeModel = "claude-sonnet-5" | "claude-haiku-4-5-20251001";

export interface ToolSpec {
  name: string;
  description: string;
  input_schema: Record<string, unknown>;
}

export interface RunToolOptions<I> {
  model: ClaudeModel;
  /** L-02: cacheable system + rules text goes here, user input in `messages`. */
  system: Array<{ type: "text"; text: string; cache_control?: { type: "ephemeral" } }>;
  messages: Array<{ role: "user" | "assistant"; content: string }>;
  tool: ToolSpec;
  maxTokens: number;
  temperature: number;
  /** Deterministic result for `mock` mode / tests. */
  mock: () => I | Promise<I>;
}

/**
 * §7.1 L-01: all structured LLM output is obtained via forced tool use. This is
 * the only place the Anthropic API is touched. Cost + tokens are recorded on the
 * context ledger (L-03).
 */
export class ClaudeClient {
  constructor(private ctx: IntegrationContext) {}

  async runTool<I>(opts: RunToolOptions<I>): Promise<I> {
    this.ctx.ledger.assertUnderCeiling();

    if (this.ctx.mode === "mock") {
      const out = await opts.mock();
      // charge a representative token cost so mock generations still exercise
      // the cost breaker paths.
      this.ctx.ledger.claudeUsage(opts.model, 1200, 800, 900);
      return out;
    }

    const key = this.ctx.keys.anthropicApiKey;
    if (!key) throw new Error("ANTHROPIC_API_KEY missing in live mode");

    const body = {
      model: opts.model,
      max_tokens: opts.maxTokens,
      temperature: opts.temperature,
      system: opts.system,
      tools: [opts.tool],
      tool_choice: { type: "tool", name: opts.tool.name },
      messages: opts.messages,
    };

    const json = await guardedCall(
      `claude.${opts.tool.name}`,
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
        if (!res.ok) {
          throw new Error(`claude ${res.status}: ${await res.text()}`);
        }
        return (await res.json()) as ClaudeResponse;
      },
      this.ctx.trace,
    );

    const usage = json.usage ?? { input_tokens: 0, output_tokens: 0 };
    this.ctx.ledger.claudeUsage(
      opts.model,
      usage.input_tokens,
      usage.output_tokens,
      usage.cache_read_input_tokens ?? 0,
    );

    const toolUse = json.content.find(
      (c): c is ToolUseBlock => c.type === "tool_use" && c.name === opts.tool.name,
    );
    if (!toolUse) throw new Error(`claude returned no tool_use for ${opts.tool.name}`);
    return toolUse.input as I;
  }
}

interface ClaudeResponse {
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
