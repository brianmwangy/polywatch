import { NextResponse } from 'next/server';
import { allRuns } from '@/lib/insightsRun';
import { revisionsFor } from '@/lib/revisions';
import type { RevisionsResponse } from '@/lib/types';

export const dynamic = 'force-dynamic';

// GET /api/revisions?id=<market id>: every saved run's read on one market, oldest first.
export async function GET(req: Request) {
  const id = new URL(req.url).searchParams.get('id') ?? '';
  const updated = new Date().toISOString();
  if (!/^\d{1,20}$/.test(id)) {
    const body: RevisionsResponse = { marketId: id, revisions: [], updated, sourceOk: false, error: 'bad market id' };
    return NextResponse.json(body, { status: 400 });
  }
  try {
    const body: RevisionsResponse = { marketId: id, revisions: revisionsFor(await allRuns(), id), updated, sourceOk: true };
    return NextResponse.json(body);
  } catch (err) {
    const body: RevisionsResponse = { marketId: id, revisions: [], updated, sourceOk: false, error: err instanceof Error ? err.message : 'saved runs unreadable' };
    return NextResponse.json(body, { status: 500 });
  }
}
