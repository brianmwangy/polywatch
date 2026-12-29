import { NextResponse } from 'next/server';
import { bookDepth, CLOB } from '@/lib/book';
import type { BookResponse } from '@/lib/types';

export const dynamic = 'force-dynamic';

// GET /api/book?token=<CLOB token id>: best bid / ask, spread and depth near the mid.
export async function GET(req: Request) {
  const token = new URL(req.url).searchParams.get('token') ?? '';
  const updated = new Date().toISOString();
  if (!/^\d{5,90}$/.test(token)) {
    const body: BookResponse = { depth: null, updated, sourceOk: false, error: 'bad token id' };
    return NextResponse.json(body, { status: 400 });
  }
  try {
    const res = await fetch(`${CLOB}/book?token_id=${token}`, { next: { revalidate: 60 }, signal: AbortSignal.timeout(8_000) });
    if (!res.ok) throw new Error(`Polymarket order book HTTP ${res.status}`);
    const body: BookResponse = { depth: bookDepth(await res.json()), updated, sourceOk: true };
    return NextResponse.json(body);
  } catch (err) {
    const body: BookResponse = { depth: null, updated, sourceOk: false, error: err instanceof Error ? err.message : 'Polymarket order book unreachable' };
    return NextResponse.json(body, { status: 502 });
  }
}
