'use client';

import { useMemo, useState } from 'react';
import type { MarketsResponse, PwEvent, PwMarket } from '@/lib/types';
import { useFeed } from '@/lib/hooks';
import { pct } from '@/lib/format';
import LogForm from './LogForm';

/** Find a Polymarket tech / AI market (closing within 90 days) and log a position you placed on it. */
export default function AddPosition({ onDone }: { onDone: (label: string) => void }) {
  const { data, error, loading } = useFeed<MarketsResponse>('/api/markets?days=90', 600_000);
  const [q, setQ] = useState('');
  const [chosen, setChosen] = useState<{ event: PwEvent; market: PwMarket } | null>(null);

  const results = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    const out: { event: PwEvent; market: PwMarket; text: string }[] = [];
    for (const event of data?.events ?? [])
      for (const market of event.markets) {
        const text = `${event.title} ${market.label} ${market.question}`.toLowerCase();
        if (words.every(w => text.includes(w))) out.push({ event, market, text });
      }
    return out.sort((a, b) => b.market.volume24hr - a.market.volume24hr).slice(0, 8);
  }, [data, q]);

  if (chosen)
    return (
      <div className="p-3">
        <div className="flex items-start gap-2 text-[14px]">
          <div className="flex-1">
            <b>{chosen.event.title}</b>
            {chosen.event.markets.length > 1 && <span className="text-(--text-secondary)"> · {chosen.market.label}</span>}
          </div>
          <button type="button" onClick={() => setChosen(null)} className="text-[12px] text-(--text-secondary) hover:text-(--accent)">
            ← CHANGE MARKET
          </button>
        </div>
        <LogForm
          event={chosen.event}
          market={chosen.market}
          onDone={label => {
            setChosen(null);
            setQ('');
            onDone(label);
          }}
        />
      </div>
    );

  return (
    <div className="p-3 flex flex-col gap-2">
      <input
        autoFocus
        value={q}
        onChange={e => setQ(e.target.value)}
        placeholder="Search a market: e.g. starship reusable, gpt release, best ai model"
        className="w-full bg-(--bg-panel) border border-(--border-color) rounded-md px-3 py-2 text-[14px]"
        aria-label="Search markets"
      />
      {(error || data?.sourceOk === false) && (
        <div className="text-[12px]" style={{ color: 'var(--red)' }}>
          FEED PROBLEM: {error ?? data?.error}. Some markets may be missing.
        </div>
      )}
      {loading && !data && <div className="text-[13px] text-(--text-secondary)">Loading markets…</div>}
      {q && !loading && results.length === 0 && (
        <div className="text-[13px] text-(--text-secondary)">No open tech / AI market closing within 90 days matches “{q}”.</div>
      )}
      <ul className="flex flex-col">
        {results.map(r => (
          <li key={r.market.id}>
            <button
              type="button"
              onClick={() => setChosen({ event: r.event, market: r.market })}
              className="w-full text-left data-row flex items-center gap-3 hover:text-(--accent)"
            >
              <span className="flex-1 min-w-0">
                <span className="block truncate">{r.event.title}</span>
                {r.event.markets.length > 1 && <span className="block text-[12px] text-(--text-secondary) truncate">{r.market.label}</span>}
              </span>
              <span className="shrink-0 font-bold">{pct(r.market.yes)}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
