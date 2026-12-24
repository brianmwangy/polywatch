import { NextResponse } from 'next/server';
import { buildBreaking, countByCategory, topOf, CATEGORIES, type BreakingCategory, type BreakingItem } from '@/lib/breaking';
import { blendedEstimates, latestRun } from '@/lib/insightsRun';
import { GAMMA, type GammaEvent } from '@/lib/polymarket';
import type { Estimate } from '@/lib/types';

export const dynamic = 'force-dynamic';

export interface BreakingResponse {
  items: BreakingItem[];
  category: BreakingCategory | 'all';
  days: number;
  counts: Record<BreakingCategory | 'all', number>;
  /** PolyWatch's blended estimate for listed markets it has read (tech / AI only). */
  estimates: Record<string, Pick<Estimate, 'probability' | 'confidence' | 'rationale' | 'unstable'>>;
  /** How many events were scanned. */
  scanned: number;
  updated: string;
  sourceOk: boolean;
  error?: string;
}

const PAGES = 6;
const PAGE = 100;
const TTL = 180_000;
const UA = { 'User-Agent': 'PolyWatch/0.1', 'Accept-Encoding': 'gzip' };
const G = globalThis as unknown as { __pwBreaking?: Map<number, { at: number; events: GammaEvent[]; failed: number }> };
const cache = (G.__pwBreaking ??= new Map());

async function scan(days: number) {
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

// GET /api/breaking?days=30&category=all: the biggest 24h moves among markets closing within `days`.
export async function GET(req: Request) {
  const params = new URL(req.url).searchParams;
  const days = Math.min(30, Math.max(1, Number(params.get('days')) || 30));
  const asked = params.get('category') ?? 'all';
  const category = (CATEGORIES.some(c => c.id === asked) ? asked : 'all') as BreakingCategory | 'all';
  const updated = new Date().toISOString();
  try {
    const { events, failed } = await scan(days);
    const all = buildBreaking(events, { now: Date.now(), days });
    const items = topOf(all, category);
    const estimates: BreakingResponse['estimates'] = {};
    try {
      const blended = await blendedEstimates(await latestRun());
      const ids = new Set(items.map(i => i.market.id));
      for (const e of blended) if (ids.has(e.marketId)) estimates[e.marketId] = { probability: e.probability, confidence: e.confidence, rationale: e.rationale, unstable: e.unstable };
    } catch {
      // No analyst runs here: the list stands on its own.
    }
    const body: BreakingResponse = {
      items,
      category,
      days,
      counts: countByCategory(all),
      estimates,
      scanned: events.length,
      updated,
      sourceOk: failed === 0,
      ...(failed ? { error: `${failed} of ${PAGES} Polymarket pages failed to load: some moves may be missing` } : {}),
    };
    return NextResponse.json(body);
  } catch (e) {
    const body: BreakingResponse = { items: [], category, days, counts: countByCategory([]), estimates: {}, scanned: 0, updated, sourceOk: false, error: `Polymarket unreachable: ${(e as Error).message}` };
    return NextResponse.json(body, { status: 502 });
  }
}
