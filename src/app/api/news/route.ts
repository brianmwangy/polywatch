import { NextResponse } from 'next/server';
import { newsFor, newsForQuery } from '@/lib/newsCache';
import { watchlist } from '@/lib/watchlists';
import type { WatchlistId } from '@/lib/watchlists';

export const dynamic = 'force-dynamic';

// GET /api/news?watchlist=<id>   news for one watchlist (omit for all)
// GET /api/news?q=<words>        targeted search for one market (Google News + HN)
// Always 200 with per-source status; sourceOk is false when any configured source failed.
export async function GET(req: Request) {
  const params = new URL(req.url).searchParams;
  const q = (params.get('q') ?? '').trim().slice(0, 120);
  if (q) return NextResponse.json(await newsForQuery(q));
  const wl = params.get('watchlist');
  const id = wl && watchlist(wl) && wl !== 'other' ? (wl as WatchlistId) : null;
  return NextResponse.json(await newsFor(id));
}
