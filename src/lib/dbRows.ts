// Rows for the PolyWatch database (supabase/migrations/*.sql), built from what
// GitHub Actions publishes in published/. Pure, so tests/db.test.mjs can check
// them; src/lib/db.ts sends them and scripts/dbsync.ts runs both.
import type { ForecastEntry } from './forecastLog.ts';
import type { InsightsRun } from './types.ts';

export interface RunRow {
  id: string;
  started_at: string;
  finished_at: string;
  model: string;
  complete: boolean;
  estimates: number;
  cost_usd: number | null;
  data: InsightsRun;
}

export interface EstimateRow {
  run_id: string;
  market_id: string;
  finished_at: string;
  event_slug: string;
  label: string;
  watchlist: string;
  p: number;
  price_at_run: number;
  confidence: string;
  valid: boolean | null;
  end_date: string | null;
}

export interface ForecastRow {
  hash: string;
  prev: string;
  shown_at: string;
  run_id: string;
  market_id: string;
  watchlist: string;
  p: number;
  price: number;
  status: string;
  valid: boolean | null;
  entry: ForecastEntry;
}

export interface PaperEquityRow {
  book: string;
  at: string;
  cash: number;
  value: number;
  equity: number;
}

const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

export function runRow(run: InsightsRun): RunRow {
  return {
    id: run.id,
    started_at: run.startedAt,
    finished_at: run.finishedAt,
    model: run.model,
    complete: run.complete,
    estimates: run.estimates.length,
    cost_usd: finite(run.usage?.estCostUsd) ? run.usage.estCostUsd : null,
    data: run,
  };
}

/** One row per market read in the run; a read without a probability or run price is left out, never stored as zero. */
export function estimateRows(run: InsightsRun): EstimateRow[] {
  const seen = new Set<string>();
  const rows: EstimateRow[] = [];
  for (const e of run.estimates) {
    if (seen.has(e.marketId) || !finite(e.probability) || !finite(e.priceAtRun)) continue;
    seen.add(e.marketId);
    rows.push({
      run_id: run.id,
      market_id: e.marketId,
      finished_at: run.finishedAt,
      event_slug: e.eventSlug,
      label: e.label,
      watchlist: e.watchlist,
      p: e.probability,
      price_at_run: e.priceAtRun,
      confidence: e.confidence,
      valid: e.validation ? e.validation.ok : null,
      end_date: e.endDate,
    });
  }
  return rows;
}

export function forecastRow(e: ForecastEntry): ForecastRow {
  return {
    hash: e.hash,
    prev: e.prev,
    shown_at: e.shownAt,
    run_id: e.runId,
    market_id: e.marketId,
    watchlist: e.watchlist,
    p: e.p,
    price: e.price,
    status: e.status,
    valid: e.valid,
    entry: e,
  };
}

export function equityRows(book: string, equity: { at: string; cash: number; value: number; equity: number }[] | undefined): PaperEquityRow[] {
  return (equity ?? [])
    .filter(q => q && typeof q.at === 'string' && finite(q.cash) && finite(q.value) && finite(q.equity))
    .map(q => ({ book, at: q.at, cash: q.cash, value: q.value, equity: q.equity }));
}

/** Splits rows into requests of at most `size`, so one big backfill doesn't hit the request limit. */
export function batches<T>(rows: T[], size = 200): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < rows.length; i += size) out.push(rows.slice(i, i + size));
  return out;
}
