// News sources, per watchlist. Edit here to add or drop a feed; the News page
// lists every source with its health, so a dead one shows up at once.
//
// All free and keyless except two, which are "off" (not "down") until their
// keys are set in .env.local (see .env.example):
// - X reads the owner's API plan through X_BEARER_TOKEN.
// - Reddit refuses anonymous reads from servers, and since November 2025 new
//   API credentials need Reddit's approval; REDDIT_CLIENT_ID / _SECRET turn it on.

import { CREDIBLE_OUTLETS, LEAKER_NAMES, leakerHandles, type LeakSource } from './leaks.ts';
import type { SourceTier } from './types.ts';
import type { WatchlistId } from './watchlists.ts';

export type SourceKind = 'rss' | 'google-news' | 'hn' | 'reddit' | 'huggingface' | 'x' | 'telegram' | 'openrouter' | 'xai-code';

export interface Source {
  id: string;
  name: string;
  kind: SourceKind;
  /** Feed URL, search query, subreddit, Hugging Face org or X query, depending on kind. */
  target: string;
  /** Watchlists every item from it belongs to. Items can also join others by keyword. */
  watchlists: WatchlistId[];
  /** First-party: the company itself. */
  official?: boolean;
  /** Minutes an answer is reused before asking the source again. */
  ttlMin: number;
  /** A leak channel: `tracker` (a leak tracker's own feed) or `code` (commits, model catalogues). See leaks.ts. */
  leaks?: LeakSource;
}

/**
 * How far a headline can be trusted on its own, by where it came from
 * (refinements Step 3). Every NewsItem carries one.
 * - official: the company itself (newsrooms, first-party X accounts, its Hugging Face org).
 * - data: code and catalogues (SDK commits, OpenRouter, Hugging Face trending): a model name there is a fact.
 * - reporting: a credible outlet (CREDIBLE_OUTLETS) inside Google News or an RSS feed.
 * - tracker: a leak tracker's own channel or post.
 * - general: everything else (other outlets, Hacker News, Reddit, other X accounts): context only.
 * Only official, data and unhedged tracker items can be a HARD LEAK alone; a
 * reporting or general claim needs a second, independent source (clusterNews in news.ts).
 */
export type { SourceTier };

export const TIER_RANK: Record<SourceTier, number> = { official: 4, data: 3, reporting: 2, tracker: 1, general: 0 };

export const TIER_LABEL: Record<SourceTier, string> = {
  official: 'Official',
  data: 'Code / data',
  reporting: 'Credible reporting',
  tracker: 'Leak tracker',
  general: 'General / social',
};

/** The tier of one item from this source (`publisher` = the outlet inside Google News, or the X handle). Pure. */
export function tierOf(src: Pick<Source, 'kind' | 'official' | 'leaks'>, publisher?: string): SourceTier {
  const pub = (publisher ?? '').trim();
  const handle = pub.replace(/^@/, '').toLowerCase();
  if (src.official) return 'official';
  if (src.kind === 'x') {
    if (X_OFFICIAL.has(handle)) return 'official';
    if (leakerHandles().includes(handle)) return 'tracker';
    return 'general';
  }
  if (src.leaks === 'code' || src.kind === 'openrouter' || src.kind === 'huggingface') return 'data';
  if (src.leaks === 'tracker' || LEAKER_NAMES.test(pub)) return 'tracker';
  if ((src.kind === 'google-news' || src.kind === 'rss') && CREDIBLE_OUTLETS.test(pub)) return 'reporting';
  return 'general';
}

// Tier of a cited link that is not in the news pool (an analyst's web search), by its site.
const URL_TIERS: [RegExp, SourceTier][] = [
  [/(^|\.)(openai\.com|anthropic\.com|x\.ai|spacex\.com|nvidia\.com|blog\.google|deepmind\.google|ai\.google\.dev|ai\.meta\.com|mistral\.ai|lmarena\.ai|livebench\.ai|faa\.gov|sec\.gov|uspto\.gov|fcc\.gov|polymarket\.com)$/i, 'official'],
  [/(^|\.)(github\.com|huggingface\.co|openrouter\.ai|thespacedevs\.com|nextspaceflight\.com|artificialanalysis\.ai)$/i, 'data'],
  [/(^|\.)(reuters\.com|bloomberg\.com|theinformation\.com|ft\.com|wsj\.com|theverge\.com|axios\.com|semafor\.com|cnbc\.com|businessinsider\.com|techcrunch\.com|nytimes\.com|apnews\.com|arstechnica\.com|wired\.com)$/i, 'reporting'],
  [/(^|\.)(testingcatalog\.com)$/i, 'tracker'],
];

/** Tier of a link by its site: official, data, reporting, tracker, else general. Pure. */
export function tierOfUrl(url: string): SourceTier {
  let host = '';
  try {
    host = new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return 'general';
  }
  if (host === 'x.com' || host === 'twitter.com') {
    const handle = (url.split('/')[3] ?? '').toLowerCase();
    if (X_OFFICIAL.has(handle)) return 'official';
    if (leakerHandles().includes(handle)) return 'tracker';
    return 'general';
  }
  return URL_TIERS.find(([re]) => re.test(host))?.[1] ?? 'general';
}

/** Kinds that need keys; without them the source is "off", never counted as a failure. */
export const KEYED_KINDS: Partial<Record<SourceKind, string>> = {
  x: 'X_BEARER_TOKEN not set',
  reddit: 'Reddit needs approved API keys (REDDIT_CLIENT_ID / REDDIT_CLIENT_SECRET)',
};

const gn = (id: string, name: string, query: string, watchlists: WatchlistId[]): Source => ({
  id,
  name,
  kind: 'google-news',
  target: query,
  watchlists,
  ttlMin: 10,
});

const reddit = (sub: string, watchlists: WatchlistId[]): Source => ({
  id: `reddit-${sub.toLowerCase()}`,
  name: `r/${sub}`,
  kind: 'reddit',
  target: sub,
  watchlists,
  ttlMin: 15,
});

const hf = (org: string): Source => ({
  id: `hf-${org.toLowerCase()}`,
  name: `Hugging Face · ${org}`,
  kind: 'huggingface',
  target: org,
  watchlists: ['releases'],
  official: true,
  ttlMin: 30,
});

/**
 * X accounts per watchlist. Handles as of 2026-12; check them if X results
 * dry up. Leak trackers (accounts known for spotting unreleased models in app
 * code, APIs and changelogs before launch) are their own query, `x-leaks`:
 * `leakerHandles()` in leaks.ts, extended with X_LEAKERS.
 */
export const X_ACCOUNTS: Partial<Record<WatchlistId, string[]>> = {
  releases: ['AnthropicAI', 'GoogleDeepMind', 'xai', 'deepseek_ai', 'Alibaba_Qwen'],
  'best-model': ['lmarena_ai', 'ArtificialAnlys'],
  openai: ['OpenAI', 'sama', 'OpenAIDevs'],
  musk: ['elonmusk', 'xai', 'Tesla'],
  spacex: ['SpaceX', 'NASASpaceflight'],
  jensen: ['nvidia', 'nvidianewsroom'],
};

/** First-party accounts: their posts are flagged OFFICIAL (the rest, e.g. leak trackers, are not). */
export const X_OFFICIAL = new Set(
  ['AnthropicAI', 'GoogleDeepMind', 'xai', 'deepseek_ai', 'Alibaba_Qwen', 'lmarena_ai', 'OpenAI', 'sama', 'OpenAIDevs', 'elonmusk', 'Tesla', 'SpaceX', 'nvidia', 'nvidianewsroom'].map(h => h.toLowerCase()),
);

/** One X recent-search query per watchlist: posts from its accounts, no reposts or replies. */
export function xQuery(handles: string[]): string {
  return `(${handles.map(h => `from:${h}`).join(' OR ')}) -is:retweet -is:reply`;
}

/**
 * The X queries: `x-leaks` first, then one per watchlist. `only` (env
 * X_WATCHLISTS, e.g. "leaks,releases,openai") keeps just those, to spend less;
 * empty keeps all.
 */
export function xSources(refreshMin: number, only = ''): Source[] {
  const keep = only
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);
  const all: Source[] = [
    { id: 'x-leaks', name: 'X · leak trackers', kind: 'x', target: xQuery(leakerHandles()), watchlists: ['releases'], ttlMin: refreshMin },
    ...(Object.entries(X_ACCOUNTS) as [WatchlistId, string[]][]).map(
      ([wl, handles]): Source => ({ id: `x-${wl}`, name: `X · ${wl}`, kind: 'x', target: xQuery(handles), watchlists: [wl], ttlMin: refreshMin }),
    ),
  ];
  return keep.length ? all.filter(s => keep.includes(s.id.slice(2))) : all;
}

export const SOURCES: Source[] = [
  // Company newsrooms (first-party).
  { id: 'openai-news', name: 'OpenAI News', kind: 'rss', target: 'https://openai.com/news/rss.xml', watchlists: ['openai', 'releases'], official: true, ttlMin: 15 },
  { id: 'google-ai', name: 'Google AI blog', kind: 'rss', target: 'https://blog.google/technology/ai/rss/', watchlists: ['releases'], official: true, ttlMin: 15 },
  { id: 'deepmind', name: 'Google DeepMind blog', kind: 'rss', target: 'https://deepmind.google/blog/rss.xml', watchlists: ['releases'], official: true, ttlMin: 15 },
  { id: 'nvidia-newsroom', name: 'NVIDIA Newsroom', kind: 'rss', target: 'https://nvidianews.nvidia.com/releases.xml', watchlists: ['jensen'], official: true, ttlMin: 15 },
  { id: 'nvidia-blog', name: 'NVIDIA Blog', kind: 'rss', target: 'https://blogs.nvidia.com/feed/', watchlists: ['jensen'], official: true, ttlMin: 30 },

  // Google News searches (covers labs with no feed of their own: Anthropic, xAI, SpaceX).
  gn('gn-best-model', 'Google News · leaderboards', '"LMArena" OR "Chatbot Arena" OR "AI leaderboard" OR "LiveBench" OR "Artificial Analysis"', ['best-model']),
  gn('gn-releases', 'Google News · model releases', '(Claude OR Gemini OR GPT OR Grok OR Llama OR DeepSeek OR Qwen) (release OR launch OR leak OR "new model")', ['releases']),
  gn('gn-anthropic', 'Google News · Anthropic', 'Anthropic Claude', ['releases']),
  gn('gn-openai', 'Google News · OpenAI', 'OpenAI OR ChatGPT OR "Sam Altman"', ['openai']),
  gn('gn-musk', 'Google News · Musk / xAI / Tesla', '"Elon Musk" OR xAI OR Grok OR Tesla', ['musk']),
  gn('gn-spacex', 'Google News · SpaceX', 'SpaceX OR Starship OR Starlink', ['spacex']),
  gn('gn-nvidia', 'Google News · NVIDIA', '"Jensen Huang" OR Nvidia', ['jensen']),

  // Hacker News: one read of recent popular stories, sorted onto watchlists by keyword.
  { id: 'hn', name: 'Hacker News', kind: 'hn', target: '30', watchlists: [], ttlMin: 10 },

  // Reddit communities (off until Reddit API keys are set).
  reddit('LocalLLaMA', ['releases']),
  reddit('singularity', ['releases', 'best-model']),
  reddit('OpenAI', ['openai']),
  reddit('spacex', ['spacex']),
  reddit('nvidia', ['jensen']),
  reddit('teslamotors', ['musk']),

  // Leak channels, all free and keyless (X is the optional paid one, above).
  // A leak tracker's own site and Telegram channel (same team as @testingcatalog on X).
  { id: 'testingcatalog', name: 'TestingCatalog', kind: 'rss', target: 'https://www.testingcatalog.com/rss/', watchlists: ['releases'], leaks: 'tracker', ttlMin: 15 },
  { id: 'tg-testingcatalog', name: 'Telegram · TestingCatalog', kind: 'telegram', target: 'testingcatalog', watchlists: ['releases'], leaks: 'tracker', ttlMin: 15 },
  // Model catalogue: new and "stealth" models show up here, sometimes before the launch post.
  { id: 'openrouter', name: 'OpenRouter · new models', kind: 'openrouter', target: 'models', watchlists: ['releases'], leaks: 'code', ttlMin: 30 },
  // SDK commits: model IDs land in the official SDKs, sometimes before the announcement.
  { id: 'gh-openai-sdk', name: 'GitHub · openai-python commits', kind: 'rss', target: 'https://github.com/openai/openai-python/commits/main.atom', watchlists: ['releases', 'openai'], leaks: 'code', ttlMin: 30 },
  { id: 'gh-anthropic-sdk', name: 'GitHub · anthropic-sdk-python commits', kind: 'rss', target: 'https://github.com/anthropics/anthropic-sdk-python/commits/main.atom', watchlists: ['releases'], leaks: 'code', ttlMin: 30 },
  { id: 'gh-google-genai', name: 'GitHub · google-genai commits', kind: 'rss', target: 'https://github.com/googleapis/python-genai/commits/main.atom', watchlists: ['releases'], leaks: 'code', ttlMin: 30 },
  // xAI's public repositories, by the Grok names inside the files (commit titles there say nothing). Served from published/xai/code.json: see xaiCode.ts.
  { id: 'xai-code', name: 'GitHub · xAI code', kind: 'xai-code', target: 'published/xai/code.json', watchlists: ['releases', 'musk'], leaks: 'code', ttlMin: 1 },
  // Press scoops and filings for every watchlist: leaks are not only about models.
  gn('gn-scoops', 'Google News · scoops & filings', '(exclusive OR "people familiar" OR "internal memo" OR trademark OR "FAA license" OR NOTAM) (OpenAI OR Anthropic OR Gemini OR xAI OR SpaceX OR Starship OR Nvidia OR Musk)', []),

  // Hugging Face: what is trending (new open models climb fast), and each lab's newest repos.
  { id: 'hf-trending', name: 'Hugging Face · trending', kind: 'huggingface', target: '*', watchlists: ['releases'], ttlMin: 30 },
  hf('openai'),
  hf('google'),
  hf('meta-llama'),
  hf('deepseek-ai'),
  hf('Qwen'),
  hf('mistralai'),
  hf('xai-org'),
  hf('nvidia'),
];
