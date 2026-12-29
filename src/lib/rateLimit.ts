// Basic rate limits for the public API routes (refinements Step 3, PW-42),
// pure and tested in tests/ratelimit.test.mjs; src/proxy.ts applies them.
//
// The repo and the site are public, and most routes call upstream services
// (Gamma, Google News, Hacker News) on a cache miss, so one client hammering
// them could get PolyWatch itself blocked. Counts live in memory per server
// instance: a cold start or a second instance starts afresh, so this is a
// guard against floods, not an exact quota. Limits sit well above what the
// app's own pages use (the Breaking page staggers ~30 news searches a load).

export interface Limit {
  /** Requests allowed per window. */
  max: number;
  windowMs: number;
}

export const LIMITS: Record<'api' | 'search', Limit> = {
  /** Every /api/* request from one client. */
  api: { max: 240, windowMs: 60_000 },
  /** Targeted news searches (/api/news?q=): each miss is an upstream call. */
  search: { max: 60, windowMs: 60_000 },
};

export interface Verdict {
  ok: boolean;
  /** Seconds until the window frees a slot (when refused). */
  retryAfter: number;
  remaining: number;
}

/** A fixed-window counter keyed by client. `now` is passed in so tests can drive the clock. */
export class RateLimiter {
  private hits = new Map<string, { start: number; count: number }>();
  private limit: Limit;
  private maxKeys: number;
  constructor(limit: Limit, maxKeys = 10_000) {
    this.limit = limit;
    this.maxKeys = maxKeys;
  }

  check(key: string, now: number): Verdict {
    const { max, windowMs } = this.limit;
    let h = this.hits.get(key);
    if (!h || now - h.start >= windowMs) {
      if (this.hits.size >= this.maxKeys) this.prune(now);
      h = { start: now, count: 0 };
      this.hits.set(key, h);
    }
    h.count++;
    const ok = h.count <= max;
    return { ok, retryAfter: ok ? 0 : Math.max(1, Math.ceil((h.start + windowMs - now) / 1000)), remaining: Math.max(0, max - h.count) };
  }

  private prune(now: number) {
    for (const [k, h] of this.hits) if (now - h.start >= this.limit.windowMs) this.hits.delete(k);
    // Still full (a flood of distinct keys): start over rather than grow without bound.
    if (this.hits.size >= this.maxKeys) this.hits.clear();
  }
}

/** The client's address from the proxy headers Vercel sets (first x-forwarded-for hop), else "unknown". */
export function clientKey(headers: { get(name: string): string | null }): string {
  const fwd = headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  return fwd || headers.get('x-real-ip')?.trim() || 'unknown';
}
