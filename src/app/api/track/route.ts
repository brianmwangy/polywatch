import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { NextResponse } from 'next/server';
import { jsonlLines, verifyChain, type ForecastEntry } from '@/lib/forecastLog';
import { allRuns } from '@/lib/insightsRun';
import { fetchMarketsById } from '@/lib/polymarket';
import { scorecard } from '@/lib/scorecard';
import { estimatedIds, resolution, scoreTrack, type TrackResponse } from '@/lib/track';
import type { PwMarket } from '@/lib/types';

export const dynamic = 'force-dynamic';

const CHUNK = 50;
// A settled market never changes, so it is looked up once per server process.
const G = globalThis as unknown as { __pwSettled?: Map<string, PwMarket> };
const settled = (G.__pwSettled ??= new Map());

/** The shown-forecast log (forecastLog.ts), checked. A broken chain is reported and nothing from it is scored. */
async function readLog(): Promise<{ entries: ForecastEntry[]; ok: boolean; error?: string }> {
  const dir = path.resolve(/*turbopackIgnore: true*/ process.cwd(), process.env.FORECASTS_DIR || 'published/forecasts');
  if (!existsSync(dir)) return { entries: [], ok: true };
  try {
    const files = (await readdir(dir)).filter(f => /^\d{4}-\d{2}\.jsonl$/.test(f)).sort();
    const lines = (await Promise.all(files.map(f => readFile(path.join(dir, f), 'utf8')))).flatMap(jsonlLines);
    const v = verifyChain(lines, s => createHash('sha256').update(s).digest('hex'));
    return v.ok ? { entries: v.entries, ok: true } : { entries: [], ok: false, error: `shown-forecast log fails its check at line ${(v.bad ?? 0) + 1}: ${v.why}` };
  } catch (err) {
    return { entries: [], ok: false, error: `shown-forecast log unreadable: ${err instanceof Error ? err.message : 'error'}` };
  }
}

// GET /api/track: every saved run scored against the markets' current state, plus the report card from the shown-forecast log.
export async function GET() {
  const [runs, log] = await Promise.all([allRuns(), readLog()]);
  const ids = [...new Set([...estimatedIds(runs), ...log.entries.map(e => e.marketId)])].filter(id => /^\d+$/.test(id) && !settled.has(id));
  const chunks = Array.from({ length: Math.ceil(ids.length / CHUNK) }, (_, i) => ids.slice(i * CHUNK, (i + 1) * CHUNK));
  const results = await Promise.allSettled(chunks.map(c => fetchMarketsById(c)));
  const fresh = results.flatMap(r => (r.status === 'fulfilled' ? r.value : []));
  for (const m of fresh) if (resolution(m) !== null) settled.set(m.id, m);
  const rejected = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
  const failed = rejected.length;
  const why = rejected[0]?.reason instanceof Error ? `: ${rejected[0].reason.message}${rejected[0].reason.cause instanceof Error ? ` (${rejected[0].reason.cause.message})` : ''}` : '';
  const known = [...settled.values(), ...fresh];
  const outcomes = new Map(known.map(m => [m.id, resolution(m)]));

  const errors = [
    failed ? `Polymarket lookup failed for ${failed} of ${chunks.length} batch(es); those markets show as pending and unpriced${why}` : '',
    log.error ?? '',
  ].filter(Boolean);
  const body: TrackResponse = {
    ...scoreTrack(runs, known),
    scorecard: scorecard(log.entries, outcomes),
    forecastLog: { ok: log.ok, entries: log.entries.length, ...(log.error ? { error: log.error } : {}) },
    runs: runs.length,
    firstRun: runs[0]?.startedAt ?? null,
    updated: new Date().toISOString(),
    sourceOk: failed === 0 && log.ok,
    ...(errors.length ? { error: errors.join('; ') } : {}),
  };
  return NextResponse.json(body, { status: failed && failed === chunks.length ? 502 : 200 });
}
