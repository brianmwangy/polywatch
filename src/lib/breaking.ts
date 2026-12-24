// Breaking: the markets that moved most in the last 24 hours in tech (all of
// it, not only the watchlists) and culture (owner's choice), closing within the
// window. Like polymarket.com/breaking, but limited to markets that close
// within a month and with PolyWatch's reading of each move. Pure: the route
// (api/breaking) fetches Gamma, tests/breaking.test.mjs checks the rules.
//
// Gamma has no "breaking" list in its API, so it is built here: open events
// closing inside the window, ordered by 24h volume, then every market ranked
// by the size of its 24h move. Rules that keep it about news, not noise:
// - markets that swing by design are left out: up/down and temperature
//   markets, single games (in-play swings, exact scores), and any recurring
//   market that closes within RECURRING_MIN_DAYS (daily price strikes). Monthly
//   recurring markets (GPU rental prices, valuations) stay: they move on news;
// - a move only counts on a market that traded at least MIN_VOLUME_24H today
//   and moved at least MIN_MOVE: a thin book can swing on one order;
// - one market per event (its biggest mover), so a ladder of strikes or
//   brackets does not fill the list.

import { normalizeMarket, type GammaEvent, type GammaMarket } from './polymarket.ts';
import { classify } from './watchlists.ts';
import type { PwMarket } from './types.ts';

export const MIN_VOLUME_24H = 5_000;
export const MIN_MOVE = 0.03;
export const TOP_N = 25;

export type BreakingCategory = 'politics' | 'world' | 'sports' | 'crypto' | 'finance' | 'tech' | 'culture' | 'other';

/** The topics Breaking shows (owner, 2026-12-24: tech and culture only). Every event is still classified so a politics or sports event is never filed under them by mistake. */
export const SHOWN: BreakingCategory[] = ['tech', 'culture'];

export const CATEGORIES: { id: BreakingCategory | 'all'; label: string }[] = [
  { id: 'all', label: 'ALL' },
  { id: 'tech', label: 'TECH' },
  { id: 'culture', label: 'CULTURE' },
];

/** Tag slugs per category, most specific first: an AI market tagged politics is tech. */
const CATEGORY_TAGS: [BreakingCategory, string[]][] = [
  ['tech', ['tech', 'ai', 'big-tech', 'openai', 'llm', 'nvidia', 'spacex', 'science']],
  ['crypto', ['crypto', 'bitcoin', 'ethereum', 'solana', 'crypto-prices']],
  ['sports', ['sports', 'soccer', 'nba', 'nfl', 'nhl', 'mlb', 'tennis', 'ufc', 'f1', 'golf', 'cricket', 'esports']],
  ['finance', ['finance', 'economy', 'stocks', 'fed', 'business', 'commodities', 'ipos', 'earnings']],
  ['culture', ['pop-culture', 'culture', 'movies', 'music', 'celebrities', 'awards', 'box-office', 'tv', 'mentions']],
  ['world', ['geopolitics', 'world', 'world-elections', 'middle-east', 'ukraine', 'iran', 'israel', 'china']],
  ['politics', ['politics', 'elections', 'us-politics', 'trump', 'congress', 'courts']],
];

/** Markets that swing by design, not on news. */
const NOISE_TAGS = new Set(['up-or-down', 'daily-temperature', 'highest-temperature', 'lowest-temperature', 'weather', 'finance-updown', 'games']);
const RECURRING_TAGS = new Set(['recurring', 'hide-from-new', 'daily', 'weekly']);
export const RECURRING_MIN_DAYS = 3;

export function categoryOf(tagSlugs: string[]): BreakingCategory {
  const set = new Set(tagSlugs.map(s => s.toLowerCase()));
  for (const [cat, tags] of CATEGORY_TAGS) if (tags.some(t => set.has(t))) return cat;
  return 'other';
}

export function isNoise(tagSlugs: string[], title: string): boolean {
  return tagSlugs.some(s => NOISE_TAGS.has(s.toLowerCase())) || /\bup or down\b|highest temperature|lowest temperature|exact score/i.test(title);
}

export function isRecurring(tagSlugs: string[]): boolean {
  return tagSlugs.some(s => RECURRING_TAGS.has(s.toLowerCase()));
}

/**
 * How the move is behaving, from the 1h, 24h and 7d changes (price points):
 * - settling: the price is at 97+ or 3- after a big move: the answer is (nearly) known;
 * - reversing: the last hour went against the day's move by a third of it or more;
 * - accelerating: the last hour carried on with a third or more of the day's move;
 * - new move: the week's change is smaller than the day's, or the other way: this started today;
 * - trend: the day continues a move that was already under way this week.
 */
export type Momentum = 'settling' | 'reversing' | 'accelerating' | 'new move' | 'trend';

export function momentum(price: number, d1h: number | null, d24h: number, d7d: number | null): Momentum {
  if ((price >= 0.97 || price <= 0.03) && Math.abs(d24h) >= 0.1) return 'settling';
  const h = d1h ?? 0;
  if (Math.sign(h) === -Math.sign(d24h) && Math.abs(h) >= Math.abs(d24h) / 3) return 'reversing';
  if (Math.sign(h) === Math.sign(d24h) && Math.abs(h) >= Math.abs(d24h) / 3) return 'accelerating';
  if (d7d === null || Math.sign(d7d) !== Math.sign(d24h) || Math.abs(d7d) <= Math.abs(d24h) * 1.2) return 'new move';
  return 'trend';
}

export interface BreakingItem {
  rank: number;
  eventId: string;
  eventSlug: string;
  eventTitle: string;
  image: string | null;
  category: BreakingCategory;
  /** PolyWatch watchlist when the event is a tech / AI one it follows, else null. */
  watchlist: string | null;
  tags: string[];
  market: PwMarket;
  change1h: number | null;
  change24h: number;
  change7d: number | null;
  /** Price 24h ago, from the current price and the day's change. */
  priceBefore: number;
  momentum: Momentum;
  /** How many of the event's markets moved at least MIN_MOVE today (a whole ladder moving = a real shift). */
  movedInEvent: number;
  /** Searched words for the "why it moved" news lookup. */
  query: string;
}

const num = (v: unknown): number | null => {
  const n = typeof v === 'string' ? parseFloat(v) : typeof v === 'number' ? v : NaN;
  return Number.isFinite(n) ? n : null;
};

export interface BreakingOptions {
  now: number;
  days: number;
  minVolume?: number;
  minMove?: number;
  /** Topics to keep (default SHOWN). */
  categories?: BreakingCategory[];
}

/** Events (any topic) -> the biggest mover of each event that qualifies, ranked by the size of its 24h move. */
export function buildBreaking(raw: GammaEvent[], o: BreakingOptions): BreakingItem[] {
  const minVolume = o.minVolume ?? MIN_VOLUME_24H;
  const minMove = o.minMove ?? MIN_MOVE;
  const horizon = o.now + o.days * 86_400_000;
  const seen = new Set<string>();
  const out: BreakingItem[] = [];
  for (const e of raw) {
    if (!e || seen.has(String(e.id))) continue;
    seen.add(String(e.id));
    const slugs = (e.tags ?? []).map(t => t.slug ?? '').filter(Boolean);
    const category = categoryOf(slugs);
    if (!(o.categories ?? SHOWN).includes(category) || isNoise(slugs, e.title)) continue;
    const recurring = isRecurring(slugs);
    const movers: { m: PwMarket; g: GammaMarket; d24: number }[] = [];
    for (const g of e.markets ?? []) {
      if (g.closed || g.active === false || g.acceptingOrders === false) continue;
      const m = normalizeMarket(g);
      if (!m?.endDate) continue;
      const end = Date.parse(m.endDate);
      if (!(end > o.now && end <= horizon)) continue;
      if (recurring && end - o.now < RECURRING_MIN_DAYS * 86_400_000) continue;
      const d24 = m.change24h;
      if (d24 === null || Math.abs(d24) < minMove || m.volume24hr < minVolume) continue;
      movers.push({ m, g, d24 });
    }
    if (!movers.length) continue;
    movers.sort((a, b) => Math.abs(b.d24) - Math.abs(a.d24));
    const { m, g, d24 } = movers[0];
    const tagIds = (e.tags ?? []).map(t => String(t.id));
    const wl = classify(e.title, tagIds);
    const label = m.label !== m.question ? m.label : '';
    out.push({
      rank: 0,
      eventId: String(e.id),
      eventSlug: e.slug,
      eventTitle: e.title,
      image: e.icon || e.image || null,
      category,
      watchlist: wl === 'other' ? null : wl,
      tags: (e.tags ?? []).map(t => t.label ?? '').filter(Boolean),
      market: m,
      change1h: num(g.oneHourPriceChange),
      change24h: d24,
      change7d: m.change7d,
      priceBefore: Math.min(1, Math.max(0, m.yes - d24)),
      momentum: momentum(m.yes, num(g.oneHourPriceChange), d24, m.change7d),
      movedInEvent: movers.length,
      query: `${e.title}${label ? ` ${label}` : ''}`,
    });
  }
  out.sort((a, b) => Math.abs(b.change24h) - Math.abs(a.change24h) || b.market.volume24hr - a.market.volume24hr);
  return out.map((it, i) => ({ ...it, rank: i + 1 }));
}

/** The top `n` of one category (ranks renumbered), or of all. */
export function topOf(items: BreakingItem[], cat: BreakingCategory | 'all', n = TOP_N): BreakingItem[] {
  return items
    .filter(i => cat === 'all' || i.category === cat)
    .slice(0, n)
    .map((it, i) => ({ ...it, rank: i + 1 }));
}

export function countByCategory(items: BreakingItem[]): Record<BreakingCategory | 'all', number> {
  const c = { all: items.length, politics: 0, world: 0, sports: 0, crypto: 0, finance: 0, tech: 0, culture: 0, other: 0 };
  for (const i of items) c[i.category]++;
  return c;
}

/**
 * Why it moved, from the headlines found for it: news-driven when a matching
 * headline is under 36h old, otherwise "no news found". A big move with no
 * public news is the interesting case: a leak, informed money, or a thin book.
 */
export type MoveRead = 'news' | 'leak' | 'no news';

export function moveRead(headlines: { publishedAt: string | null; flags?: string[] }[], now: number): MoveRead {
  const fresh = headlines.filter(h => h.publishedAt && now - Date.parse(h.publishedAt) <= 36 * 3_600_000);
  if (fresh.some(h => h.flags?.includes('leak-strong'))) return 'leak';
  return fresh.length ? 'news' : 'no news';
}
