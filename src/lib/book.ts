// Order-book depth for one outcome from Polymarket's CLOB (`/book?token_id=`):
// the best bid and ask, the spread, and the dollars resting within `within`
// of the midpoint on each side. Pure; route api/book; shown in the drawer
// under the price chart. Thin books make a quoted price hard to trade at.

export const CLOB = 'https://clob.polymarket.com';
export const DEPTH_WITHIN = 0.05;

export interface BookDepth {
  bestBid: number | null;
  bestAsk: number | null;
  spread: number | null;
  mid: number | null;
  /** Dollars (price x size) within DEPTH_WITHIN of the mid, on the bid and the ask side. */
  bidDepth: number;
  askDepth: number;
  levels: { bids: number; asks: number };
}

type Level = { price: number; size: number };

function levels(raw: unknown): Level[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map(l => ({ price: Number((l as { price?: unknown }).price), size: Number((l as { size?: unknown }).size) }))
    .filter(l => Number.isFinite(l.price) && Number.isFinite(l.size) && l.size > 0 && l.price > 0 && l.price < 1);
}

export function bookDepth(json: unknown, within = DEPTH_WITHIN): BookDepth {
  const o = (json ?? {}) as { bids?: unknown; asks?: unknown };
  const bids = levels(o.bids).sort((a, b) => b.price - a.price);
  const asks = levels(o.asks).sort((a, b) => a.price - b.price);
  const bestBid = bids[0]?.price ?? null;
  const bestAsk = asks[0]?.price ?? null;
  const mid = bestBid !== null && bestAsk !== null ? (bestBid + bestAsk) / 2 : (bestBid ?? bestAsk);
  const near = (l: Level) => mid !== null && Math.abs(l.price - mid) <= within + 1e-9;
  const dollars = (ls: Level[]) => Math.round(ls.filter(near).reduce((s, l) => s + l.price * l.size, 0));
  return {
    bestBid,
    bestAsk,
    spread: bestBid !== null && bestAsk !== null ? Math.round((bestAsk - bestBid) * 1000) / 1000 : null,
    mid,
    bidDepth: dollars(bids),
    askDepth: dollars(asks),
    levels: { bids: bids.length, asks: asks.length },
  };
}
