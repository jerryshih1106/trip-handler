import { describe, expect, it } from "vitest";
import { contextFromEnv } from "../src/base/context.js";
import { AnthropicClient } from "../src/llm/anthropic.js";
import { GeminiClient, toGeminiSchema } from "../src/llm/gemini.js";
import { createLlmClient } from "../src/llm/factory.js";

describe("createLlmClient", () => {
  it("picks the provider from ctx.llmProvider", () => {
    const anth = createLlmClient(contextFromEnv({ WAYFARE_MODE: "mock", LLM_PROVIDER: "anthropic" }));
    const gem = createLlmClient(contextFromEnv({ WAYFARE_MODE: "mock", LLM_PROVIDER: "gemini" }));
    expect(anth).toBeInstanceOf(AnthropicClient);
    expect(gem).toBeInstanceOf(GeminiClient);
  });

  it("maps tiers to each provider's model ids", () => {
    const anth = new AnthropicClient(contextFromEnv({ WAYFARE_MODE: "mock" }));
    const gem = new GeminiClient(contextFromEnv({ WAYFARE_MODE: "mock" }));
    expect(anth.modelFor("fast")).toMatch(/^claude-haiku/);
    expect(anth.modelFor("smart")).toBe("claude-sonnet-5");
    expect(gem.modelFor("fast")).toBe("gemini-2.5-flash");
    expect(gem.modelFor("smart")).toBe("gemini-2.5-pro");
  });

  it("mock mode returns the deterministic payload and bills tokens — either provider", async () => {
    for (const provider of ["anthropic", "gemini"] as const) {
      const ctx = contextFromEnv({ WAYFARE_MODE: "mock", LLM_PROVIDER: provider });
      const client = createLlmClient(ctx);
      const out = await client.runTool<{ ok: number }>({
        tier: "smart",
        system: [{ type: "text", text: "sys" }],
        messages: [{ role: "user", content: "hi" }],
        tool: { name: "t", description: "d", input_schema: { type: "object" } },
        maxTokens: 100,
        temperature: 0,
        mock: () => ({ ok: 1 }),
      });
      expect(out).toEqual({ ok: 1 });
      expect(ctx.ledger.callCount("llm")).toBe(1);
      expect(ctx.ledger.totalUsd).toBeGreaterThan(0);
    }
  });
});

describe("toGeminiSchema", () => {
  it("uppercases types and converts nullable unions", () => {
    const s = toGeminiSchema({
      type: "object",
      properties: {
        a: { type: "string" },
        b: { type: ["integer", "null"], minimum: 0 },
      },
      required: ["a"],
    }) as Record<string, unknown>;
    expect(s.type).toBe("OBJECT");
    const props = s.properties as Record<string, Record<string, unknown>>;
    expect(props.a.type).toBe("STRING");
    expect(props.b.type).toBe("INTEGER");
    expect(props.b.nullable).toBe(true);
    expect(props.b.minimum).toBe(0);
  });

  it("drops additionalProperties / minItems / maxItems and types bare enums", () => {
    const s = toGeminiSchema({
      type: "object",
      additionalProperties: false,
      properties: {
        tags: { type: "array", minItems: 8, maxItems: 60, items: { enum: ["a", "b"] } },
      },
    }) as Record<string, unknown>;
    expect("additionalProperties" in s).toBe(false);
    const tags = (s.properties as Record<string, Record<string, unknown>>).tags;
    expect("minItems" in tags).toBe(false);
    expect("maxItems" in tags).toBe(false);
    expect((tags.items as Record<string, unknown>).type).toBe("STRING");
  });
});
