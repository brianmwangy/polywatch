'use client';

import { DirChip } from '@/components/MarketNews';
import { useMemo, useState } from 'react';
import { useFeed, useNow } from '@/lib/hooks';
import { derive, freshnessOf, STALE_AFTER_MS, type Derived } from '@/lib/insights';
import FreshnessNote, { FreshnessChip, nairobi } from '@/components/FreshnessNote';
import { WATCHLISTS, watchlist } from '@/lib/watchlists';
import type { Estimate, InsightsResponse, MarketsResponse } from '@/lib/types';
import { ago, cents, closesIn, pct, polymarketUrl } from '@/lib/format';

const SIGNAL_COLOR: Record<string, string> = { 'LEAN YES': 'var(--green)', 'LEAN NO': 'var(--red)', PASS: 'var(--text-secondary)' };

interface Row {
  e: Estimate;
  live: number | null;
  d: Derived;
  dRun: Derived;
}

function fmtEdge(v: number) {
  return `${v >= 0 ? '+' : ''}${(v * 100).toFixed(1)}`;
}

export default function InsightsPage() {
  const now = useNow(30_000);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);
  const [onlySignals, setOnlySignals] = useState(true);
  const [open, setOpen] = useState<string | null>(null);
  const ins = useFeed<InsightsResponse>('/api/insights', starting ? 10_000 : 60_000);
  const markets = useFeed<MarketsResponse>('/api/markets?days=30', 120_000);

  const run = ins.data?.run ?? null;
  const running = Boolean(ins.data?.running) || starting;
  const stale = run ? now - Date.parse(run.finishedAt) > STALE_AFTER_MS : false;

  // Edge is measured against the live price; the price at run time is kept for the record.
  const liveYes = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of markets.data?.events ?? []) for (const x of e.markets) m.set(x.id, x.yes);
    return m;
  }, [markets.data]);

  // Same blended numbers as Top picks and Rankings (several runs averaged), not just the newest run.
  const blended = useMemo(() => ins.data?.blended ?? run?.estimates ?? [], [ins.data, run]);
  const rows: Row[] = useMemo(
    () =>
      blended
        .map(e => {
          const live = liveYes.get(e.marketId) ?? null;
          return { e, live, d: derive(e.probability, live ?? e.priceAtRun, e.confidence), dRun: derive(e.probability, e.priceAtRun, e.confidence) };
        })
        .filter(r => !onlySignals || r.d.signal !== 'PASS')
        .sort((a, b) => b.d.score - a.d.score),
    [blended, liveYes, onlySignals],
  );
  const byId = new Map(blended.map(e => [e.marketId, e]));
  const forecast = run?.analysts.find(a => a.forecast)?.forecast;

  const start = async () => {
    setStartError(null);
    setStarting(true);
    try {
      const res = await fetch('/api/insights', { method: 'POST' });
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? `HTTP ${res.status}`);
      setTimeout(() => setStarting(false), 15_000);
      ins.reload();
    } catch (err) {
      setStarting(false);
      setStartError(err instanceof Error ? err.message : 'failed');
    }
  };

  return (
    <main className="p-3 flex flex-col gap-3 max-w-[1600px] mx-auto">
      {/* Run bar */}
      <div className="panel px-3 py-2 flex flex-wrap items-center gap-3 text-[13px]">
        <span className="flex items-center gap-2 font-bold text-(--accent) tracking-[1.5px]">
          <span className="status-dot" style={{ background: running ? 'var(--amber)' : stale || !run ? 'var(--red)' : 'var(--green)' }} />
          AGENT READS
        </span>
        <span className="text-(--text-secondary)">
          {run
            ? `Last run ${ago(run.finishedAt, now)} (${new Date(run.finishedAt).toLocaleString()}) · ${run.estimates.length} estimates · ${run.model} · ${run.model.startsWith('ollama/') ? 'local, free' : `~$${run.usage.estCostUsd.toFixed(2)}`} · ${run.usage.webSearches} searches`
            : 'No run yet.'}
        </span>
        {ins.data?.engine && (
          <span className="text-(--text-secondary)">
            Engine: {ins.data.engine.provider === 'ollama' ? `Ollama ${ins.data.engine.model} (local)` : ins.data.engine.model}
            {ins.data.engine.webSearch ? ' · web search on' : ' · no web search'}
          </span>
        )}
        {ins.data?.schedule && (
          <span className="text-(--text-secondary)">
            Schedule: {ins.data.schedule.enabled ? `${ins.data.schedule.times.join(' & ')} ${ins.data.schedule.timeZone}` : 'off'}
            {ins.data.schedule.enabled && ins.data.schedule.next && ` · next ${new Date(ins.data.schedule.next).toLocaleTimeString()}`}
          </span>
        )}
        {!ins.data?.hosted && (
          <button
            type="button"
            onClick={start}
            disabled={running || Boolean(ins.data?.disabled)}
            className="ml-auto px-3 py-1.5 rounded-md bg-(--accent) text-(--on-accent) font-bold disabled:opacity-40"
          >
            {running ? 'RUNNING… (a few minutes)' : 'RUN NOW'}
          </button>
        )}
      </div>

      {ins.data?.hosted && <div className="panel px-3 py-2 text-[13px] text-(--text-secondary)">{ins.data.hosted}</div>}
      {ins.data?.triggers && (
        <div className="panel px-3 py-2 text-[13px]" style={{ color: ins.data.triggers.checked && !ins.data.triggers.error ? 'var(--text-secondary)' : 'var(--amber)' }}>
          {ins.data.triggers.checked
            ? `News since each analysis checked: ${ins.data.triggers.count} read${ins.data.triggers.count === 1 ? '' : 's'} overturned by official news, a hard leak or news against it${ins.data.triggers.error ? ` (${ins.data.triggers.error})` : ''}. Those reads are left out of picks, the Advisor and paper trades, and go first in the next run.`
            : `NEWS TRIGGERS UNCHECKED: ${ins.data.triggers.error}. A read may already be overtaken by news.`}
        </div>
      )}

      {ins.data?.disabled && (
        <div role="alert" className="panel px-3 py-2 text-[13px]" style={{ color: 'var(--amber)' }}>
          Agent reads are off: {ins.data.disabled}. Then restart the app.
        </div>
      )}
      {(startError || ins.error) && (
        <div role="alert" className="panel px-3 py-2 text-[13px]" style={{ color: 'var(--red)' }}>
          {startError ?? ins.error}
        </div>
      )}
      {run && (stale || !run.complete) && (
        <div role="alert" className="panel px-3 py-2 text-[13px]" style={{ color: 'var(--red)' }}>
          {stale && `STALE: these reads are ${ago(run.finishedAt, now)}, older than one schedule cycle. `}
          {!run.complete && `INCOMPLETE RUN: ${run.problems.join(' · ')}`}
        </div>
      )}

      {run?.brief && (
        <section className="panel">
          <div className="panel-header">DESK BRIEF</div>
          <div className="p-3 flex flex-col gap-2 text-[14px] leading-relaxed">
            <p>{run.brief.headline}</p>
            <ol className="list-decimal pl-5 flex flex-col gap-1">
              {run.brief.picks.map(p => {
                const e = byId.get(p.marketId);
                return (
                  <li key={p.marketId}>
                    <span className="font-bold">{e ? `${e.eventTitle} · ${e.label}` : p.marketId}</span>
                    <span className="text-(--text-secondary)"> — {p.why}</span>
                  </li>
                );
              })}
            </ol>
            {run.brief.watchOut && (
              <p className="text-[13px]" style={{ color: 'var(--amber)' }}>
                Watch out: {run.brief.watchOut}
              </p>
            )}
          </div>
        </section>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-[1fr_360px] gap-3 items-start">
        {/* Edge ranking */}
        <section className="panel overflow-x-auto">
          <div className="panel-header justify-between">
            <span>EDGE RANKING</span>
            <label className="flex items-center gap-1.5 text-[12px] font-normal normal-case tracking-normal text-(--text-secondary)">
              <input type="checkbox" checked={onlySignals} onChange={e => setOnlySignals(e.target.checked)} />
              Only markets with a lean
            </label>
          </div>
          <table className="w-full text-[14px]">
            <thead className="text-[12px] text-(--text-secondary) text-left">
              <tr className="border-b border-(--border-color)">
                <th className="px-3 py-2 font-normal">MARKET</th>
                <th className="px-3 py-2 font-normal">SIGNAL</th>
                <th className="px-3 py-2 font-normal text-right">MARKET</th>
                <th className="px-3 py-2 font-normal text-right">POLYWATCH</th>
                <th className="px-3 py-2 font-normal text-right">EDGE</th>
                <th className="px-3 py-2 font-normal text-right">EV / $1</th>
                <th className="px-3 py-2 font-normal">CONF.</th>
                <th className="px-3 py-2 font-normal text-right">CLOSES</th>
              </tr>
            </thead>
            <tbody>
              {ins.loading ? (
                <tr>
                  <td colSpan={8} className="p-3">
                    <div className="loading-shimmer h-8 rounded-sm" />
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="p-6 text-center text-(--text-secondary)">
                    {run ? 'No market has an edge worth leaning on right now.' : 'Run the analysts to see PolyWatch’s own probabilities and edges.'}
                  </td>
                </tr>
              ) : (
                rows.map(({ e, live, d, dRun }) => (
                  <FragmentRow key={e.marketId} e={e} live={live} d={d} dRun={dRun} now={now} open={open === e.marketId} onToggle={() => setOpen(open === e.marketId ? null : e.marketId)} />
                ))
              )}
            </tbody>
          </table>
          <p className="px-3 py-2 text-[12px] text-(--text-secondary)">
            PolyWatch probability = this market&apos;s estimate blended over the last 3 runs within 36h (newest counts most), the same numbers Top picks and Rankings
            use. Runs that disagree by more than 20 points are marked unstable and treated as low confidence. Edge = PolyWatch probability − live Yes price. LEAN needs ≥5 points, medium or high confidence, and the side priced at 3¢ or more. EV is the return per $1 on
            the leaning side if PolyWatch is right, before fees. Advice only; PolyWatch never places bets.
          </p>
        </section>

        <aside className="flex flex-col gap-3">
          {forecast && (
            <section className="panel">
              <div className="panel-header">NEXT-MONTH FORECAST</div>
              <div className="p-3 text-[13px] flex flex-col gap-2">
                <div className="font-bold text-[14px]">{forecast.question}</div>
                {forecast.picks.map(p => (
                  <div key={p.name}>
                    <div className="flex justify-between">
                      <span>{p.name}</span>
                      <span className="font-bold">{pct(p.probability)}</span>
                    </div>
                    <div className="h-1.5 rounded-sm overflow-hidden" style={{ background: 'rgba(var(--tint-rgb),0.1)' }}>
                      <div className="h-full" style={{ width: `${p.probability * 100}%`, background: 'var(--accent)' }} />
                    </div>
                  </div>
                ))}
                <p className="text-(--text-secondary) leading-relaxed">{forecast.reasoning}</p>
              </div>
            </section>
          )}
          {run && (
            <section className="panel">
              <div className="panel-header">ANALYSTS</div>
              {WATCHLISTS.filter(w => w.id !== 'other').map(w => {
                const a = run.analysts.find(x => x.watchlist === w.id);
                return (
                  <div key={w.id} className="data-row">
                    <div className="flex items-center gap-2">
                      <span
                        className="w-2 h-2 rounded-full"
                        style={{ background: !a ? 'var(--text-secondary)' : a.ok ? 'var(--green)' : 'var(--red)' }}
                        aria-label={a?.ok ? 'ok' : 'problem'}
                      />
                      <span className="font-bold text-[13px]">{w.label}</span>
                      <span className="ml-auto text-[12px] text-(--text-secondary)">{a ? `${a.marketsSent} markets` : 'not run'}</span>
                    </div>
                    {a?.summary && <p className="text-[13px] text-(--text-secondary) mt-1 leading-snug">{a.summary}</p>}
                    {a?.error && (
                      <p className="text-[12px] mt-1" style={{ color: 'var(--red)' }}>
                        {a.error}
                      </p>
                    )}
                  </div>
                );
              })}
            </section>
          )}
        </aside>
      </div>
    </main>
  );
}

function FragmentRow({ e, live, d, dRun, now, open, onToggle }: Row & { now: number; open: boolean; onToggle: () => void }) {
  const f = freshnessOf(e, live, now);
  return (
    <>
      <tr className="data-row cursor-pointer" onClick={onToggle} aria-expanded={open}>
        <td className="px-3 py-2 max-w-[380px]">
          <span className="font-bold">{e.label}</span>
          {e.label !== e.eventTitle && <span className="text-(--text-secondary)"> · {e.eventTitle}</span>}
          <div className="text-[12px] text-(--accent)">{watchlist(e.watchlist)?.label}</div>
        </td>
        {f.status === 'current' ? (
          <td className="px-3 py-2 font-bold whitespace-nowrap" style={{ color: SIGNAL_COLOR[d.signal] }}>
            {d.signal}
            {d.signal !== 'PASS' && <div className="text-[12px] font-normal text-(--text-secondary)">{d.side} at {cents(d.sidePrice)}</div>}
          </td>
        ) : (
          <td className="px-3 py-2 whitespace-nowrap" title={f.reason}>
            <FreshnessChip f={f} />
            <div className="text-[12px] text-(--text-secondary)">was {d.signal}</div>
          </td>
        )}
        <td className="px-3 py-2 text-right">
          {pct(live ?? e.priceAtRun)}
          {live === null ? (
            <div className="text-[12px] text-(--text-secondary)">at run</div>
          ) : Math.abs(live - e.priceAtRun) >= 0.01 ? (
            <div className="text-[12px] text-(--text-secondary)">was {pct(e.priceAtRun)}</div>
          ) : null}
        </td>
        <td className="px-3 py-2 text-right font-bold">
          {pct(e.probability)}
          {e.runs !== undefined && e.runs > 1 && (
            <div className="text-[12px] font-normal text-(--text-secondary)" title={`Blended over ${e.runs} runs; they ranged ${Math.round((e.spread ?? 0) * 100)} points`}>
              {e.runs} runs{e.previous !== undefined ? ` · was ${pct(e.previous)}` : ''}
            </div>
          )}
        </td>
        <td className="px-3 py-2 text-right font-bold" style={{ color: d.edge >= 0 ? 'var(--green)' : 'var(--red)' }}>
          {fmtEdge(d.edge)}
          {Math.abs(d.edge - dRun.edge) >= 0.01 && <div className="text-[12px] font-normal text-(--text-secondary)">{fmtEdge(dRun.edge)} at run</div>}
        </td>
        <td className="px-3 py-2 text-right">{d.signal === 'PASS' ? '—' : `${d.ev >= 0 ? '+' : ''}${(d.ev * 100).toFixed(0)}%`}</td>
        <td className="px-3 py-2 text-[13px]">
          {e.confidence}
          {e.unstable && (
            <div className="text-[12px]" style={{ color: 'var(--amber)' }} title="The last runs disagree by more than 20 points, so this read cannot back a pick yet">
              unstable
            </div>
          )}
        </td>
        <td className="px-3 py-2 text-right whitespace-nowrap">{closesIn(e.endDate, now)}</td>
      </tr>
      {open && (
        <tr className="border-b border-(--border-color)">
          <td colSpan={8} className="px-3 py-2 text-[13px] leading-relaxed bg-(--bg-raised)">
            <FreshnessNote est={e} live={live} now={now} f={f} />
            <p className="mt-1">
              <span className="text-(--text-secondary)">Written {nairobi(f.analysedAt)} Nairobi, when Yes was {Math.round(f.priceAtRun * 100)}¢: </span>
              {e.rationale}
            </p>
            {e.keyRisk && <p className="mt-1" style={{ color: 'var(--amber)' }}>Risk: {e.keyRisk}</p>}
            {e.evidence.length > 0 && (
              <ul className="mt-1 flex flex-col gap-0.5">
                {e.evidence.map(x => (
                  <li key={x.url} className="flex items-start gap-1.5">
                    {x.pointsTo && <DirChip dir={x.pointsTo} strong />}
                    <span>
                      <a href={x.url} target="_blank" rel="noopener noreferrer" className="text-(--accent) underline break-all">
                        {x.title || x.url}
                      </a>
                      {x.why && <span className="text-(--text-secondary)"> · {x.why}</span>}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <a href={polymarketUrl(e.eventSlug)} target="_blank" rel="noopener noreferrer" className="inline-block mt-2 text-(--accent)">
              Open on Polymarket ↗
            </a>
          </td>
        </tr>
      )}
    </>
  );
}
