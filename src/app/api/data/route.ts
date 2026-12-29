import { NextResponse } from 'next/server';
import { dataSnapshot } from '@/lib/dataFeeds';

export const dynamic = 'force-dynamic';

// GET /api/data   the data-card feeds (Arena leaderboards, SpaceX launch schedule), cached 30 min.
// Always 200 with per-feed state; sourceOk is false when any feed failed.
export async function GET() {
  return NextResponse.json(await dataSnapshot());
}
