'use client';

import type { NewsItem } from '@/lib/types';
import { ago } from '@/lib/format';

const FLAG_STYLE: Record<string, { label: string; color: string }> = {
  official: { label: 'OFFICIAL', color: 'var(--accent)' },
  release: { label: 'RELEASE', color: 'var(--green)' },
  leak: { label: 'LEAK?', color: 'var(--amber)' },
  'leak-strong': { label: 'HARD LEAK', color: 'var(--red)' },
};

export function Flags({ flags }: { flags: string[] }) {
  return (
    <>
      {(flags.includes('leak-strong') ? flags.filter(f => f !== 'leak') : flags).map(f => (
        <span
          key={f}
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
            {n.score !== undefined && <span>▲{n.score}</span>}
            <span className="ml-auto shrink-0">{ago(n.publishedAt, now)}</span>
          </div>
        </li>
      ))}
    </ul>
  );
}
