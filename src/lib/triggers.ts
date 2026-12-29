// Event-driven updates without extra runs (refinements Step 4, 0.18.0). Pure
// and client-safe; tested in tests/triggers.test.mjs.
//
// Markets move between the twice-daily analyst runs. Code, not AI, watches for
// what should overturn a read in the meantime:
//   - a big odds move, or a deadline under 24h away: already in freshnessOf;
//   - official news or a HARD LEAK about the market after its analysis
//     (invalidated: the read predates the fact);
//   - a strong headline after the analysis pointing the other way from the
//     estimate (pending review).
// A triggered read leaves picks, the Advisor and paper trades (freshnessOf
// reads `Estimate.trigger`), keeps its reason on screen, and its market goes to
// the front of its analyst's list at the next scheduled run (flaggedMarkets),
// so the run costs the same and only the order changes. A paid single-market
// re-read (REREAD) exists only as a switch, off, until the owner says yes.

import { freshnessOf } from './insights.ts';
import { matchNews, type MatchedNews } from './signals.ts';
import type { Estimate, EstimateTrigger, NewsItem, PwEvent, PwMarket } from './types.ts';

/** A headline must bear this closely on the market to trigger (the alerts' "close" bar). */
export const TRIGGER_MIN_SCORE = 0.45;

/** The optional paid re-read of one flagged market between runs: OFF until the owner approves (plan Step 4.4). */
export const REREAD = { enabled: false, maxPerDay: 5 } as const;

const officialNews = (m: MatchedNews) =>
  (m.item.tier === 'official' || m.item.flags.includes('official')) && (m.hint.direction !== 'context' || m.item.flags.includes('release'));

/**
 * The news that overturns one estimate since it was analysed, or null. The
 * most serious wins: official news or a hard leak invalidates; a strong
 * headline against the estimate asks for review. Pure.
 */
export function newsTrigger(est: Pick<Estimate, 'analysedAt' | 'probability'>, event: PwEvent, market: PwMarket, news: NewsItem[], now: number): EstimateTrigger | null {
  const since = est.analysedAt ? Date.parse(est.analysedAt) : NaN;
  if (!Number.isFinite(since)) return null;
  const after = news.filter(n => n.publishedAt && Date.parse(n.publishedAt) > since);
  if (!after.length) return null;
  const matched = matchNews(after, event, market, now, 12).filter(m => m.score >= TRIGGER_MIN_SCORE);
  const pick = (m: MatchedNews, status: EstimateTrigger['status'], kind: EstimateTrigger['kind'], reason: string): EstimateTrigger => ({
    status,
    kind,
    reason,
    title: m.item.title,
    url: m.item.url,
    at: m.item.publishedAt as string,
  });
  const official = matched.find(officialNews);
  if (official) return pick(official, 'invalidated', 'official', 'official news after the analysis');
  const leak = matched.find(m => m.item.flags.includes('leak-strong'));
  if (leak) return pick(leak, 'invalidated', 'hard-leak', 'a hard leak after the analysis');
  const against = matched.find(
    m => m.hint.strong && ((m.hint.direction === 'yes' && est.probability < 0.5) || (m.hint.direction === 'no' && est.probability > 0.5)),
  );
  if (against) return pick(against, 'review', 'against', `news after the analysis points ${against.hint.direction.toUpperCase()} (${against.hint.reason})`);
  return null;
}

/** Each estimate with its news trigger set (or cleared), for every market still listed. Pure. */
export function withTriggers(estimates: Estimate[], events: PwEvent[], news: NewsItem[], now: number): Estimate[] {
  const where = new Map<string, { event: PwEvent; market: PwMarket }>();
  for (const e of events) for (const m of e.markets) where.set(m.id, { event: e, market: m });
  return estimates.map(est => {
    const w = where.get(est.marketId);
    const { trigger: _old, ...rest } = est;
    void _old;
    const t = w ? newsTrigger(est, w.event, w.market, news, now) : null;
    return t ? { ...rest, trigger: t } : rest;
  });
}

/**
 * Markets to read first at the next run: every estimate that is invalidated or
 * pending review now (price moves, deadlines, news triggers), not merely stale.
 */
export function flaggedMarkets(estimates: Estimate[], events: PwEvent[], now: number): Set<string> {
  const yes = new Map<string, number>();
  for (const e of events) for (const m of e.markets) yes.set(m.id, m.yes);
  const out = new Set<string>();
  for (const est of estimates) {
    const live = yes.get(est.marketId);
    if (live === undefined) continue;
    const s = freshnessOf(est, live, now, undefined, { ignoreAge: true }).status;
    if (s === 'invalidated' || s === 'review') out.add(est.marketId);
  }
  return out;
}
