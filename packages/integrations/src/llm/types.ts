/**
 * Provider-agnostic LLM boundary. The seven-stage pipeline (§F2) only ever talks
 * to `LlmClient.runTool` — swapping Anthropic ⇄ Gemini is a config change
 * (`LLM_PROVIDER`), not a code change in the planning package.
 *
 * NOTE: the spec (D-01, §7.1) names Claude models specifically. Gemini support
 * is an operator-selectable alternative; picking it is a D-01 deviation.
 */

/** Role, not a concrete model. Each provider maps this to its own model id. */
export type LlmTier = "fast" | "smart";

export interface ToolSpec {
  name: string;
  description: string;
  /** JSON Schema (draft-07 subset). Providers translate as needed. */
  input_schema: Record<string, unknown>;
}

export interface SystemBlock {
  type: "text";
  text: string;
  /** Anthropic prompt-caching hint (L-02); ignored by providers with implicit caching. */
  cache_control?: { type: "ephemeral" };
}

export interface RunToolOptions<I> {
  tier: LlmTier;
  system: SystemBlock[];
  messages: Array<{ role: "user" | "assistant"; content: string }>;
  tool: ToolSpec;
  maxTokens: number;
  temperature: number;
  /** Deterministic result for `mock` mode / tests. */
  mock: () => I | Promise<I>;
}

export interface LlmClient {
  /** §7.1 L-01: structured output via forced tool use only — never free text. */
  runTool<I>(opts: RunToolOptions<I>): Promise<I>;
}

export interface LlmUsage {
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens: number;
}
