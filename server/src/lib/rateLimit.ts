// Retry + pacing helpers for the Gemini API. No imports, so they are easy to test.

export const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Gemini errors arrive as a JSON string in Error.message; show just the useful part. */
function readableMessage(message: string): string {
  const text = message.trim();
  if (text.startsWith("{")) {
    try {
      const body = JSON.parse(text);
      const err = body.error ?? body;
      const label = [err.status ?? err.code, err.message].filter(Boolean).join(": ");
      if (label) return label;
    } catch {
      // not JSON after all
    }
  }
  return message;
}

/** Node's fetch hides the real reason inside `.cause` ("fetch failed" -> ETIMEDOUT / ENOTFOUND ...). */
export function describeError(e: unknown): string {
  const parts: string[] = [];
  let cur: any = e;
  for (let depth = 0; cur && depth < 4; depth++) {
    const code = cur.code && typeof cur.code === "string" ? ` [${cur.code}]` : "";
    parts.push(`${readableMessage(String(cur.message ?? cur))}${code}`);
    cur = cur.cause;
  }
  return parts.join(" <- caused by: ");
}

const NETWORK_ERROR = /fetch failed|ECONNRESET|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|EPIPE|UND_ERR_|socket hang up|network/i;

export function isTransient(e: unknown): boolean {
  const status = (e as { status?: number })?.status;
  if (status === 429 || status === 500 || status === 503) return true;
  return /429|503|UNAVAILABLE|RESOURCE_EXHAUSTED|overloaded/i.test(String((e as Error)?.message)) ||
    NETWORK_ERROR.test(describeError(e));
}

/** Google tells us how long to wait ("Please retry in 43.37s" / "retryDelay":"43s"). */
export function retryDelayMs(e: unknown): number | null {
  const msg = String((e as Error)?.message ?? "");
  const m = msg.match(/retry in (\d+(?:\.\d+)?)s/i) ?? msg.match(/"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/);
  return m ? Math.ceil(parseFloat(m[1]) * 1000) : null;
}

export interface RetryOptions {
  tries?: number;
  /** Give up (throw) instead of waiting longer than this. Keep it small for user-facing requests. */
  maxWaitMs?: number;
  sleep?: (ms: number) => Promise<void>;
  log?: (message: string) => void;
}

export async function withRetry<T>(fn: () => Promise<T>, opts: RetryOptions = {}): Promise<T> {
  const { tries = 4, maxWaitMs = 8_000, sleep: wait = sleep, log = console.warn } = opts;
  for (let attempt = 1; ; attempt++) {
    try {
      return await fn();
    } catch (e) {
      if (attempt >= tries || !isTransient(e)) throw e;
      const hinted = retryDelayMs(e);
      if (hinted !== null && hinted + 1_000 > maxWaitMs) throw e; // too long to wait here
      const delay = hinted !== null ? hinted + 1_000 : Math.min(1_000 * 2 ** (attempt - 1), maxWaitMs);
      const why = hinted !== null ? "rate-limited" : describeError(e).slice(0, 160);
      log(`  ${why}; retrying in ${Math.ceil(delay / 1000)}s (attempt ${attempt}/${tries})…`);
      await wait(delay);
    }
  }
}

/**
 * Sliding-window limiter: lets at most `limitPerMinute` tokens through in any 60s window.
 * limitPerMinute <= 0 disables it. A single request larger than the limit is let through
 * once the window is empty (it would otherwise wait forever).
 */
export function createTokenThrottle(
  limitPerMinute: number,
  deps: { now?: () => number; sleep?: (ms: number) => Promise<void>; log?: (m: string) => void } = {}
) {
  const { now = Date.now, sleep: wait = sleep, log = console.log } = deps;
  const events: { t: number; tokens: number }[] = [];

  return async function throttle(tokens: number): Promise<void> {
    if (limitPerMinute <= 0) return;
    for (;;) {
      const t = now();
      while (events.length && t - events[0].t >= 60_000) events.shift();
      const used = events.reduce((sum, e) => sum + e.tokens, 0);
      if (events.length === 0 || used + tokens <= limitPerMinute) {
        events.push({ t, tokens });
        return;
      }
      const delay = 60_000 - (t - events[0].t) + 250;
      log(`  pacing: waiting ${Math.ceil(delay / 1000)}s to stay under the embedding token limit…`);
      await wait(delay);
    }
  };
}

/**
 * Runs `attempt` with each model in turn until one works. If every model fails with a temporary
 * error (overloaded / rate-limited), waits and goes round again. Permanent errors stop immediately.
 */
export async function withModelFallback<T>(
  models: string[],
  attempt: (model: string) => Promise<T>,
  opts: { rounds?: number; pauseMs?: number; sleep?: (ms: number) => Promise<void>; log?: (m: string) => void } = {}
): Promise<{ value: T; model: string }> {
  const { rounds = 5, pauseMs = 30_000, sleep: wait = sleep, log = console.log } = opts;
  let lastError: unknown;
  for (let round = 1; round <= rounds; round++) {
    let allTemporary = true;
    for (let i = 0; i < models.length; i++) {
      const model = models[i];
      try {
        return { value: await attempt(model), model };
      } catch (e) {
        lastError = e;
        if (!isTransient(e)) allTemporary = false;
        log(`  ${model}: ${describeError(e).slice(0, 150)}${i < models.length - 1 ? "  → trying the next model" : ""}`);
      }
    }
    if (!allTemporary || round === rounds) break;
    log(`  all models are busy; waiting ${Math.round(pauseMs / 1000)}s, then trying again (round ${round}/${rounds})…`);
    await wait(pauseMs);
  }
  throw lastError;
}
