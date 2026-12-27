// Server-only: the Gamma scan behind Breaking (api/breaking) and move alerts
// (api/alerts). Open events closing inside the window, by 24h volume, cached
// for TTL so the page and the bell share one scan.
import { GAMMA, type GammaEvent } from './polymarket.ts';

export const PAGES = 6;
const PAGE = 100;
const TTL = 180_000;
const UA = { 'User-Agent': 'PolyWatch/0.1', 'Accept-Encoding': 'gzip' };
const G = globalThis as unknown as { __pwBreaking?: Map<number, { at: number; events: GammaEvent[]; failed: number }> };
const cache = (G.__pwBreaking ??= new Map());

export async function scanBreaking(days: number) {
  const hit = cache.get(days);
  if (hit && Date.now() - hit.at < TTL) return hit;
  const now = new Date();
  const max = new Date(now.getTime() + days * 86_400_000);
  const results = await Promise.allSettled(
    Array.from({ length: PAGES }, async (_, i) => {
      const url = `${GAMMA}/events?closed=false&active=true&end_date_min=${now.toISOString()}&end_date_max=${max.toISOString()}&order=volume24hr&ascending=false&limit=${PAGE}&offset=${i * PAGE}`;
      const res = await fetch(url, { headers: UA, cache: 'no-store', signal: AbortSignal.timeout(15_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = await res.json();
      if (!Array.isArray(body)) throw new Error('unexpected response');
      return body as GammaEvent[];
    }),
  );
  const failed = results.filter(r => r.status === 'rejected').length;
  if (failed === PAGES) throw new Error((results[0] as PromiseRejectedResult).reason?.message ?? 'Polymarket unreachable');
  const entry = { at: Date.now(), events: results.flatMap(r => (r.status === 'fulfilled' ? r.value : [])), failed };
  cache.set(days, entry);
  return entry;
}

