// Revision history of PolyWatch's read on one market: every run that estimated
// it, oldest first, with the market price at that run and the validator's
// verdict. Pure; route api/revisions; drawn on the drawer's price chart
// (PriceTrend) as PolyWatch's line next to the market's.

import type { Confidence, InsightsRun } from './types.ts';
import { validationNote } from './validator.ts';

export interface Revision {
  /** When the run finished (the analysis time). */
  at: string;
  runId: string;
  p: number;
  priceAtRun: number;
  confidence: Confidence;
  /** Validator verdict: null for runs before 0.20. */
  valid: boolean | null;
  failed?: string;
  rationale: string;
  /** Change from the previous revision (null for the first). */
  change: number | null;
}

export function revisionsFor(runs: Pick<InsightsRun, 'id' | 'finishedAt' | 'estimates'>[], marketId: string): Revision[] {
  const out: Revision[] = [];
  for (const run of [...runs].sort((a, b) => a.finishedAt.localeCompare(b.finishedAt))) {
    const e = run.estimates.find(x => x.marketId === marketId);
    if (!e) continue;
    const prev = out[out.length - 1];
    const note = validationNote(e.validation);
    out.push({
      at: run.finishedAt,
      runId: run.id,
      p: e.probability,
      priceAtRun: e.priceAtRun,
      confidence: e.confidence,
      valid: e.validation ? e.validation.ok : null,
      ...(note ? { failed: note } : {}),
      rationale: e.rationale,
      change: prev ? e.probability - prev.p : null,
    });
  }
  return out;
}
