// The published X feed: X posts fetched by GitHub Actions (`npm run xnews`,
// .github/workflows/x-news.yml) and committed to published/x/feed.json, so the
// hosted site shows X without calling X itself (Vercel's cold starts would lose
// since_id and pay again for posts already read). Pure; tested in tests/xfeed.test.mjs.

import { mergeX, newestXId } from './news.ts';
import type { NewsItem } from './types.ts';

export interface XFeedSource {
  /** Last time this query was read successfully. */
  fetchedAt: string | null;
  items: NewsItem[];
  error?: string;
}

export interface XFeed {
  /** Last time the file was written (new posts or a change in errors). */
  updated: string;
  sources: Record<string, XFeedSource>;
}

/** Hours without a new X post before the hosted site says the X feed is stuck. */
export const X_FEED_STALE_H = 12;

export const X_FEED_PATH = 'published/x/feed.json';

export function parseXFeed(json: unknown): XFeed | null {
  const f = json as XFeed;
  if (!f || typeof f.updated !== 'string' || !f.sources || typeof f.sources !== 'object') return null;
  return f;
}

/** since_id for one query: the newest post already held. */
export function sinceFor(feed: XFeed | null, id: string): string | undefined {
  return newestXId(feed?.sources[id]?.items ?? []);
}

export type XRead = { id: string; items: NewsItem[] } | { id: string; error: string };

/**
 * Fold one round of reads into the feed. Returns the new feed and how many new
 * posts arrived; `changed` is false when nothing worth committing happened.
 */
export function stepXFeed(prev: XFeed | null, reads: XRead[], now: number): { feed: XFeed; fresh: number; changed: boolean } {
  const sources: Record<string, XFeedSource> = { ...(prev?.sources ?? {}) };
  let fresh = 0;
  let changed = !prev;
  for (const r of reads) {
    const had = sources[r.id] ?? { fetchedAt: null, items: [] };
    if ('error' in r) {
      if (had.error !== r.error) changed = true;
      sources[r.id] = { ...had, error: r.error };
      continue;
    }
    const known = new Set(had.items.map(n => n.id));
    const added = r.items.filter(n => !known.has(n.id)).length;
    fresh += added;
    if (added || had.error) changed = true;
    sources[r.id] = { fetchedAt: new Date(now).toISOString(), items: mergeX(r.items, had.items, now) };
  }
  return { feed: { updated: changed ? new Date(now).toISOString() : (prev?.updated ?? new Date(now).toISOString()), sources }, fresh, changed };
}

/** How the hosted site reports one published X query: ok, or an error that names the problem. */
export function publishedXState(feed: XFeed, id: string, now: number): { items: NewsItem[]; error?: string; fetchedAt: string | null; off?: boolean } {
  const s = feed.sources[id];
  // Not read by the workflow (left out of X_WATCHLISTS): off, not a failure.
  if (!s) return { items: [], error: 'not published (not in X_WATCHLISTS)', fetchedAt: null, off: true };
  const ageH = (now - Date.parse(feed.updated)) / 3_600_000;
  if (s.error) return { items: s.items, error: `X: ${s.error}`, fetchedAt: s.fetchedAt };
  if (!(ageH <= X_FEED_STALE_H)) {
    return { items: s.items, error: `no new X posts published for ${Math.round(ageH)}h: check the X news workflow`, fetchedAt: s.fetchedAt };
  }
  return { items: s.items, fetchedAt: s.fetchedAt };
}
