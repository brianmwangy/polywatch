// The forecast validator (refinements Step 6): code, not another AI agent. It
// runs at the end of each analyst run, before the run is written, and gives
// each estimate one pass/fail from five checks:
//
//   fresh        still current against a price read at the end of the run
//                (freshnessOf: no 10+ pt move during the run, no deadline issue)
//   consistent   agrees with related markets in the same run (consistency.ts)
//   evidence     high confidence cites an official, data or credible-reporting
//                source, or rests on the source data the market settles on; a
//                read 10+ pts away from the price cites non-general evidence
//                pointing that way
//   source       the cited directional evidence fits this market (signals.ts
//                contextMiss: no crypto talk, right model version, right kind
//                of news for the resolution source); a high-confidence read of
//                a market with a data card needs that feed to have loaded
//   uncertainty  a rationale and a key risk are given
//
// A failed estimate is still published and shown, marked, but can't be a Top
// pick or an Advisor suggestion. A check that could not run (no live price) is
// listed as unchecked, never as passed. Pure, client-safe.

import { inconsistencies } from './consistency.ts';
import { cardsFor, type DataSnapshot } from './dataCards.ts';
import { freshnessOf } from './insights.ts';
import { contextMiss, marketTerms } from './signals.ts';
import type { CheckId, Estimate, PwEvent, SourceTier, Validation } from './types.ts';

export const VALIDATOR = {
  /** A read this far from the run's price must cite evidence pointing that way. */
  bigMove: 0.1,
  /** Shortest key risk that says anything. */
  minRisk: 12,
};
export const STRONG_TIERS: SourceTier[] = ['official', 'data', 'reporting'];

export const CHECK_LABEL: Record<CheckId, string> = {
  fresh: 'fresh',
  consistent: 'consistent',
  evidence: 'evidence',
  source: 'fits the market',
  uncertainty: 'risk stated',
};

/** Validate every estimate of one run. `live` = Yes prices read at the end of the run (missing = not priced). */
export function validateRun(
  estimates: Estimate[],
  events: PwEvent[],
  ctx: { live: Map<string, number>; now: number; data?: DataSnapshot | null },
): Estimate[] {
  const clashes = inconsistencies(events, new Map(estimates.map(e => [e.marketId, e])));
  const where = new Map(events.flatMap(ev => ev.markets.map(m => [m.id, { event: ev, market: m }] as const)));
  const at = new Date(ctx.now).toISOString();
  return estimates.map(est => {
    const failed: Validation['failed'] = [];
    const unchecked: CheckId[] = [];
    const fail = (check: CheckId, why: string) => failed.push({ check, why });

    // fresh
    const live = ctx.live.get(est.marketId);
    if (live === undefined) unchecked.push('fresh');
    else {
      const f = freshnessOf({ ...est, analysedAt: est.analysedAt ?? at }, live, ctx.now);
      if (f.status !== 'current') fail('fresh', f.reason);
    }

    // consistent
    const clash = clashes.get(est.marketId);
    if (clash) fail('consistent', clash);

    // evidence + source
    const pos = where.get(est.marketId);
    const cards = pos ? cardsFor(pos.event, pos.market, ctx.data ?? null, [], ctx.now) : { cards: [], failed: [] };
    const hasData = cards.cards.some(c => c.kind !== 'release');
    const dirEvidence = est.evidence.filter(e => e.pointsTo === 'yes' || e.pointsTo === 'no');
    if (est.confidence === 'high' && !hasData && !est.evidence.some(e => e.tier && STRONG_TIERS.includes(e.tier)))
      fail('evidence', 'high confidence without an official, data or credible-reporting source');
    const gap = est.probability - est.priceAtRun;
    if (Math.abs(gap) >= VALIDATOR.bigMove && est.confidence !== 'low') {
      const way = gap > 0 ? 'yes' : 'no';
      const backing = dirEvidence.filter(e => e.pointsTo === way && e.tier !== 'general');
      if (!backing.length && !hasData) fail('evidence', `${Math.round(Math.abs(gap) * 100)} pts from the price with no cited non-general evidence pointing ${way}`);
    }
    if (pos) {
      const terms = marketTerms(pos.event, pos.market);
      const miss = dirEvidence.map(e => ({ e, why: contextMiss(e.title, terms) })).find(x => x.why);
      if (miss) fail('source', `cited "${miss.e.title.slice(0, 80)}" (${miss.why})`);
    }
    if (est.confidence === 'high' && cards.failed.length) fail('source', `high confidence while the ${cards.failed.join(', ')} it settles on could not be read`);

    // uncertainty
    if (!est.rationale.trim()) fail('uncertainty', 'no rationale');
    if (est.keyRisk.trim().length < VALIDATOR.minRisk) fail('uncertainty', 'no key risk named');

    return { ...est, validation: { ok: failed.length === 0, at, failed, unchecked } };
  });
}

/** A one-line reason for the UI and the Advisor, or null when it passed (or predates the validator). */
export function validationNote(v: Validation | undefined): string | null {
  if (!v || v.ok) return null;
  return v.failed.map(f => `${CHECK_LABEL[f.check]}: ${f.why}`).join('; ');
}

/** True unless the validator ran and failed it. Estimates from runs before 0.20 have no verdict and are not blocked. */
export const passedChecks = (est: Pick<Estimate, 'validation'>) => !est.validation || est.validation.ok;
