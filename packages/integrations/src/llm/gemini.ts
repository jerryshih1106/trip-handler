import { POLICY, guardedCall } from "../base/call.js";
import { BaseLlmClient } from "./base.js";
import type { LlmTier, LlmUsage, RunToolOptions } from "./types.js";

const BASE = "https://generativelanguage.googleapis.com/v1beta/models";

const MODEL: Record<LlmTier, string> = {
  fast: "gemini-2.5-flash", // ≈ haiku role
  smart: "gemini-2.5-pro", // ≈ sonnet role
};

/**
 * LLM_PROVIDER=gemini. Uses Gemini function calling (mode ANY, single allowed
 * function) as the structured-output mechanism, mirroring Anthropic forced tool
 * use (L-01). Prompt caching (L-02/L-14): Gemini 2.5 models cache implicitly, so
 * `cachedContentTokenCount` is billed at the cached rate automatically — no
 * explicit CachedContent resource is created here.
 *
 * D-01 deviation: the spec names Claude. Selected only when the operator sets
 * LLM_PROVIDER=gemini.
 */
export class GeminiClient extends BaseLlmClient {
  override modelFor(tier: LlmTier): string {
    return MODEL[tier];
  }

  protected override async invoke<I>(
    opts: RunToolOptions<I>,
  ): Promise<{ input: I; usage: LlmUsage }> {
    const key = this.ctx.keys.geminiApiKey;
    if (!key) throw new Error("GEMINI_API_KEY missing in live mode");

    const model = this.modelFor(opts.tier);
    const body = {
      systemInstruction: { parts: [{ text: this.systemText(opts) }] },
      contents: opts.messages.map((m) => ({
        role: m.role === "assistant" ? "model" : "user",
        parts: [{ text: m.content }],
      })),
      tools: [
        {
          functionDeclarations: [
            {
              name: opts.tool.name,
              description: opts.tool.description,
              parameters: toGeminiSchema(opts.tool.input_schema),
            },
          ],
        },
      ],
      toolConfig: {
        functionCallingConfig: {
          mode: "ANY",
          allowedFunctionNames: [opts.tool.name],
        },
      },
      generationConfig: {
        temperature: opts.temperature,
        maxOutputTokens: opts.maxTokens,
      },
    };

    const json = await guardedCall(
      `gemini.${opts.tool.name}`,
      POLICY.llm,
      async (signal) => {
        const res = await fetch(
          `${BASE}/${model}:generateContent?key=${encodeURIComponent(key)}`,
          {
            method: "POST",
            signal,
            headers: { "content-type": "application/json" },
            body: JSON.stringify(body),
          },
        );
        if (!res.ok) throw new Error(`gemini ${res.status}: ${await res.text()}`);
        return (await res.json()) as GeminiResponse;
      },
      this.ctx.trace,
    );

    const parts = json.candidates?.[0]?.content?.parts ?? [];
    const call = parts.find((p) => p.functionCall?.name === opts.tool.name)?.functionCall;
    if (!call) throw new Error(`gemini returned no functionCall for ${opts.tool.name}`);

    const m = json.usageMetadata ?? { promptTokenCount: 0, candidatesTokenCount: 0 };
    return {
      input: call.args as I,
      usage: {
        inputTokens: m.promptTokenCount,
        outputTokens: m.candidatesTokenCount,
        cachedInputTokens: m.cachedContentTokenCount ?? 0,
      },
    };
  }
}

interface GeminiResponse {
  candidates?: Array<{
    content?: { parts?: Array<{ functionCall?: { name: string; args: unknown } }> };
  }>;
  usageMetadata?: {
    promptTokenCount: number;
    candidatesTokenCount: number;
    cachedContentTokenCount?: number;
  };
}

/**
 * JSON Schema (draft-07 subset used by prompts.ts) → Gemini `Schema`
 * (OpenAPI 3.0 subset). Handles the constructs our tool specs actually use:
 *  - lowercase `type` → uppercase `Type` enum
 *  - `type: ["X","null"]` → `type: X, nullable: true`
 *  - drops `additionalProperties`, `$schema`, `$id`, `$defs`, `minItems`/`maxItems`
 *    (Gemini rejects or mistypes these; Zod re-validates the result anyway)
 *  - `enum` without a type → `type: STRING`
 */
export function toGeminiSchema(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(toGeminiSchema);
  if (node === null || typeof node !== "object") return node;

  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
    if (
      k === "additionalProperties" ||
      k === "$schema" ||
      k === "$id" ||
      k === "$defs" ||
      k === "minItems" ||
      k === "maxItems"
    ) {
      continue;
    }
    if (k === "type") {
      if (Array.isArray(v)) {
        const real = v.find((t) => t !== "null");
        out.type = String(real ?? "string").toUpperCase();
        if (v.includes("null")) out.nullable = true;
      } else {
        out.type = String(v).toUpperCase();
      }
      continue;
    }
    if (k === "properties" && v && typeof v === "object") {
      out.properties = Object.fromEntries(
        Object.entries(v as Record<string, unknown>).map(([pk, pv]) => [
          pk,
          toGeminiSchema(pv),
        ]),
      );
      continue;
    }
    if (k === "items") {
      out.items = toGeminiSchema(v);
      continue;
    }
    out[k] = toGeminiSchema(v);
  }
  if (out.enum && !out.type) out.type = "STRING";
  return out;
}
