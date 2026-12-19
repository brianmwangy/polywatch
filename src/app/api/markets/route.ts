import { NextResponse } from 'next/server';
import { buildEvents, fetchEvents } from '@/lib/polymarket';
import { allTagIds } from '@/lib/watchlists';
import type { MarketsResponse } from '@/lib/types';

export const dynamic = 'force-dynamic';

const DEFAULT_DAYS = 30;

// Polymarket tech / AI events with at least one market closing within ?days=
// (1..90, default 30). A partial or failed read says so through sourceOk / error.
export async function GET(req: Request) {
  const raw = Number(new URL(req.url).searchParams.get('days'));
  const days = Number.isFinite(raw) && raw >= 1 && raw <= 90 ? Math.floor(raw) : DEFAULT_DAYS;
  const updated = new Date().toISOString();
  try {
    const { events, failedTags } = await fetchEvents(allTagIds());
    const body: MarketsResponse = {
      events: buildEvents(events, Date.now(), days),
      days,
      updated,
      sourceOk: failedTags.length === 0,
      ...(failedTags.length ? { error: `Polymarket: ${failedTags.length} section(s) failed to load` } : {}),
    };
    return NextResponse.json(body);
  } catch (err) {
    const body: MarketsResponse = {
      events: [],
      days,
      updated,
      sourceOk: false,
      error: err instanceof Error ? err.message : 'Polymarket unreachable',
    };
    return NextResponse.json(body, { status: 502 });
  }
}
