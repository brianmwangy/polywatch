// Probability consistency (refinements Step 2): related markets must not
// contradict each other. Pure and client-safe; tested in tests/consistency.test.mjs.
//
// Two checks, on PolyWatch's own (blended) Yes probabilities:
// - Exclusive outcomes: in a negRisk event (one winner among its markets),
//   the estimates can't add up to more than 100% (+ a 15-point tolerance).
//   Only markets closing inside the window are listed, so a low total is not
//   a contradiction; a high one always is.
// - Date ladders: in a "by <date>" event, "released by Jan 15" can't be less
//   likely than "released by Dec 31" (2-point tolerance).
// A market that fails is `contradictory`: listed with the reason, never a pick.

import type { Estimate, PwEvent } from './types.ts';

export const SUM_TOLERANCE = 0.15;
export const LADDER_TOLERANCE = 0.02;

/** Market id -> why its estimate contradicts a related one. */
export function inconsistencies(events: PwEvent[], estimates: Map<string, Pick<Estimate, 'probability'>>): Map<string, string> {
  const out = new Map<string, string>();
  for (const e of events) {
    const read = e.markets.filter(m => estimates.has(m.id));
    if (read.length < 2) continue;
    if (e.exclusive) {
      const sum = read.reduce((s, m) => s + (estimates.get(m.id)?.probability ?? 0), 0);
      if (sum > 1 + SUM_TOLERANCE) {
        const why = `PolyWatch's estimates for this event's outcomes add up to ${Math.round(sum * 100)}%, but only one can win`;
        for (const m of read) out.set(m.id, why);
      }
    } else if (/\bby\b/i.test(e.title)) {
      const dated = read.filter(m => m.endDate).sort((a, b) => Date.parse(a.endDate as string) - Date.parse(b.endDate as string));
      for (let i = 1; i < dated.length; i++) {
        const early = dated[i - 1];
        const late = dated[i];
        const pe = estimates.get(early.id)?.probability ?? 0;
        const pl = estimates.get(late.id)?.probability ?? 0;
        if (pl < pe - LADDER_TOLERANCE) {
          const why = `PolyWatch gives "${late.label}" ${Math.round(pl * 100)}%, less than the earlier "${early.label}" at ${Math.round(pe * 100)}%`;
          out.set(early.id, why);
          out.set(late.id, why);
        }
      }
    }
  }
  return out;
}
