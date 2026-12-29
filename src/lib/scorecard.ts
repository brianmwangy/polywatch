// The report card (refinements Step 6): does PolyWatch beat the market?
// Scored only from the shown-forecast log (forecastLog.ts): the estimate the
// site actually showed, against the market price at that same moment, once the
// market has officially resolved (track.ts resolution). Pure.
//
// - Horizons: the last entry shown in the 48h before 7 days, 3 days and 24 hours
//   ahead of the close, plus the final read shown before it closed.
// - Groups: by watchlist, best evidence tier, confidence, and validator verdict.
// - Advantage = market Brier - PolyWatch Brier per market (above 0 = PolyWatch
//   was closer), with a 95% range from its spread; under SMALL_SAMPLE markets
//   the card says the sample is small.

import type { ForecastEntry } from './forecastLog.ts';
import type { Outcome } from './track.ts';

export const HORIZONS = [
  { id: '7d', label: '7 days before', h: 168 },
  { id: '3d', label: '3 days before', h: 72 },
  { id: '24h', label: '24 hours before', h: 24 },
  { id: 'last', label: 'Last shown', h: 0 },
] as const;
export type HorizonId = (typeof HORIZONS)[number]['id'];
export const HORIZON_WINDOW_H = 48;
export const SMALL_SAMPLE = 30;

export interface ScoreStat {
  n: number;
  brier: number | null;
  marketBrier: number | null;
  /** Mean of (market Brier - PolyWatch Brier): above 0 = PolyWatch closer to the outcome. */
  advantage: number | null;
  /** 95% range of the advantage (null under 2 markets). */
  range: [number, number] | null;
  small: boolean;
}

export interface Scorecard {
  entries: number;
  markets: number;
  resolved: number;
  first: string | null;
  horizons: {
    id: HorizonId;
    label: string;
    overall: ScoreStat;
    byWatchlist: Record<string, ScoreStat>;
    byTier: Record<string, ScoreStat>;
    byConfidence: Record<string, ScoreStat>;
    byChecks: Record<string, ScoreStat>;
  }[];
}

const sq = (x: number) => x * x;

export function stat(pairs: { pw: number; mkt: number }[]): ScoreStat {
  const n = pairs.length;
  if (!n) return { n, brier: null, marketBrier: null, advantage: null, range: null, small: true };
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const d = pairs.map(x => x.mkt - x.pw);
  const adv = mean(d);
  let range: [number, number] | null = null;
  if (n >= 2) {
    const sd = Math.sqrt(d.reduce((a, x) => a + sq(x - adv), 0) / (n - 1));
    const half = (1.96 * sd) / Math.sqrt(n);
    range = [adv - half, adv + half];
  }
  return { n, brier: mean(pairs.map(x => x.pw)), marketBrier: mean(pairs.map(x => x.mkt)), advantage: adv, range, small: n < SMALL_SAMPLE };
}

/** The entry that stands for a market at a horizon: the newest shown in the window before it. */
export function entryAt(list: ForecastEntry[], end: number, h: number): ForecastEntry | null {
  const cut = end - h * 3_600_000;
  const from = h === 0 ? -Infinity : cut - HORIZON_WINDOW_H * 3_600_000;
  let best: ForecastEntry | null = null;
  for (const e of list) {
    const t = Date.parse(e.shownAt);
    if (t <= cut && t >= from && (!best || t > Date.parse(best.shownAt))) best = e;
  }
  return best;
}

function group(rows: { e: ForecastEntry; pw: number; mkt: number }[], key: (e: ForecastEntry) => string): Record<string, ScoreStat> {
  const m = new Map<string, { pw: number; mkt: number }[]>();
  for (const r of rows) m.set(key(r.e), [...(m.get(key(r.e)) ?? []), r]);
  return Object.fromEntries([...m.entries()].sort().map(([k, v]) => [k, stat(v)]));
}

export function scorecard(entries: ForecastEntry[], outcomes: Map<string, Outcome>): Scorecard {
  const byMarket = new Map<string, ForecastEntry[]>();
  for (const e of entries) byMarket.set(e.marketId, [...(byMarket.get(e.marketId) ?? []), e]);
  const resolved = [...byMarket.keys()].filter(id => outcomes.get(id) === 0 || outcomes.get(id) === 1);
  const horizons = HORIZONS.map(H => {
    const rows: { e: ForecastEntry; pw: number; mkt: number }[] = [];
    for (const id of resolved) {
      const list = byMarket.get(id) as ForecastEntry[];
      const endIso = list[list.length - 1].endDate;
      const end = endIso ? Date.parse(endIso) : NaN;
      if (!Number.isFinite(end)) continue;
      const e = entryAt(list, end, H.h);
      if (!e) continue;
      const o = outcomes.get(id) as 0 | 1;
      rows.push({ e, pw: sq(e.p - o), mkt: sq(e.price - o) });
    }
    return {
      id: H.id,
      label: H.label,
      overall: stat(rows),
      byWatchlist: group(rows, e => e.watchlist),
      byTier: group(rows, e => e.tier),
      byConfidence: group(rows, e => e.confidence),
      byChecks: group(rows, e => (e.valid === null ? 'unchecked' : e.valid ? 'passed' : 'failed')),
    };
  });
  return { entries: entries.length, markets: byMarket.size, resolved: resolved.length, first: entries[0]?.shownAt ?? null, horizons };
}
