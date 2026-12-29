'use client';

import { useMemo, useState } from 'react';
import { useFeed } from '@/lib/hooks';
import { cents, pct, polymarketUrl } from '@/lib/format';
import { watchlist, type WatchlistId } from '@/lib/watchlists';
import type { TrackResponse, TrackRow, TrackSummary } from '@/lib/track';
import type { ScoreStat } from '@/lib/scorecard';

type Filter = 'all' | 'resolved' | 'open' | 'leans';

const num = (v: number | null, d = 3) => (v === null ? '—' : v.toFixed(d));
const signedPct = (v: number | null) => (v === null ? '—' : `${v >= 0 ? '+' : ''}${(v * 100).toFixed(1)}%`);
const tone = (v: number | null) => (v === null ? undefined : v > 0 ? 'var(--green)' : v < 0 ? 'var(--red)' : undefined);

function Metric({ label, value, sub, color }: { label: string; value: string; sub?: string; color?: string }) {
  return (
    <div className="panel px-3 py-2 min-w-[150px] flex-1">
      <div className="text-[12px] text-(--text-secondary) tracking-[1px]">{label}</div>
      <div className="text-xl font-bold" style={color ? { color } : undefined}>
        {value}
      </div>
      {sub && <div className="text-[12px] text-(--text-secondary)">{sub}</div>}
    </div>
  );
}

function SummaryTable({ title, rows, nameOf }: { title: string; rows: [string, TrackSummary][]; nameOf: (k: string) => string }) {
  return (
    <section className="panel overflow-x-auto">
      <div className="px-3 py-2 text-[13px] font-bold tracking-[1px] border-b border-(--border-color)">{title}</div>
      <table className="w-full text-[14px]">
        <thead className="text-[12px] text-(--text-secondary) text-left">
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
  const how = r.settlement === 'official' ? '' : r.settlement === 'automatic' ? ' (auto)' : '';
  if (r.outcome === 1) return `YES${how}`;
  if (r.outcome === 0) return `NO${how}`;
  return r.settlement === 'proposed' ? 'proposed' : r.settlement === 'disputed' ? 'DISPUTED' : r.settlement === 'closed, not settled' ? 'closed, unsettled' : 'open';
}

const TIER_NAME: Record<string, string> = { official: 'Official', data: 'Code / data', reporting: 'Credible reporting', tracker: 'Leak tracker', general: 'General', none: 'No evidence cited' };
const CHECKS_NAME: Record<string, string> = { passed: 'Passed checks', failed: 'Failed checks', unchecked: 'Before the checks' };
const adv = (v: number | null) => (v === null ? '—' : `${v >= 0 ? '+' : ''}${v.toFixed(3)}`);

function StatRow({ name, s }: { name: string; s: ScoreStat }) {
  return (
    <tr className="data-row">
      <td className="px-3 py-1.5 font-bold">{name}</td>
      <td className="px-3 py-1.5 text-right">
        {s.n}
        {s.small && s.n > 0 && <span className="text-(--amber)"> small</span>}
      </td>
      <td className="px-3 py-1.5 text-right">{num(s.brier)}</td>
      <td className="px-3 py-1.5 text-right text-(--text-secondary)">{num(s.marketBrier)}</td>
      <td className="px-3 py-1.5 text-right font-bold" style={{ color: s.range && s.range[0] > 0 ? 'var(--green)' : s.range && s.range[1] < 0 ? 'var(--red)' : undefined }}>
        {adv(s.advantage)}
      </td>
      <td className="px-3 py-1.5 text-right text-(--text-secondary)">{s.range ? `${adv(s.range[0])} to ${adv(s.range[1])}` : '—'}</td>
    </tr>
  );
}

/** The report card: shown forecasts vs the market at the same moment, by horizon (scorecard.ts). */
function ReportCard({ data }: { data: TrackResponse }) {
  const c = data.scorecard;
  const [h, setH] = useState<string>('24h');
  const [by, setBy] = useState<'byWatchlist' | 'byTier' | 'byConfidence' | 'byChecks'>('byTier');
  const hz = c.horizons.find(x => x.id === h) ?? c.horizons[0];
  const nameOf = (k: string) => (by === 'byWatchlist' ? (watchlist(k as WatchlistId)?.label ?? k) : by === 'byTier' ? (TIER_NAME[k] ?? k) : by === 'byChecks' ? (CHECKS_NAME[k] ?? k) : k);
  return (
    <section className="panel overflow-x-auto">
      <div className="px-3 py-2 border-b border-(--border-color) flex flex-wrap items-center gap-2">
        <span className="text-[13px] font-bold tracking-[1px]">REPORT CARD · DOES POLYWATCH BEAT THE MARKET?</span>
        <span className="text-[12px] text-(--text-secondary)">
          {c.entries} forecasts shown on {c.markets} markets{c.first ? ` since ${new Date(c.first).toLocaleDateString()}` : ''} · {c.resolved} resolved
          {data.forecastLog.ok ? ' · log intact' : ''}
        </span>
      </div>
      <p className="px-3 py-2 text-[13px] text-(--text-secondary)">
        Scored only from the shown-forecast log: the estimate the site showed, saved once with the market price at that same moment and never edited, against Polymarket&apos;s official result.
        ADVANTAGE is the market&apos;s Brier minus PolyWatch&apos;s (above 0 = PolyWatch was closer); it counts only when the whole 95% range is above 0.
        Under 30 markets the sample is small.
      </p>
      {!data.forecastLog.ok && (
        <div role="alert" className="px-3 pb-2 text-[13px]" style={{ color: 'var(--red)' }}>
          LOG PROBLEM: {data.forecastLog.error}. Nothing from the log is scored until it is fixed.
        </div>
      )}
      {c.entries === 0 ? (
        <div className="px-3 pb-3 text-[14px] text-(--text-secondary)">The log starts with the next analyst run. Markets are scored here as they resolve.</div>
      ) : (
        <>
          <div className="px-3 pb-2 flex flex-wrap gap-1 text-[12px] font-bold">
            {c.horizons.map(x => (
              <button key={x.id} type="button" onClick={() => setH(x.id)} className="px-2 py-1 rounded border" style={{ borderColor: h === x.id ? 'var(--accent)' : 'var(--border-color)', color: h === x.id ? 'var(--accent)' : 'var(--text-secondary)' }}>
                {x.label.toUpperCase()} ({x.overall.n})
              </button>
            ))}
            <span className="mx-2" />
            {(
              [
                ['byTier', 'EVIDENCE TIER'],
                ['byConfidence', 'CONFIDENCE'],
                ['byWatchlist', 'WATCHLIST'],
                ['byChecks', 'CHECKS'],
              ] as const
            ).map(([k, label]) => (
              <button key={k} type="button" onClick={() => setBy(k)} className="px-2 py-1 rounded border" style={{ borderColor: by === k ? 'var(--accent)' : 'var(--border-color)', color: by === k ? 'var(--accent)' : 'var(--text-secondary)' }}>
                {label}
              </button>
            ))}
          </div>
          <table className="w-full text-[14px]">
            <thead className="text-[12px] text-(--text-secondary) text-left">
              <tr className="border-b border-(--border-color)">
                <th className="px-3 py-1.5 font-normal" />
                <th className="px-3 py-1.5 font-normal text-right">MARKETS</th>
                <th className="px-3 py-1.5 font-normal text-right">BRIER</th>
                <th className="px-3 py-1.5 font-normal text-right">MARKET</th>
                <th className="px-3 py-1.5 font-normal text-right">ADVANTAGE</th>
                <th className="px-3 py-1.5 font-normal text-right">95% RANGE</th>
              </tr>
            </thead>
            <tbody>
              <StatRow name={`All · ${hz.label.toLowerCase()}`} s={hz.overall} />
              {Object.entries(hz[by]).map(([k, s]) => (
                <StatRow key={k} name={nameOf(k)} s={s} />
              ))}
            </tbody>
          </table>
        </>
      )}
    </section>
  );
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
      <div className="flex flex-wrap items-center gap-2 text-[13px] text-(--text-secondary)">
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

      <p className="text-[13px] text-(--text-secondary)">
        Each market is scored once, on PolyWatch&apos;s last call before it resolved, against Polymarket&apos;s own price at that same run.
        Brier is the squared error (0 is perfect, 0.25 is a coin flip); SKILL above 0 means PolyWatch beat the market price. Paper leans are $1 on
        the first LEAN signal per market at that run&apos;s price. Small samples say little: wait for dozens of resolved markets before trusting
        any number here.
      </p>

      {error && (
        <div role="alert" className="panel px-3 py-2 text-[13px]" style={{ color: 'var(--red)' }}>
          FEED PROBLEM: {error}. {data ? 'Scores may be incomplete.' : 'No track record data.'}
        </div>
      )}

      {data?.scorecard && <ReportCard data={data} />}

      {data && data.runs === 0 && (
        <div className="panel px-3 py-3 text-[14px] text-(--text-secondary)">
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
              <div className="px-3 py-2 text-[13px] font-bold tracking-[1px] border-b border-(--border-color)">
                CALIBRATION <span className="font-normal text-(--text-secondary)">· when PolyWatch says X%, how often is it Yes?</span>
              </div>
              <table className="w-full text-[14px]">
                <thead className="text-[12px] text-(--text-secondary) text-left">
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
              <div className="px-3 py-1.5 text-[12px] text-(--text-secondary)">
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
              <span className="text-[13px] font-bold tracking-[1px]">CALLS</span>
              <div className="flex rounded-md border border-(--border-color) overflow-hidden text-[13px] font-bold ml-auto" role="group" aria-label="Show">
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
            <table className="w-full text-[14px]">
              <thead className="text-[12px] text-(--text-secondary) text-left">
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
                        <div className="text-[12px] text-(--text-secondary)">
                          {watchlist(r.watchlist)?.label ?? r.watchlist} · last call {new Date(r.madeAt).toLocaleString()}
                        </div>
                      </td>
                      <td className="px-3 py-1.5 text-[13px] text-(--text-secondary)">{r.model}</td>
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
