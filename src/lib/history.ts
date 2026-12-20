// Price history for one market outcome (Polymarket data API /v2/prices-history;
// the old CLOB /prices-history was retired in 2026) and
// how the price moved after each matched headline. Pure: the route fetches,
// the chart draws, tests/history.test.mjs checks the maths.
//
// Polymarket publishes price history, not liquidity history, so the trend line
// is the market's odds; liquidity and volume are shown as current numbers.

export interface PricePoint {
  /** ms since epoch */
  t: number;
  /** 0..1 */
  p: number;
}

export type HistoryInterval = '1d' | '1w' | '1m' | 'max';

/** `bucket` is the bar width in seconds (the API's floors: 300 for 1w, 600 for 1m / max). */
export const INTERVALS: { id: HistoryInterval; label: string; bucket: number }[] = [
  { id: '1d', label: '1D', bucket: 600 },
  { id: '1w', label: '1W', bucket: 3600 },
  { id: '1m', label: '1M', bucket: 14_400 },
  { id: 'max', label: 'ALL', bucket: 86_400 },
];

export const DATA_API = 'https://data-api.polymarket.com';

export function historyUrl(token: string, interval: HistoryInterval): string {
  const b = INTERVALS.find(i => i.id === interval)?.bucket ?? 3600;
  return `${DATA_API}/v2/prices-history?token_id=${encodeURIComponent(token)}&interval=${interval}&bucket_seconds=${b}`;
}

/**
 * { data: [{ timestamp: unix s, price }] } (v2) -> sorted points; the retired
 * { history: [{ t, p }] } shape is read too. Anything malformed is dropped.
 */
export function parseHistory(json: unknown): PricePoint[] {
  const j = json as { data?: unknown; history?: unknown } | null;
  const raw = Array.isArray(j?.data) ? j.data : Array.isArray(j?.history) ? j.history : null;
  if (!raw) return [];
  const out: PricePoint[] = [];
  for (const r of raw as Record<string, unknown>[]) {
    const t = Number(r?.timestamp ?? r?.t);
    const p = Number(r?.price ?? r?.p);
    if (Number.isFinite(t) && t > 0 && Number.isFinite(p) && p >= 0 && p <= 1) out.push({ t: t * 1000, p });
  }
  return out.sort((a, b) => a.t - b.t);
}

/** Price at time t: the last point at or before it, or null before the first point. */
export function priceAt(points: PricePoint[], t: number): number | null {
  let lo = 0;
  let hi = points.length - 1;
  let best: number | null = null;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (points[mid].t <= t) {
      best = points[mid].p;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return best;
}

export interface NewsMove<T> {
  t: number;
  item: T;
  before: number;
  after: number;
  /** after - before, in probability (0.05 = +5 points). */
  move: number;
  /** The window was cut short by the end of the data (news is recent). */
  partial: boolean;
}

/**
 * For each headline inside the chart's range: the price when it came out and
 * `horizonH` hours later (or the latest price, marked partial). Moves are
 * correlation, not proof that the headline caused them.
 */
export function newsMoves<T>(points: PricePoint[], news: { t: number; item: T }[], horizonH = 6): NewsMove<T>[] {
  if (points.length < 2) return [];
  const first = points[0].t;
  const last = points[points.length - 1].t;
  const out: NewsMove<T>[] = [];
  for (const n of news) {
    if (!Number.isFinite(n.t) || n.t < first || n.t > last) continue;
    const before = priceAt(points, n.t);
    const end = n.t + horizonH * 3_600_000;
    const after = priceAt(points, Math.min(end, last));
    if (before === null || after === null) continue;
    out.push({ t: n.t, item: n.item, before, after, move: after - before, partial: end > last });
  }
  return out.sort((a, b) => a.t - b.t);
}

/** Lowest and highest price, padded so a flat line does not sit on the edge. */
export function yRange(points: PricePoint[], extra: number[] = []): [number, number] {
  const vals = [...points.map(p => p.p), ...extra.filter(v => Number.isFinite(v))];
  if (!vals.length) return [0, 1];
  let lo = Math.min(...vals);
  let hi = Math.max(...vals);
  const pad = Math.max(0.02, (hi - lo) * 0.1);
  lo = Math.max(0, lo - pad);
  hi = Math.min(1, hi + pad);
  return [lo, hi];
}
