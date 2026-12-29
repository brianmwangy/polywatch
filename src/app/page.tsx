'use client';

import { useCallback, useMemo, useState } from 'react';
import EventCard from '@/components/EventCard';
import EventDrawer from '@/components/EventDrawer';
import NewsList from '@/components/NewsList';
import TopPicks from '@/components/TopPicks';
import FocusPanel from '@/components/FocusPanel';
import DeskStatus from '@/components/DeskStatus';
import { STALE_AFTER_MS } from '@/lib/insights';
import Link from 'next/link';
import { useFeed, useFocus, useNow, usePortfolio } from '@/lib/hooks';
import { countByWatchlist, sortEvents, type SortKey } from '@/lib/polymarket';
import { WATCHLISTS, type WatchlistId } from '@/lib/watchlists';
import { eventPriority } from '@/lib/rank';
import type { InsightsResponse, MarketsResponse, NewsResponse, PwEvent } from '@/lib/types';
import { closesIn, pct, pts } from '@/lib/format';

const WINDOWS = [7, 14, 30];
type GridSort = SortKey | 'priority';
const SORTS: { id: GridSort; label: string }[] = [
  { id: 'priority', label: 'Priority' },
  { id: 'volume', label: '24h volume' },
  { id: 'closing', label: 'Closing soonest' },
  { id: 'mover', label: 'Biggest 24h move' },
];

export default function MarketsPage() {
  const now = useNow(30_000);
  const [days, setDays] = useState(30);
  const [tab, setTab] = useState<WatchlistId | 'all'>('all');
  const [sort, setSort] = useState<GridSort>('priority');
  const [query, setQuery] = useState('');
  const [reversed, setReversed] = useState(false);
  // ?open=<event id> (from an alert) opens that market's drawer once markets load.
  const [openId, setOpenId] = useState<string | null>(() => (typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('open')));
  const { data, loading, error, lastUpdated } = useFeed<MarketsResponse>(`/api/markets?days=${days}`, 120_000);
  const { positions } = usePortfolio();
  const focus = useFocus();
  const newsUrl = tab === 'all' || tab === 'other' ? '/api/news' : `/api/news?watchlist=${tab}`;
  const news = useFeed<NewsResponse>(newsUrl, 120_000);

  const events = useMemo(() => data?.events ?? [], [data]);
  const insights = useFeed<InsightsResponse>('/api/insights', 300_000);
  const estimates = useMemo(() => new Map((insights.data?.blended ?? insights.data?.run?.estimates ?? []).map(e => [e.marketId, e])), [insights.data]);
  const counts = useMemo(() => countByWatchlist(events), [events]);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = events.filter(
      e => (tab === 'all' || e.watchlist === tab) && (!q || e.title.toLowerCase().includes(q) || e.markets.some(m => m.label.toLowerCase().includes(q))),
    );
    let out: PwEvent[];
    if (sort !== 'priority') out = sortEvents(list, sort);
    else {
      const score = new Map(list.map(e => [e.id, eventPriority(e, now, days)]));
      out = [...list].sort((a, b) => (score.get(b.id) ?? 0) - (score.get(a.id) ?? 0));
    }
    return reversed ? out.reverse() : out;
  }, [events, tab, sort, query, now, days, reversed]);

  const closingWeek = events.filter(e => Date.parse(e.closesAt) - now <= 7 * 86_400_000);
  const volume24 = events.reduce((s, e) => s + e.volume24hr, 0);
  const movers = useMemo(
    () =>
      events
        .flatMap(e => e.markets.map(m => ({ e, m })))
        .filter(x => x.m.change24h !== null && Math.abs(x.m.change24h) >= 0.01)
        .sort((a, b) => Math.abs(b.m.change24h as number) - Math.abs(a.m.change24h as number))
        .slice(0, 8),
    [events],
  );
  const closeDrawer = useCallback(() => setOpenId(null), []);
  const open = openId ? events.find(e => e.id === openId) ?? null : null;
  const activeList = tab === 'all' ? null : WATCHLISTS.find(w => w.id === tab);

  return (
    <main className="p-3 flex flex-col gap-3 max-w-[1800px] mx-auto">
      {/* 1. Is PolyWatch's read fresh and are the feeds whole; the few numbers that matter today. */}
      <DeskStatus
        insights={insights.data ?? null}
        insightsError={insights.error ?? null}
        marketsOk={data ? data.sourceOk !== false : null}
        marketsError={
          error ? `${error}. ${data ? `Showing markets from ${lastUpdated?.toLocaleTimeString() ?? 'earlier'}; they may be stale or incomplete` : 'No market data'}` : null
        }
        now={now}
        positions={positions.length}
        focus={focus.items.length}
        closingWeek={closingWeek.length}
        volume24={volume24}
        loading={loading}
        onClosing={() => {
          setSort('closing');
          setReversed(false);
          setTab('all');
          document.getElementById('all-markets')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }}
      />

      {/* 2. What qualifies: zero is a valid answer. */}
      {!loading && events.length > 0 && (
        <TopPicks
          events={events}
          estimates={estimates}
          now={now}
          days={days}
          ready={Boolean(insights.data) && data?.sourceOk !== false}
          stale={Boolean(insights.data?.run && now - Date.parse(insights.data.run.finishedAt) > STALE_AFTER_MS)}
          onOpen={(ev: PwEvent) => setOpenId(ev.id)}
        />
      )}

      {/* 3. The markets you starred. */}
      {!loading && events.length > 0 && (
        <FocusPanel events={events} estimates={estimates} now={now} onOpen={(ev: PwEvent) => setOpenId(ev.id)} />
      )}

      {/* 4. Everything else, to browse. */}
      <div id="all-markets" className="flex items-baseline gap-2 pt-2 border-t border-(--border-color) scroll-mt-28">
        <h2 className="text-[14px] font-bold tracking-[2px]">ALL MARKETS</h2>
        <span className="text-[12px] text-(--text-secondary)">
          {loading ? '…' : `${events.length} events · ${events.reduce((n, e) => n + e.markets.length, 0)} markets closing within ${days} days`}
        </span>
      </div>

      {/* Watchlist tabs, Polymarket-style */}
      <nav className="flex gap-1 overflow-x-auto pb-1" aria-label="Watchlists">
        {[{ id: 'all' as const, label: 'All' }, ...WATCHLISTS].map(w => {
          const on = tab === w.id;
          const n = w.id === 'all' ? events.length : counts[w.id];
          return (
            <button
              key={w.id}
              type="button"
              onClick={() => setTab(w.id)}
              aria-pressed={on}
              className={`shrink-0 px-3 py-1.5 rounded-full text-[14px] font-bold border transition-colors ${
                on ? 'bg-(--accent) text-(--on-accent) border-(--accent)' : 'border-(--border-color) text-(--text-secondary) hover:text-(--accent)'
              }`}
            >
              {w.label} <span className="opacity-70">{loading ? '' : n}</span>
            </button>
          );
        })}
      </nav>

      <div className="flex flex-wrap items-center gap-2 text-[13px]">
        {activeList && <p className="text-(--text-secondary) mr-auto">{activeList.blurb}</p>}
        <div className={`flex items-center gap-2 ${activeList ? '' : 'ml-auto'}`}>
          <input
            type="search"
            placeholder="Search markets"
            value={query}
            onChange={e => setQuery(e.target.value)}
            className="bg-(--bg-panel) border border-(--border-color) rounded-md px-2 py-1.5 w-44"
            aria-label="Search markets"
          />
          <select
            value={sort}
            onChange={e => setSort(e.target.value as GridSort)}
            className="bg-(--bg-panel) border border-(--border-color) rounded-md px-2 py-1.5"
            aria-label="Sort"
          >
            {SORTS.map(s => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => setReversed(v => !v)}
            aria-pressed={reversed}
            className="px-2 py-1.5 rounded-md border border-(--border-color) font-bold text-(--text-secondary) hover:text-(--accent)"
            aria-label={reversed ? 'Reversed order. Click for normal order' : 'Normal order. Click to reverse'}
            title="Reverse the order"
          >
            {reversed ? '↑' : '↓'}
          </button>
          <div className="flex rounded-md border border-(--border-color) overflow-hidden" role="group" aria-label="Closes within">
            {WINDOWS.map(d => (
              <button
                key={d}
                type="button"
                onClick={() => setDays(d)}
                aria-pressed={days === d}
                className={`px-2 py-1.5 ${days === d ? 'bg-(--accent) text-(--on-accent) font-bold' : 'text-(--text-secondary)'}`}
              >
                ≤{d}d
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-[1fr_320px] gap-3 items-start">
        {/* Card grid */}
        <section aria-label="Markets" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 gap-3">
          {loading
            ? [...Array(8)].map((_, i) => <div key={i} className="loading-shimmer h-44 rounded-lg" />)
            : shown.length === 0
              ? (
                <div className="col-span-full panel p-6 text-center text-[14px] text-(--text-secondary)">
                  {error ? 'Markets could not be loaded.' : `No markets in this watchlist close within ${days} days.`}
                </div>
              )
              : shown.map(e => <EventCard key={e.id} event={e} now={now} estimates={estimates} onOpen={(ev: PwEvent) => setOpenId(ev.id)} />)}
        </section>

        {/* Side panels, IRONSIGHT-style */}
        <aside className="flex flex-col gap-3">
          <div className="panel">
            <div className="panel-header">
              <span className="status-dot" style={{ background: 'var(--amber)' }} />
              CLOSING THIS WEEK
            </div>
            {closingWeek.length === 0 ? (
              <div className="p-3 text-[13px] text-(--text-secondary)">{loading ? 'Loading…' : 'Nothing closes in the next 7 days.'}</div>
            ) : (
              sortEvents(closingWeek, 'closing').slice(0, 10).map(e => (
                <button key={e.id} type="button" onClick={() => setOpenId(e.id)} className="data-row w-full text-left flex gap-2">
                  <span className="flex-1 min-w-0 truncate">{e.title}</span>
                  <span className="shrink-0" style={{ color: 'var(--amber)' }}>
                    {closesIn(e.closesAt, now)}
                  </span>
                </button>
              ))
            )}
          </div>

          <div className="panel">
            <div className="panel-header">
              <span className="status-dot" />
              BIGGEST 24H MOVES
            </div>
            {movers.length === 0 ? (
              <div className="p-3 text-[13px] text-(--text-secondary)">{loading ? 'Loading…' : 'No market moved a point or more today.'}</div>
            ) : (
              movers.map(({ e, m }) => (
                <button key={m.id} type="button" onClick={() => setOpenId(e.id)} className="data-row w-full text-left">
                  <div className="truncate text-[13px] text-(--text-secondary)">{e.title}</div>
                  <div className="flex gap-2">
                    <span className="flex-1 min-w-0 truncate">{m.label}</span>
                    <span className="font-bold">{pct(m.yes)}</span>
                    <span className={(m.change24h as number) >= 0 ? 'value-up' : 'value-down'}>{pts(m.change24h as number)}</span>
                  </div>
                </button>
              ))
            )}
          </div>

          <div className="panel">
            <div className="panel-header justify-between">
              <span className="flex items-center gap-2">
                <span className="status-dot" style={{ background: 'var(--purple)' }} />
                LATEST NEWS{activeList ? ` · ${activeList.label}` : ''}
              </span>
              <Link href="/news" className="text-[12px] font-normal text-(--text-secondary) hover:text-(--accent)">
                ALL →
              </Link>
            </div>
            {(news.error || news.data?.sourceOk === false) && (
              <div className="px-3 py-1.5 text-[12px]" style={{ color: 'var(--red)' }}>
                {news.error ?? news.data?.error}: some news may be missing.
              </div>
            )}
            {news.loading ? (
              <div className="p-3 text-[13px] text-(--text-secondary)">Loading…</div>
            ) : (
              <NewsList items={(news.data?.items ?? []).slice(0, 10)} now={now} empty="No news in the last two days." />
            )}
          </div>

          <div className="text-[12px] text-(--text-secondary) px-1">
            {lastUpdated ? `Updated ${lastUpdated.toLocaleTimeString()}` : ''}
          </div>
        </aside>
      </div>

      {open && <EventDrawer event={open} onClose={closeDrawer} estimates={estimates} />}
    </main>
  );
}
