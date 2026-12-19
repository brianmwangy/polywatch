'use client';

import { useCallback, useMemo, useState } from 'react';
import EventDrawer from '@/components/EventDrawer';
import { useFeed, useNow } from '@/lib/hooks';
import { PRIORITY_WEIGHTS, RANK_KEYS, rankAll, type RankKey, type Ranked } from '@/lib/rank';
import { WATCHLISTS, watchlist, type WatchlistId } from '@/lib/watchlists';
import type { InsightsResponse, MarketsResponse } from '@/lib/types';
import { cents, closesIn, pct, pts, usd } from '@/lib/format';

const LIQUIDITY_FLOORS = [0, 1_000, 10_000, 100_000];
/** Favourite at 97% or more: the market is all but settled. */
const SETTLED_SURETY = 0.94;
const SHOW = 100;

function Bar({ v, color }: { v: number; color: string }) {
  return (
    <div className="h-1.5 w-full rounded-sm overflow-hidden" style={{ background: 'rgba(var(--tint-rgb),0.1)' }}>
      <div className="h-full rounded-sm" style={{ width: `${Math.max(2, v * 100)}%`, background: color }} />
    </div>
  );
}

function priorityTitle(r: Ranked) {
  return (Object.keys(PRIORITY_WEIGHTS) as (keyof typeof PRIORITY_WEIGHTS)[])
    .map(k => `${k}: ${(r.parts[k] * PRIORITY_WEIGHTS[k]).toFixed(1)} / ${PRIORITY_WEIGHTS[k]}`)
    .join('\n');
}

export default function RankingsPage() {
  const now = useNow(30_000);
  const [key, setKey] = useState<RankKey>('priority');
  const [tab, setTab] = useState<WatchlistId | 'all'>('all');
  const [minLiq, setMinLiq] = useState(1_000);
  const [hideSettled, setHideSettled] = useState(true);
  const [openId, setOpenId] = useState<string | null>(null);
  const { data, loading, error, lastUpdated } = useFeed<MarketsResponse>('/api/markets?days=30', 120_000);

  const events = useMemo(() => data?.events ?? [], [data]);
  const insights = useFeed<InsightsResponse>('/api/insights', 300_000);
  const estimates = useMemo(() => new Map((insights.data?.run?.estimates ?? []).map(e => [e.marketId, e])), [insights.data]);
  const rows = useMemo(
    () =>
      rankAll(
        events.filter(e => tab === 'all' || e.watchlist === tab),
        now,
        data?.days ?? 30,
        { key, minLiquidity: minLiq, maxSurety: hideSettled ? SETTLED_SURETY : 1 },
      ),
    [events, tab, now, data, key, minLiq, hideSettled],
  );
  const closeDrawer = useCallback(() => setOpenId(null), []);
  const open = openId ? events.find(e => e.id === openId) ?? null : null;
  const help = RANK_KEYS.find(k => k.id === key)?.help;

  return (
    <main className="p-3 flex flex-col gap-3 max-w-[1600px] mx-auto">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex rounded-md border border-(--border-color) overflow-hidden text-[12px] font-bold" role="group" aria-label="Rank by">
          {RANK_KEYS.map(k => (
            <button
              key={k.id}
              type="button"
              onClick={() => setKey(k.id)}
              aria-pressed={key === k.id}
              className={`px-3 py-1.5 ${key === k.id ? 'bg-(--accent) text-(--on-accent)' : 'text-(--text-secondary) hover:text-(--accent)'}`}
            >
              {k.label}
            </button>
          ))}
        </div>
        <select
          value={tab}
          onChange={e => setTab(e.target.value as WatchlistId | 'all')}
          className="bg-(--bg-panel) border border-(--border-color) rounded-md px-2 py-1.5 text-[11px]"
          aria-label="Watchlist"
        >
          <option value="all">All watchlists</option>
          {WATCHLISTS.map(w => (
            <option key={w.id} value={w.id}>
              {w.label}
            </option>
          ))}
        </select>
        <select
          value={minLiq}
          onChange={e => setMinLiq(Number(e.target.value))}
          className="bg-(--bg-panel) border border-(--border-color) rounded-md px-2 py-1.5 text-[11px]"
          aria-label="Minimum liquidity"
        >
          {LIQUIDITY_FLOORS.map(v => (
            <option key={v} value={v}>
              {v ? `Liquidity ≥ ${usd(v)}` : 'Any liquidity'}
            </option>
          ))}
        </select>
        <label className="flex items-center gap-1.5 text-[11px] text-(--text-secondary)">
          <input type="checkbox" checked={hideSettled} onChange={e => setHideSettled(e.target.checked)} />
          Hide settled (favourite ≥ 97%)
        </label>
        <span className="ml-auto text-[10px] text-(--text-secondary)">
          {loading ? 'Loading…' : `${rows.length} markets ranked${rows.length > SHOW ? `, top ${SHOW} shown` : ''}`}
          {lastUpdated && ` · ${lastUpdated.toLocaleTimeString()}`}
        </span>
      </div>

      <p className="text-[11px] text-(--text-secondary)">
        {help} Rankings use Polymarket&apos;s prices only; they are not a forecast. PolyWatch&apos;s own probability and edge come with the
        news and agent steps.
      </p>

      {error && (
        <div role="alert" className="panel px-3 py-2 text-[11px]" style={{ color: 'var(--red)' }}>
          FEED PROBLEM: {error}. {data ? 'Rankings use the last good data and may be stale or incomplete.' : 'No market data.'}
        </div>
      )}

      <div className="panel overflow-x-auto">
        <table className="w-full text-[12px]">
          <thead className="text-[10px] text-(--text-secondary) text-left">
            <tr className="border-b border-(--border-color)">
              <th className="px-3 py-2 font-normal w-10">#</th>
              <th className="px-3 py-2 font-normal">MARKET</th>
              <th className="px-3 py-2 font-normal">FAVOURITE</th>
              <th className="px-3 py-2 font-normal text-right">YES</th>
              <th className="px-3 py-2 font-normal w-28">SURETY</th>
              <th className="px-3 py-2 font-normal text-right">PAYOFF</th>
              <th className="px-3 py-2 font-normal w-32">PRIORITY</th>
              <th className="px-3 py-2 font-normal text-right">24H</th>
              <th className="px-3 py-2 font-normal text-right">LIQUIDITY</th>
              <th className="px-3 py-2 font-normal text-right">CLOSES</th>
            </tr>
          </thead>
          <tbody>
            {loading
              ? [...Array(10)].map((_, i) => (
                  <tr key={i}>
                    <td colSpan={10} className="px-3 py-1">
                      <div className="loading-shimmer h-8 rounded-sm" />
                    </td>
                  </tr>
                ))
              : rows.slice(0, SHOW).map((r, i) => (
                  <tr key={r.market.id} className="data-row cursor-pointer" onClick={() => setOpenId(r.event.id)}>
                    <td className="px-3 py-2 font-bold text-(--accent)">{i + 1}</td>
                    <td className="px-3 py-2 max-w-[420px]">
                      <button type="button" className="text-left hover:text-(--accent)" onClick={() => setOpenId(r.event.id)}>
                        {r.event.markets.length > 1 ? (
                          <>
                            <span className="font-bold">{r.market.label}</span>
                            <span className="text-(--text-secondary)"> · {r.event.title}</span>
                          </>
                        ) : (
                          r.market.question
                        )}
                      </button>
                      <div className="text-[10px] text-(--accent)">{watchlist(r.event.watchlist)?.label}</div>
                    </td>
                    <td className="px-3 py-2">
                      <span
                        className={`${r.favourite.label.toLowerCase() === 'no' ? 'chip-no' : 'chip-yes'} rounded px-1.5 py-0.5 text-[10px] font-bold whitespace-nowrap`}
                      >
                        {r.favourite.label} {cents(r.favourite.price)}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-right font-bold">{pct(r.market.yes)}</td>
                    <td className="px-3 py-2">
                      <Bar v={r.surety} color="var(--purple)" />
                      <div className="text-[10px] text-(--text-secondary) mt-0.5">{Math.round(r.surety * 100)}</div>
                    </td>
                    <td className="px-3 py-2 text-right">
                      {r.favourite.price >= 0.5 ? `+${(r.payoff * 100).toFixed(r.payoff < 0.1 ? 1 : 0)}%` : '—'}
                    </td>
                    <td className="px-3 py-2" title={priorityTitle(r)}>
                      <Bar v={r.priority / 100} color="var(--accent)" />
                      <div className="text-[10px] text-(--text-secondary) mt-0.5">{r.priority.toFixed(0)}</div>
                    </td>
                    <td className="px-3 py-2 text-right">
                      {r.market.change24h !== null && Math.abs(r.market.change24h) >= 0.005 ? (
                        <span className={r.market.change24h > 0 ? 'value-up' : 'value-down'}>{pts(r.market.change24h)}</span>
                      ) : (
                        <span className="text-(--text-secondary)">—</span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-right">{usd(r.market.liquidity)}</td>
                    <td className="px-3 py-2 text-right whitespace-nowrap" style={r.daysLeft < 3 ? { color: 'var(--amber)' } : undefined}>
                      {closesIn(r.market.endDate, now)}
                    </td>
                  </tr>
                ))}
            {!loading && rows.length === 0 && (
              <tr>
                <td colSpan={10} className="p-6 text-center text-(--text-secondary)">
                  {error ? 'Markets could not be loaded.' : 'No markets match these filters.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <p className="text-[10px] text-(--text-secondary) px-1">
        Priority = liquidity {PRIORITY_WEIGHTS.liquidity} + 24h volume {PRIORITY_WEIGHTS.volume} + time to close {PRIORITY_WEIGHTS.time} +
        settles on a public fact {PRIORITY_WEIGHTS.research} + 24h move {PRIORITY_WEIGHTS.momentum}. Hover a priority bar for its parts.
        Payoff is the return on the favourite if it wins at today&apos;s price, before fees.
      </p>

      {open && <EventDrawer event={open} onClose={closeDrawer} estimates={estimates} />}
    </main>
  );
}
