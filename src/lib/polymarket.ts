// Polymarket's public Gamma API (no key). Pure helpers here are unit-tested in
// tests/polymarket.test.mjs; the fetch lives in fetchEvents at the bottom.
//
// Gamma serves /events pages above 50 items gzip-only; Node's fetch asks for
// gzip by default, but a client that does not gets {"error":"gzip_required"}.

import { classify, keepEvent, type WatchlistId } from './watchlists.ts';
import type { PwEvent, PwMarket } from './types.ts';

export const GAMMA = 'https://gamma-api.polymarket.com';
const DAY = 86_400_000;

/** The raw shapes, only the fields we read. Gamma sends several of them as JSON strings. */
export interface GammaMarket {
  id: string;
  question: string;
  slug: string;
  groupItemTitle?: string;
  outcomes: string;
  outcomePrices: string;
  clobTokenIds?: string;
  endDate?: string;
  closed?: boolean;
  active?: boolean;
  acceptingOrders?: boolean;
  volumeNum?: number;
  volume24hr?: number;
  liquidityNum?: number;
  oneHourPriceChange?: number;
  oneDayPriceChange?: number;
  oneWeekPriceChange?: number;
  bestBid?: number;
  bestAsk?: number;
  lastTradePrice?: number;
  description?: string;
  resolutionSource?: string;
  umaResolutionStatus?: string | null;
}

export interface GammaEvent {
  id: string;
  slug: string;
  title: string;
  description?: string;
  resolutionSource?: string;
  endDate?: string;
  image?: string;
  icon?: string;
  volume?: number;
  volume24hr?: number;
  liquidity?: number;
  negRisk?: boolean;
  tags?: { id: string; label?: string; slug?: string }[];
  markets?: GammaMarket[];
}

function parseList(s: string | undefined): string[] {
  try {
    const v = JSON.parse(s ?? '[]');
    return Array.isArray(v) ? v.map(String) : [];
  } catch {
    return [];
  }
}

const num = (v: unknown): number | null => {
  const n = typeof v === 'string' ? parseFloat(v) : typeof v === 'number' ? v : NaN;
  return Number.isFinite(n) ? n : null;
};

/** Gamma's umaResolutionStatus, kept only when it is one PolyWatch reads. */
export function settlementOf(s: unknown): PwMarket['settlement'] {
  const v = typeof s === 'string' ? s.toLowerCase() : '';
  return v === 'resolved' || v === 'proposed' || v === 'disputed' ? v : null;
}

/** One Gamma market as PolyWatch shows it. Prices are probabilities 0..1. */
export function normalizeMarket(m: GammaMarket): PwMarket | null {
  const outcomes = parseList(m.outcomes);
  const prices = parseList(m.outcomePrices).map(p => num(p));
  if (!outcomes.length || outcomes.length !== prices.length || prices.some(p => p === null)) return null;
  const yesIdx = Math.max(0, outcomes.findIndex(o => o.toLowerCase() === 'yes'));
  const tokens = parseList(m.clobTokenIds);
  return {
    id: String(m.id),
    question: m.question,
    slug: m.slug,
    label: m.groupItemTitle || m.question,
    outcomes: outcomes.map((label, i) => ({
      label,
      price: prices[i] as number,
      ...(tokens.length === outcomes.length && /^\d+$/.test(tokens[i]) ? { token: tokens[i] } : {}),
    })),
    yes: prices[yesIdx] as number,
    endDate: m.endDate ?? null,
    volume: num(m.volumeNum) ?? 0,
    volume24hr: num(m.volume24hr) ?? 0,
    liquidity: num(m.liquidityNum) ?? 0,
    change1h: num(m.oneHourPriceChange),
    change24h: num(m.oneDayPriceChange),
    change7d: num(m.oneWeekPriceChange),
    bestBid: num(m.bestBid),
    bestAsk: num(m.bestAsk),
    closed: Boolean(m.closed),
    settlement: settlementOf(m.umaResolutionStatus),
  };
}

/** Still tradable and settling inside the window (ms from now). */
export function inWindow(m: PwMarket, now: number, windowMs: number): boolean {
  if (m.closed || !m.endDate) return false;
  const end = Date.parse(m.endDate);
  return Number.isFinite(end) && end > now && end - now <= windowMs;
}

/**
 * Gamma events → PolyWatch events: only the markets that close within
 * `days`, events with none dropped, each event put on a watchlist.
 * Events arrive once per tag queried, so they are de-duplicated by id, and
 * an event from a narrow tag that no watchlist claims, or that matches
 * EXCLUDE_PATTERN (tweet counts), is dropped.
 */
export function buildEvents(raw: GammaEvent[], now: number, days: number): PwEvent[] {
  const seen = new Set<string>();
  const out: PwEvent[] = [];
  for (const e of raw) {
    if (!e || seen.has(String(e.id))) continue;
    seen.add(String(e.id));
    const markets = (e.markets ?? [])
      .filter(m => m.active !== false && m.acceptingOrders !== false)
      .map(normalizeMarket)
      .filter((m): m is PwMarket => m !== null && inWindow(m, now, days * DAY))
      .sort((a, b) => b.yes - a.yes);
    if (!markets.length) continue;
    const firstClose = Math.min(...markets.map(m => Date.parse(m.endDate as string)));
    const tagIds = (e.tags ?? []).map(t => String(t.id));
    const wl = classify(e.title, tagIds);
    if (!keepEvent(e.title, wl, tagIds)) continue;
    out.push({
      id: String(e.id),
      slug: e.slug,
      title: e.title,
      description: e.description ?? '',
      resolutionSource: e.resolutionSource ?? '',
      image: e.icon || e.image || null,
      watchlist: wl,
      tags: (e.tags ?? []).map(t => t.label ?? '').filter(Boolean),
      volume: num(e.volume) ?? 0,
      volume24hr: num(e.volume24hr) ?? 0,
      liquidity: num(e.liquidity) ?? 0,
      closesAt: new Date(firstClose).toISOString(),
      // A single Yes/No market is the simplest thing to research and to track.
      binary: markets.length === 1 && markets[0].outcomes.length === 2,
      exclusive: e.negRisk === true,
      markets,
    });
  }
  return out;
}

export type SortKey = 'volume' | 'closing' | 'mover';

export function sortEvents(events: PwEvent[], key: SortKey): PwEvent[] {
  const biggestMove = (e: PwEvent) => Math.max(0, ...e.markets.map(m => Math.abs(m.change24h ?? 0)));
  const cmp: Record<SortKey, (a: PwEvent, b: PwEvent) => number> = {
    volume: (a, b) => b.volume24hr - a.volume24hr,
    closing: (a, b) => Date.parse(a.closesAt) - Date.parse(b.closesAt),
    mover: (a, b) => biggestMove(b) - biggestMove(a),
  };
  return [...events].sort(cmp[key]);
}

export function countByWatchlist(events: PwEvent[]): Record<WatchlistId, number> {
  const c = { 'best-model': 0, releases: 0, openai: 0, musk: 0, spacex: 0, jensen: 0, other: 0 };
  for (const e of events) c[e.watchlist]++;
  return c;
}

const UA = { 'User-Agent': 'PolyWatch/0.1', 'Accept-Encoding': 'gzip' };

/** Open events for each tag, de-duplicated later by buildEvents. Throws only if every tag fails. */
export async function fetchEvents(tagIds: string[]): Promise<{ events: GammaEvent[]; failedTags: string[] }> {
  const results = await Promise.allSettled(
    tagIds.map(async tag => {
      const url = `${GAMMA}/events?tag_id=${tag}&closed=false&limit=100&order=volume24hr&ascending=false`;
      const res = await fetch(url, { headers: UA, cache: 'no-store', signal: AbortSignal.timeout(12_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = await res.json();
      if (!Array.isArray(body)) throw new Error('unexpected response');
      return body as GammaEvent[];
    }),
  );
  const failedTags = tagIds.filter((_, i) => results[i].status === 'rejected');
  if (failedTags.length === tagIds.length) throw new Error('Polymarket unreachable');
  const events = results.flatMap(r => (r.status === 'fulfilled' ? r.value : []));
  return { events, failedTags };
}

/**
 * Current state of specific markets (portfolio pricing), whatever their close
 * date. Gamma's id lookup returns open markets by default and closed ones only
 * with closed=true, so both are asked for.
 */
export async function fetchMarketsById(ids: string[]): Promise<PwMarket[]> {
  if (!ids.length) return [];
  const qs = ids.map(id => `id=${encodeURIComponent(id)}`).join('&');
  const pages = await Promise.all(
    ['false', 'true'].map(async closed => {
      const res = await fetch(`${GAMMA}/markets?${qs}&closed=${closed}&limit=${ids.length}`, {
        headers: UA,
        cache: 'no-store',
        signal: AbortSignal.timeout(12_000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = await res.json();
      if (!Array.isArray(body)) throw new Error('unexpected response');
      return body as GammaMarket[];
    }),
  );
  return pages.flat().map(normalizeMarket).filter((m): m is PwMarket => m !== null);
}
