import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { NextResponse } from 'next/server';
import { STALE_AFTER_MS } from '@/lib/insights';
import { paperStats, sidePrices, type Ledger, type PaperStats } from '@/lib/paper';
import { fetchMarketsById } from '@/lib/polymarket';

export const dynamic = 'force-dynamic';

export interface PaperResponse {
  ledger: Ledger | null;
  stats: PaperStats | null;
  /** Open positions re-marked to live prices (side mid), by position id; missing = no live price. */
  live: Record<string, number>;
  liveStats: PaperStats | null;
  lessons: string | null;
  updated: string;
  sourceOk: boolean;
  error?: string;
}

const dir = () => path.resolve(/* turbopackIgnore: true */ process.cwd(), process.env.PAPER_DIR || 'published/paper');

const BOOKS = { trial: ['ledger.json', 'LESSONS.md'], advisor: ['advisor.json', 'ADVISOR-LESSONS.md'] } as const;

// GET /api/paper?book=trial|advisor: a paper book as last published, re-marked to live prices.
// trial = the one-month PolyWatch trial; advisor = the owner's 60-84¢ capital-first plan.
export async function GET(req: Request) {
  const updated = new Date().toISOString();
  const [ledgerFile, lessonsFile] = BOOKS[new URL(req.url).searchParams.get('book') === 'advisor' ? 'advisor' : 'trial'];
  let ledger: Ledger | null = null;
  let lessons: string | null = null;
  try {
    ledger = JSON.parse(await readFile(path.join(dir(), ledgerFile), 'utf8')) as Ledger;
    lessons = await readFile(path.join(dir(), lessonsFile), 'utf8').catch(() => null);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') {
      return NextResponse.json({ ledger: null, stats: null, live: {}, liveStats: null, lessons: null, updated, sourceOk: false, error: `Paper ledger unreadable: ${(e as Error).message}` } satisfies PaperResponse, { status: 500 });
    }
  }
  if (!ledger) return NextResponse.json({ ledger: null, stats: null, live: {}, liveStats: null, lessons: null, updated, sourceOk: true } satisfies PaperResponse);

  const errors: string[] = [];
  const last = ledger.equity.at(-1)?.at;
  if (!ledger.finished && last && Date.now() - Date.parse(last) > STALE_AFTER_MS) errors.push(`Paper ledger last updated ${last.slice(0, 16).replace('T', ' ')} UTC: the scheduled run is late or failing`);

  const live: Record<string, number> = {};
  const ids = [...new Set(ledger.open.map(p => p.marketId))];
  if (ids.length) {
    try {
      const markets = new Map((await fetchMarketsById(ids)).map(m => [m.id, m]));
      for (const p of ledger.open) {
        const m = markets.get(p.marketId);
        if (m) live[p.id] = m.closed && (m.yes >= 0.99 || m.yes <= 0.01) ? (p.side === 'yes' ? (m.yes >= 0.99 ? 1 : 0) : m.yes <= 0.01 ? 1 : 0) : sidePrices(m, p.side, ledger.rules.slippage).mid;
      }
    } catch (e) {
      errors.push(`Live prices unavailable (${(e as Error).message}): showing the last published marks`);
    }
  }
  const liveLedger: Ledger = { ...ledger, open: ledger.open.map(p => (live[p.id] === undefined ? { ...p, mark: undefined } : { ...p, mark: live[p.id] })) };
  const body: PaperResponse = {
    ledger,
    stats: paperStats(ledger),
    live,
    liveStats: Object.keys(live).length ? paperStats(liveLedger) : null,
    lessons,
    updated,
    sourceOk: errors.length === 0,
    ...(errors.length ? { error: errors.join('; ') } : {}),
  };
  return NextResponse.json(body);
}
