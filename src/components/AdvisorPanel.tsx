'use client';

import { useMemo, useState } from 'react';
import { ADVISOR, bookStats, principalUsd, suggest, toLocal, type AdvisorSettings, type Held, type Suggestion } from '@/lib/advisor';
import { useAdvisorSettings, useFeed, useNow, usePortfolio } from '@/lib/hooks';
import type { Valued } from '@/lib/portfolio';
import type { AdvisorResponse } from '@/app/api/advisor/route';
import { polymarketUrl } from '@/lib/format';

const pct = (v: number, d = 0) => `${(v * 100).toFixed(d)}%`;
const RISK_TONE = { low: 'var(--green)', medium: 'var(--amber)', high: 'var(--red)' } as const;

/** Amount in the owner's currency, with dollars beside it when that is KSh. */
function money(usd: number, s: AdvisorSettings, signed = false) {
  const sign = signed && usd > 0 ? '+' : usd < 0 ? '−' : '';
  const a = Math.abs(usd);
  const local = s.currency === 'KES' ? `KSh ${Math.round(toLocal(a, s)).toLocaleString('en-US')}` : `$${a.toFixed(2)}`;
  return s.currency === 'KES' ? `${sign}${local} ($${a.toFixed(2)})` : `${sign}${local}`;
}

function Stat({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: string }) {
  return (
    <div className="panel px-3 py-2" title={hint}>
      <div className="text-[11px] tracking-[1.5px] text-(--text-secondary)">{label}</div>
      <div className="text-[16px] font-bold" style={tone ? { color: tone } : undefined}>
        {value}
      </div>
      {hint && <div className="text-[11px] text-(--text-secondary)">{hint}</div>}
    </div>
  );
}

function Settings({ s, save }: { s: AdvisorSettings; save: (n: AdvisorSettings) => void }) {
  const [open, setOpen] = useState(s.principal <= 0);
  const [principal, setPrincipal] = useState(s.principal > 0 ? String(s.principal) : '');
  const [rate, setRate] = useState(String(s.kesPerUsd));
  const [currency, setCurrency] = useState(s.currency);
  if (!open)
    return (
      <button type="button" onClick={() => setOpen(true)} className="px-2 py-0.5 rounded border border-(--border-color) text-(--text-secondary) hover:text-(--accent)">
        Principal: {s.currency === 'KES' ? `KSh ${s.principal.toLocaleString('en-US')}` : `$${s.principal}`} · edit
      </button>
    );
  const ok = Number(principal) > 0 && Number(rate) > 0;
  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={e => {
        e.preventDefault();
        if (!ok) return;
        save({ principal: Number(principal), currency, kesPerUsd: Number(rate) });
        setOpen(false);
      }}
    >
      <label className="flex items-center gap-1">
        Principal
        <input value={principal} onChange={e => setPrincipal(e.target.value)} inputMode="decimal" className="w-24 px-1 rounded border border-(--border-color) bg-transparent" />
      </label>
      <select value={currency} onChange={e => setCurrency(e.target.value as AdvisorSettings['currency'])} className="px-1 rounded border border-(--border-color) bg-(--bg-panel)">
        <option value="KES">KSh</option>
        <option value="USD">$</option>
      </select>
      <label className="flex items-center gap-1">
        KSh per $
        <input value={rate} onChange={e => setRate(e.target.value)} inputMode="decimal" className="w-16 px-1 rounded border border-(--border-color) bg-transparent" />
      </label>
      <button type="submit" disabled={!ok} className="px-2 py-0.5 rounded bg-(--accent) text-(--on-accent) font-bold disabled:opacity-40">
        Save
      </button>
    </form>
  );
}

function SuggestionCard({ p, s, rank, now }: { p: Suggestion; s: AdvisorSettings; rank: number; now: number }) {
  const days = p.endDate ? Math.max(0, (Date.parse(p.endDate) - now) / 86_400_000) : null;
  return (
    <div className="panel px-3 py-2 flex flex-col gap-1 text-[13px]">
      <div className="flex justify-between gap-2">
        <a href={polymarketUrl(p.eventSlug)} target="_blank" rel="noreferrer" className="font-bold hover:text-(--accent)">
          #{rank} {p.eventTitle}
        </a>
        <span className="text-[11px] font-bold whitespace-nowrap" style={{ color: RISK_TONE[p.risk] }}>
          {p.risk.toUpperCase()} RISK
        </span>
      </div>
      <div>
        Buy <b>{p.side.toUpperCase()}</b> on <b>{p.label}</b> at {Math.round(p.price * 100)}¢ · PolyWatch {pct(p.p)} ({p.confidence}) · edge +{Math.round(p.edge * 100)} pts
      </div>
      {p.stakeUsd > 0 ? (
        <div className="grid grid-cols-2 gap-x-3 text-[12px]">
          <span>Stake: <b>{money(p.stakeUsd, s)}</b></span>
          <span style={{ color: 'var(--green)' }}>If it wins: {money(p.stakeUsd * p.winReturn, s, true)} ({pct(p.winReturn, 1)})</span>
          <span style={{ color: 'var(--red)' }}>If it loses: {money(-p.stakeUsd, s)}</span>
          <span>Expected: {money(p.stakeUsd * p.expectedReturn, s, true)}</span>
        </div>
      ) : (
        <div className="text-[12px]" style={{ color: 'var(--amber)' }}>No stake now: {p.note}</div>
      )}
      <div className="text-[12px] text-(--text-secondary)">
        Break-even: it must win more than {Math.round(p.price * 100)}% of the time · loss chance by PolyWatch {pct(p.lossChance)} · closes {days === null ? '?' : days < 1 ? 'within a day' : `in ${Math.round(days)}d`} · liquidity ${Math.round(p.liquidity / 1000)}K · spread {Math.round(p.spread * 100)}¢
      </div>
      <div className="text-[12px]"><b>Why:</b> {p.rationale}</div>
      <div className="text-[12px]"><b>Key risk:</b> {p.keyRisk}</div>
    </div>
  );
}

/**
 * The owner's advisor: capital first, then steady returns. Ranks band markets
 * (60-84¢) with a positive PolyWatch edge, sizes them on the principal, and
 * reads the owner's own book (cash, worst case, expected P&L, warnings).
 * `rows` = the owner's valued positions (Portfolio page); omit for suggestions only (Paper page).
 */
export default function AdvisorPanel({ rows, title = 'ADVISOR' }: { rows?: Valued[]; title?: string }) {
  const { settings: s, save } = useAdvisorSettings();
  const now = useNow(60_000);
  const { data, error } = useFeed<AdvisorResponse>('/api/advisor', 300_000);
  const estimates = useMemo(() => new Map(Object.entries(data?.estimates ?? {})), [data]);
  const { positions } = usePortfolio();
  // Your open positions (not sold, not settled when priced): never suggested again, and they use up the deployable half.
  const held: Held[] = useMemo(() => {
    const settled = new Set((rows ?? []).filter(r => r.realized).map(r => r.position.id));
    return positions
      .filter(p => p.exitPrice === undefined && !settled.has(p.id))
      .map(p => ({ marketId: p.marketId, eventSlug: p.eventSlug, watchlist: estimates.get(p.marketId)?.watchlist, cost: p.entryPrice * p.shares }));
  }, [positions, rows, estimates]);
  const { picks, deployable } = useMemo(() => suggest(data?.candidates ?? [], held, s), [data, held, s]);
  const book = useMemo(() => (rows ? bookStats(rows, estimates, s, now) : null), [rows, estimates, s, now]);
  const principal = principalUsd(s);

  return (
    <section className="panel" aria-label="Advisor">
      <div className="panel-header justify-between flex-wrap gap-2">
        <span className="flex items-center gap-2">
          <span className="status-dot" />
          {title} · CAPITAL FIRST, {Math.round(ADVISOR.lo * 100)}-{Math.round(ADVISOR.hi * 100)}¢
        </span>
        <span className="normal-case tracking-normal font-normal text-[12px]">
          <Settings key={`${s.principal}-${s.currency}-${s.kesPerUsd}`} s={s} save={save} />
        </span>
      </div>
      <div className="p-3 flex flex-col gap-3">
        {principal <= 0 && (
          <div className="text-[13px]" role="status">
            Enter your principal above (it stays in this browser only) to get sized suggestions and your book analytics.
          </div>
        )}
        {principal > 0 && (error || data?.sourceOk === false) && (
          <div role="alert" className="text-[13px]" style={{ color: 'var(--red)' }}>
            FEED PROBLEM: {data?.error ?? error}
          </div>
        )}

        {principal > 0 && book && (
          <>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
              <Stat label="PRINCIPAL" value={money(principal, s)} />
              <Stat label="CASH (OUT OF RISK)" value={money(book.cash, s)} hint={`${pct(1 - book.deployedPct)} of principal`} tone={book.deployedPct > ADVISOR.maxDeployedPct ? 'var(--red)' : 'var(--green)'} />
              <Stat label="STAKED" value={money(book.deployed, s)} hint={`${pct(book.deployedPct)} · plan max ${pct(ADVISOR.maxDeployedPct)}; largest ${pct(book.largestPct)} (cap ${pct(ADVISOR.maxStakePct)})`} tone={book.largestPct > ADVISOR.maxStakePct ? 'var(--amber)' : undefined} />
              <Stat label="WORST CASE (ALL OPEN LOSE)" value={money(book.worstCase, s)} hint={`${pct(book.worstCasePct)} of principal kept`} tone={book.worstCasePct < 0.5 ? 'var(--red)' : undefined} />
              <Stat label="EXPECTED P&L (POLYWATCH)" value={money(book.expectedPnl, s, true)} hint="open book at PolyWatch's estimates" tone={book.expectedPnl >= 0 ? 'var(--green)' : 'var(--red)'} />
              <Stat label="CHANCE OF ANY LOSS" value={book.anyLossChance === null ? '—' : pct(book.anyLossChance)} hint="at least one open position loses" />
              <Stat label="P&L SO FAR" value={money(book.realized + book.unrealized, s, true)} hint={`realized ${money(book.realized, s, true)}`} tone={book.realized + book.unrealized >= 0 ? 'var(--green)' : 'var(--red)'} />
              <Stat label="RETURN ON PRINCIPAL" value={`${book.returnPct >= 0 ? '+' : ''}${pct(book.returnPct, 2)}`} tone={book.returnPct >= 0 ? 'var(--green)' : 'var(--red)'} />
            </div>
            <ul className="text-[13px] flex flex-col gap-1">
              {book.notes.map((n, i) => (
                <li key={i} style={{ color: n.level === 'warn' ? 'var(--amber)' : n.level === 'ok' ? 'var(--green)' : undefined }}>
                  {n.level === 'warn' ? '▲ ' : n.level === 'ok' ? '✓ ' : '• '}
                  {n.text}
                </li>
              ))}
            </ul>
          </>
        )}

        {principal > 0 && <div>
          <div className="text-[12px] tracking-[1.5px] text-(--text-secondary) mb-1">
            TOP {ADVISOR.maxPicks} PRIORITY MARKETS · room to deploy {money(deployable, s)}
          </div>
          {!data ? (
            <div className="text-[13px] text-(--text-secondary)">Loading…</div>
          ) : picks.length === 0 ? (
            <div className="text-[13px]">
              Nothing passes the plan right now{data.candidates.length ? ' that you do not already hold' : ''}. Holding cash is a position: the plan waits for a market with at least {Math.round(ADVISOR.minEdge * 100)} pts of edge.
            </div>
          ) : (
            <div className="grid md:grid-cols-3 gap-2">
              {picks.map((p, i) => (
                <SuggestionCard key={p.marketId} p={p} s={s} rank={i + 1} now={now} />
              ))}
            </div>
          )}
        </div>}

        {data && data.rejected.length > 0 && (
          <details className="text-[12px]">
            <summary className="cursor-pointer text-(--text-secondary)">Near misses in the band ({data.rejected.length}): why they are not suggested</summary>
            <ul className="mt-1 flex flex-col gap-0.5">
              {data.rejected.slice(0, 20).map(r => (
                <li key={r.marketId}>
                  {r.eventTitle} · {r.label}: <span className="text-(--text-secondary)">{r.why}</span>
                </li>
              ))}
            </ul>
          </details>
        )}

        <p className="text-[11px] text-(--text-secondary)">
          Rules: only {Math.round(ADVISOR.lo * 100)}-{Math.round(ADVISOR.hi * 100)}¢ favourites where PolyWatch is at least {Math.round(ADVISOR.minEdge * 100)} pts above the price, medium/high confidence, liquidity ${ADVISOR.minLiquidity / 1000}K+, spread under {Math.round(ADVISOR.maxSpread * 100)}¢, one per event, one best-model bet at a time. Stakes are quarter Kelly, at most {pct(ADVISOR.maxStakePct)} of the principal each, and at least {pct(1 - ADVISOR.maxDeployedPct)} stays in cash. Any single market can go to zero: the principal is protected by size, not by the odds. PolyWatch advises only; it never places bets. Not financial advice.
        </p>
      </div>
    </section>
  );
}
