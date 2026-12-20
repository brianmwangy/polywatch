import { NextResponse } from 'next/server';
import { historyUrl, INTERVALS, parseHistory, type HistoryInterval } from '@/lib/history';
import type { HistoryResponse } from '@/lib/types';

export const dynamic = 'force-dynamic';

// Price history of one outcome: ?token=<CLOB token id>&interval=1d|1w|1m|max.
export async function GET(req: Request) {
  const params = new URL(req.url).searchParams;
  const token = params.get('token') ?? '';
  const asked = params.get('interval') as HistoryInterval | null;
  const interval: HistoryInterval = INTERVALS.some(i => i.id === asked) ? (asked as HistoryInterval) : '1w';
  const updated = new Date().toISOString();
  if (!/^\d{5,90}$/.test(token)) {
    const body: HistoryResponse = { points: [], interval, updated, sourceOk: false, error: 'bad token id' };
    return NextResponse.json(body, { status: 400 });
  }
  try {
    const res = await fetch(historyUrl(token, interval), { next: { revalidate: 300 }, signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error(`Polymarket price history HTTP ${res.status}`);
    const body: HistoryResponse = { points: parseHistory(await res.json()), interval, updated, sourceOk: true };
    return NextResponse.json(body);
  } catch (err) {
    const body: HistoryResponse = {
      points: [],
      interval,
      updated,
      sourceOk: false,
      error: err instanceof Error ? err.message : 'Polymarket price history unreachable',
    };
    return NextResponse.json(body, { status: 502 });
  }
}
