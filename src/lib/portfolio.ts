// Paper portfolio: positions the owner logs by hand. PolyWatch never places a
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
}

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
  closed: boolean;
}

export function valuePosition(p: Position, market: PwMarket | undefined): Valued {
  const cost = p.entryPrice * p.shares;
  const price = market ? outcomePrice(market, p.outcome) : null;
  const value = price === null ? null : price * p.shares;
  const pnl = value === null ? null : value - cost;
  return {
    position: p,
    cost,
    price,
    value,
    pnl,
    pnlPct: pnl === null || cost === 0 ? null : pnl / cost,
    closed: market?.closed ?? false,
  };
}

export interface Totals {
  cost: number;
  value: number;
  pnl: number;
  /** Positions left out of value and P&L because they could not be priced. */
  unpriced: number;
}

export function totals(rows: Valued[]): Totals {
  const priced = rows.filter(r => r.value !== null);
  const cost = priced.reduce((s, r) => s + r.cost, 0);
  const value = priced.reduce((s, r) => s + (r.value as number), 0);
  return { cost, value, pnl: value - cost, unpriced: rows.length - priced.length };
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
    Number.isFinite(p.shares) && p.shares > 0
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
