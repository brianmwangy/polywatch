'use client';

import { useMemo, useState } from 'react';
import NewsList from '@/components/NewsList';
import { useFeed, useNow } from '@/lib/hooks';
import { WATCHLISTS } from '@/lib/watchlists';
import type { NewsFlag, NewsResponse } from '@/lib/types';
import { ago } from '@/lib/format';

const FILTERS: { id: NewsFlag | 'all'; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'official', label: 'Official' },
  { id: 'release', label: 'Releases' },
  { id: 'leak', label: 'Leaks?' },
];

export default function NewsPage() {
  const now = useNow(30_000);
  const [flag, setFlag] = useState<NewsFlag | 'all'>('all');
  const [showSources, setShowSources] = useState(false);
  const { data, loading, error } = useFeed<NewsResponse>('/api/news', 120_000);

  const items = useMemo(() => (data?.items ?? []).filter(n => flag === 'all' || n.flags.includes(flag)), [data, flag]);
  const sources = data?.sources ?? [];
  const ok = sources.filter(s => s.state === 'ok').length;
  const bad = sources.filter(s => s.state === 'error');
  const off = sources.filter(s => s.state === 'off');

  return (
    <main className="p-3 flex flex-col gap-3 max-w-[1900px] mx-auto">
      <div className="flex flex-wrap items-center gap-2 text-[13px]">
        <div className="flex rounded-md border border-(--border-color) overflow-hidden font-bold" role="group" aria-label="Filter">
          {FILTERS.map(f => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFlag(f.id)}
              aria-pressed={flag === f.id}
              className={`px-3 py-1.5 ${flag === f.id ? 'bg-(--accent) text-(--on-accent)' : 'text-(--text-secondary) hover:text-(--accent)'}`}
            >
              {f.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => setShowSources(v => !v)}
          aria-expanded={showSources}
          className="px-2 py-1.5 rounded-md border border-(--border-color) text-(--text-secondary) hover:text-(--accent)"
        >
          SOURCES {loading ? '…' : `${ok} ok`}
          {bad.length > 0 && <span style={{ color: 'var(--red)' }}> · {bad.length} down</span>}
          {off.length > 0 && <span> · {off.length} off</span>}
        </button>
        <span className="text-(--text-secondary)">
          Headlines are leads, not facts: &quot;LEAK?&quot; marks rumour words in the title, check before acting.
        </span>
      </div>

      {(error || bad.length > 0) && (
        <div role="alert" className="panel px-3 py-2 text-[13px]" style={{ color: 'var(--red)' }}>
          FEED PROBLEM: {error ?? `${bad.length} source(s) down`}. News from those sources may be missing: {bad.map(s => s.name).join(', ')}
        </div>
      )}

      {showSources && (
        <div className="panel">
          <div className="panel-header">SOURCE HEALTH</div>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 text-[13px]">
            {sources.map(s => (
              <div key={s.id} className="data-row flex items-center gap-2">
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ background: s.state === 'ok' ? 'var(--green)' : s.state === 'error' ? 'var(--red)' : 'var(--text-secondary)' }}
                  aria-label={s.state}
                />
                <span className="flex-1 truncate">{s.name}</span>
                <span className="text-(--text-secondary) truncate max-w-[50%]">
                  {s.state === 'ok' ? `${s.count} items · ${s.note ?? ago(s.fetchedAt, now)}` : s.error}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6 gap-3 items-start">
        {WATCHLISTS.filter(w => w.id !== 'other').map(w => {
          const list = items.filter(n => n.watchlists.includes(w.id)).slice(0, 40);
          return (
            <section key={w.id} className="panel flex flex-col max-h-[calc(100vh-180px)]" aria-label={w.label}>
              <div className="panel-header justify-between">
                <span className="flex items-center gap-2">
                  <span className="status-dot" />
                  {w.label}
                </span>
                <span className="text-[12px] text-(--text-secondary) font-normal">{loading ? '' : list.length}</span>
              </div>
              <div className="overflow-y-auto">
                {loading ? (
                  <div className="space-y-2 p-3">
                    {[...Array(5)].map((_, i) => (
                      <div key={i} className="loading-shimmer h-10 rounded-sm" />
                    ))}
                  </div>
                ) : (
                  <NewsList items={list} now={now} empty="No news in the last two days." />
                )}
              </div>
            </section>
          );
        })}
      </div>
    </main>
  );
}
