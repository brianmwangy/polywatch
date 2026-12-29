// Track record: how PolyWatch's saved calls did once their markets resolved.
// Pure (no I/O): the route passes in the saved runs and the markets' current
// state from Gamma. Used by /api/track and tested in tests/track.test.mjs.
//
// Rules:
// - A market counts as resolved only when it is closed, Polymarket's own
//   resolution status is not still pending (proposed or disputed on UMA), and
//   its Yes price has settled to 1 or 0 (>= 0.99 / <= 0.01). "resolved" is the
//   official result; a closed market with no status settled automatically.
//   Anything else is pending, labelled with why (settlementLabel).
// - Each market is scored once, on its FINAL call (the last estimate before it
//   resolved), against the market's own price at that run (priceAtRun). So the
//   comparison is "PolyWatch vs the crowd at the same moment".
// - Paper leans: $1 on the side of the FIRST LEAN signal per market, at that
//   run's price. Open leans are marked at the live price; an unpriced open
//   lean is left out of the value, never counted as zero.

import { derive } from './insights.ts';
import type { Scorecard } from './scorecard.ts';
import type { Confidence, InsightsRun, PwMarket } from './types.ts';
import type { WatchlistId } from './watchlists.ts';

export type Outcome = 1 | 0 | null;

export const SETTLED_HIGH = 0.99;
export const SETTLED_LOW = 0.01;

/** 1 = resolved Yes, 0 = resolved No, null = still open or not settled. */
export function resolution(m: PwMarket | undefined): Outcome {
  if (!m || !m.closed) return null;
  if (m.settlement === 'proposed' || m.settlement === 'disputed') return null;
  if (m.yes >= SETTLED_HIGH) return 1;
  if (m.yes <= SETTLED_LOW) return 0;
  return null;
}

export type SettlementLabel = 'official' | 'automatic' | 'proposed' | 'disputed' | 'closed, not settled' | 'open' | 'unknown';

/** How a market stands on settlement, for the track record's rows. */
export function settlementLabel(m: PwMarket | undefined): SettlementLabel {
  if (!m) return 'unknown';
  if (!m.closed) return m.settlement === 'proposed' || m.settlement === 'disputed' ? m.settlement : 'open';
  if (m.settlement === 'proposed' || m.settlement === 'disputed') return m.settlement;
  if (resolution(m) === null) return 'closed, not settled';
  return m.settlement === 'resolved' ? 'official' : 'automatic';
}

export interface TrackLean {
  side: 'Yes' | 'No';
  /** Price paid for the side at the run that first leaned. */
  entry: number;
  madeAt: string;
  result: 'win' | 'loss' | 'open';
  /** Value of the $1 stake now: payout if resolved, marked to the live price if open, null if open and unpriced. */
  value: number | null;
}

export interface TrackRow {
  marketId: string;
  eventSlug: string;
  eventTitle: string;
  label: string;
  watchlist: WatchlistId;
  model: string;
  calls: number;
  madeAt: string;
  probability: number;
  confidence: Confidence;
  priceAtRun: number;
  livePrice: number | null;
  outcome: Outcome;
  settlement: SettlementLabel;
  /** Squared error of the final call / of the market price at that run (resolved only). */
  brier: number | null;
  marketBrier: number | null;
  lean: TrackLean | null;
}

export interface CalibrationBucket {
  lo: number;
  hi: number;
  n: number;
  avgP: number | null;
  /** Share that resolved Yes. */
  freq: number | null;
}

export interface TrackSummary {
  markets: number;
  resolved: number;
  pending: number;
  brier: number | null;
  marketBrier: number | null;
  /** 1 - brier / marketBrier: above 0 beats the market price, below 0 trails it. */
  skill: number | null;
  /** Resolved final calls on the right side of 50% (50% exactly counts as a miss). */
  hitRate: number | null;
  buckets: CalibrationBucket[];
  leans: {
    n: number;
    resolved: number;
    wins: number;
    /** Dollars back from resolved leans, $1 each. */
    returned: number;
    roi: number | null;
    open: number;
    /** Marked value of open leans that have a live price, and how many those are. */
    openValue: number;
    openPriced: number;
  };
}

const sq = (x: number) => x * x;

/** One row per market estimated in `runs` (oldest run first). */
export function buildRows(runs: InsightsRun[], markets: PwMarket[]): TrackRow[] {
  const byId = new Map(markets.map(m => [m.id, m]));
  const rows = new Map<string, TrackRow>();
  const sorted = [...runs].sort((a, b) => a.startedAt.localeCompare(b.startedAt));
  for (const run of sorted) {
    for (const e of run.estimates) {
      const m = byId.get(e.marketId);
      const prev = rows.get(e.marketId);
      let lean = prev?.lean ?? null;
      if (!lean) {
        const d = derive(e.probability, e.priceAtRun, e.confidence);
        if (d.signal !== 'PASS') lean = { side: d.side, entry: d.sidePrice, madeAt: run.startedAt, result: 'open', value: null };
      }
      rows.set(e.marketId, {
        marketId: e.marketId,
        eventSlug: e.eventSlug,
        eventTitle: e.eventTitle,
        label: e.label,
        watchlist: e.watchlist,
        model: run.model,
        calls: (prev?.calls ?? 0) + 1,
        madeAt: run.startedAt,
        probability: e.probability,
        confidence: e.confidence,
        priceAtRun: e.priceAtRun,
        livePrice: m ? m.yes : null,
        outcome: null,
        settlement: 'unknown',
        brier: null,
        marketBrier: null,
        lean,
      });
    }
  }
  for (const r of rows.values()) {
    const outcome = resolution(byId.get(r.marketId));
    r.outcome = outcome;
    r.settlement = settlementLabel(byId.get(r.marketId));
    if (outcome !== null) {
      r.brier = sq(r.probability - outcome);
      r.marketBrier = sq(r.priceAtRun - outcome);
    }
    if (r.lean) {
      const won = outcome === null ? null : (r.lean.side === 'Yes') === (outcome === 1);
      if (won === null) {
        const sideNow = r.livePrice === null ? null : r.lean.side === 'Yes' ? r.livePrice : 1 - r.livePrice;
        r.lean = { ...r.lean, result: 'open', value: sideNow === null ? null : sideNow / r.lean.entry };
      } else {
        r.lean = { ...r.lean, result: won ? 'win' : 'loss', value: won ? 1 / r.lean.entry : 0 };
      }
    }
  }
  return [...rows.values()];
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

export function summarize(rows: TrackRow[]): TrackSummary {
  const done = rows.filter(r => r.outcome !== null);
  const brier = mean(done.map(r => r.brier as number));
  const marketBrier = mean(done.map(r => r.marketBrier as number));
  const buckets: CalibrationBucket[] = Array.from({ length: 10 }, (_, i) => {
    const lo = i / 10;
    const hi = (i + 1) / 10;
    const inB = done.filter(r => r.probability >= lo && (i === 9 ? r.probability <= hi : r.probability < hi));
    return { lo, hi, n: inB.length, avgP: mean(inB.map(r => r.probability)), freq: mean(inB.map(r => r.outcome as number)) };
  });
  const leans = rows.map(r => r.lean).filter((l): l is TrackLean => l !== null);
  const closed = leans.filter(l => l.result !== 'open');
  const open = leans.filter(l => l.result === 'open');
  const returned = closed.reduce((a, l) => a + (l.value ?? 0), 0);
  const priced = open.filter(l => l.value !== null);
  return {
    markets: rows.length,
    resolved: done.length,
    pending: rows.length - done.length,
    brier,
    marketBrier,
    skill: brier !== null && marketBrier !== null && marketBrier > 0 ? 1 - brier / marketBrier : null,
    hitRate: done.length ? done.filter(r => (r.probability > 0.5 ? 1 : 0) === r.outcome && r.probability !== 0.5).length / done.length : null,
    buckets,
    leans: {
      n: leans.length,
      resolved: closed.length,
      wins: closed.filter(l => l.result === 'win').length,
      returned,
      roi: closed.length ? returned / closed.length - 1 : null,
      open: open.length,
      openValue: priced.reduce((a, l) => a + (l.value as number), 0),
      openPriced: priced.length,
    },
  };
}

/** Everything the page shows: overall, per engine (each engine's own final calls), per watchlist. */
export function scoreTrack(runs: InsightsRun[], markets: PwMarket[]) {
  const rows = buildRows(runs, markets);
  const models = [...new Set(runs.map(r => r.model))].sort();
  const byModel = Object.fromEntries(models.map(m => [m, summarize(buildRows(runs.filter(r => r.model === m), markets))]));
  const watchlists = [...new Set(rows.map(r => r.watchlist))];
  const byWatchlist = Object.fromEntries(watchlists.map(w => [w, summarize(rows.filter(r => r.watchlist === w))]));
  return { rows, overall: summarize(rows), byModel, byWatchlist };
}

/** Market ids that still need a lookup (every id estimated in any run). */
export function estimatedIds(runs: InsightsRun[]): string[] {
  return [...new Set(runs.flatMap(r => r.estimates.map(e => e.marketId)))];
}

export interface TrackResponse extends ReturnType<typeof scoreTrack> {
  /** The report card from the shown-forecast log (scorecard.ts), and whether the log passed its chain check. */
  scorecard: Scorecard;
  forecastLog: { ok: boolean; entries: number; error?: string };
  runs: number;
  firstRun: string | null;
  updated: string;
  sourceOk: boolean;
  error?: string;
}
