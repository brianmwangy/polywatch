'use client';

import { ago } from '@/lib/format';
import { tally, type Direction, type MatchedNews } from '@/lib/signals';
import type { Estimate } from '@/lib/types';
import { Flags } from './NewsList';

const DIR: Record<Direction, { label: string; color: string }> = {
  yes: { label: '→ YES', color: 'var(--green)' },
  no: { label: '→ NO', color: 'var(--red)' },
  context: { label: 'CONTEXT', color: 'var(--text-secondary)' },
};

export function DirChip({ dir, strong }: { dir: Direction; strong?: boolean }) {
  const d = DIR[dir];
  return (
    <span
      className={`px-1 rounded text-[11px] border shrink-0 ${strong ? 'font-bold' : ''}`}
      style={{ color: d.color, borderColor: d.color, borderStyle: strong || dir === 'context' ? 'solid' : 'dashed' }}
      title={dir === 'context' ? 'Background for this market' : strong ? 'Strong signal by wording' : 'Weak signal by wording'}
    >
      {d.label}
    </span>
  );
}

/** One-line count: "2 → Yes · 1 → No · 3 context". */
export function TallyLine({ matches }: { matches: MatchedNews[] }) {
  const t = tally(matches);
  return (
    <span>
      <span style={{ color: 'var(--green)' }}>{t.yes} → Yes</span> · <span style={{ color: 'var(--red)' }}>{t.no} → No</span> · {t.context} context
    </span>
  );
}

/** PolyWatch's own cited news (from the analyst), then the keyword-matched headlines. */
export default function MarketNews({ matches, est, now }: { matches: MatchedNews[]; est?: Estimate; now: number }) {
  const cited = est?.evidence ?? [];
  return (
    <div className="flex flex-col">
      {cited.length > 0 && (
        <div className="px-3 py-2 border-b border-(--border-color)">
          <div className="text-[12px] font-bold tracking-[1px] mb-1">POLYWATCH&apos;S READ OF THE NEWS</div>
          <ul className="flex flex-col gap-1.5">
            {cited.map(x => (
              <li key={x.url} className="text-[13px] leading-snug">
                <div className="flex items-start gap-1.5">
                  <DirChip dir={x.pointsTo ?? 'context'} strong />
                  <a href={x.url} target="_blank" rel="noopener noreferrer" className="hover:text-(--accent)">
                    {x.title || x.url}
                  </a>
                </div>
                {x.why && <div className="text-[12px] text-(--text-secondary) ml-1 mt-0.5">{x.why}</div>}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="px-3 pt-2 text-[12px] text-(--text-secondary)">
        {matches.length ? (
          <>
            Headlines about this market: <TallyLine matches={matches} />. Direction is a keyword read of the wording, not a forecast.
          </>
        ) : (
          'No headline in the feeds names this market’s subject or outcome. Unrelated news is left out on purpose.'
        )}
      </div>
      <ul>
        {matches.map(m => (
          <li key={m.item.id} className="data-row">
            <div className="flex items-start gap-1.5">
              <DirChip dir={m.hint.direction} strong={m.hint.strong} />
              <a href={m.item.url} target="_blank" rel="noopener noreferrer" className="hover:text-(--accent) text-[14px] leading-snug">
                {m.item.title}
              </a>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 mt-1 text-[12px] text-(--text-secondary)">
              {m.hint.direction !== 'context' && <span>{m.hint.reason}</span>}
              <Flags flags={m.item.flags} />
              <span className="truncate max-w-[50%]">{m.item.publisher ? `${m.item.publisher} · ${m.item.source}` : m.item.source}</span>
              <span className="ml-auto shrink-0">{ago(m.item.publishedAt, now)}</span>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
