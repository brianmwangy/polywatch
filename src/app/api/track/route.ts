import { NextResponse } from 'next/server';
import { allRuns } from '@/lib/insightsRun';
import { fetchMarketsById } from '@/lib/polymarket';
import { estimatedIds, resolution, scoreTrack, type TrackResponse } from '@/lib/track';
import type { PwMarket } from '@/lib/types';

export const dynamic = 'force-dynamic';

const CHUNK = 50;
// A settled market never changes, so it is looked up once per server process.
const G = globalThis as unknown as { __pwSettled?: Map<string, PwMarket> };
const settled = (G.__pwSettled ??= new Map());

// GET /api/track: every saved run scored against the markets' current state.
export async function GET() {
  const runs = await allRuns();
  const ids = estimatedIds(runs).filter(id => /^\d+$/.test(id) && !settled.has(id));
  const chunks = Array.from({ length: Math.ceil(ids.length / CHUNK) }, (_, i) => ids.slice(i * CHUNK, (i + 1) * CHUNK));
  const results = await Promise.allSettled(chunks.map(c => fetchMarketsById(c)));
  const fresh = results.flatMap(r => (r.status === 'fulfilled' ? r.value : []));
  for (const m of fresh) if (resolution(m) !== null) settled.set(m.id, m);
  const rejected = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
  const failed = rejected.length;
  const why = rejected[0]?.reason instanceof Error ? `: ${rejected[0].reason.message}${rejected[0].reason.cause instanceof Error ? ` (${rejected[0].reason.cause.message})` : ''}` : '';

  const body: TrackResponse = {
    ...scoreTrack(runs, [...settled.values(), ...fresh]),
    runs: runs.length,
    firstRun: runs[0]?.startedAt ?? null,
    updated: new Date().toISOString(),
    sourceOk: failed === 0,
    ...(failed ? { error: `Polymarket lookup failed for ${failed} of ${chunks.length} batch(es); those markets show as pending and unpriced${why}` } : {}),
  };
  return NextResponse.json(body, { status: failed && failed === chunks.length ? 502 : 200 });
}
