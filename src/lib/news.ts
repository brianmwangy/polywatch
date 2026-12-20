// News: parse each source into NewsItems, sort them onto watchlists, flag
// official posts, releases and leaks, and find the news for one market.
// Parsers are pure (text or JSON in, items out) and tested in
// tests/news.test.mjs; fetchSource does the network call.

import { DOMParser, type Element as XmlElement } from '@xmldom/xmldom';
import type { NewsFlag, NewsItem } from './types.ts';
import { X_OFFICIAL, type Source } from './sources.ts';
import type { WatchlistId } from './watchlists.ts';

/** Keywords that put an item on a watchlist, whatever source it came from. */
export const NEWS_PATTERNS: Record<Exclude<WatchlistId, 'other'>, RegExp> = {
  'best-model': /\blmarena\b|chatbot arena|leaderboard|livebench|artificial analysis|benchmark|\bsota\b|state.of.the.art|tops? (the )?(chart|ranking)/i,
  releases: /\b(gpt[- ]?\d|o\d\b|claude|opus|sonnet|haiku|gemini|grok|llama|deepseek|qwen|mistral|kimi|glm)\b.*\b(release|launch|leak|spotted|rolls? out|rolling out|available|introduc|unveil|announce|coming)|\b(release|launch|leak|introduc|unveil|announce)\w*\b.*\b(gpt[- ]?\d|claude|opus|sonnet|gemini|grok|llama|deepseek|qwen|mistral|model)\b/i,
  openai: /\bopenai\b|chatgpt|sam altman|\bcodex\b|\bsora\b/i,
  musk: /\belon\b|\bmusk\b|\bxai\b|\bgrok\b|\btesla\b|\bneuralink\b/i,
  spacex: /spacex|starship|starlink|falcon 9|falcon heavy|\bsuper heavy\b/i,
  jensen: /jensen|nvidia|\bblackwell\b|\brubin\b|\bh100\b|\bh200\b|\bb200\b|\bb300\b|\bgpu\b/i,
};

const LEAK = /\bleak|\bspotted\b|\brumou?r|\binsider|\breportedly\b|\bimminent\b|\bhidden\b|\bstrings?\b.*\b(code|app)\b|\bcode (reveals|suggests|shows)\b|\bteas(e|es|ed|er)\b|\bcoming soon\b|\bsources say\b/i;
const RELEASE = /\blaunch(es|ed)?\b|\breleas(e|es|ed)\b|\bnow available\b|\bintroduc(e|es|ing)\b|\brolls? out\b|\brolling out\b|\bunveil|\bships?\b|\bgenerally available\b/i;

export function classifyNews(title: string, sourceWatchlists: WatchlistId[]): WatchlistId[] {
  const out = new Set<WatchlistId>(sourceWatchlists);
  for (const [wl, re] of Object.entries(NEWS_PATTERNS) as [WatchlistId, RegExp][]) if (re.test(title)) out.add(wl);
  return [...out];
}

export function flagsFor(title: string, official: boolean): NewsFlag[] {
  const f: NewsFlag[] = [];
  if (official) f.push('official');
  if (RELEASE.test(title)) f.push('release');
  if (LEAK.test(title)) f.push('leak');
  return f;
}

function iso(d: string | number | undefined | null): string | null {
  if (d === undefined || d === null || d === '') return null;
  const t = typeof d === 'number' ? d : Date.parse(d);
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}

const clean = (s: string) => s.replace(/\s+/g, ' ').trim();

function item(src: Source, raw: Omit<NewsItem, 'source' | 'sourceId' | 'watchlists' | 'flags'>): NewsItem {
  return {
    ...raw,
    source: src.name,
    sourceId: src.id,
    watchlists: classifyNews(raw.title, src.watchlists),
    flags: flagsFor(raw.title, Boolean(src.official)),
  };
}

const text = (el: XmlElement, tag: string) => el.getElementsByTagName(tag)[0]?.textContent ?? '';

/** RSS 2.0 or Atom. Google News titles end in " - Publisher"; that moves to `publisher`. */
export function parseFeed(xml: string, src: Source): NewsItem[] {
  const head = xml.trimStart().slice(0, 200).toLowerCase();
  if (head.startsWith('<!doctype') || head.startsWith('<html')) throw new Error('not a feed (HTML page)');
  const doc = new DOMParser().parseFromString(xml, 'text/xml');
  const rss = doc.getElementsByTagName('item');
  const els = rss.length ? rss : doc.getElementsByTagName('entry');
  const out: NewsItem[] = [];
  for (let i = 0; i < Math.min(els.length, 40); i++) {
    const el = els[i];
    let title = clean(text(el, 'title'));
    let link = clean(text(el, 'link'));
    if (!link) link = el.getElementsByTagName('link')[0]?.getAttribute('href') ?? '';
    if (!title || !/^https?:\/\//i.test(link)) continue;
    let publisher: string | undefined = clean(text(el, 'source')) || undefined;
    if (src.kind === 'google-news') {
      const dash = title.lastIndexOf(' - ');
      if (dash > 0) {
        publisher = publisher ?? title.slice(dash + 3);
        title = title.slice(0, dash);
      }
    }
    if (src.kind === 'reddit') publisher = clean(text(el, 'name')) || undefined; // Atom author
    out.push(
      item(src, {
        id: `${src.id}:${clean(text(el, 'guid')) || clean(text(el, 'id')) || link}`,
        title,
        url: link,
        publisher,
        publishedAt: iso(text(el, 'pubDate') || text(el, 'published') || text(el, 'updated') || text(el, 'dc:date')),
      }),
    );
  }
  return out;
}

interface HnHit {
  objectID: string;
  title?: string;
  url?: string;
  points?: number;
  created_at?: string;
}

/** Hacker News stories, kept only if they match some watchlist (or all, for a targeted search). */
export function parseHn(json: unknown, src: Source, keepAll = false): NewsItem[] {
  const hits = (json as { hits?: HnHit[] })?.hits;
  if (!Array.isArray(hits)) throw new Error('unexpected Hacker News response');
  return hits
    .filter(h => h.title)
    .map(h =>
      item(src, {
        id: `hn:${h.objectID}`,
        title: clean(h.title as string),
        url: h.url || `https://news.ycombinator.com/item?id=${h.objectID}`,
        publisher: 'news.ycombinator.com',
        publishedAt: iso(h.created_at),
        score: h.points,
      }),
    )
    .filter(n => keepAll || n.watchlists.length > 0);
}

interface HfModel {
  id?: string;
  modelId?: string;
  createdAt?: string;
  lastModified?: string;
}

export function parseHuggingFace(json: unknown, src: Source): NewsItem[] {
  if (!Array.isArray(json)) throw new Error('unexpected Hugging Face response');
  return (json as HfModel[])
    .filter(m => m.id || m.modelId)
    .map(m => {
      const id = (m.id || m.modelId) as string;
      return item(src, {
        id: `hf:${id}`,
        title: src.target === '*' ? `Trending on Hugging Face: ${id}` : `New model on Hugging Face: ${id}`,
        url: `https://huggingface.co/${id}`,
        publisher: 'huggingface.co',
        publishedAt: iso(m.createdAt || m.lastModified),
      });
    });
}

interface RedditListing {
  data?: { children?: { data?: { id: string; title?: string; permalink?: string; created_utc?: number; score?: number; author?: string; stickied?: boolean } }[] };
}

/** Reddit's JSON listing (oauth.reddit.com/r/<sub>/hot). Pinned posts are skipped. */
export function parseReddit(json: unknown, src: Source): NewsItem[] {
  const kids = (json as RedditListing)?.data?.children;
  if (!Array.isArray(kids)) throw new Error('unexpected Reddit response');
  return kids
    .map(k => k.data)
    .filter((d): d is NonNullable<typeof d> => Boolean(d?.title && d.permalink && !d.stickied))
    .map(d =>
      item(src, {
        id: `reddit:${d.id}`,
        title: clean(d.title as string),
        url: `https://www.reddit.com${d.permalink}`,
        publisher: d.author ? `u/${d.author}` : undefined,
        publishedAt: iso(d.created_utc ? d.created_utc * 1000 : null),
        score: d.score,
      }),
    );
}

interface XResponse {
  data?: { id: string; text: string; created_at?: string; author_id?: string; public_metrics?: { like_count?: number } }[];
  includes?: { users?: { id: string; username: string }[] };
  errors?: { message?: string; detail?: string }[];
  title?: string;
  detail?: string;
}

export function parseX(json: unknown, src: Source): NewsItem[] {
  const r = json as XResponse;
  if (!r || (!r.data && (r.errors?.length || r.title))) {
    throw new Error(r?.detail || r?.title || r?.errors?.[0]?.detail || r?.errors?.[0]?.message || 'unexpected X response');
  }
  const users = new Map((r.includes?.users ?? []).map(u => [u.id, u.username]));
  return (r.data ?? []).map(t => {
    const user = users.get(t.author_id ?? '') ?? 'i';
    return item(X_OFFICIAL.has(user.toLowerCase()) ? { ...src, official: true } : src, {
      id: `x:${t.id}`,
      title: clean(t.text).slice(0, 280),
      url: `https://x.com/${user}/status/${t.id}`,
      publisher: user === 'i' ? undefined : `@${user}`,
      publishedAt: iso(t.created_at),
      score: t.public_metrics?.like_count,
    });
  });
}

/** Newest first, near-duplicate headlines (same first 60 characters) kept once with their watchlists merged. */
export function mergeNews(lists: NewsItem[][]): NewsItem[] {
  const byKey = new Map<string, NewsItem>();
  for (const n of lists.flat()) {
    const key = n.title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 60);
    const had = byKey.get(key);
    if (!had) byKey.set(key, n);
    else {
      had.watchlists = [...new Set([...had.watchlists, ...n.watchlists])];
      had.flags = [...new Set([...had.flags, ...n.flags])];
    }
  }
  const t = (n: NewsItem) => (n.publishedAt ? Date.parse(n.publishedAt) : 0);
  return [...byKey.values()].sort((a, b) => t(b) - t(a));
}

export interface RedditCreds {
  clientId: string;
  clientSecret: string;
}

export interface FetchOpts {
  /** X only: return just posts newer than this id (each X post read is billed, so never re-read old ones). */
  sinceId?: string;
  xToken?: string;
  reddit?: RedditCreds;
  /** Overrides the Google News / HN query (per-market search). */
  query?: string;
  now?: number;
}

const UA = 'Mozilla/5.0 (compatible; PolyWatch/0.2; +https://github.com/brianmwangy/polywatch)';

async function get(url: string, headers: Record<string, string> = {}): Promise<Response> {
  const res = await fetch(url, {
    headers: { 'User-Agent': UA, 'Accept-Encoding': 'gzip', ...headers },
    cache: 'no-store',
    redirect: 'follow',
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res;
}

let redditTokenCache: { token: string; until: number } | null = null;

async function redditToken(c: RedditCreds): Promise<string> {
  if (redditTokenCache && Date.now() < redditTokenCache.until) return redditTokenCache.token;
  const res = await fetch('https://www.reddit.com/api/v1/access_token', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${Buffer.from(`${c.clientId}:${c.clientSecret}`).toString('base64')}`,
      'Content-Type': 'application/x-www-form-urlencoded',
      'User-Agent': UA,
    },
    body: 'grant_type=client_credentials',
    cache: 'no-store',
    signal: AbortSignal.timeout(10_000),
  });
  const body = (await res.json().catch(() => null)) as { access_token?: string; expires_in?: number; error?: string } | null;
  if (!res.ok || !body?.access_token) throw new Error(`Reddit login failed (${body?.error ?? `HTTP ${res.status}`})`);
  redditTokenCache = { token: body.access_token, until: Date.now() + ((body.expires_in ?? 3600) - 60) * 1000 };
  return body.access_token;
}

export function googleNewsUrl(query: string, days = 2): string {
  return `https://news.google.com/rss/search?q=${encodeURIComponent(`${query} when:${days}d`)}&hl=en-US&gl=US&ceid=US:en`;
}

/** One source, live. Throws on failure; the caller records it on the source's status. */
export async function fetchSource(src: Source, opts: FetchOpts = {}): Promise<NewsItem[]> {
  const now = opts.now ?? Date.now();
  switch (src.kind) {
    case 'rss':
      return parseFeed(await (await get(src.target, { Accept: 'application/rss+xml, application/atom+xml, text/xml' })).text(), src);
    case 'google-news':
      return parseFeed(await (await get(googleNewsUrl(opts.query ?? src.target))).text(), src);
    case 'reddit': {
      // Reddit refuses anonymous reads from servers; app-only OAuth needs credentials.
      if (!opts.reddit) throw new Error('REDDIT_CLIENT_ID / REDDIT_CLIENT_SECRET not set');
      const token = await redditToken(opts.reddit);
      const res = await fetch(`https://oauth.reddit.com/r/${encodeURIComponent(src.target)}/hot?limit=30&raw_json=1`, {
        headers: { Authorization: `Bearer ${token}`, 'User-Agent': UA },
        cache: 'no-store',
        signal: AbortSignal.timeout(10_000),
      });
      if (res.status === 401) redditTokenCache = null;
      if (!res.ok) throw new Error(`Reddit HTTP ${res.status}`);
      return parseReddit(await res.json(), src);
    }
    case 'hn': {
      const since = Math.floor(now / 1000) - 2 * 86_400;
      const url = opts.query
        ? `https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(opts.query)}&tags=story&numericFilters=created_at_i>${since - 12 * 86_400}&hitsPerPage=20`
        : `https://hn.algolia.com/api/v1/search_by_date?tags=story&numericFilters=points>${Number(src.target) || 30},created_at_i>${since}&hitsPerPage=200`;
      // A per-market search keeps every hit: the query already made it relevant.
      return parseHn(await (await get(url)).json(), src, Boolean(opts.query));
    }
    case 'huggingface': {
      // target "*" = trending across Hugging Face; otherwise one org's newest models.
      const url =
        src.target === '*'
          ? 'https://huggingface.co/api/models?sort=trendingScore&direction=-1&limit=15'
          : `https://huggingface.co/api/models?author=${encodeURIComponent(src.target)}&sort=createdAt&direction=-1&limit=5`;
      return parseHuggingFace(await (await get(url)).json(), src);
    }
    case 'x': {
      if (!opts.xToken) throw new Error('X_BEARER_TOKEN not set');
      const url =
        `https://api.x.com/2/tweets/search/recent?query=${encodeURIComponent(src.target)}&max_results=10` +
        '&tweet.fields=created_at,public_metrics,author_id&expansions=author_id&user.fields=username' +
        (opts.sinceId && /^\d+$/.test(opts.sinceId) ? `&since_id=${opts.sinceId}` : '');
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${opts.xToken}`, 'User-Agent': UA },
        cache: 'no-store',
        signal: AbortSignal.timeout(10_000),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(`X HTTP ${res.status}${body?.title ? `: ${body.title}` : ''}`);
      return parseX(body, src);
    }
  }
}

/** Newest X post id among items (ids are numeric strings, compared by length then text). */
export function newestXId(items: NewsItem[]): string | undefined {
  let best: string | undefined;
  for (const n of items) {
    const id = n.id.startsWith('x:') ? n.id.slice(2) : '';
    if (!/^\d+$/.test(id)) continue;
    if (!best || id.length > best.length || (id.length === best.length && id > best)) best = id;
  }
  return best;
}

/** X keeps a rolling window: new posts on top of the ones already read, up to `max` and `days` old. */
export function mergeX(fresh: NewsItem[], old: NewsItem[], now: number, max = 60, days = 7): NewsItem[] {
  const seen = new Set<string>();
  const cutoff = now - days * 86_400_000;
  return [...fresh, ...old]
    .filter(n => !seen.has(n.id) && Boolean(seen.add(n.id)))
    .filter(n => !n.publishedAt || Date.parse(n.publishedAt) >= cutoff)
    .slice(0, max);
}
