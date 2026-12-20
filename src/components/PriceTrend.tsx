'use client';

import { useMemo, useState } from 'react';
import type { Estimate, HistoryResponse, PwMarket } from '@/lib/types';
import type { MatchedNews } from '@/lib/signals';
import { INTERVALS, newsMoves, yRange, type HistoryInterval, type NewsMove } from '@/lib/history';
import { useFeed } from '@/lib/hooks';
import { pct, pts, usd } from '@/lib/format';

const W = 600;
const H = 190;
const PAD = { l: 38, r: 10, t: 10, b: 22 };
const DIR_COLOR = { yes: 'var(--green)', no: 'var(--red)', context: 'var(--text-secondary)' } as const;

function fmtTime(t: number, interval: HistoryInterval) {
  const d = new Date(t);
  return interval === '1d'
    ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

/**
 * The market's odds over time (Yes price), with matched headlines pinned where
 * they came out and how far the price moved in the 6 hours after. PolyWatch's
 * own estimate, when there is one, is the dashed line.
 */
export default function PriceTrend({
  market,
  matches,
  est,
  compact = false,
}: {
  market: PwMarket;
  matches: MatchedNews[];
  est?: Estimate;
  compact?: boolean;
}) {
  const [interval, setInterval] = useState<HistoryInterval>('1w');
  const yesOutcome = market.outcomes.find(o => o.label.toLowerCase() === 'yes') ?? market.outcomes[0];
  const token = yesOutcome?.token;
  const { data, error, loading } = useFeed<HistoryResponse>(token ? `/api/history?token=${token}&interval=${interval}` : null, 300_000);
  const [hover, setHover] = useState<number | null>(null);
  const [pin, setPin] = useState<NewsMove<MatchedNews> | null>(null);

  const points = useMemo(() => data?.points ?? [], [data]);
  const moves = useMemo(
    () =>
      newsMoves(
        points,
        matches.filter(m => m.item.publishedAt).map(m => ({ t: Date.parse(m.item.publishedAt as string), item: m })),
      ),
    [points, matches],
  );

  if (!token) return <div className="p-3 text-[13px] text-(--text-secondary)">No price history for this market (Polymarket gave no token id).</div>;

  const [lo, hi] = yRange(points, est ? [est.probability] : []);
  const t0 = points[0]?.t ?? 0;
  const t1 = points[points.length - 1]?.t ?? 1;
  const x = (t: number) => PAD.l + ((t - t0) / Math.max(1, t1 - t0)) * (W - PAD.l - PAD.r);
  const y = (p: number) => PAD.t + (1 - (p - lo) / Math.max(1e-9, hi - lo)) * (H - PAD.t - PAD.b);
  const line = points.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)},${y(p.p).toFixed(1)}`).join('');
  const area = points.length ? `${line}L${x(t1).toFixed(1)},${H - PAD.b}L${x(t0).toFixed(1)},${H - PAD.b}Z` : '';
  const change = points.length > 1 ? points[points.length - 1].p - points[0].p : null;
  const hp = hover !== null ? points[hover] : null;
  const biggest = [...moves].sort((a, b) => Math.abs(b.move) - Math.abs(a.move)).slice(0, compact ? 0 : 3);
  const down = Boolean(error) || data?.sourceOk === false;

  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!points.length) return;
    const r = e.currentTarget.getBoundingClientRect();
    const tx = t0 + (((e.clientX - r.left) / r.width) * W - PAD.l) / (W - PAD.l - PAD.r) * (t1 - t0);
    let best = 0;
    for (let i = 1; i < points.length; i++) if (Math.abs(points[i].t - tx) < Math.abs(points[best].t - tx)) best = i;
    setHover(best);
  };

  return (
    <div className="flex flex-col gap-2 p-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px]">
        <span>
          <span className="text-(--text-secondary)">{yesOutcome.label} </span>
          <b className="text-[16px]">{pct(market.yes)}</b>
          {change !== null && (
            <span className={`ml-2 ${change >= 0 ? 'value-up' : 'value-down'}`}>
              {pts(change)} {INTERVALS.find(i => i.id === interval)?.label}
            </span>
          )}
        </span>
        {!compact && (
          <span className="text-(--text-secondary)">
            liquidity <b className="text-(--text-primary)">{usd(market.liquidity)}</b> · 24h vol <b className="text-(--text-primary)">{usd(market.volume24hr)}</b>
          </span>
        )}
        <span className="ml-auto flex gap-1" role="group" aria-label="Time range">
          {INTERVALS.map(i => (
            <button
              key={i.id}
              type="button"
              onClick={() => {
                setInterval(i.id);
                setHover(null);
                setPin(null);
              }}
              aria-pressed={interval === i.id}
              className={`px-2 py-0.5 rounded text-[12px] font-bold ${interval === i.id ? 'bg-(--accent) text-(--on-accent)' : 'text-(--text-secondary) hover:text-(--accent)'}`}
            >
              {i.label}
            </button>
          ))}
        </span>
      </div>

      {down && (
        <div className="text-[12px]" style={{ color: 'var(--red)' }} role="alert">
          PRICE HISTORY UNAVAILABLE: {error ?? data?.error}
        </div>
      )}

      <div className="relative">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="w-full h-auto touch-none select-none"
          role="img"
          aria-label={`${yesOutcome.label} price over ${interval}: ${points.length ? `${pct(points[0].p)} to ${pct(points[points.length - 1].p)}` : 'no data'}`}
          onPointerMove={onMove}
          onPointerLeave={() => setHover(null)}
        >
          {[lo, (lo + hi) / 2, hi].map(v => (
            <g key={v}>
              <line x1={PAD.l} x2={W - PAD.r} y1={y(v)} y2={y(v)} stroke="var(--border-color)" strokeDasharray="2 4" />
              <text x={PAD.l - 6} y={y(v) + 4} textAnchor="end" fontSize="11" fill="var(--text-secondary)">
                {Math.round(v * 100)}%
              </text>
            </g>
          ))}
          {points.length > 1 && (
            <>
              <text x={PAD.l} y={H - 5} fontSize="11" fill="var(--text-secondary)">{fmtTime(t0, interval)}</text>
              <text x={W - PAD.r} y={H - 5} fontSize="11" textAnchor="end" fill="var(--text-secondary)">{fmtTime(t1, interval)}</text>
              <path d={area} fill="var(--accent)" opacity="0.08" />
              <path d={line} fill="none" stroke="var(--accent)" strokeWidth="2" strokeLinejoin="round" />
            </>
          )}
          {est && est.probability >= lo && est.probability <= hi && (
            <g>
              <line x1={PAD.l} x2={W - PAD.r} y1={y(est.probability)} y2={y(est.probability)} stroke="var(--purple)" strokeDasharray="6 4" strokeWidth="1.5" />
              <text x={W - PAD.r - 4} y={y(est.probability) - 4} textAnchor="end" fontSize="11" fill="var(--purple)">
                PolyWatch {pct(est.probability)}
              </text>
            </g>
          )}
          {moves.map((m, i) => (
            <circle
              key={i}
              cx={x(m.t)}
              cy={y(m.before)}
              r={pin === m ? 7 : 5}
              fill={DIR_COLOR[m.item.hint.direction]}
              stroke="var(--bg-panel)"
              strokeWidth="2"
              className="cursor-pointer"
              onClick={() => setPin(pin === m ? null : m)}
            >
              <title>{m.item.item.title}</title>
            </circle>
          ))}
          {hp && (
            <g pointerEvents="none">
              <line x1={x(hp.t)} x2={x(hp.t)} y1={PAD.t} y2={H - PAD.b} stroke="var(--text-secondary)" strokeWidth="1" />
              <circle cx={x(hp.t)} cy={y(hp.p)} r="4" fill="var(--accent)" />
            </g>
          )}
        </svg>
        {hp && (
          <div
            className="absolute top-0 px-2 py-1 rounded bg-(--bg-raised) border border-(--border-color) text-[12px] pointer-events-none"
            style={{ left: `${(x(hp.t) / W) * 100}%`, transform: x(hp.t) > W / 2 ? 'translateX(-105%)' : 'translateX(5%)' }}
          >
            <b>{pct(hp.p)}</b> · {new Date(hp.t).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
          </div>
        )}
        {loading && !points.length && !down && <div className="absolute inset-0 grid place-items-center text-[13px] text-(--text-secondary)">Loading price history…</div>}
        {!loading && !points.length && !down && (
          <div className="absolute inset-0 grid place-items-center text-[13px] text-(--text-secondary)">No trades in this range.</div>
        )}
      </div>

      {pin && <MoveLine m={pin} />}

      {!compact && (
        <div className="text-[12px] text-(--text-secondary)">
          {moves.length ? (
            <>
              <div className="mb-1">
                Dots are headlines about this market (green points to Yes, red to No, grey context). Price move in the 6h after each (* = less than 6h of data so far):
              </div>
              <div className="flex flex-col gap-1">
                {biggest.map((m, i) => (
                  <MoveLine key={i} m={m} />
                ))}
              </div>
            </>
          ) : (
            'No matched headline falls inside this range yet. Polymarket publishes price history, not liquidity history, so liquidity is shown as today’s number.'
          )}
        </div>
      )}
    </div>
  );
}

function MoveLine({ m }: { m: NewsMove<MatchedNews> }) {
  const big = Math.abs(m.move) >= 0.03;
  return (
    <a
      href={m.item.item.url}
      target="_blank"
      rel="noopener noreferrer"
      className="flex items-baseline gap-2 text-[12px] hover:text-(--accent)"
    >
      <span
        className={`shrink-0 w-[70px] text-right font-bold ${m.move > 0 ? 'value-up' : m.move < 0 ? 'value-down' : ''}`}
        style={big ? undefined : { opacity: 0.7 }}
      >
        {pts(m.move)}
        {m.partial ? '*' : ''}
      </span>
      <span className="w-2 h-2 rounded-full shrink-0 self-center" style={{ background: DIR_COLOR[m.item.hint.direction] }} />
      <span className="line-clamp-1 text-(--text-primary)">{m.item.item.title}</span>
    </a>
  );
}
