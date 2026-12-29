// Server-side reads for the data cards (dataCards.ts holds the pure parsers
// and cards). Each feed is cached for FEED_TTL_MIN; a failing feed keeps its
// last good rows on screen and says it failed, never shows an empty table as
// data. Launch Library 2 allows 15 requests an hour without a key, and this
// makes at most 2 per FEED_TTL_MIN per server instance.

import { ARENA_VARIANTS, parseArenaRows, parseLaunches, variantKey, type ArenaRow, type DataSnapshot, type FeedState, type Launch } from './dataCards.ts';

export const FEED_TTL_MIN = 30;
const ERROR_RETRY_MS = 5 * 60_000;
const UA = { 'User-Agent': 'PolyWatch/0.19 (open-source dashboard)', Accept: 'application/json', 'Accept-Encoding': 'gzip' };

const HF = 'https://datasets-server.huggingface.co/filter';
const DATASET = 'lmarena-ai/leaderboard-dataset';
const LL2 = 'https://ll.thespacedevs.com/2.3.0/launches';

/** Datasets-server filter URL for one Arena table (pure; exported for tests). */
export function arenaUrl(config: string, split: 'latest' | 'full', where: string, orderby: string, length: number): string {
  const q = new URLSearchParams({ dataset: DATASET, config, split, where, orderby, offset: '0', length: String(length) });
  return `${HF}?${q}`;
}

export function launchesUrl(which: 'upcoming' | 'previous'): string {
  return `${LL2}/${which}/?${new URLSearchParams({ search: 'SpaceX', limit: '40', mode: 'normal' })}`;
}

interface Entry<T> {
  at: number;
  state: FeedState<T>;
}
const G = globalThis as unknown as { __pwDataCache?: Map<string, Entry<unknown>>; __pwDataInflight?: Map<string, Promise<FeedState<unknown>>> };
const cache = (G.__pwDataCache ??= new Map());
const inflight = (G.__pwDataInflight ??= new Map());

async function getJson(url: string): Promise<unknown> {
  const res = await fetch(url, { headers: UA, cache: 'no-store', signal: AbortSignal.timeout(12_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

function read<T>(key: string, url: string, parse: (j: unknown) => T, empty: T): Promise<FeedState<T>> {
  const now = Date.now();
  const hit = cache.get(key) as Entry<T> | undefined;
  if (hit && now - hit.at < (hit.state.ok ? FEED_TTL_MIN * 60_000 : ERROR_RETRY_MS)) return Promise.resolve(hit.state);
  const running = inflight.get(key) as Promise<FeedState<T>> | undefined;
  if (running) return running;
  const p = (async (): Promise<FeedState<T>> => {
    try {
      const data = parse(await getJson(url));
      const state: FeedState<T> = { ok: true, data, fetchedAt: new Date().toISOString() };
      cache.set(key, { at: Date.now(), state });
      return state;
    } catch (err) {
      const msg = err instanceof Error ? (err.name === 'TimeoutError' ? 'timed out' : err.message) : 'failed';
      // Keep the last good rows, marked as failing.
      const state: FeedState<T> = { ok: false, data: hit?.state.ok ? hit.state.data : empty, error: hit?.state.ok ? `${msg} (showing ${hit.state.fetchedAt})` : msg, fetchedAt: hit?.state.fetchedAt ?? null };
      cache.set(key, { at: Date.now(), state });
      return state;
    } finally {
      inflight.delete(key);
    }
  })();
  inflight.set(key, p);
  return p;
}

/** Every data feed, from cache where fresh. Never throws: failures are in the snapshot. */
export async function dataSnapshot(): Promise<DataSnapshot> {
  const arenaKeys = ARENA_VARIANTS.map(v => variantKey(v));
  const [arenaStates, arenaHistory, launches, launchesPrevious] = await Promise.all([
    Promise.all(
      ARENA_VARIANTS.map(v =>
        read<ArenaRow[]>(`arena:${variantKey(v)}`, arenaUrl(v.config, 'latest', `"category"='${v.category}'`, '"rank" ASC', 30), parseArenaRows, []),
      ),
    ),
    read<ArenaRow[]>('arena-history', arenaUrl('text', 'full', `"category"='overall' AND "rank"=1`, '"leaderboard_publish_date" DESC', 20), parseArenaRows, []),
    read<Launch[]>('ll2:upcoming', launchesUrl('upcoming'), parseLaunches, []),
    read<Launch[]>('ll2:previous', launchesUrl('previous'), parseLaunches, []),
  ]);
  const arena: DataSnapshot['arena'] = {};
  arenaKeys.forEach((k, i) => (arena[k] = arenaStates[i]));
  const failed = [
    ...arenaKeys.filter(k => !arena[k].ok).map(k => `Arena ${k}`),
    ...(arenaHistory.ok ? [] : ['Arena history']),
    ...(launches.ok ? [] : ['launch schedule']),
    ...(launchesPrevious.ok ? [] : ['past launches']),
  ];
  return {
    arena,
    arenaHistory,
    launches,
    launchesPrevious,
    updated: new Date().toISOString(),
    sourceOk: failed.length === 0,
    ...(failed.length ? { error: `data feeds failed: ${failed.join(', ')}` } : {}),
  };
}
