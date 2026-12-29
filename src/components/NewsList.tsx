'use client';

import type { NewsItem } from '@/lib/types';
import { ago } from '@/lib/format';
import { TIER_LABEL } from '@/lib/sources';

const FLAG_STYLE: Record<string, { label: string; color: string }> = {
  official: { label: 'OFFICIAL', color: 'var(--accent)' },
  release: { label: 'RELEASE', color: 'var(--green)' },
  leak: { label: 'LEAK?', color: 'var(--amber)' },
  'leak-strong': { label: 'HARD LEAK', color: 'var(--red)' },
  'leak-claim': { label: 'UNCONFIRMED', color: 'var(--text-secondary)' },
};

const FLAG_TITLE: Record<string, string> = {
  'leak-strong': 'A concrete leak from code, a catalogue or an unhedged leak tracker, or confirmed by a second independent outlet',
  'leak-claim': 'Concrete leak wording, but only one source so far: waiting for a second independent source',
  leak: 'Sounds like a leak or rumour: weak on its own',
};

export function Flags({ flags }: { flags: string[] }) {
  return (
    <>
      {(flags.includes('leak-strong') ? flags.filter(f => f !== 'leak') : flags).map(f => (
        <span
          key={f}
          title={FLAG_TITLE[f]}
          className="px-1 rounded text-[11px] font-bold border"
          style={{ color: FLAG_STYLE[f]?.color, borderColor: FLAG_STYLE[f]?.color }}
        >
          {FLAG_STYLE[f]?.label ?? f}
        </span>
      ))}
    </>
  );
}

export default function NewsList({ items, now, empty }: { items: NewsItem[]; now: number; empty: string }) {
  if (!items.length) return <div className="p-3 text-[13px] text-(--text-secondary)">{empty}</div>;
  return (
    <ul>
      {items.map(n => (
        <li key={n.id} className="data-row">
          <a href={n.url} target="_blank" rel="noopener noreferrer" className="block hover:text-(--accent) text-[14px] leading-snug">
            {n.title}
          </a>
          <div className="flex flex-wrap items-center gap-1.5 mt-1 text-[12px] text-(--text-secondary)">
            <Flags flags={n.flags} />
            <span className="truncate max-w-[60%]">{n.publisher ? `${n.publisher} · ${n.source}` : n.source}</span>
            {n.tier && <span className="text-[11px]" title="Source tier: how far this can be trusted on its own">{TIER_LABEL[n.tier]}</span>}
            {n.cluster && (
              <span className="text-[11px]" title={n.cluster.names.join(', ')}>
                {n.cluster.reports} reports, {n.cluster.sources} independent {n.cluster.sources === 1 ? 'source' : 'sources'}
              </span>
            )}
            {n.score !== undefined && <span>▲{n.score}</span>}
            <span className="ml-auto shrink-0">{ago(n.publishedAt, now)}</span>
          </div>
        </li>
      ))}
    </ul>
  );
}
