// Portfolio: positions the owner logs by hand (market, side, amount placed, price paid). PolyWatch never places a
// bet; this only records what was (or would have been) bought and values it at
// today's Polymarket price. Stored in the browser (localStorage) for now, with
// JSON export / import so it can be backed up or moved.

import type { PwMarket } from './types.ts';

export interface Position {
  id: string;
  marketId: string;
  eventSlug: string;
  /** The market's question at the time it was logged, so it reads well after it closes. */
  title: string;
  /** "Yes" / "No" (or the outcome label for non-binary markets). */
  outcome: string;
  /** Price paid per share, 0..1. */
  entryPrice: number;
  shares: number;
  openedAt: string;
  note?: string;
  /** Set when the owner sold (closed) the position early: price received per share, 0..1, and when. */
  exitPrice?: number;
  closedAt?: string;
}

/** open: still held. sold: closed early by the owner. won / lost: the market settled. */
export type PositionStatus = 'open' | 'sold' | 'won' | 'lost';

/** A closed market counts as settled once its price for the side is at or past 99¢ / 1¢ (same rule as the track record). */
const SETTLED_HI = 0.99;
const SETTLED_LO = 0.01;

export const STORAGE_KEY = 'polywatch-portfolio-v1';

/** Price of `outcome` in `market`, or null when the market does not have it. */
export function outcomePrice(market: PwMarket, outcome: string): number | null {
  const o = market.outcomes.find(x => x.label.toLowerCase() === outcome.toLowerCase());
  return o ? o.price : null;
}

export interface Valued {
  position: Position;
  cost: number;
  /** Null when the market could not be priced (feed down or market gone). */
  price: number | null;
  value: number | null;
  pnl: number | null;
  pnlPct: number | null;
  /** The market is closed on Polymarket. */
  closed: boolean;
  status: PositionStatus;
  /** P&L is final (sold or settled), not a mark at today's price. */
  realized: boolean;
}

export function valuePosition(p: Position, market: PwMarket | undefined): Valued {
  const cost = p.entryPrice * p.shares;
  const closed = market?.closed ?? false;
  const live = market ? outcomePrice(market, p.outcome) : null;
  let status: PositionStatus = 'open';
  let price = live;
  if (p.exitPrice !== undefined) {
    status = 'sold';
    price = p.exitPrice;
  } else if (closed && live !== null && (live >= SETTLED_HI || live <= SETTLED_LO)) {
    status = live >= SETTLED_HI ? 'won' : 'lost';
    price = live >= SETTLED_HI ? 1 : 0;
  }
  const value = price === null ? null : price * p.shares;
  const pnl = value === null ? null : value - cost;
  return {
    position: p,
    cost,
    price,
    value,
    pnl,
    pnlPct: pnl === null || cost === 0 ? null : pnl / cost,
    closed,
    status,
    realized: status !== 'open',
  };
}

export interface Totals {
  /** All priced positions, open and closed. */
  cost: number;
  value: number;
  pnl: number;
  /** Open positions only: money still at stake, its value at today's prices, and the paper gain. */
  openCost: number;
  openValue: number;
  unrealized: number;
  /** Sold or settled positions: final gain or loss. */
  realized: number;
  wins: number;
  losses: number;
  /** Positions left out of value and P&L because they could not be priced. */
  unpriced: number;
}

export function totals(rows: Valued[]): Totals {
  const priced = rows.filter(r => r.value !== null);
  const sum = (xs: Valued[], f: (r: Valued) => number) => xs.reduce((s, r) => s + f(r), 0);
  const open = priced.filter(r => !r.realized);
  const done = priced.filter(r => r.realized);
  const cost = sum(priced, r => r.cost);
  const value = sum(priced, r => r.value as number);
  const openCost = sum(open, r => r.cost);
  const openValue = sum(open, r => r.value as number);
  return {
    cost,
    value,
    pnl: value - cost,
    openCost,
    openValue,
    unrealized: openValue - openCost,
    realized: sum(done, r => r.pnl as number),
    wins: done.filter(r => (r.pnl as number) > 0).length,
    losses: done.filter(r => (r.pnl as number) < 0).length,
    unpriced: rows.length - priced.length,
  };
}

/** Marks a position sold at `exitPrice` (0..1). Returns it unchanged for a bad price. */
export function closePosition(p: Position, exitPrice: number, at: string): Position {
  if (!Number.isFinite(exitPrice) || exitPrice < 0 || exitPrice > 1) return p;
  return { ...p, exitPrice, closedAt: at };
}

/** Undo a sale: the position is open again. */
export function reopenPosition(p: Position): Position {
  const { exitPrice: _e, closedAt: _c, ...rest } = p;
  void _e;
  void _c;
  return rest;
}

/** Shares bought with `amount` dollars at `price` (0..1); 0 when either is invalid. */
export function sharesFor(amount: number, price: number): number {
  return amount > 0 && price > 0 && price < 1 ? amount / price : 0;
}

function isPosition(v: unknown): v is Position {
  const p = v as Position;
  return (
    !!p &&
    typeof p.id === 'string' &&
    typeof p.marketId === 'string' &&
    typeof p.outcome === 'string' &&
    typeof p.title === 'string' &&
    Number.isFinite(p.entryPrice) && p.entryPrice >= 0 && p.entryPrice <= 1 &&
    Number.isFinite(p.shares) && p.shares > 0 &&
    (p.exitPrice === undefined || (Number.isFinite(p.exitPrice) && p.exitPrice >= 0 && p.exitPrice <= 1))
  );
}

/** Parses stored or imported JSON; anything malformed is dropped, never thrown. */
export function parsePositions(json: string | null): Position[] {
  if (!json) return [];
  try {
    const v = JSON.parse(json);
    return Array.isArray(v) ? v.filter(isPosition) : [];
  } catch {
    return [];
  }
}
