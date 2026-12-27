import { NextResponse } from 'next/server';
import { buildBreaking, countByCategory, topOf, CATEGORIES, type BreakingCategory, type BreakingItem } from '@/lib/breaking';
import { blendedEstimates, latestRun } from '@/lib/insightsRun';
import { scanBreaking, PAGES } from '@/lib/breakingScan';
import type { Estimate } from '@/lib/types';

export const dynamic = 'force-dynamic';

export interface BreakingResponse {
  items: BreakingItem[];
  category: BreakingCategory | 'all';
  days: number;
  counts: Record<BreakingCategory | 'all', number>;
  /** PolyWatch's blended estimate for listed markets it has read (tech / AI only). */
  estimates: Record<string, Pick<Estimate, 'probability' | 'confidence' | 'rationale' | 'unstable'>>;
  /** How many events were scanned. */
  scanned: number;
  updated: string;
  sourceOk: boolean;
  error?: string;
}

// GET /api/breaking?days=30&category=all: the biggest 24h moves among markets closing within `days`.
export async function GET(req: Request) {
  const params = new URL(req.url).searchParams;
  const days = Math.min(30, Math.max(1, Number(params.get('days')) || 30));
  const asked = params.get('category') ?? 'all';
  const category = (CATEGORIES.some(c => c.id === asked) ? asked : 'all') as BreakingCategory | 'all';
  const updated = new Date().toISOString();
  try {
    const { events, failed } = await scanBreaking(days);
    const all = buildBreaking(events, { now: Date.now(), days });
    const items = topOf(all, category);
    const estimates: BreakingResponse['estimates'] = {};
    try {
      const blended = await blendedEstimates(await latestRun());
      const ids = new Set(items.map(i => i.market.id));
      for (const e of blended) if (ids.has(e.marketId)) estimates[e.marketId] = { probability: e.probability, confidence: e.confidence, rationale: e.rationale, unstable: e.unstable };
    } catch {
      // No analyst runs here: the list stands on its own.
    }
    const body: BreakingResponse = {
      items,
      category,
      days,
      counts: countByCategory(all),
      estimates,
      scanned: events.length,
      updated,
      sourceOk: failed === 0,
      ...(failed ? { error: `${failed} of ${PAGES} Polymarket pages failed to load: some moves may be missing` } : {}),
    };
    return NextResponse.json(body);
  } catch (e) {
    const body: BreakingResponse = { items: [], category, days, counts: countByCategory([]), estimates: {}, scanned: 0, updated, sourceOk: false, error: `Polymarket unreachable: ${(e as Error).message}` };
    return NextResponse.json(body, { status: 502 });
  }
}
