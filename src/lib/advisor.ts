// The advisor: capital-first suggestions for the owner's real stake (owner's
// brief, 2026-12-29: protect the principal first, be patient, odds
// mostly 60-84¢, 2-3 markets at a time). Pure and client-safe: /api/advisor
// ranks the markets, the Portfolio and Paper pages size them on the owner's
// principal, and the paper "advisor book" (scripts/paper.ts) tests the same
// rules with pretend money. PolyWatch never places a bet.
//
// A prediction market is not a bond: every position can go to zero. "Protect
// the principal" here means: most of it stays in cash, no single market can
// cost more than a small slice, a bet is only suggested where PolyWatch's own
// estimate beats the price you would pay, and correlated bets are not stacked.

import { freshnessOf } from './insights.ts';
import { inconsistencies } from './consistency.ts';
import { passedChecks, validationNote } from './validator.ts';
import { sidePrices, type PaperRules, type Side, PAPER } from './paper.ts';
import type { Valued } from './portfolio.ts';
import type { Confidence, Estimate, PwEvent, PwMarket } from './types.ts';
import type { WatchlistId } from './watchlists.ts';

export const ADVISOR = {
  /** Price band for the side bought (owner: "odds mostly between 60 to 84"). */
  lo: 0.6,
  hi: 0.84,
  /** PolyWatch must beat the ask by this much (3 points) before money goes in. */
  minEdge: 0.03,
  minLiquidity: 10_000,
  /** A wide book costs you on the way in and out. */
  maxSpread: 0.04,
  maxDays: 30,
  kellyFraction: 0.25,
  /** No single market may risk more than this share of the principal. */
  maxStakePct: 0.1,
  /** At least half the principal stays in cash. */
  maxDeployedPct: 0.5,
  maxPicks: 3,
  minStakeUsd: 2,
};

/** The owner's principal. Positions are in US dollars (Polymarket settles in USDC), so the rate converts. */
export interface AdvisorSettings {
  principal: number;
  currency: 'KES' | 'USD';
  /** Kenyan shillings per US dollar. */
  kesPerUsd: number;
}
/** No principal until the owner enters one (it stays in their browser, never in the repo). */
export const DEFAULT_SETTINGS: AdvisorSettings = { principal: 0, currency: 'KES', kesPerUsd: 130 };
export const SETTINGS_KEY = 'polywatch-advisor-v1';

export const principalUsd = (s: AdvisorSettings) => (s.currency === 'USD' ? s.principal : s.principal / s.kesPerUsd);
export const toLocal = (usd: number, s: AdvisorSettings) => (s.currency === 'USD' ? usd : usd * s.kesPerUsd);

export type Risk = 'low' | 'medium' | 'high';

export interface Candidate {
  marketId: string;
  eventId: string;
  eventSlug: string;
  eventTitle: string;
  label: string;
  watchlist: WatchlistId;
  side: Side;
  /** What you pay per share (the ask for that side), PolyWatch's probability for it, and the gap. */
  price: number;
  p: number;
  edge: number;
  confidence: Confidence;
  rationale: string;
  keyRisk: string;
  endDate: string | null;
  days: number;
  liquidity: number;
  spread: number;
  /** Per dollar staked: profit if it wins, and PolyWatch's expected profit. */
  winReturn: number;
  expectedReturn: number;
  /** Chance of losing the stake, by PolyWatch's estimate. */
  lossChance: number;
  risk: Risk;
  /** Ranking score: expected return, discounted for weaker confidence and longer lock-up. */
  score: number;
}

export interface Rejection {
  marketId: string;
  label: string;
  eventTitle: string;
  why: string;
}

const CONF_WEIGHT: Record<Confidence, number> = { high: 1, medium: 0.7, low: 0 };

export function riskOf(lossChance: number): Risk {
  return lossChance <= 0.15 ? 'low' : lossChance <= 0.3 ? 'medium' : 'high';
}

/**
 * Every market where one side is priced inside the band, judged by the rules.
 * Returns the qualifying candidates, best first, and the near misses with a
 * reason (the first rule that failed), so the advice can say why not.
 */
export function rankCandidates(events: PwEvent[], estimates: Map<string, Estimate>, now: number, rules = ADVISOR): { candidates: Candidate[]; rejected: Rejection[] } {
  const candidates: Candidate[] = [];
  const rejected: Rejection[] = [];
  const clashes = inconsistencies(events, estimates);
  for (const e of events) {
    for (const m of e.markets) {
      if (m.closed) continue;
      for (const side of ['yes', 'no'] as Side[]) {
        const { ask, bid } = sidePrices(m, side, PAPER.slippage);
        if (ask < rules.lo || ask > rules.hi) continue;
        const est = estimates.get(m.id);
        const reject = (why: string) => rejected.push({ marketId: m.id, label: m.label, eventTitle: e.title, why });
        const days = m.endDate ? (Date.parse(m.endDate) - now) / 86_400_000 : Infinity;
        if (!est) {
          reject('PolyWatch has not read it yet');
          continue;
        }
        const p = side === 'yes' ? est.probability : 1 - est.probability;
        const edge = p - ask;
        const fresh = freshnessOf(est, m.yes, now);
        if (fresh.status !== 'current') reject(`PolyWatch's read is not current: ${fresh.reason}`);
        else if (!passedChecks(est)) reject(`failed PolyWatch's checks: ${validationNote(est.validation)}`);
        else if (clashes.has(m.id)) reject(`contradicts a related market: ${clashes.get(m.id)}`);
        else if (est.confidence === 'low' || est.unstable) reject('low confidence, or the analysts disagree between runs');
        else if (edge < rules.minEdge) reject(edge < 0 ? `PolyWatch (${Math.round(p * 100)}%) is below the price` : `edge only ${Math.round(edge * 100)} point(s)`);
        else if (m.liquidity < rules.minLiquidity) reject('thin market');
        else if (ask - bid > rules.maxSpread) reject('wide bid/ask spread');
        else if (!(days > 0.5 && days <= rules.maxDays)) reject(days <= 0.5 ? 'closes within 12 hours' : 'closes too far out');
        else {
          const winReturn = 1 / ask - 1;
          const expectedReturn = p / ask - 1;
          candidates.push({
            marketId: m.id,
            eventId: e.id,
            eventSlug: e.slug,
            eventTitle: e.title,
            label: m.label,
            watchlist: e.watchlist,
            side,
            price: ask,
            p,
            edge,
            confidence: est.confidence,
            rationale: est.rationale,
            keyRisk: est.keyRisk,
            endDate: m.endDate,
            days,
            liquidity: m.liquidity,
            spread: ask - bid,
            winReturn,
            expectedReturn,
            lossChance: 1 - p,
            risk: riskOf(1 - p),
            score: (expectedReturn * CONF_WEIGHT[est.confidence]) / Math.sqrt(Math.max(1, days) / 7),
          });
        }
      }
    }
  }
  candidates.sort((a, b) => b.score - a.score);
  return { candidates, rejected };
}

export interface Suggestion extends Candidate {
  /** Suggested stake in US dollars (0 = do not add now, see `note`). */
  stakeUsd: number;
  shares: number;
  /** In the owner's currency. */
  stakeLocal: number;
  profitIfWinLocal: number;
  expectedProfitLocal: number;
  note?: string;
}

export interface Held {
  marketId: string;
  eventSlug: string;
  watchlist?: WatchlistId;
  cost: number;
}

/**
 * Up to `maxPicks` suggestions, sized on the principal: quarter Kelly, capped
 * at maxStakePct of the principal and by what is left of the deployable half.
 * Skips markets already held, events already held (one bet per event), and a
 * second "best model" market (they all hinge on the same leaderboard).
 */
export function suggest(candidates: Candidate[], held: Held[], s: AdvisorSettings, rules = ADVISOR): { picks: Suggestion[]; deployable: number } {
  const principal = principalUsd(s);
  const deployed = held.reduce((t, h) => t + h.cost, 0);
  let room = Math.max(0, principal * rules.maxDeployedPct - deployed);
  const heldEvents = new Set(held.map(h => h.eventSlug));
  const heldIds = new Set(held.map(h => h.marketId));
  let bestModel = held.some(h => h.watchlist === 'best-model');
  const picks: Suggestion[] = [];
  for (const c of candidates) {
    if (picks.length >= rules.maxPicks) break;
    if (heldIds.has(c.marketId) || heldEvents.has(c.eventSlug)) continue;
    if (c.watchlist === 'best-model' && bestModel) continue;
    const kelly = ((c.p - c.price) / (1 - c.price)) * rules.kellyFraction;
    let stake = Math.min(principal * kelly, principal * rules.maxStakePct, room);
    let note: string | undefined;
    if (stake < rules.minStakeUsd) {
      note = room < rules.minStakeUsd ? 'Your deployable half is in use: wait for a position to close.' : 'The edge is too small to size.';
      stake = 0;
    }
    stake = Math.floor(stake * 100) / 100;
    room -= stake;
    heldEvents.add(c.eventSlug);
    if (c.watchlist === 'best-model') bestModel = true;
    picks.push({
      ...c,
      stakeUsd: stake,
      shares: stake > 0 ? stake / c.price : 0,
      stakeLocal: toLocal(stake, s),
      profitIfWinLocal: toLocal(stake * c.winReturn, s),
      expectedProfitLocal: toLocal(stake * c.expectedReturn, s),
      ...(note ? { note } : {}),
    });
  }
  return { picks, deployable: Math.max(0, principal * rules.maxDeployedPct - deployed) };
}

export interface BookStats {
  principalUsd: number;
  /** Principal plus realized P&L minus what is staked: money not at risk. */
  cash: number;
  deployed: number;
  deployedPct: number;
  /** Everything open loses: what is left of the principal. */
  worstCase: number;
  worstCasePct: number;
  /** Expected P&L of the open book by PolyWatch's estimates (the market price where it has none). */
  expectedPnl: number;
  /** Chance that at least one open position loses (treating them as independent). */
  anyLossChance: number | null;
  /** Largest single stake as a share of the principal. */
  largestPct: number;
  realized: number;
  unrealized: number;
  /** Principal plus all P&L, at today's prices. */
  equity: number;
  returnPct: number;
  notes: { level: 'warn' | 'info' | 'ok'; text: string }[];
}

/** PolyWatch's probability for the side a position holds. */
export function sideProbability(outcome: string, est: Estimate | undefined): number | null {
  if (!est) return null;
  const o = outcome.toLowerCase();
  if (o === 'yes') return est.probability;
  if (o === 'no') return 1 - est.probability;
  return null;
}

/** The financial picture of the owner's book against the principal, with the advisor's notes. */
export function bookStats(rows: Valued[], estimates: Map<string, Estimate>, s: AdvisorSettings, now: number, rules = ADVISOR): BookStats {
  const principal = principalUsd(s);
  const open = rows.filter(r => !r.realized);
  const done = rows.filter(r => r.realized && r.pnl !== null);
  const deployed = open.reduce((t, r) => t + r.cost, 0);
  const realized = done.reduce((t, r) => t + (r.pnl as number), 0);
  const unrealized = open.reduce((t, r) => t + (r.pnl ?? 0), 0);
  const notes: BookStats['notes'] = [];
  let expected = 0;
  let allWin = 1;
  let known = 0;
  for (const r of open) {
    const est = estimates.get(r.position.marketId);
    const p = sideProbability(r.position.outcome, est) ?? r.price;
    if (p === null) continue;
    known++;
    expected += r.position.shares * p - r.cost;
    allWin *= p;
    const pct = r.cost / principal;
    const name = r.position.title;
    if (pct > rules.maxStakePct + 1e-9) notes.push({ level: 'warn', text: `${name}: ${Math.round(pct * 100)}% of your principal in one market (the plan's cap is ${Math.round(rules.maxStakePct * 100)}%). Don't add to it; let it settle.` });
    const pw = sideProbability(r.position.outcome, est);
    if (pw !== null && r.price !== null && pw < r.price - 0.05) notes.push({ level: 'warn', text: `${name}: PolyWatch now puts your side at ${Math.round(pw * 100)}%, below the ${Math.round(r.price * 100)}¢ price. Consider selling to protect the stake.` });
    else if (pw !== null && r.price !== null) notes.push({ level: 'ok', text: `${name}: PolyWatch ${Math.round(pw * 100)}% vs price ${Math.round(r.price * 100)}¢: the thesis holds${pw - r.price < 0.02 ? ', but there is little edge left; holding to the result is fine, adding is not' : ''}.` });
    const end = est?.endDate;
    if (end && Date.parse(end) - now < 3 * 86_400_000 && Date.parse(end) > now) notes.push({ level: 'info', text: `${name} resolves within 3 days: the money comes back to cash then.` });
  }
  const groups = new Map<string, number>();
  for (const r of open) groups.set(r.position.eventSlug, (groups.get(r.position.eventSlug) ?? 0) + 1);
  for (const [slug, n] of groups) if (n > 1) notes.push({ level: 'warn', text: `${n} positions in one event (${slug}): they win or lose together.` });
  const deployedPct = principal ? deployed / principal : 0;
  if (deployedPct > rules.maxDeployedPct) notes.push({ level: 'warn', text: `${Math.round(deployedPct * 100)}% of the principal is staked; the plan keeps at least ${Math.round((1 - rules.maxDeployedPct) * 100)}% in cash.` });
  else notes.push({ level: 'ok', text: `${Math.round((1 - deployedPct) * 100)}% of the principal is in cash, out of risk.` });
  const equity = principal + realized + unrealized;
  return {
    principalUsd: principal,
    cash: principal + realized - deployed,
    deployed,
    deployedPct,
    worstCase: principal + realized - deployed,
    worstCasePct: principal ? (principal + realized - deployed) / principal : 0,
    expectedPnl: expected,
    anyLossChance: known ? 1 - allWin : null,
    largestPct: principal ? Math.max(0, ...open.map(r => r.cost)) / principal : 0,
    realized,
    unrealized,
    equity,
    returnPct: principal ? (equity - principal) / principal : 0,
    notes,
  };
}

/** The paper "advisor book": the same plan on a round $500 of pretend money, so it is tested before it is trusted. */
export const ADVISOR_PAPER: PaperRules = {
  ...PAPER,
  start: '2026-12-29T00:00:00Z',
  end: '2027-01-29T00:00:00Z',
  bankroll: 500,
  minEdge: ADVISOR.minEdge,
  minPrice: ADVISOR.lo,
  maxPrice: ADVISOR.hi,
  minLiquidity: ADVISOR.minLiquidity,
  kellyFraction: ADVISOR.kellyFraction,
  maxStakePct: ADVISOR.maxStakePct,
  minStake: ADVISOR.minStakeUsd,
  maxExposurePct: ADVISOR.maxDeployedPct,
  maxPerEvent: 1,
  freshOnly: true,
  maxOpen: ADVISOR.maxPicks,
  sideInBand: true,
  maxSpread: ADVISOR.maxSpread,
  /** Patient: only cut when the estimate falls 5 points below the bid, not on every wobble. */
  exitEdge: 0.05,
  maxDays: ADVISOR.maxDays,
};

/** Shortcut for the routes: markets from events by id. */
export function marketIndex(events: PwEvent[]): Map<string, { event: PwEvent; market: PwMarket }> {
  return new Map(events.flatMap(e => e.markets.map(m => [m.id, { event: e, market: m }] as const)));
}
