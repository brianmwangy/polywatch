// Server-side cache in front of the news sources, so the page can poll often
// while each source is asked at most once per its ttlMin (X: X_REFRESH_MINUTES,
// default 180). X reads use since_id, so each refresh pays only for new posts.
// Lives in the Next server process; a restart starts it empty.

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fetchSource, mergeNews, mergeX, newestXId } from './news.ts';
import { parseXFeed, publishedXState, X_FEED_PATH, type XFeed } from './xFeed.ts';
import { parseXaiCode, XAI_CODE_PATH, xaiCodeState, type XaiCode } from './xaiCode.ts';
import { KEYED_KINDS, SOURCES, xSources, type Source } from './sources.ts';
import type { RedditCreds } from './news.ts';
import type { NewsItem, NewsResponse, SourceStatus } from './types.ts';
import type { WatchlistId } from './watchlists.ts';

interface Entry {
  at: number;
  items: NewsItem[];
  error?: string;
  /** Last good items, kept on screen (and flagged) while the source is failing. */
  stale?: NewsItem[];
}

const cache = new Map<string, Entry>();

/** Node's fetch says only "fetch failed"; the cause (DNS, refused, timeout) is what helps. */
function describe(err: unknown): string {
  if (!(err instanceof Error)) return 'failed';
  const cause = (err as Error & { cause?: { code?: string; message?: string } }).cause;
  if (err.name === 'TimeoutError') return 'timed out';
  return cause?.code || cause?.message ? `${err.message} (${cause.code ?? cause.message})` : err.message;
}
const inflight = new Map<string, Promise<Entry>>();
/** Failed sources are retried sooner than their ttl, but not on every poll. */
const ERROR_RETRY_MS = 60_000;

export function xToken(): string | undefined {
  return process.env.X_BEARER_TOKEN?.trim() || undefined;
}

export function redditCreds(): RedditCreds | undefined {
  const clientId = process.env.REDDIT_CLIENT_ID?.trim();
  const clientSecret = process.env.REDDIT_CLIENT_SECRET?.trim();
  return clientId && clientSecret ? { clientId, clientSecret } : undefined;
}

/**
 * Without a key, X comes from the feed GitHub Actions publishes (the hosted
 * site). Re-read at most once a minute; a new deploy ships a new file anyway.
 */
let xFeedCache: { at: number; feed: XFeed | null } | null = null;
export function publishedXFeed(): XFeed | null {
  if (xFeedCache && Date.now() - xFeedCache.at < 60_000) return xFeedCache.feed;
  let feed: XFeed | null = null;
  try {
    feed = parseXFeed(JSON.parse(readFileSync(path.join(/* turbopackIgnore: true */ process.cwd(), X_FEED_PATH), 'utf8')));
  } catch {
    feed = null;
  }
  xFeedCache = { at: Date.now(), feed };
  return feed;
}

/** The xAI code watch, published by GitHub Actions; missing or unreadable is an error, never "nothing new". */
let xaiCodeCache: { at: number; file: XaiCode | null } | null = null;
function publishedXaiCode(): XaiCode | null {
  if (xaiCodeCache && Date.now() - xaiCodeCache.at < 60_000) return xaiCodeCache.file;
  let file: XaiCode | null = null;
  try {
    file = parseXaiCode(JSON.parse(readFileSync(path.join(/* turbopackIgnore: true */ process.cwd(), XAI_CODE_PATH), 'utf8')));
  } catch {
    file = null;
  }
  xaiCodeCache = { at: Date.now(), file };
  return file;
}

function configured(src: Source): boolean {
  if (src.kind === 'x') return Boolean(xToken()) || Boolean(publishedXFeed());
  if (src.kind === 'reddit') return Boolean(redditCreds());
  return true;
}

export function xRefreshMin(): number {
  const n = Number(process.env.X_REFRESH_MINUTES);
  return Number.isFinite(n) && n >= 15 ? n : 180;
}

export function allSources(): Source[] {
  return [...SOURCES, ...xSources(xRefreshMin(), process.env.X_WATCHLISTS ?? '')];
}

async function load(key: string, src: Source, query?: string): Promise<Entry> {
  const had = cache.get(key);
  const ttl = had?.error ? ERROR_RETRY_MS : src.ttlMin * 60_000;
  if (had && Date.now() - had.at < ttl) return had;
  const running = inflight.get(key);
  if (running) return running;
  // X bills every post returned, so ask only for posts newer than the ones already held, and keep those.
  const prev = had?.items.length ? had.items : (had?.stale ?? []);
  const isX = src.kind === 'x';
  const p = fetchSource(src, { xToken: xToken(), reddit: redditCreds(), query, sinceId: isX ? newestXId(prev) : undefined })
    .then(items => ({ at: Date.now(), items: isX ? mergeX(items, prev, Date.now()) : items }))
    .catch((err: unknown): Entry => ({
      at: Date.now(),
      items: [],
      error: describe(err),
      stale: had?.items.length ? had.items : had?.stale,
    }))
    .then(e => {
      cache.set(key, e);
      inflight.delete(key);
      return e;
    });
  inflight.set(key, p);
  return p;
}

async function collect(pairs: { key: string; src: Source; query?: string }[]): Promise<NewsResponse> {
  const results = await Promise.all(
    pairs.map(async ({ key, src, query }) => {
      if (!configured(src)) {
        const status: SourceStatus = { id: src.id, name: src.name, kind: src.kind, state: 'off', error: KEYED_KINDS[src.kind], count: 0, fetchedAt: null };
        return { items: [] as NewsItem[], status };
      }
      if (src.kind === 'xai-code') {
        const { items, error, note, fetchedAt } = xaiCodeState(publishedXaiCode(), Date.now());
        const status: SourceStatus = { id: src.id, name: src.name, kind: src.kind, state: error ? 'error' : 'ok', ...(error ? { error } : {}), ...(note ? { note } : {}), count: items.length, fetchedAt };
        return { items, status };
      }
      const feed = src.kind === 'x' && !xToken() ? publishedXFeed() : null;
      if (feed) {
        const x = publishedXState(feed, src.id, Date.now());
        const status: SourceStatus = {
          id: src.id,
          name: `${src.name} (published)`,
          kind: src.kind,
          state: x.off ? 'off' : x.error ? 'error' : 'ok',
          ...(x.error ? { error: x.off ? x.error : x.items.length ? `${x.error} (showing earlier posts)` : x.error } : {}),
          count: x.items.length,
          fetchedAt: x.fetchedAt,
        };
        return { items: x.items, status };
      }
      const e = await load(key, src, query);
      const items = e.error ? (e.stale ?? []) : e.items;
      const status: SourceStatus = {
        id: src.id,
        name: src.name,
        kind: src.kind,
        state: e.error ? 'error' : 'ok',
        ...(e.error ? { error: e.stale ? `${e.error} (showing earlier items)` : e.error } : {}),
        count: items.length,
        fetchedAt: new Date(e.at).toISOString(),
      };
      return { items, status };
    }),
  );
  const failed = results.filter(r => r.status.state === 'error');
  return {
    items: mergeNews(results.map(r => r.items)).slice(0, 200),
    sources: results.map(r => r.status),
    updated: new Date().toISOString(),
    sourceOk: failed.length === 0,
    ...(failed.length ? { error: `${failed.length} of ${results.filter(r => r.status.state !== 'off').length} news sources failed` } : {}),
  };
}

/** Everything for one watchlist (or all when null). */
export function newsFor(watchlist: WatchlistId | null): Promise<NewsResponse> {
  const srcs = allSources().filter(s => !watchlist || s.watchlists.length === 0 || s.watchlists.includes(watchlist));
  return collect(srcs.map(src => ({ key: src.id, src }))).then(r =>
    watchlist ? { ...r, items: r.items.filter(n => n.watchlists.includes(watchlist)) } : r,
  );
}

/** A targeted search for one market: Google News and Hacker News on `query`. */
export function newsForQuery(query: string): Promise<NewsResponse> {
  const gn = SOURCES.find(s => s.kind === 'google-news') as Source;
  const hn = SOURCES.find(s => s.kind === 'hn') as Source;
  const searchSrc = (base: Source, name: string): Source => ({ ...base, id: `${base.id}-q`, name, watchlists: [], ttlMin: 15 });
  return collect([
    { key: `gnq:${query}`, src: searchSrc(gn, 'Google News'), query },
    { key: `hnq:${query}`, src: searchSrc(hn, 'Hacker News'), query },
  ]);
}
