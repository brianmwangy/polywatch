'use client';

import { useMemo, useState } from 'react';
import AdvisorPanel from '@/components/AdvisorPanel';
import { useFeed } from '@/lib/hooks';
import { cents, closesIn, polymarketUrl, usd } from '@/lib/format';
import { watchlist } from '@/lib/watchlists';
import type { Bucket, ClosedTrade, EquityPoint, PaperPosition } from '@/lib/paper';
import type { PaperResponse } from '@/app/api/paper/route';

const tone = (v: number | null | undefined) => (!v ? undefined : v > 0 ? 'var(--green)' : 'var(--red)');
const signed = (v: number) => `${v >= 0 ? '+' : '-'}${usd(Math.abs(v), false)}`;
const pctS = (v: number) => `${v >= 0 ? '+' : ''}${(v * 100).toFixed(1)}%`;

function Tile({ label, value, sub, color }: { label: string; value: string; sub?: string; color?: string }) {
  return (
    <div className="panel px-3 py-2">
      <div className="text-[11px] tracking-[1.5px] text-(--text-secondary)">{label}</div>
      <div className="text-[20px] font-bold" style={color ? { color } : undefined}>
        {value}
      </div>
      {sub && <div className="text-[12px] text-(--text-secondary)">{sub}</div>}
    </div>
  );
}

function EquityChart({ points, base }: { points: EquityPoint[]; base: number }) {
  if (points.length < 2) return <div className="text-[13px] text-(--text-secondary) px-3 py-6">The equity line appears after the second run.</div>;
  const W = 800;
  const H = 160;
  const t0 = Date.parse(points[0].at);
  const t1 = Date.parse(points.at(-1)!.at);
  const vals = points.map(p => p.equity);
  const lo = Math.min(base, ...vals);
  const hi = Math.max(base, ...vals);
  const pad = Math.max(1, (hi - lo) * 0.1);
  const x = (at: string) => ((Date.parse(at) - t0) / Math.max(1, t1 - t0)) * W;
  const y = (v: number) => H - ((v - lo + pad) / (hi - lo + 2 * pad)) * H;
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${x(p.at).toFixed(1)},${y(p.equity).toFixed(1)}`).join(' ');
  const last = points.at(-1)!.equity;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-[160px]" preserveAspectRatio="none" role="img" aria-label={`Equity from ${usd(base, false)} to ${usd(last, false)}`}>
      <line x1={0} x2={W} y1={y(base)} y2={y(base)} stroke="var(--border-color)" strokeDasharray="4 4" />
      <path d={d} fill="none" stroke={last >= base ? 'var(--green)' : 'var(--red)'} strokeWidth={2} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

function Buckets({ title, rows, name = (k: string) => k }: { title: string; rows: Bucket[]; name?: (k: string) => string }) {
  return (
    <section className="panel overflow-x-auto">
      <div className="px-3 py-2 text-[13px] font-bold tracking-[1px] border-b border-(--border-color)">{title}</div>
      {rows.length === 0 ? (
        <div className="px-3 py-2 text-[13px] text-(--text-secondary)">No closed trades yet.</div>
      ) : (
        <table className="w-full text-[14px]">
          <tbody>
            {rows.map(b => (
              <tr key={b.key} className="border-b border-(--border-color) last:border-0">
                <td className="px-3 py-1.5">{name(b.key)}</td>
                <td className="px-3 py-1.5 text-right text-(--text-secondary)">
                  {b.wins}/{b.trades} won
                </td>
                <td className="px-3 py-1.5 text-right font-bold" style={{ color: tone(b.pnl) }}>
                  {signed(b.pnl)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

const wlName = (k: string) => watchlist(k)?.label ?? k;

function Row({ p, mark, closed }: { p: PaperPosition | ClosedTrade; mark?: number; closed?: boolean }) {
  const t = p as ClosedTrade;
  const value = closed ? t.shares * t.exit : mark !== undefined ? p.shares * mark : null;
  const pnl = closed ? t.pnl : value !== null ? value - p.cost : null;
  return (
    <tr className="border-b border-(--border-color) last:border-0 align-top">
      <td className="px-3 py-1.5">
        <a href={polymarketUrl(p.eventSlug)} target="_blank" rel="noreferrer" className="hover:underline">
          {p.eventTitle}
        </a>
        {p.label !== p.eventTitle && <div className="text-[12px] text-(--text-secondary)">{p.label}</div>}
        <div className="text-[12px] text-(--text-secondary)" title={p.rationale}>
          {wlName(p.watchlist)} · {p.confidence} · {p.rationale.slice(0, 110)}
          {p.rationale.length > 110 ? '…' : ''}
        </div>
      </td>
      <td className="px-3 py-1.5 font-bold" style={{ color: p.side === 'yes' ? 'var(--green)' : 'var(--red)' }}>
        {p.side.toUpperCase()}
      </td>
      <td className="px-3 py-1.5 text-right">{cents(p.entry)}</td>
      <td className="px-3 py-1.5 text-right">{Math.round(p.p * 100)}%</td>
      <td className="px-3 py-1.5 text-right">{usd(p.cost, false)}</td>
      <td className="px-3 py-1.5 text-right">{closed ? cents(t.exit) : mark !== undefined ? cents(mark) : '—'}</td>
      <td className="px-3 py-1.5 text-right font-bold" style={{ color: tone(pnl) }}>
        {pnl === null ? '—' : signed(pnl)}
      </td>
      <td className="px-3 py-1.5 text-right text-[12px] text-(--text-secondary)">{closed ? t.reason : closesIn(p.endDate)}</td>
    </tr>
  );
}

function Trades({ title, children, closed }: { title: string; children: React.ReactNode; closed?: boolean }) {
  return (
    <section className="panel overflow-x-auto">
      <div className="px-3 py-2 text-[13px] font-bold tracking-[1px] border-b border-(--border-color)">{title}</div>
      <table className="w-full text-[14px]">
        <thead className="text-[12px] text-(--text-secondary) text-left">
          <tr className="border-b border-(--border-color)">
            <th className="px-3 py-1.5 font-normal">MARKET</th>
            <th className="px-3 py-1.5 font-normal">SIDE</th>
            <th className="px-3 py-1.5 font-normal text-right">ENTRY</th>
            <th className="px-3 py-1.5 font-normal text-right">POLYWATCH</th>
            <th className="px-3 py-1.5 font-normal text-right">STAKE</th>
            <th className="px-3 py-1.5 font-normal text-right">{closed ? 'EXIT' : 'NOW'}</th>
            <th className="px-3 py-1.5 font-normal text-right">P&L</th>
            <th className="px-3 py-1.5 font-normal text-right">{closed ? 'WHY' : 'CLOSES'}</th>
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </section>
  );
}

export default function PaperPage() {
  const [book, setBook] = useState<'trial' | 'advisor'>('trial');
  const { data, error, loading } = useFeed<PaperResponse>(`/api/paper?book=${book}`, 120_000);
  const L = data?.ledger ?? null;
  const s = data?.liveStats ?? data?.stats ?? null;
  const open = useMemo(() => [...(L?.open ?? [])].sort((a, b) => Date.parse(b.openedAt) - Date.parse(a.openedAt)), [L]);
  const closed = useMemo(() => [...(L?.closed ?? [])].sort((a, b) => Date.parse(b.closedAt) - Date.parse(a.closedAt)), [L]);
  const lastRun = L?.runs.at(-1);

  return (
    <main className="p-3 flex flex-col gap-3 max-w-[1400px] mx-auto">
      <AdvisorPanel title="ADVISOR PICKS" />

      <div className="flex gap-2 text-[13px]" role="tablist" aria-label="Paper book">
        {(
          [
            ['trial', 'ONE-MONTH TRIAL ($1,000)'],
            ['advisor', 'ADVISOR BOOK (KSH 50K PLAN)'],
          ] as const
        ).map(([id, name]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={book === id}
            onClick={() => setBook(id)}
            className={`px-3 py-1 rounded border border-(--border-color) ${book === id ? 'bg-(--accent) text-(--on-accent) font-bold' : 'text-(--text-secondary) hover:text-(--accent)'}`}
          >
            {name}
          </button>
        ))}
      </div>

      <section className="panel px-3 py-2 text-[13px] text-(--text-secondary)">
        {book === 'advisor' ? (
          <>
            The <b>advisor book</b> trades the advisor&apos;s own plan on paper, so you can see how it does before trusting it with money: {Math.round((L?.rules.minPrice ?? 0.6) * 100)}-
            {Math.round((L?.rules.maxPrice ?? 0.84) * 100)}¢ favourites only, at most {L?.rules.maxOpen ?? 3} open, at least half kept in cash.{' '}
          </>
        ) : null}
        PolyWatch&apos;s own <b>paper trade</b>: a virtual {usd(L?.rules.bankroll ?? 1000, false)} that follows the blended analyst estimates by fixed rules, from{' '}
        {L?.rules.start.slice(0, 10) ?? '2026-12-24'} to {L?.rules.end.slice(0, 10) ?? '2027-01-24'}. It enters where PolyWatch beats the ask by{' '}
        {Math.round((L?.rules.minEdge ?? 0.06) * 100)}+ points (medium or high confidence), sizes at quarter Kelly (max {Math.round((L?.rules.maxStakePct ?? 0.05) * 100)}% a trade), and is
        updated after every analyst run. Pretend money only: PolyWatch never places bets.
      </section>

      {(error || data?.sourceOk === false) && (
        <div className="panel px-3 py-2 text-[13px]" style={{ color: 'var(--red)' }}>
          FEED PROBLEM: {error ?? data?.error}.
        </div>
      )}
      {loading && !data && <div className="text-[13px] text-(--text-secondary)">Loading the paper ledger…</div>}
      {data && !L && <div className="panel px-3 py-4 text-[14px]">The trial has not traded yet: the first positions open after the next analyst run.</div>}

      {L && s && (
        <>
          <section className="grid grid-cols-2 md:grid-cols-6 gap-2" aria-label="Paper trade totals">
            <Tile label="EQUITY" value={usd(s.equity, false)} sub={`${pctS(s.returnPct)} from ${usd(L.rules.bankroll, false)}`} color={tone(s.returnPct)} />
            <Tile label="CASH" value={usd(s.cash, false)} sub={`${L.open.length} open, ${usd(s.openCost, false)} staked`} />
            <Tile label="REALIZED P&L" value={signed(s.realized)} sub={`${s.closed} closed${s.winRate !== null ? `, ${Math.round(s.winRate * 100)}% won` : ''}`} color={tone(s.realized)} />
            <Tile label="UNREALIZED P&L" value={signed(s.unrealized)} sub={s.unpriced ? `${s.unpriced} unpriced, left out` : data?.liveStats ? 'at live prices' : 'at last run'} color={tone(s.unrealized)} />
            <Tile label="BRIER (SETTLED)" value={s.brier === null ? '—' : s.brier.toFixed(3)} sub="0.25 = coin flip" />
            <Tile label="WORST DRAWDOWN" value={`${(s.maxDrawdownPct * 100).toFixed(1)}%`} sub={lastRun ? `last run ${lastRun.at.slice(0, 16).replace('T', ' ')} UTC` : undefined} />
          </section>

          <section className="panel">
            <div className="px-3 py-2 text-[13px] font-bold tracking-[1px] border-b border-(--border-color)">EQUITY AFTER EACH RUN</div>
            <EquityChart points={L.equity} base={L.rules.bankroll} />
          </section>

          {lastRun && (
            <section className="panel px-3 py-2 text-[13px]">
              <b>LAST RUN:</b> opened {lastRun.opened.length}, closed {lastRun.closed.length}
              {Object.keys(lastRun.skipped).length > 0 && (
                <span className="text-(--text-secondary)">
                  {' '}
                  · passed over: {Object.entries(lastRun.skipped).map(([k, v]) => `${k} ${v}`).join(', ')}
                </span>
              )}
            </section>
          )}

          <Trades title={`OPEN POSITIONS (${open.length})`}>
            {open.length ? open.map(p => <Row key={p.id} p={p} mark={data?.live[p.id] ?? p.mark} />) : <tr><td className="px-3 py-2 text-(--text-secondary)" colSpan={8}>Nothing open.</td></tr>}
          </Trades>
          {closed.length > 0 && <Trades title={`CLOSED TRADES (${closed.length})`} closed>{closed.map(t => <Row key={t.id} p={t} closed />)}</Trades>}

          <div className="grid md:grid-cols-3 gap-3">
            <Buckets title="BY WATCHLIST" rows={s.byWatchlist} name={wlName} />
            <Buckets title="BY EDGE AT ENTRY" rows={s.byEdge} />
            <Buckets title="BY CONFIDENCE" rows={s.byConfidence} />
          </div>

          {data?.lessons && (
            <section className="panel">
              <div className="px-3 py-2 text-[13px] font-bold tracking-[1px] border-b border-(--border-color)">LESSONS DRAFT (REWRITTEN AFTER EVERY RUN)</div>
              <pre className="px-3 py-2 text-[13px] whitespace-pre-wrap font-[inherit]">{data.lessons}</pre>
            </section>
          )}
        </>
      )}
    </main>
  );
}
