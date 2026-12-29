import { NextResponse } from 'next/server';
import { rankCandidates, type Candidate, type Rejection } from '@/lib/advisor';
import { STALE_AFTER_MS } from '@/lib/insights';
import { latestRun, triggeredBlend } from '@/lib/insightsRun';
import { buildEvents, fetchEvents } from '@/lib/polymarket';
import type { Estimate } from '@/lib/types';
import { allTagIds } from '@/lib/watchlists';

export const dynamic = 'force-dynamic';

export interface AdvisorResponse {
  /** Markets that pass every rule, best first (the client sizes them on the owner's principal). */
  candidates: Candidate[];
  /** Band markets that failed a rule, with the reason. */
  rejected: Rejection[];
  /** Blended estimates by market id, for valuing the owner's positions. */
  estimates: Record<string, Estimate>;
  runAt: string | null;
  updated: string;
  sourceOk: boolean;
  error?: string;
}

// GET /api/advisor: the advisor's ranked candidates in the 60-84¢ band, from live prices and the blended estimates.
export async function GET() {
  const now = Date.now();
  const updated = new Date(now).toISOString();
  const problems: string[] = [];
  try {
    const [{ events: raw, failedTags }, run] = await Promise.all([fetchEvents(allTagIds()), latestRun()]);
    if (failedTags.length) problems.push(`Polymarket: ${failedTags.length} section(s) failed`);
    const stale = !run || now - Date.parse(run.finishedAt) > STALE_AFTER_MS;
    if (!run) problems.push('no analyst run yet: no suggestions');
    else if (stale) problems.push(`the latest analyst run is from ${run.finishedAt.slice(0, 16).replace('T', ' ')} UTC (over 14h old): no new suggestions until a fresh run`);
    const events = buildEvents(raw, now, 30);
    // News since the analysis can overturn a read (Step 4): those are rejected as not current.
    const t = await triggeredBlend(run, events);
    if (!t.triggers.checked) problems.push(`news triggers unchecked (${t.triggers.error}): reads may be overtaken by news`);
    const blended = t.blended;
    const map = new Map(blended.map(e => [e.marketId, e]));
    const ranked = rankCandidates(events, map, now);
    const candidates = stale ? [] : ranked.candidates;
    const rejected = ranked.rejected;
    const estimates: AdvisorResponse['estimates'] = {};
    for (const e of blended) estimates[e.marketId] = { ...e, evidence: [] };
    const body: AdvisorResponse = {
      candidates: candidates.slice(0, 15),
      rejected: rejected.slice(0, 40),
      estimates,
      runAt: run?.finishedAt ?? null,
      updated,
      sourceOk: problems.length === 0,
      ...(problems.length ? { error: problems.join('; ') } : {}),
    };
    return NextResponse.json(body);
  } catch (err) {
    const body: AdvisorResponse = { candidates: [], rejected: [], estimates: {}, runAt: null, updated, sourceOk: false, error: err instanceof Error ? err.message : 'failed' };
    return NextResponse.json(body, { status: 502 });
  }
}
