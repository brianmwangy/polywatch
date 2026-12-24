'use client';

import { useEffect, useMemo, useState } from 'react';
import { useFeed } from '@/lib/hooks';
import { ago, cents, closesIn, polymarketUrl, usd } from '@/lib/format';
import { CATEGORIES, moveRead, type BreakingCategory, type BreakingItem, type Momentum, type MoveRead } from '@/lib/breaking';
import { eventQuery } from '@/lib/query';
import { matchNews, type MatchedNews } from '@/lib/signals';
import { DirChip } from '@/components/MarketNews';
import { Flags } from '@/components/NewsList';
import type { HistoryResponse, NewsResponse, PwEvent } from '@/lib/types';
import type { BreakingResponse } from '@/app/api/breaking/route';

const pts = (d: number) => `${d >= 0 ? '+' : '−'}${Math.abs(Math.round(d * 1000) / 10)}`;
const toneOf = (d: number | null) => (!d ? 'var(--text-secondary)' : d > 0 ? 'var(--green)' : 'var(--red)');

const MOMENTUM: Record<Momentum, { label: string; title: string }> = {
  settling: { label: 'SETTLING', title: 'At 97¢+ or 3¢- after a big move: the answer is (nearly) known' },
  reversing: { label: 'REVERSING', title: 'The last hour went against the day’s move' },
  accelerating: { label: 'ACCELERATING', title: 'The last hour carried on with a third or more of the day’s move' },
  'new move': { label: 'NEW MOVE', title: 'Most of the week’s change happened today' },
  trend: { label: 'TREND', title: 'Today continues a move already under way this week' },
};

const READ: Record<MoveRead | 'pending', { label: string; color: string; title: string }> = {
  news: { label: 'NEWS-DRIVEN', color: 'var(--green)', title: 'A matching headline from the last 36 hours' },
  leak: { label: 'HARD LEAK', color: 'var(--red)', title: 'A hard leak, scoop or filing in the last 36 hours' },
  'no news': { label: 'NO NEWS FOUND', color: 'var(--amber)', title: 'No matching public headline in 36 hours: a leak, informed money, or a thin book. Read with care.' },
  pending: { label: 'CHECKING NEWS…', color: 'var(--text-secondary)', title: 'Searching Google News and Hacker News' },
};

function Sparkline({ token, before }: { token?: string; before: number }) {
  const { data } = useFeed<HistoryResponse>(token ? `/api/history?token=${token}&interval=1w` : null, 600_000);
  const pts = data?.points ?? [];
  if (pts.length < 2) return <div className="w-[140px] h-[40px]" aria-hidden />;
  const W = 140;
  const H = 40;
  const t0 = pts[0].t;
  const t1 = pts.at(-1)!.t;
  const lo = Math.min(...pts.map(p => p.p), before);
  const hi = Math.max(...pts.map(p => p.p), before);
  const pad = Math.max(0.01, (hi - lo) * 0.1);
  const x = (t: number) => ((t - t0) / Math.max(1, t1 - t0)) * W;
  const y = (p: number) => H - ((p - lo + pad) / (hi - lo + 2 * pad)) * H;
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)},${y(p.p).toFixed(1)}`).join(' ');
  const dayAgo = t1 - 86_400_000;
  const up = pts.at(-1)!.p >= before;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-[140px] h-[40px] shrink-0" role="img" aria-label="Price over the last week">
      {dayAgo > t0 && <rect x={x(dayAgo)} y={0} width={W - x(dayAgo)} height={H} fill="var(--border-color)" opacity={0.35} />}
      <path d={d} fill="none" stroke={up ? 'var(--green)' : 'var(--red)'} strokeWidth={1.5} />
    </svg>
  );
}

function useMoveNews(item: BreakingItem, delayMs: number) {
  const [url, setUrl] = useState<string | null>(null);
  const q = eventQuery(item.eventTitle, item.market.label !== item.market.question ? item.market.label : undefined);
  useEffect(() => {
    const t = setTimeout(() => setUrl(q ? `/api/news?q=${encodeURIComponent(q)}` : null), delayMs);
    return () => clearTimeout(t);
  }, [q, delayMs]);
  const { data, error } = useFeed<NewsResponse>(url, 900_000);
  const matches = useMemo<MatchedNews[]>(() => {
    if (!data) return [];
    const ev = { title: item.eventTitle } as PwEvent;
    return matchNews(data.items, ev, item.market, Date.parse(data.updated), 4);
  }, [data, item]);
  const read: MoveRead | 'pending' = !q ? 'no news' : !data && !error ? 'pending' : moveRead(matches.map(m => m.item), data ? Date.parse(data.updated) : 0);
  return { matches, read, error: error ?? (data?.sourceOk === false ? data.error ?? 'news search incomplete' : null), q };
}

function Card({ item, estimate, delayMs, onRead }: { item: BreakingItem; estimate?: BreakingResponse['estimates'][string]; delayMs: number; onRead: (id: string, r: MoveRead | 'pending') => void }) {
  const m = item.market;
  const { matches, read, error } = useMoveNews(item, delayMs);
  useEffect(() => onRead(m.id, read), [m.id, read, onRead]);
  const yesToken = m.outcomes.find(o => o.label.toLowerCase() === 'yes')?.token ?? m.outcomes[0]?.token;
  const outcome = m.outcomes.find(o => o.label.toLowerCase() === 'yes') ? 'Yes' : m.outcomes[0]?.label;
  const r = READ[read];
  const mo = MOMENTUM[item.momentum];
  const edge = estimate ? estimate.probability - m.yes : null;
  return (
    <li className="panel px-3 py-2 flex flex-col gap-1.5">
      <div className="flex items-start gap-3">
        <div className="text-[18px] font-bold w-7 shrink-0 text-(--text-secondary)">{item.rank}</div>
        {item.image && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={item.image} alt="" className="w-9 h-9 rounded shrink-0 object-cover" />
        )}
        <div className="flex-1 min-w-0">
          <a href={polymarketUrl(item.eventSlug)} target="_blank" rel="noreferrer" className="font-bold hover:underline">
            {item.eventTitle}
          </a>
          {m.label !== item.eventTitle && m.label !== m.question ? <div className="text-[13px]">{m.label}</div> : null}
          <div className="text-[12px] text-(--text-secondary) flex flex-wrap gap-x-2">
            <span>{CATEGORIES.find(c => c.id === item.category)?.label ?? 'OTHER'}</span>
            <span>vol 24h {usd(m.volume24hr)}</span>
            <span>liq {usd(m.liquidity)}</span>
            <span>closes {closesIn(m.endDate)}</span>
            {item.movedInEvent > 1 && <span title="Several outcomes of this event moved today: a real shift, not one order">{item.movedInEvent} outcomes moved</span>}
          </div>
        </div>
        <Sparkline token={yesToken} before={item.priceBefore} />
        <div className="text-right shrink-0 w-[160px]">
          <div className="text-[22px] font-bold" style={{ color: toneOf(item.change24h) }}>
            {pts(item.change24h)}
          </div>
          <div className="text-[12px] text-(--text-secondary)">
            {outcome} {cents(item.priceBefore)} → <b className="text-(--text-primary)">{cents(m.yes)}</b>
          </div>
          <div className="text-[12px]">
            <span style={{ color: toneOf(item.change1h) }}>1h {item.change1h === null ? '—' : pts(item.change1h)}</span> · <span style={{ color: toneOf(item.change7d) }}>7d {item.change7d === null ? '—' : pts(item.change7d)}</span>
          </div>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-[12px] pl-10">
        <span className="px-1 rounded border font-bold" style={{ color: r.color, borderColor: r.color }} title={r.title}>
          {r.label}
        </span>
        <span className="px-1 rounded border border-(--border-color) text-(--text-secondary)" title={mo.title}>
          {mo.label}
        </span>
        {item.watchlist && <span className="px-1 rounded border border-(--border-color)">POLYWATCH WATCHLIST</span>}
        {estimate && edge !== null && (
          <span title={estimate.rationale}>
            PolyWatch {Math.round(estimate.probability * 100)}% ({estimate.confidence}
            {estimate.unstable ? ', unstable' : ''}) ·{' '}
            <b style={{ color: Math.abs(edge) < 0.05 ? undefined : edge > 0 ? 'var(--green)' : 'var(--red)' }}>edge {pts(edge)}</b>
          </span>
        )}
        {error && <span style={{ color: 'var(--red)' }}>FEED PROBLEM: {error}, so the news check may be incomplete</span>}
      </div>
      {matches.length > 0 && (
        <ul className="pl-10 flex flex-col gap-0.5 text-[13px]">
          {matches.map(mn => (
            <li key={mn.item.id} className="flex items-start gap-2">
              <DirChip dir={mn.hint.direction} strong={mn.hint.strong} />
              <a href={mn.item.url} target="_blank" rel="noreferrer" className="hover:underline flex-1 min-w-0" title={mn.hint.reason}>
                {mn.item.title}
              </a>
              <Flags flags={mn.item.flags} />
              <span className="text-[12px] text-(--text-secondary) shrink-0">
                {mn.item.publisher ?? mn.item.source} · {ago(mn.item.publishedAt)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

export default function BreakingPage() {
  const [category, setCategory] = useState<BreakingCategory | 'all'>('all');
  const [days, setDays] = useState(30);
  const { data, error, loading, lastUpdated } = useFeed<BreakingResponse>(`/api/breaking?days=${days}&category=${category}`, 180_000);
  const [reads, setReads] = useState<Record<string, MoveRead | 'pending'>>({});
  const onRead = useMemo(() => (id: string, r: MoveRead | 'pending') => setReads(prev => (prev[id] === r ? prev : { ...prev, [id]: r })), []);
  const items = useMemo(() => data?.items ?? [], [data]);
  const shown = items.map(i => reads[i.market.id] ?? 'pending');
  const count = (r: MoveRead | 'pending') => shown.filter(x => x === r).length;
  const momentumCount = (k: Momentum) => items.filter(i => i.momentum === k).length;

  return (
    <main className="p-3 flex flex-col gap-3 max-w-[1400px] mx-auto">
      <section className="panel px-3 py-2 text-[13px] text-(--text-secondary)">
        <b className="text-(--text-primary)">BREAKING</b>: the markets that moved most in the last 24 hours, across every Polymarket topic, closing within {days} days. Up/down, temperature and single-game
        markets are left out (they swing by design), as are moves on under {usd(5000)} of volume. Each move is checked against the news: <b>NEWS-DRIVEN</b> has a matching headline from the last 36 hours,{' '}
        <b>NO NEWS FOUND</b> is a move nobody has reported yet (a leak, informed money, or a thin book). Headline arrows are a keyword read, not a forecast.
      </section>

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-1" role="tablist" aria-label="Category">
          {CATEGORIES.map(c => (
            <button
              key={c.id}
              role="tab"
              aria-selected={category === c.id}
              onClick={() => setCategory(c.id)}
              className={`px-2 py-1 rounded text-[12px] tracking-[1px] border ${category === c.id ? 'bg-(--accent) text-white border-(--accent)' : 'border-(--border-color) text-(--text-secondary)'}`}
            >
              {c.label}
              {data ? ` ${data.counts[c.id] ?? 0}` : ''}
            </button>
          ))}
        </div>
        <select value={days} onChange={e => setDays(Number(e.target.value))} className="ml-auto panel px-2 py-1 text-[13px]" aria-label="Closing within">
          {[7, 14, 30].map(d => (
            <option key={d} value={d}>
              closing within {d} days
            </option>
          ))}
        </select>
      </div>

      {(error || data?.sourceOk === false) && (
        <div className="panel px-3 py-2 text-[13px]" style={{ color: 'var(--red)' }}>
          FEED PROBLEM: {error ?? data?.error}. Some moves may be missing.
        </div>
      )}
      {loading && !data && <div className="text-[13px] text-(--text-secondary)">Scanning Polymarket…</div>}

      {data && items.length > 0 && (
        <section className="grid grid-cols-2 md:grid-cols-6 gap-2 text-[13px]" aria-label="What the moves say">
          <div className="panel px-3 py-2">
            <div className="text-[11px] tracking-[1.5px] text-(--text-secondary)">NEWS-DRIVEN</div>
            <div className="text-[20px] font-bold">{count('news')}</div>
          </div>
          <div className="panel px-3 py-2">
            <div className="text-[11px] tracking-[1.5px] text-(--text-secondary)">HARD LEAK</div>
            <div className="text-[20px] font-bold" style={{ color: count('leak') ? 'var(--red)' : undefined }}>
              {count('leak')}
            </div>
          </div>
          <div className="panel px-3 py-2" title="Moves with no public explanation yet: the ones to look into">
            <div className="text-[11px] tracking-[1.5px] text-(--text-secondary)">NO NEWS FOUND</div>
            <div className="text-[20px] font-bold">{count('no news')}</div>
          </div>
          <div className="panel px-3 py-2">
            <div className="text-[11px] tracking-[1.5px] text-(--text-secondary)">ACCELERATING / REVERSING</div>
            <div className="text-[20px] font-bold">
              {momentumCount('accelerating')} / {momentumCount('reversing')}
            </div>
          </div>
          <div className="panel px-3 py-2">
            <div className="text-[11px] tracking-[1.5px] text-(--text-secondary)">SETTLING</div>
            <div className="text-[20px] font-bold">{momentumCount('settling')}</div>
          </div>
          <div className="panel px-3 py-2">
            <div className="text-[11px] tracking-[1.5px] text-(--text-secondary)">SCANNED</div>
            <div className="text-[20px] font-bold">{data.scanned}</div>
            <div className="text-[12px] text-(--text-secondary)">events · {lastUpdated ? ago(new Date(lastUpdated).toISOString()) : ''}</div>
          </div>
        </section>
      )}

      {data && items.length === 0 && !error && <div className="panel px-3 py-4 text-[14px]">No market in this category moved 3+ points today on real volume.</div>}

      <ol className="flex flex-col gap-2">
        {items.map((it, i) => (
          <Card key={it.market.id} item={it} estimate={data?.estimates[it.market.id]} delayMs={i * 350} onRead={onRead} />
        ))}
      </ol>
    </main>
  );
}
