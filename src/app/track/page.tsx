'use client';

import { useMemo, useState } from 'react';
import { useFeed } from '@/lib/hooks';
import { cents, pct, polymarketUrl } from '@/lib/format';
import { watchlist, type WatchlistId } from '@/lib/watchlists';
import type { TrackResponse, TrackRow, TrackSummary } from '@/lib/track';

type Filter = 'all' | 'resolved' | 'open' | 'leans';

const num = (v: number | null, d = 3) => (v === null ? '—' : v.toFixed(d));
const signedPct = (v: number | null) => (v === null ? '—' : `${v >= 0 ? '+' : ''}${(v * 100).toFixed(1)}%`);
const tone = (v: number | null) => (v === null ? undefined : v > 0 ? 'var(--green)' : v < 0 ? 'var(--red)' : undefined);

function Metric({ label, value, sub, color }: { label: string; value: string; sub?: string; color?: string }) {
  return (
    <div className="panel px-3 py-2 min-w-[150px] flex-1">
      <div className="text-[10px] text-(--text-secondary) tracking-[1px]">{label}</div>
      <div className="text-lg font-bold" style={color ? { color } : undefined}>
        {value}
      </div>
      {sub && <div className="text-[10px] text-(--text-secondary)">{sub}</div>}
    </div>
  );
}

function SummaryTable({ title, rows, nameOf }: { title: string; rows: [string, TrackSummary][]; nameOf: (k: string) => string }) {
  return (
    <section className="panel overflow-x-auto">
      <div className="px-3 py-2 text-[11px] font-bold tracking-[1px] border-b border-(--border-color)">{title}</div>
      <table className="w-full text-[12px]">
        <thead className="text-[10px] text-(--text-secondary) text-left">
          <tr className="border-b border-(--border-color)">
            <th className="px-3 py-1.5 font-normal" />
            <th className="px-3 py-1.5 font-normal text-right">RESOLVED</th>
            <th className="px-3 py-1.5 font-normal text-right">BRIER</th>
            <th className="px-3 py-1.5 font-normal text-right">MARKET</th>
            <th className="px-3 py-1.5 font-normal text-right">SKILL</th>
            <th className="px-3 py-1.5 font-normal text-right">LEANS W/L</th>
            <th className="px-3 py-1.5 font-normal text-right">LEAN ROI</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([k, s]) => (
            <tr key={k} className="data-row">
              <td className="px-3 py-1.5 font-bold">{nameOf(k)}</td>
              <td className="px-3 py-1.5 text-right">
                {s.resolved} / {s.markets}
              </td>
              <td className="px-3 py-1.5 text-right">{num(s.brier)}</td>
              <td className="px-3 py-1.5 text-right text-(--text-secondary)">{num(s.marketBrier)}</td>
              <td className="px-3 py-1.5 text-right" style={{ color: tone(s.skill) }}>
                {signedPct(s.skill)}
              </td>
              <td className="px-3 py-1.5 text-right">
                {s.leans.wins} / {s.leans.resolved - s.leans.wins}
              </td>
              <td className="px-3 py-1.5 text-right" style={{ color: tone(s.leans.roi) }}>
                {signedPct(s.leans.roi)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function outcomeText(r: TrackRow) {
  if (r.outcome === 1) return 'YES';
  if (r.outcome === 0) return 'NO';
  return 'open';
}

export default function TrackPage() {
  const { data, loading, error, lastUpdated } = useFeed<TrackResponse>('/api/track', 600_000);
  const [filter, setFilter] = useState<Filter>('all');
  const s = data?.overall;

  const rows = useMemo(() => {
    const all = [...(data?.rows ?? [])].sort((a, b) => b.madeAt.localeCompare(a.madeAt));
    if (filter === 'resolved') return all.filter(r => r.outcome !== null);
    if (filter === 'open') return all.filter(r => r.outcome === null);
    if (filter === 'leans') return all.filter(r => r.lean);
    return all;
  }, [data, filter]);

  return (
    <main className="p-3 flex flex-col gap-3 max-w-[1600px] mx-auto">
      <div className="flex flex-wrap items-center gap-2 text-[11px] text-(--text-secondary)">
        <span className="font-bold text-(--text-primary) tracking-[1px]">TRACK RECORD</span>
        <span>
          {loading
            ? 'Loading…'
            : data
              ? `${data.runs} saved run${data.runs === 1 ? '' : 's'}${data.firstRun ? ` since ${new Date(data.firstRun).toLocaleDateString()}` : ''}`
              : ''}
          {lastUpdated && ` · checked ${lastUpdated.toLocaleTimeString()}`}
        </span>
      </div>

      <p className="text-[11px] text-(--text-secondary)">
        Each market is scored once, on PolyWatch&apos;s last call before it resolved, against Polymarket&apos;s own price at that same run.
        Brier is the squared error (0 is perfect, 0.25 is a coin flip); SKILL above 0 means PolyWatch beat the market price. Paper leans are $1 on
        the first LEAN signal per market at that run&apos;s price. Small samples say little: wait for dozens of resolved markets before trusting
        any number here.
      </p>

      {error && (
        <div role="alert" className="panel px-3 py-2 text-[11px]" style={{ color: 'var(--red)' }}>
          FEED PROBLEM: {error}. {data ? 'Scores may be incomplete.' : 'No track record data.'}
        </div>
      )}

      {data && data.runs === 0 && (
        <div className="panel px-3 py-3 text-[12px] text-(--text-secondary)">
          No saved runs yet. Run the analysts on the Insights page; their calls are scored here as the markets resolve (all within 30 days).
        </div>
      )}

      {s && data.runs > 0 && (
        <>
          <div className="flex flex-wrap gap-2">
            <Metric label="RESOLVED" value={`${s.resolved}`} sub={`${s.pending} still open · ${s.markets} markets called`} />
            <Metric label="BRIER (POLYWATCH)" value={num(s.brier)} sub={`market at the same runs: ${num(s.marketBrier)}`} />
            <Metric label="SKILL VS MARKET" value={signedPct(s.skill)} color={tone(s.skill)} sub="1 - Brier / market Brier" />
            <Metric label="HIT RATE" value={s.hitRate === null ? '—' : pct(s.hitRate)} sub="right side of 50%" />
            <Metric
              label="PAPER LEANS"
              value={signedPct(s.leans.roi)}
              color={tone(s.leans.roi)}
              sub={`${s.leans.wins}W / ${s.leans.resolved - s.leans.wins}L · $${s.leans.returned.toFixed(2)} back on $${s.leans.resolved}`}
            />
            <Metric
              label="OPEN LEANS"
              value={`${s.leans.open}`}
              sub={
                s.leans.open
                  ? `marked $${s.leans.openValue.toFixed(2)} on $${s.leans.openPriced}${s.leans.open > s.leans.openPriced ? ` (${s.leans.open - s.leans.openPriced} unpriced)` : ''}`
                  : 'none'
              }
            />
          </div>

          <div className="grid gap-3 lg:grid-cols-2">
            <section className="panel overflow-x-auto">
              <div className="px-3 py-2 text-[11px] font-bold tracking-[1px] border-b border-(--border-color)">
                CALIBRATION <span className="font-normal text-(--text-secondary)">· when PolyWatch says X%, how often is it Yes?</span>
              </div>
              <table className="w-full text-[12px]">
                <thead className="text-[10px] text-(--text-secondary) text-left">
                  <tr className="border-b border-(--border-color)">
                    <th className="px-3 py-1.5 font-normal">SAID</th>
                    <th className="px-3 py-1.5 font-normal text-right">N</th>
                    <th className="px-3 py-1.5 font-normal text-right">AVG SAID</th>
                    <th className="px-3 py-1.5 font-normal text-right">RESOLVED YES</th>
                    <th className="px-3 py-1.5 font-normal text-right">GAP</th>
                  </tr>
                </thead>
                <tbody>
                  {s.buckets.map(b => {
                    const gap = b.avgP !== null && b.freq !== null ? b.freq - b.avgP : null;
                    return (
                      <tr key={b.lo} className="data-row">
                        <td className="px-3 py-1.5">
                          {Math.round(b.lo * 100)}–{Math.round(b.hi * 100)}%
                        </td>
                        <td className="px-3 py-1.5 text-right">{b.n}</td>
                        <td className="px-3 py-1.5 text-right">{b.avgP === null ? '—' : pct(b.avgP)}</td>
                        <td className="px-3 py-1.5 text-right">{b.freq === null ? '—' : pct(b.freq)}</td>
                        <td className="px-3 py-1.5 text-right" style={{ color: gap !== null && Math.abs(gap) >= 0.15 ? 'var(--amber)' : undefined }}>
                          {gap === null ? '—' : `${gap >= 0 ? '+' : ''}${Math.round(gap * 100)}pts`}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <div className="px-3 py-1.5 text-[10px] text-(--text-secondary)">
                GAP above 0: under-confident (it happened more often than said). Amber: off by 15 points or more.
              </div>
            </section>

            <div className="flex flex-col gap-3">
              <SummaryTable title="BY ENGINE" rows={Object.entries(data.byModel)} nameOf={k => k} />
              <SummaryTable
                title="BY WATCHLIST"
                rows={Object.entries(data.byWatchlist)}
                nameOf={k => watchlist(k as WatchlistId)?.label ?? k}
              />
            </div>
          </div>

          <section className="panel overflow-x-auto">
            <div className="flex flex-wrap items-center gap-2 px-3 py-2 border-b border-(--border-color)">
              <span className="text-[11px] font-bold tracking-[1px]">CALLS</span>
              <div className="flex rounded-md border border-(--border-color) overflow-hidden text-[11px] font-bold ml-auto" role="group" aria-label="Show">
                {(['all', 'resolved', 'open', 'leans'] as Filter[]).map(f => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setFilter(f)}
                    aria-pressed={filter === f}
                    className={`px-2.5 py-1 ${filter === f ? 'bg-(--accent) text-(--on-accent)' : 'text-(--text-secondary) hover:text-(--accent)'}`}
                  >
                    {f.toUpperCase()}
                  </button>
                ))}
              </div>
            </div>
            <table className="w-full text-[12px]">
              <thead className="text-[10px] text-(--text-secondary) text-left">
                <tr className="border-b border-(--border-color)">
                  <th className="px-3 py-1.5 font-normal">MARKET</th>
                  <th className="px-3 py-1.5 font-normal">ENGINE</th>
                  <th className="px-3 py-1.5 font-normal text-right">CALLS</th>
                  <th className="px-3 py-1.5 font-normal text-right">LAST SAID</th>
                  <th className="px-3 py-1.5 font-normal text-right">PRICE THEN</th>
                  <th className="px-3 py-1.5 font-normal text-right">NOW</th>
                  <th className="px-3 py-1.5 font-normal text-right">RESULT</th>
                  <th className="px-3 py-1.5 font-normal text-right">BRIER / MKT</th>
                  <th className="px-3 py-1.5 font-normal text-right">LEAN</th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 && (
                  <tr>
                    <td colSpan={9} className="px-3 py-3 text-(--text-secondary)">
                      Nothing here yet.
                    </td>
                  </tr>
                )}
                {rows.map(r => {
                  const beat = r.brier !== null && r.marketBrier !== null ? r.brier < r.marketBrier : null;
                  return (
                    <tr key={r.marketId} className="data-row">
                      <td className="px-3 py-1.5 max-w-[420px]">
                        <a href={polymarketUrl(r.eventSlug)} target="_blank" rel="noopener noreferrer" className="hover:text-(--accent)">
                          <span className="font-bold">{r.label}</span>
                          {r.label !== r.eventTitle && <span className="text-(--text-secondary)"> · {r.eventTitle}</span>}
                        </a>
                        <div className="text-[10px] text-(--text-secondary)">
                          {watchlist(r.watchlist)?.label ?? r.watchlist} · last call {new Date(r.madeAt).toLocaleString()}
                        </div>
                      </td>
                      <td className="px-3 py-1.5 text-[11px] text-(--text-secondary)">{r.model}</td>
                      <td className="px-3 py-1.5 text-right">{r.calls}</td>
                      <td className="px-3 py-1.5 text-right font-bold">{pct(r.probability)}</td>
                      <td className="px-3 py-1.5 text-right">{cents(r.priceAtRun)}</td>
                      <td className="px-3 py-1.5 text-right text-(--text-secondary)">{r.livePrice === null ? '—' : cents(r.livePrice)}</td>
                      <td className="px-3 py-1.5 text-right font-bold" style={{ color: r.outcome === null ? 'var(--text-secondary)' : undefined }}>
                        {outcomeText(r)}
                      </td>
                      <td className="px-3 py-1.5 text-right" style={{ color: beat === null ? undefined : beat ? 'var(--green)' : 'var(--red)' }}>
                        {r.brier === null ? '—' : `${r.brier.toFixed(3)} / ${(r.marketBrier as number).toFixed(3)}`}
                      </td>
                      <td className="px-3 py-1.5 text-right">
                        {r.lean ? (
                          <span
                            title={`First lean ${new Date(r.lean.madeAt).toLocaleString()} at ${cents(r.lean.entry)}`}
                            style={{ color: r.lean.result === 'win' ? 'var(--green)' : r.lean.result === 'loss' ? 'var(--red)' : undefined }}
                          >
                            {r.lean.side} @ {cents(r.lean.entry)} · {r.lean.result === 'open' ? (r.lean.value === null ? 'open, —' : `open $${r.lean.value.toFixed(2)}`) : `${r.lean.result} $${(r.lean.value as number).toFixed(2)}`}
                          </span>
                        ) : (
                          <span className="text-(--text-secondary)">pass</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>
        </>
      )}
    </main>
  );
}
