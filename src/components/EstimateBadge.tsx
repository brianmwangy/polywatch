'use client';

import { derive, FRESHNESS_LABEL, freshnessOf } from '@/lib/insights';
import { useNow } from '@/lib/hooks';
import type { Estimate } from '@/lib/types';
import { validationNote } from '@/lib/validator';

/** PolyWatch's own read on one market, next to the live price. A read that is not current is greyed and says so instead of leaning. */
export default function EstimateBadge({ est, yes, compact = false }: { est: Estimate; yes: number; compact?: boolean }) {
  const now = useNow(60_000);
  const d = derive(est.probability, yes, est.confidence);
  const f = freshnessOf(est, yes, now);
  const failed = validationNote(est.validation);
  const current = f.status === 'current' && !failed;
  const color = !current ? 'var(--text-secondary)' : d.signal === 'LEAN YES' ? 'var(--green)' : d.signal === 'LEAN NO' ? 'var(--red)' : 'var(--text-secondary)';
  return (
    <span
      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[12px] font-bold whitespace-nowrap"
      style={{ color, borderColor: color, opacity: current ? 1 : 0.8 }}
      title={`PolyWatch ${Math.round(est.probability * 100)}% (${est.confidence} confidence) vs market ${Math.round(yes * 100)}%. ${f.status === 'current' ? '' : `${FRESHNESS_LABEL[f.status]}: ${f.reason}. `}${failed ? `FAILED CHECKS: ${failed}. ` : ''}${est.rationale}`}
    >
      PW {Math.round(est.probability * 100)}%{!compact && current && ` · ${d.edge >= 0 ? '+' : ''}${(d.edge * 100).toFixed(0)}`}
      {!compact && current && d.signal !== 'PASS' && ` · ${d.signal}`}
      {f.status !== 'current' ? ` · ${FRESHNESS_LABEL[f.status]}` : failed ? ' · CHECKS FAILED' : ''}
    </span>
  );
}
