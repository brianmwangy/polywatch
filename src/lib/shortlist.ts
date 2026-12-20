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

import { CONF_WEIGHT, MIN_EDGE } from './insights.ts';
import { favourite, inBand, PICK_BAND, rankMarket, type Band } from './rank.ts';
import type { Confidence, Estimate, PwEvent, PwMarket } from './types.ts';

export type PickTier = 'backed' | 'agrees' | 'unread';
/** `against` rows are listed in the full band table, never picked. */
export type RowTier = PickTier | 'against';

export const MIN_PICK_LIQUIDITY = 5_000;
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
}

const TIER_RANK: Record<RowTier, number> = { backed: 3, agrees: 2, unread: 1, against: 0 };

export function shortlist(
  events: PwEvent[],
  estimates: Map<string, Estimate>,
  now: number,
  windowDays: number,
  opts: { band?: Band; n?: number; minLiquidity?: number } = {},
): Shortlist {
  const band = opts.band ?? PICK_BAND;
  const n = opts.n ?? PICKS;
  const minLiq = opts.minLiquidity ?? MIN_PICK_LIQUIDITY;
  let candidates = 0;
  let against = 0;
  const all: Pick[] = [];

  for (const event of events) {
    for (const market of event.markets) {
      if (market.closed || market.liquidity < minLiq || !inBand(market, band)) continue;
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
      if (est && pwChance !== null) {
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
  for (const p of all) {
    if (picks.length >= n) break;
    if (p.tier === 'against') continue;
    if (perEvent.has(p.event.id)) continue;
    if ((perList.get(p.event.watchlist) ?? 0) >= MAX_PER_WATCHLIST) continue;
    picks.push(p);
    perEvent.add(p.event.id);
    perList.set(p.event.watchlist, (perList.get(p.event.watchlist) ?? 0) + 1);
  }
  return { picks, all, candidates, against, band };
}
