'use client';

import { derive } from '@/lib/insights';
import type { Estimate } from '@/lib/types';

/** PolyWatch's own read on one market, next to the live price. */
export default function EstimateBadge({ est, yes, compact = false }: { est: Estimate; yes: number; compact?: boolean }) {
  const d = derive(est.probability, yes, est.confidence);
  const color = d.signal === 'LEAN YES' ? 'var(--green)' : d.signal === 'LEAN NO' ? 'var(--red)' : 'var(--text-secondary)';
  return (
    <span
      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-bold whitespace-nowrap"
      style={{ color, borderColor: color }}
      title={`PolyWatch ${Math.round(est.probability * 100)}% (${est.confidence} confidence) vs market ${Math.round(yes * 100)}%. ${est.rationale}`}
    >
      PW {Math.round(est.probability * 100)}%{!compact && ` · ${d.edge >= 0 ? '+' : ''}${(d.edge * 100).toFixed(0)}`}
      {!compact && d.signal !== 'PASS' && ` · ${d.signal}`}
    </span>
  );
}
