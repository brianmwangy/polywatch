import { NextResponse } from 'next/server';
import { fetchMarketsById } from '@/lib/polymarket';
import type { PricesResponse } from '@/lib/types';

export const dynamic = 'force-dynamic';

const MAX_IDS = 100;

// Current prices for the portfolio's markets: ?ids=1,2,3 (Gamma market ids).
export async function GET(req: Request) {
  const ids = (new URL(req.url).searchParams.get('ids') ?? '')
    .split(',')
    .map(s => s.trim())
    .filter(s => /^\d+$/.test(s))
    .slice(0, MAX_IDS);
  const updated = new Date().toISOString();
  try {
    const body: PricesResponse = { markets: await fetchMarketsById(ids), updated, sourceOk: true };
    return NextResponse.json(body);
  } catch (err) {
    const body: PricesResponse = {
      markets: [],
      updated,
      sourceOk: false,
      error: err instanceof Error ? err.message : 'Polymarket unreachable',
    };
    return NextResponse.json(body, { status: 502 });
  }
}
