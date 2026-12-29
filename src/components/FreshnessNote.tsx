'use client';

import { FRESHNESS_LABEL, freshnessOf, type Freshness, type FreshnessInfo } from '@/lib/insights';
import type { Estimate } from '@/lib/types';
import { validationNote } from '@/lib/validator';

export const FRESH_COLOR: Record<Freshness, string> = {
  current: 'var(--green)',
  stale: 'var(--text-secondary)',
  invalidated: 'var(--red)',
  review: 'var(--amber)',
};

/** "Dec 29, 04:06" in Nairobi time (the owner's zone), from an ISO time. */
export function nairobi(iso: string | null): string {
  if (!iso) return '?';
  return new Date(iso).toLocaleString('en-GB', { timeZone: 'Africa/Nairobi', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
}

const age = (h: number) => (h < 1 ? '<1h' : h < 48 ? `${Math.round(h)}h` : `${Math.round(h / 24)}d`);

export function FreshnessChip({ f }: { f: FreshnessInfo }) {
  return (
    <span className="text-[11px] font-bold tracking-[1px] whitespace-nowrap" style={{ color: FRESH_COLOR[f.status] }} title={f.reason || 'Analysed recently, and the price has not moved much since'}>
      {FRESHNESS_LABEL[f.status]}
    </span>
  );
}

/**
 * One line on how fresh PolyWatch's read is: when it was analysed, the price
 * then and now, how far the blended runs agree, and the status with its reason.
 * Every number in a rationale was written at the analysis time, not now.
 */
export default function FreshnessNote({ est, live, now, f: given }: { est: Estimate; live: number | null; now: number; f?: FreshnessInfo }) {
  const f = given ?? freshnessOf(est, live, now);
  const c = (p: number) => `${Math.round(p * 100)}¢`;
  return (
    <div className="text-[12px] text-(--text-secondary) flex flex-wrap gap-x-2 items-baseline">
      <FreshnessChip f={f} />
      <span>
        Analysed {nairobi(f.analysedAt)} Nairobi{f.ageH !== null ? ` (${f.ageH < 1 ? '<1' : Math.round(f.ageH)}h ago)` : ''} at Yes {c(f.priceAtRun)}
        {f.live !== null && (
          <>
            {' '}
            · now {c(f.live)}
            {f.move !== null && Math.abs(f.move) >= 0.01 ? ` (${f.move > 0 ? '+' : '−'}${Math.round(Math.abs(f.move) * 100)} pts)` : ''}
          </>
        )}
        {f.spread !== null ? ` · ${f.runs} runs within ${Math.round(f.spread * 100)} pts` : ' · 1 run'}
        {f.evidenceAgeH !== null ? ` · newest evidence ${age(f.evidenceAgeH)} old when analysed` : ' · evidence undated'}
      </span>
      {f.reason && <span style={{ color: FRESH_COLOR[f.status] }}>{f.reason}: not used for picks, the Advisor or paper trades until the next run, which reads it first.</span>}
      {validationNote(est.validation) && (
        <span style={{ color: 'var(--red)' }}>
          <b>FAILED CHECKS</b> ({validationNote(est.validation)}): shown, but not a pick or an Advisor suggestion.
        </span>
      )}
      {est.validation?.unchecked.length ? <span>Not checked at the run: {est.validation.unchecked.join(', ')}.</span> : null}
      {f.trigger && (
        <a href={f.trigger.url} target="_blank" rel="noopener noreferrer" className="underline hover:text-(--accent)">
          {f.trigger.title} ({nairobi(f.trigger.at)})
        </a>
      )}
    </div>
  );
}
