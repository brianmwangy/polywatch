// The shown-forecast log (refinements Step 6): what PolyWatch showed, when, and
// the market price at that same moment, saved once and never edited, so the
// report card can't be rewritten with hindsight.
//
// After each analyst run, `npm run forecasts` (scripts/forecasts.ts, in the
// insights workflow) appends one entry per blended estimate the site now shows,
// with the live Yes price read at that moment, to published/forecasts/<YYYY-MM>.jsonl.
// Each entry carries the hash of the one before it (prev) and its own (hash), so
// any edit or deletion breaks the chain and verifyChain finds the first bad line;
// tests/forecastlog.test.mjs checks the committed files on every CI run.
// Pure: the hash function is passed in (node:crypto sha256 in the script and tests).

import { freshnessOf, type Freshness } from './insights.ts';
import { TIER_RANK } from './sources.ts';
import type { Confidence, Estimate, PwMarket, SourceTier } from './types.ts';
import type { WatchlistId } from './watchlists.ts';

export interface ForecastEntry {
  v: 1;
  shownAt: string;
  runId: string;
  marketId: string;
  eventSlug: string;
  eventTitle: string;
  label: string;
  watchlist: WatchlistId;
  endDate: string | null;
  /** The blended probability the site showed. */
  p: number;
  /** Live Yes price at shownAt. */
  price: number;
  priceAtRun: number;
  analysedAt: string | null;
  confidence: Confidence;
  /** Best source tier among the cited evidence; none = nothing cited. */
  tier: SourceTier | 'none';
  status: Freshness;
  /** Validator verdict (null = run before the validator). */
  valid: boolean | null;
  prev: string;
  hash: string;
}

export type HashFn = (s: string) => string;
export const GENESIS = 'genesis';

export function bestTier(evidence: Estimate['evidence']): SourceTier | 'none' {
  let best: SourceTier | 'none' = 'none';
  for (const e of evidence) if (e.tier && (best === 'none' || TIER_RANK[e.tier] > TIER_RANK[best])) best = e.tier;
  return best;
}

/**
 * Entries for what is shown now: each blended estimate whose market is still
 * open and priced. Markets already logged for this run are skipped, so a re-run
 * of the script adds nothing. Returns entries without prev/hash (see chain).
 */
export function shownEntries(
  blended: Estimate[],
  markets: PwMarket[],
  runId: string,
  now: number,
  logged: Set<string> = new Set(),
): Omit<ForecastEntry, 'prev' | 'hash'>[] {
  const byId = new Map(markets.map(m => [m.id, m]));
  const out: Omit<ForecastEntry, 'prev' | 'hash'>[] = [];
  for (const e of blended) {
    const m = byId.get(e.marketId);
    if (!m || m.closed || logged.has(`${runId}|${e.marketId}`)) continue;
    out.push({
      v: 1,
      shownAt: new Date(now).toISOString(),
      runId,
      marketId: e.marketId,
      eventSlug: e.eventSlug,
      eventTitle: e.eventTitle,
      label: e.label,
      watchlist: e.watchlist,
      endDate: m.endDate ?? e.endDate,
      p: Math.round(e.probability * 10_000) / 10_000,
      price: m.yes,
      priceAtRun: e.priceAtRun,
      analysedAt: e.analysedAt ?? null,
      confidence: e.confidence,
      tier: bestTier(e.evidence),
      status: freshnessOf(e, m.yes, now).status,
      valid: e.validation ? e.validation.ok : null,
    });
  }
  return out;
}

/** Link entries onto the chain after `prev` (the last hash in the log, or GENESIS). */
export function chain(entries: Omit<ForecastEntry, 'prev' | 'hash'>[], prev: string, hash: HashFn): ForecastEntry[] {
  const out: ForecastEntry[] = [];
  for (const e of entries) {
    const body = { ...e, prev };
    const h = hash(JSON.stringify(body));
    out.push({ ...body, hash: h });
    prev = h;
  }
  return out;
}

/** Parse log lines (all files, oldest first) and check the chain. bad = index of the first line that fails. */
export function verifyChain(lines: string[], hash: HashFn): { entries: ForecastEntry[]; ok: boolean; bad: number | null; why?: string } {
  const entries: ForecastEntry[] = [];
  let prev = GENESIS;
  for (let i = 0; i < lines.length; i++) {
    let e: ForecastEntry;
    try {
      e = JSON.parse(lines[i]);
    } catch {
      return { entries, ok: false, bad: i, why: 'not JSON' };
    }
    const { hash: h, ...body } = e;
    if (body.prev !== prev) return { entries, ok: false, bad: i, why: 'chain broken (a line was removed, added or reordered)' };
    if (hash(JSON.stringify(body)) !== h) return { entries, ok: false, bad: i, why: 'hash mismatch (the line was edited)' };
    entries.push(e);
    prev = h;
  }
  return { entries, ok: true, bad: null };
}

/** Lines of JSONL text, blank lines dropped. */
export const jsonlLines = (text: string) => text.split('\n').filter(l => l.trim());

/** "2026-12" for the file an entry at `now` goes in. */
export const logMonth = (now: number) => new Date(now).toISOString().slice(0, 7);
