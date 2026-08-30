import type { IntegrationContext } from "../base/context.js";
import type { LlmClient, LlmTier, LlmUsage, RunToolOptions } from "./types.js";

/**
 * Shared machinery: cost-ceiling guard (L-17), `mock` short-circuit, and ledger
 * accounting (L-03). Providers implement only `invoke`.
 */
export abstract class BaseLlmClient implements LlmClient {
  constructor(protected ctx: IntegrationContext) {}

  /** Concrete model id for a tier — used for pricing + tracing. */
  abstract modelFor(tier: LlmTier): string;

  /** Make the real provider call and return the tool payload + token usage. */
  protected abstract invoke<I>(opts: RunToolOptions<I>): Promise<{ input: I; usage: LlmUsage }>;

  async runTool<I>(opts: RunToolOptions<I>): Promise<I> {
    this.ctx.ledger.assertUnderCeiling();
    const model = this.modelFor(opts.tier);

    if (this.ctx.mode === "mock") {
      const out = await opts.mock();
      // representative token spend so mock generations still exercise the breaker
      this.ctx.ledger.llmUsage(model, 1200, 800, 900);
      return out;
    }

    const { input, usage } = await this.invoke(opts);
    this.ctx.ledger.llmUsage(
      model,
      usage.inputTokens,
      usage.outputTokens,
      usage.cachedInputTokens,
    );
    return input;
  }

  protected systemText(opts: RunToolOptions<unknown>): string {
    return opts.system.map((b) => b.text).join("\n\n");
  }
}
