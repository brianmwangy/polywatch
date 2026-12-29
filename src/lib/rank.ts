// Market rankings. Every score here comes from Polymarket's own numbers
// (price, liquidity, volume, close date). None of it is a forecast: PolyWatch's
// own probability and edge arrive with the agent reads in step 3 and will be a
// separate ranking.
//
// Rankings work per market (one outcome of an event), because that is what is
// bought. Unit-tested in tests/rank.test.mjs.

import type { PwEvent, PwMarket } from './types.ts';
import type { WatchlistId } from './watchlists.ts';

const DAY = 86_400_000;

/** Watchlists whose markets settle on a public, checkable fact: easiest to research. */
const RESEARCHABILITY: Record<WatchlistId, number> = {
  'best-model': 1, // a public leaderboard on a fixed date
  releases: 1, // the model is out or it isn't; changelogs and leaks lead
  spacex: 0.8, // launch schedules and FAA notices are public
  openai: 0.6,
  jensen: 0.6,
  musk: 0.5,
  other: 0.4,
};

/** Weights of the priority score (sum to 100). */
export const PRIORITY_WEIGHTS = {
  liquidity: 25, // can a position be entered and left without moving the price
  volume: 20, // is the market active, so news gets priced in
  time: 20, // sooner close turns capital over faster
  research: 20, // settles on a public, checkable fact
  momentum: 15, // moved in the last 24h: something is happening
} as const;

export interface Ranked {
  event: PwEvent;
  market: PwMarket;
  /** The side the market favours and its price. */
  favourite: { label: string; price: number };
  /** 0..1: how lopsided the price is. 0 = coin flip, 1 = settled. */
  surety: number;
  /** Return on the favourite if it wins at today's price: (1 - p) / p. */
  payoff: number;
  daysLeft: number;
  /** 0..100 and its parts, each 0..1 before weighting. */
  priority: number;
  parts: Record<keyof typeof PRIORITY_WEIGHTS, number>;
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
/** log10 scale: `full` dollars or more scores 1, $1 scores 0. */
const logScore = (v: number, full: number) => clamp01(Math.log10(Math.max(1, v)) / Math.log10(full));

export function favourite(m: PwMarket): { label: string; price: number } {
  return m.outcomes.reduce((best, o) => (o.price > best.price ? o : best), m.outcomes[0]);
}

export function rankMarket(event: PwEvent, market: PwMarket, now: number, windowDays: number): Ranked {
  const fav = favourite(market);
  const end = market.endDate ? Date.parse(market.endDate) : NaN;
  const daysLeft = Number.isFinite(end) ? Math.max(0, (end - now) / DAY) : windowDays;
  const parts = {
    liquidity: logScore(market.liquidity, 100_000),
    volume: logScore(market.volume24hr, 50_000),
    time: clamp01(1 - daysLeft / Math.max(1, windowDays)),
    research: RESEARCHABILITY[event.watchlist],
    // A 10-point move in a day is a strong signal; more counts the same.
    momentum: clamp01(Math.abs(market.change24h ?? 0) / 0.1),
  };
  const priority = (Object.keys(PRIORITY_WEIGHTS) as (keyof typeof PRIORITY_WEIGHTS)[]).reduce(
    (s, k) => s + PRIORITY_WEIGHTS[k] * parts[k],
    0,
  );
  return {
    event,
    market,
    favourite: fav,
    surety: clamp01(Math.abs(fav.price - 0.5) * 2),
    payoff: fav.price > 0 ? (1 - fav.price) / fav.price : 0,
    daysLeft,
    priority: Math.round(priority * 10) / 10,
    parts,
  };
}

export type RankKey = 'priority' | 'surety' | 'probability' | 'payoff' | 'move' | 'liquidity' | 'closes';
export type SortDir = 'desc' | 'asc';
/** The natural first direction per key: biggest first, except closing time (soonest first). */
export const DEFAULT_DIR: Record<RankKey, SortDir> = { priority: 'desc', surety: 'desc', probability: 'desc', payoff: 'desc', move: 'desc', liquidity: 'desc', closes: 'asc' };

export const RANK_KEYS: { id: Extract<RankKey, 'priority' | 'surety' | 'probability' | 'payoff'>; label: string; help: string }[] = [
  {
    id: 'priority',
    label: 'Priority',
    help: 'Where to look first: liquid, active, closing soon, settles on a public fact, and moving today.',
  },
  {
    id: 'surety',
    label: 'Surety',
    help: 'How settled the market already is: the further the favourite is from 50%, the surer. Near-certain markets pay little.',
  },
  {
    id: 'probability',
    label: 'Probability',
    help: 'Highest chance of Yes first.',
  },
  {
    id: 'payoff',
    label: 'Payoff',
    help: 'Return on the favourite if it wins at today’s price, among favourites priced 60% or more. Higher payoff means the market is less sure.',
  },
];

/** Floor for the payoff ranking: below it the "favourite" is close to a coin flip. */
export const PAYOFF_MIN_PRICE = 0.6;

export interface RankOptions {
  key: RankKey;
  /** Leave out markets with less liquidity than this (dollars). */
  minLiquidity?: number;
  /** Leave out markets already this settled or more (0..1); 1 keeps all. */
  maxSurety?: number;
  /** desc (default) or asc. */
  dir?: SortDir;
}

export function rankAll(events: PwEvent[], now: number, windowDays: number, opts: RankOptions): Ranked[] {
  const rows = events
    .flatMap(e => e.markets.map(m => rankMarket(e, m, now, windowDays)))
    .filter(r => r.market.liquidity >= (opts.minLiquidity ?? 0))
    .filter(r => r.surety <= (opts.maxSurety ?? 1))
    .filter(r => opts.key !== 'payoff' || r.favourite.price >= PAYOFF_MIN_PRICE);
  const by: Record<RankKey, (r: Ranked) => number> = {
    priority: r => r.priority,
    surety: r => r.surety,
    probability: r => r.market.yes,
    payoff: r => r.payoff,
    move: r => Math.abs(r.market.change24h ?? 0),
    liquidity: r => r.market.liquidity,
    closes: r => r.daysLeft,
  };
  const sign = opts.dir === 'asc' ? -1 : 1;
  // Ties go to the more liquid market, whichever the direction.
  return rows.sort((a, b) => sign * (by[opts.key](b) - by[opts.key](a)) || b.market.liquidity - a.market.liquidity);
}

/** Best priority among an event's markets: lets the card grid sort by priority too. */
export function eventPriority(e: PwEvent, now: number, windowDays: number): number {
  return Math.max(0, ...e.markets.map(m => rankMarket(e, m, now, windowDays).priority));
}

/** Price band for the favourite in the Top picks (owner: 60-80¢, 2026-12-19). */
export interface Band {
  lo: number;
  hi: number;
}
export const PICK_BAND: Band = { lo: 0.6, hi: 0.8 };
/** Markets the analysts read first: the Top-picks band widened to the advisor's 60-84¢ (owner, 2026-12-29). */
export const READ_BAND: Band = { lo: 0.6, hi: 0.84 };
export const BANDS: { id: string; label: string; band: Band }[] = [
  { id: '60-80', label: 'Favourite 60–80¢', band: { lo: 0.6, hi: 0.8 } },
  { id: '70-90', label: 'Favourite 70–90¢', band: { lo: 0.7, hi: 0.9 } },
  { id: '50-70', label: 'Favourite 50–70¢', band: { lo: 0.5, hi: 0.7 } },
];

export function inBand(m: PwMarket, band: Band = PICK_BAND): boolean {
  const p = favourite(m).price;
  return p >= band.lo && p <= band.hi;
}
