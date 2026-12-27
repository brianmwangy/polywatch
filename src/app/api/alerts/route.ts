import { NextResponse } from 'next/server';
import { alertsFor, buildTargets, leakWatchIds, moveAlertsFor, sortAlerts, type AlertsResponse, type NewsAlert } from '@/lib/alerts';
import { buildBreaking, moveRead } from '@/lib/breaking';
import { scanBreaking } from '@/lib/breakingScan';
import { blendedEstimates, latestRun } from '@/lib/insightsRun';
import { newsFor, newsForQuery } from '@/lib/newsCache';
import { buildEvents, fetchEvents } from '@/lib/polymarket';
import { eventQuery } from '@/lib/query';
import { shortlist } from '@/lib/shortlist';
import { matchNews } from '@/lib/signals';
import type { PwEvent, PwMarket } from '@/lib/types';
import { allTagIds } from '@/lib/watchlists';

export const dynamic = 'force-dynamic';

const WINDOW_DAYS = 30;
const MAX_IDS = 60;
/** News searches per poll for move alerts (each is cached 15 min by newsCache). */
const MOVE_NEWS = 6;

const ids = (v: string | null) =>
  (v ?? '')
    .split(',')
    .map(s => s.trim())
    .filter(s => /^\d+$/.test(s))
    .slice(0, MAX_IDS);

/** The headline that explains a move, if the news has it yet. */
async function explain(a: NewsAlert, now: number): Promise<NewsAlert> {
  const q = eventQuery(a.eventTitle, a.label !== a.eventTitle ? a.label : undefined);
  if (!q || !a.move) return a;
  const res = await newsForQuery(q);
  const matches = matchNews(res.items, { title: a.eventTitle } as PwEvent, { label: a.label, question: a.label } as PwMarket, now, 4);
  const read = moveRead(matches.map(m => m.item), now);
  const fresh = matches.find(m => m.item.publishedAt && now - Date.parse(m.item.publishedAt) <= 36 * 3_600_000);
  if (!res.sourceOk && !fresh) return a; // search failed: stays 'unchecked', never "no news"
  return { ...a, item: fresh?.item ?? null, move: { ...a.move, read } };
}

// GET /api/alerts?focus=1,2&positions=3: strong, direct headlines on your
// starred markets, paper positions and the current Top picks, strong leaks
// on any open market, and sharp price moves on tech and culture markets.
export async function GET(req: Request) {
  const params = new URL(req.url).searchParams;
  const now = Date.now();
  const problems: string[] = [];
  const focus = ids(params.get('focus'));
  const positions = ids(params.get('positions'));
  try {
    const [{ events: raw, failedTags }, news, run, scan] = await Promise.all([
      fetchEvents(allTagIds()),
      newsFor(null),
      latestRun(),
      scanBreaking(WINDOW_DAYS).catch((e: Error) => {
        problems.push(`price-move scan failed: ${e.message}`);
        return null;
      }),
    ]);
    if (failedTags.length) problems.push(`Polymarket: ${failedTags.length} section(s) failed`);
    if (!news.sourceOk) problems.push(news.error ?? 'some news sources failed');
    if (scan?.failed) problems.push(`price-move scan: ${scan.failed} page(s) failed`);
    const events = buildEvents(raw, now, WINDOW_DAYS);
    const estimates = new Map((await blendedEstimates(run)).map(e => [e.marketId, e]));
    const picks = shortlist(events, estimates, now, WINDOW_DAYS).picks.map(p => p.market.id);
    const targets = buildTargets(events, { focus, positions, picks, leaks: leakWatchIds(events) });

    let moves = scan ? moveAlertsFor(buildBreaking(scan.events, { now, days: WINDOW_DAYS }), { focus, positions }, now, new Set(events.map(e => e.id))) : [];
    const checked = await Promise.allSettled(moves.slice(0, MOVE_NEWS).map(a => explain(a, now)));
    moves = [...checked.map((r, i) => (r.status === 'fulfilled' ? r.value : moves[i])), ...moves.slice(MOVE_NEWS)];

    const body: AlertsResponse = {
      alerts: sortAlerts([...alertsFor(targets, news.items, now), ...moves]),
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
