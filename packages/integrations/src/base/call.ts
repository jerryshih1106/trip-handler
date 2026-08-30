/**
 * §4.2 engineering discipline: business code never calls `fetch` to an external
 * service directly. Every outbound call goes through `guardedCall`, which owns
 * timeout, retry (exponential backoff), tracing hooks and cache lookup.
 */
export interface RetryPolicy {
  timeoutMs: number;
  retries: number;
  baseDelayMs: number;
}

export const POLICY = {
  /** F2-10: LLM 45s timeout, 2 retries. */
  llm: { timeoutMs: 45_000, retries: 2, baseDelayMs: 1_000 },
  /** F2-10: Places / Routes 8s timeout, 1 retry. */
  maps: { timeoutMs: 8_000, retries: 1, baseDelayMs: 500 },
  fast: { timeoutMs: 5_000, retries: 1, baseDelayMs: 300 },
} satisfies Record<string, RetryPolicy>;

export interface TraceHooks {
  onAttempt?(info: { op: string; attempt: number }): void;
  onError?(info: { op: string; attempt: number; error: unknown }): void;
}

export class UpstreamError extends Error {
  constructor(readonly op: string, readonly cause: unknown) {
    super(`upstream call failed: ${op}`);
    this.name = "UpstreamError";
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function guardedCall<T>(
  op: string,
  policy: RetryPolicy,
  fn: (signal: AbortSignal) => Promise<T>,
  hooks: TraceHooks = {},
): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 1; attempt <= policy.retries + 1; attempt++) {
    hooks.onAttempt?.({ op, attempt });
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), policy.timeoutMs);
    try {
      return await fn(ac.signal);
    } catch (err) {
      lastErr = err;
      hooks.onError?.({ op, attempt, error: err });
      if (attempt <= policy.retries) {
        await sleep(policy.baseDelayMs * 2 ** (attempt - 1));
      }
    } finally {
      clearTimeout(timer);
    }
  }
  throw new UpstreamError(op, lastErr);
}
