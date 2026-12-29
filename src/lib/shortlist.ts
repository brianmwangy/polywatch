// Top picks: a short list of favourites priced in a band (60-80¢ by default)
// that PolyWatch's own news-based read backs. Pure; tested in
// tests/shortlist.test.mjs and shown on the Markets page.
//
// The idea: a favourite at 60-80¢ pays 25-67% if it wins, and the market
// already says it is likely. A pick is worth acting on only when PolyWatch's
// read of the news puts the favourite's chance clearly ABOVE its price.
//
// Tiers, best first:
//   backed   PolyWatch gives the favourite >= 5 points more than its price,
//            with medium or high confidence (a LEAN on the favourite).
//   agrees   PolyWatch is at or above the price, but by less, or with low confidence.
//   unread   No PolyWatch read for this market yet (market numbers only).
// Markets where PolyWatch puts the favourite BELOW its price are left out
// and counted, never shown as picks.
// At most one pick per event and two per watchlist, so five picks are five
// different bets, not five outcomes of one question.
//
// Stability: picks you were already shown (`incumbents`) stay unless they
// clearly fail: they get a PICK_BUFFER price margin around the band and keep
// their place ahead of newcomers in the same tier. Each one that leaves is
// reported in `dropped` with the reason, so a change is never silent.

import { CONF_WEIGHT, MIN_EDGE } from './insights.ts';
import { favourite, inBand, PICK_BAND, rankMarket, type Band } from './rank.ts';
import type { Confidence, Estimate, PwEvent, PwMarket } from './types.ts';
import { freshnessOf, type FreshnessInfo } from './insights.ts';

export type PickTier = 'backed' | 'agrees' | 'unread';
/** `against` and `stale` rows are listed in the full band table, never picked. */
export type RowTier = PickTier | 'against' | 'stale';

export const MIN_PICK_LIQUIDITY = 5_000;
/** Extra price room for a current pick before it leaves the band (3¢ each side). */
export const PICK_BUFFER = 0.03;
export const PICKS = 5;
const MAX_PER_WATCHLIST = 2;

export interface Pick {
  event: PwEvent;
  market: PwMarket;
  /** The favourite side and its live price. */
  side: string;
  price: number;
  /** Return on $1 if the favourite wins: (1 - p) / p. */
  payoff: number;
  tier: RowTier;
  /** PolyWatch's chance for the favourite side, its edge over the price, and expected return per $1. */
  pwChance: number | null;
  edge: number | null;
  ev: number | null;
  confidence: Confidence | null;
  rationale: string | null;
  /** Freshness of PolyWatch's read (null when unread). */
  fresh: FreshnessInfo | null;
  daysLeft: number;
  priority: number;
  score: number;
}

export interface Shortlist {
  picks: Pick[];
  /** Every candidate in the band, picks included, best first; `against` rows last. */
  all: Pick[];
  /** Markets in the band (and liquid enough) before the PolyWatch filter. */
  candidates: number;
  /** In the band, but PolyWatch puts the favourite below its price. */
  against: number;
  band: Band;
  /** Current picks (incumbents) that are no longer picks, with why. */
  dropped: { marketId: string; reason: string }[];
}

const TIER_RANK: Record<RowTier, number> = { backed: 3, agrees: 2, unread: 1, stale: 0, against: 0 };

export function shortlist(
  events: PwEvent[],
  estimates: Map<string, Estimate>,
  now: number,
  windowDays: number,
  opts: { band?: Band; n?: number; minLiquidity?: number; incumbents?: string[] } = {},
): Shortlist {
  const incumbents = new Set(opts.incumbents ?? []);
  const band = opts.band ?? PICK_BAND;
  const n = opts.n ?? PICKS;
  const minLiq = opts.minLiquidity ?? MIN_PICK_LIQUIDITY;
  let candidates = 0;
  let against = 0;
  const all: Pick[] = [];

  for (const event of events) {
    for (const market of event.markets) {
      const held = incumbents.has(market.id);
      const wide = held ? { lo: band.lo - PICK_BUFFER, hi: band.hi + PICK_BUFFER } : band;
      if (market.closed || market.liquidity < minLiq || !inBand(market, wide)) continue;
      candidates++;
      const fav = favourite(market);
      const r = rankMarket(event, market, now, windowDays);
      const est = estimates.get(market.id);
      // The favourite of a binary market is Yes or No; PolyWatch's probability is always for Yes.
      const yesLabel = (market.outcomes.find(o => o.label.toLowerCase() === 'yes') ?? market.outcomes[0]).label;
      const favIsYes = fav.label === yesLabel;
      const pwChance = est ? (favIsYes ? est.probability : 1 - est.probability) : null;
      let tier: RowTier = 'unread';
      let edge: number | null = null;
      let ev: number | null = null;
      const fresh = est ? freshnessOf(est, market.yes, now) : null;
      if (est && pwChance !== null && fresh && fresh.status !== 'current') {
        // Stale, invalidated or pending review: shown in the band table with why, never a pick.
        edge = pwChance - fav.price;
        ev = pwChance / fav.price - 1;
        tier = 'stale';
      } else if (est && pwChance !== null) {
        edge = pwChance - fav.price;
        ev = pwChance / fav.price - 1;
        if (edge < 0) {
          against++;
          tier = 'against';
        } else tier = edge >= MIN_EDGE && est.confidence !== 'low' ? 'backed' : 'agrees';
      }
      // Within a tier: expected return weighted by confidence; unread ones by market priority.
      const score = ev !== null && est ? ev * CONF_WEIGHT[est.confidence] : r.priority / 1000;
      all.push({
        event,
        market,
        side: fav.label,
        price: fav.price,
        payoff: r.payoff,
        tier,
        pwChance,
        edge,
        ev,
        confidence: est?.confidence ?? null,
        rationale: est?.rationale || null,
        fresh,
        daysLeft: r.daysLeft,
        priority: r.priority,
        score,
      });
    }
  }

  all.sort((a, b) => TIER_RANK[b.tier] - TIER_RANK[a.tier] || b.score - a.score);
  const picks: Pick[] = [];
  const perEvent = new Set<string>();
  const perList = new Map<string, number>();
  const take = (p: Pick) => {
    if (picks.length >= n || p.tier === 'against' || p.tier === 'stale' || picks.includes(p)) return;
    if (perEvent.has(p.event.id)) return;
    if ((perList.get(p.event.watchlist) ?? 0) >= MAX_PER_WATCHLIST) return;
    picks.push(p);
    perEvent.add(p.event.id);
    perList.set(p.event.watchlist, (perList.get(p.event.watchlist) ?? 0) + 1);
  };
  // A current pick keeps its seat while it still qualifies, unless a newcomer is in a higher tier.
  for (const tier of ['backed', 'agrees', 'unread'] as const) {
    for (const p of all) if (p.tier === tier && incumbents.has(p.market.id)) take(p);
    for (const p of all) if (p.tier === tier) take(p);
  }
  picks.sort((a, b) => TIER_RANK[b.tier] - TIER_RANK[a.tier] || b.score - a.score);

  const kept = new Set(picks.map(p => p.market.id));
  const dropped: { marketId: string; reason: string }[] = [];
  for (const id of incumbents) {
    if (kept.has(id)) continue;
    dropped.push({ marketId: id, reason: dropReason(id, all, events, minLiq) });
  }
  return { picks, all, candidates, against, band, dropped };
}

function dropReason(id: string, all: Pick[], events: PwEvent[], minLiq: number): string {
  const row = all.find(p => p.market.id === id);
  if (row?.tier === 'against') {
    return `PolyWatch now puts ${row.side} at ${Math.round((row.pwChance ?? 0) * 100)}%, below its ${Math.round(row.price * 100)}¢ price`;
  }
  if (row?.tier === 'stale') return `PolyWatch's read is ${row.fresh?.status === 'invalidated' ? 'invalidated' : row.fresh?.status === 'review' ? 'pending review' : 'stale'}: ${row.fresh?.reason}`;
  if (row) return 'outranked: a market in a higher tier took its place';
  for (const e of events)
    for (const m of e.markets) {
      if (m.id !== id) continue;
      if (m.closed) return 'market closed';
      if (m.liquidity < minLiq) return `liquidity fell below $${minLiq / 1000}K`;
      const f = favourite(m);
      return `favourite now ${f.label} at ${Math.round(f.price * 100)}¢, outside the band`;
    }
  return 'market closed or left the time window';
}
