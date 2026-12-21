import { NextResponse } from 'next/server';
import { alertsFor, buildTargets, leakWatchIds, type AlertsResponse } from '@/lib/alerts';
import { blendedEstimates, latestRun } from '@/lib/insightsRun';
import { newsFor } from '@/lib/newsCache';
import { buildEvents, fetchEvents } from '@/lib/polymarket';
import { shortlist } from '@/lib/shortlist';
import { allTagIds } from '@/lib/watchlists';

export const dynamic = 'force-dynamic';

const WINDOW_DAYS = 30;
const MAX_IDS = 60;

const ids = (v: string | null) =>
  (v ?? '')
    .split(',')
    .map(s => s.trim())
    .filter(s => /^\d+$/.test(s))
    .slice(0, MAX_IDS);

// GET /api/alerts?focus=1,2&positions=3: strong, direct headlines on your
// starred markets, paper positions and the current Top picks, plus strong
// leaks on any open model-release market.
export async function GET(req: Request) {
  const params = new URL(req.url).searchParams;
  const now = Date.now();
  const problems: string[] = [];
  try {
    const [{ events: raw, failedTags }, news, run] = await Promise.all([fetchEvents(allTagIds()), newsFor(null), latestRun()]);
    if (failedTags.length) problems.push(`Polymarket: ${failedTags.length} section(s) failed`);
    if (!news.sourceOk) problems.push(news.error ?? 'some news sources failed');
    const events = buildEvents(raw, now, WINDOW_DAYS);
    const estimates = new Map((await blendedEstimates(run)).map(e => [e.marketId, e]));
    const picks = shortlist(events, estimates, now, WINDOW_DAYS).picks.map(p => p.market.id);
    const targets = buildTargets(events, { focus: ids(params.get('focus')), positions: ids(params.get('positions')), picks, leaks: leakWatchIds(events) });
    const body: AlertsResponse = {
      alerts: alertsFor(targets, news.items, now),
      targets: targets.length,
      updated: new Date(now).toISOString(),
      sourceOk: problems.length === 0,
      ...(problems.length ? { error: problems.join('; ') } : {}),
    };
    return NextResponse.json(body);
  } catch (err) {
    const body: AlertsResponse = { alerts: [], targets: 0, updated: new Date(now).toISOString(), sourceOk: false, error: err instanceof Error ? err.message : 'failed' };
    return NextResponse.json(body, { status: 502 });
  }
}
