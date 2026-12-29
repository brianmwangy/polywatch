// Top picks: a short list of favourites priced in a band (60-80¢ by default)
// that PolyWatch's own news-based read backs. Pure; tested in
// tests/shortlist.test.mjs and shown on the Markets page.
//
// The idea: a favourite at 60-80¢ pays 25-67% if it wins, and the market
// already says it is likely. A pick is worth acting on only when PolyWatch's
// read of the news puts the favourite's chance clearly ABOVE its price.
//
// Classes (refinements Step 2, 2026-12-29): a band price is a filter, not
// evidence, so only `backed` markets are opportunities and the list can be empty.
//   backed         a CURRENT read (see freshnessOf) giving the favourite >= 3
//                  points more than its price, medium or high confidence,
//                  consistent with related markets.
//   watch          current and consistent, PolyWatch at or above the price but
//                  by less than 3 points.
//   insufficient   no read yet, low confidence / unstable runs, or the read
//                  failed the validator (validator.ts, Step 6).
//   contradictory  PolyWatch below the price, or its estimate contradicts a
//                  related market (see consistency.ts, or the validator's
//                  consistent check).
//   stale          the read is stale, invalidated or pending review.
// At most one pick per event and two per watchlist, so five picks are five
// different bets, not five outcomes of one question.
//
// Stability: picks you were already shown (`incumbents`) stay unless they
// clearly fail: they get a PICK_BUFFER price margin around the band and keep
// their place ahead of newcomers in the same tier. Each one that leaves is
// reported in `dropped` with the reason, so a change is never silent.

import { CONF_WEIGHT } from './insights.ts';
import { inconsistencies } from './consistency.ts';
import { passedChecks, validationNote } from './validator.ts';
import { favourite, inBand, PICK_BAND, rankMarket, type Band } from './rank.ts';
import type { Confidence, Estimate, PwEvent, PwMarket } from './types.ts';
import { freshnessOf, type FreshnessInfo } from './insights.ts';

/** Only `backed` markets are picks; the other classes are listed in the band table with why. */
export type RowTier = 'backed' | 'watch' | 'insufficient' | 'contradictory' | 'stale';
/** Edge needed for an evidence-backed opportunity (the Advisor's bar). */
export const OPPORTUNITY_EDGE = 0.03;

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
  /** Why this market is in its class, in one line. */
  reason: string;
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

const TIER_RANK: Record<RowTier, number> = { backed: 4, watch: 3, insufficient: 2, stale: 1, contradictory: 0 };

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
  const clashes = inconsistencies(events, estimates);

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
      let tier: RowTier = 'insufficient';
      let reason = 'PolyWatch has not read this market yet';
      let edge: number | null = null;
      let ev: number | null = null;
      const fresh = est ? freshnessOf(est, market.yes, now) : null;
      if (est && pwChance !== null && fresh) {
        edge = pwChance - fav.price;
        ev = pwChance / fav.price - 1;
        const clash = clashes.get(market.id);
        if (fresh.status !== 'current') {
          tier = 'stale';
          reason = `PolyWatch's read is ${fresh.status === 'review' ? 'pending review' : fresh.status}: ${fresh.reason}`;
        } else if (!passedChecks(est)) {
          // Step 6 validator: published and shown, but never a pick.
          tier = est.validation?.failed.some(f => f.check === 'consistent') ? 'contradictory' : 'insufficient';
          reason = `failed PolyWatch's checks: ${validationNote(est.validation)}`;
        } else if (edge < 0) {
          against++;
          tier = 'contradictory';
          reason = `PolyWatch puts ${fav.label} at ${Math.round(pwChance * 100)}%, below its ${Math.round(fav.price * 100)}¢ price`;
        } else if (clash) {
          tier = 'contradictory';
          reason = clash;
        } else if (est.confidence === 'low' || est.unstable) {
          tier = 'insufficient';
          reason = est.unstable ? 'the last runs disagree by more than 20 points' : 'low confidence: little evidence beyond the price';
        } else if (edge >= OPPORTUNITY_EDGE) {
          tier = 'backed';
          reason = `PolyWatch ${Math.round(pwChance * 100)}% vs ${Math.round(fav.price * 100)}¢: +${Math.round(edge * 100)} pts, ${est.confidence} confidence`;
        } else {
          tier = 'watch';
          reason = `PolyWatch agrees with the price, but by only ${Math.round(edge * 100)} pt(s): not enough edge`;
        }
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
        reason,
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
    if (picks.length >= n || p.tier !== 'backed' || picks.includes(p)) return;
    if (perEvent.has(p.event.id)) return;
    if ((perList.get(p.event.watchlist) ?? 0) >= MAX_PER_WATCHLIST) return;
    picks.push(p);
    perEvent.add(p.event.id);
    perList.set(p.event.watchlist, (perList.get(p.event.watchlist) ?? 0) + 1);
  };
  // A current pick keeps its seat while it still qualifies, unless a newcomer is in a higher tier.
  for (const tier of ['backed'] as const) {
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
  if (row && row.tier !== 'backed') return `now ${row.tier}: ${row.reason}`;
  if (row) return 'outranked: a stronger opportunity took its place';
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
