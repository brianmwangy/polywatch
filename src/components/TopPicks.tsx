'use client';

import { useEffect, useMemo, useState } from 'react';
import { BANDS } from '@/lib/rank';
import { MIN_PICK_LIQUIDITY, PICK_BUFFER, shortlist, type Pick, type RowTier } from '@/lib/shortlist';
import { watchlist } from '@/lib/watchlists';
import { cents, closesIn, pct, pts, usd } from '@/lib/format';
import type { Estimate, NewsResponse, PwEvent } from '@/lib/types';
import { useFeed, usePickMemory, type PickChange } from '@/lib/hooks';
import { matchNews, type MatchedNews } from '@/lib/signals';
import { DirChip, TallyLine } from './MarketNews';
import StarButton from './StarButton';
import { nairobi } from './FreshnessNote';

const TIER: Record<RowTier, { label: string; color: string; help: string }> = {
  backed: { label: 'EVIDENCE-BACKED', color: 'var(--green)', help: 'A current PolyWatch read puts the favourite 3+ points above its price, with medium or high confidence, consistent with related markets.' },
  watch: { label: 'WATCH', color: 'var(--amber)', help: 'PolyWatch agrees with the price, but by less than 3 points: not enough edge to act on.' },
  insufficient: { label: 'INSUFFICIENT EVIDENCE', color: 'var(--text-secondary)', help: 'No PolyWatch read yet, low confidence, or runs that disagree.' },
  contradictory: { label: 'CONTRADICTORY', color: 'var(--red)', help: 'PolyWatch is below the price, or its estimate contradicts a related market.' },
  stale: { label: 'STALE ANALYSIS', color: 'var(--text-secondary)', help: "PolyWatch's read is stale, invalidated by a price move, or pending review." },
};

function PickCard({ p, rank, now, onOpen, news }: { p: Pick; rank: number; now: number; onOpen: () => void; news: MatchedNews[] }) {
  const lead = news[0];
  const t = TIER[p.tier];
  const multi = p.event.markets.length > 1;
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={e => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onOpen())}
      className="panel text-left p-3 flex flex-col gap-1.5 hover:border-(--accent) min-w-0 cursor-pointer"
    >
      <div className="flex items-center gap-2 text-[12px]">
        <span className="font-bold text-(--accent)">#{rank}</span>
        <span className="font-bold tracking-[1px]" style={{ color: t.color }} title={t.help}>
          {t.label}
        </span>
        <span className="ml-auto text-(--text-secondary)">{watchlist(p.event.watchlist)?.label}</span>
        <StarButton event={p.event} market={p.market} />
      </div>
      <div className="text-[14px] font-bold leading-snug line-clamp-2">{multi ? `${p.market.label} · ${p.event.title}` : p.event.title}</div>
      <div className="flex items-baseline gap-2">
        <span className="text-[20px] font-bold">
          {p.side} {cents(p.price)}
        </span>
        <span className="text-[13px] text-(--green)">pays +{pct(p.payoff)}</span>
      </div>
      <div className="text-[13px]">
        {p.pwChance === null ? (
          <span className="text-(--text-secondary)">PolyWatch: no read yet</span>
        ) : (
          <>
            PolyWatch <b>{pct(p.pwChance)}</b>{' '}
            <span style={{ color: (p.edge ?? 0) > 0 ? 'var(--green)' : undefined }}>({pts(p.edge ?? 0)})</span>
            {p.confidence && <span className="text-(--text-secondary)"> · {p.confidence}</span>}
          </>
        )}
      </div>
      {p.fresh && (
        <div className="text-[11px] text-(--text-secondary)">
          Read {nairobi(p.fresh.analysedAt)} Nairobi, when {p.side} was {Math.round((p.side.toLowerCase() === 'no' ? 1 - p.fresh.priceAtRun : p.fresh.priceAtRun) * 100)}¢
        </div>
      )}
      {p.rationale && <div className="text-[12px] text-(--text-secondary) line-clamp-3">{p.rationale}</div>}
      <div className="text-[12px] border-t border-(--border-color) pt-1.5 mt-0.5">
        {lead ? (
          <>
            <div className="text-(--text-secondary) mb-0.5">
              News: <TallyLine matches={news} />
            </div>
            <div className="flex items-start gap-1.5">
              <DirChip dir={lead.hint.direction} strong={lead.hint.strong} />
              <span className="line-clamp-2">{lead.item.title}</span>
            </div>
          </>
        ) : (
          <span className="text-(--text-secondary)">No headline names this market yet.</span>
        )}
      </div>
      <div className="mt-auto flex gap-3 text-[12px] text-(--text-secondary)">
        <span>closes {closesIn(p.market.endDate, now)}</span>
        <span>liq {usd(p.market.liquidity)}</span>
      </div>
    </div>
  );
}

export default function TopPicks({
  events,
  estimates,
  now,
  days,
  stale,
  ready,
  onOpen,
}: {
  events: PwEvent[];
  estimates: Map<string, Estimate>;
  now: number;
  days: number;
  stale: boolean;
  /** Markets and PolyWatch's read have both loaded: only then is a change of picks real. */
  ready: boolean;
  onOpen: (e: PwEvent) => void;
}) {
  const [bandId, setBandId] = useState(BANDS[0].id);
  const [showAll, setShowAll] = useState(false);
  const band = (BANDS.find(b => b.id === bandId) ?? BANDS[0]).band;
  const { memory, save } = usePickMemory(`${bandId}:${days}d`);
  const incumbents = memory?.ids;
  const s = useMemo(() => shortlist(events, estimates, now, days, { band, incumbents }), [events, estimates, now, days, band, incumbents]);
  const pickIds = s.picks.map(p => p.market.id).join(',');
  useEffect(() => {
    if (!ready || events.length === 0) return;
    if (memory && memory.ids.join(',') === pickIds) return;
    const labelOf = (p: (typeof s.picks)[number]) => (p.event.markets.length > 1 ? `${p.market.label} · ${p.event.title}` : p.event.title);
    const labels: Record<string, string> = Object.fromEntries(s.picks.map(p => [p.market.id, labelOf(p)]));
    const at = new Date().toISOString();
    if (!memory) return save({ ids: s.picks.map(p => p.market.id), labels, at });
    const added: PickChange[] = s.picks.filter(p => !memory.ids.includes(p.market.id)).map(p => ({ marketId: p.market.id, label: labels[p.market.id] }));
    const dropped: PickChange[] = s.dropped.map(d => ({ marketId: d.marketId, label: memory.labels[d.marketId] ?? d.marketId, reason: d.reason }));
    save({ ids: s.picks.map(p => p.market.id), labels, at, change: added.length || dropped.length ? { at, added, dropped } : memory.change });
  }, [ready, events.length, memory, pickIds, s, save]);
  const change = memory?.change;
  const counts = s.all.reduce<Partial<Record<RowTier, number>>>((c, p) => ({ ...c, [p.tier]: (c[p.tier] ?? 0) + 1 }), {});
  const feed = useFeed<NewsResponse>('/api/news', 300_000);
  const pickNews = useMemo(
    () => new Map(s.picks.map(p => [p.market.id, matchNews(feed.data?.items ?? [], p.event, p.market, now, 6)])),
    [s.picks, feed.data, now],
  );

  return (
    <section className="flex flex-col gap-2" aria-label="Top picks">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[14px] font-bold tracking-[2px]">QUALIFIED OPPORTUNITIES ({s.picks.length})</span>
        <select
          value={bandId}
          onChange={e => setBandId(e.target.value)}
          className="bg-(--bg-panel) border border-(--border-color) rounded-md px-2 py-1 text-[13px]"
          aria-label="Favourite price band"
        >
          {BANDS.map(b => (
            <option key={b.id} value={b.id}>
              {b.label}
            </option>
          ))}
        </select>
        <span className="text-[12px] text-(--text-secondary)">
          {s.candidates} favourites in the band · {counts.backed ?? 0} evidence-backed · {counts.watch ?? 0} watch · {counts.insufficient ?? 0} insufficient · {counts.contradictory ?? 0} contradictory · {counts.stale ?? 0} stale · one per event, two per watchlist
        </span>
      </div>
      {stale && (
        <div role="alert" className="panel px-3 py-1.5 text-[13px]" style={{ color: 'var(--amber)' }}>
          PolyWatch&apos;s latest run is older than one schedule cycle: every read is stale, so nothing qualifies until the next run.
        </div>
      )}
      {change && (change.added.length > 0 || change.dropped.length > 0) && (
        <div className="panel px-3 py-2 text-[13px] flex flex-col gap-0.5">
          <span className="text-[12px] font-bold tracking-[1px] text-(--text-secondary)">
            LAST CHANGE TO THESE PICKS · {new Date(change.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}
          </span>
          {change.dropped.map(d => (
            <span key={`d${d.marketId}`}>
              <b style={{ color: 'var(--red)' }}>OUT</b> {d.label}: {d.reason}
            </span>
          ))}
          {change.added.map(a => (
            <span key={`a${a.marketId}`}>
              <b style={{ color: 'var(--green)' }}>IN</b> {a.label}
            </span>
          ))}
        </div>
      )}
      {s.picks.length === 0 ? (
        <div className="panel px-3 py-3 text-[14px] text-(--text-secondary)">
          No qualified opportunity right now: no favourite in this band has a current, evidence-backed PolyWatch read with 3+ points of edge. That is a valid answer; the band table below shows where each market stands.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5 gap-2">
          {s.picks.map((p, i) => (
            <PickCard key={p.market.id} p={p} rank={i + 1} now={now} onOpen={() => onOpen(p.event)} news={pickNews.get(p.market.id) ?? []} />
          ))}
        </div>
      )}
      {s.all.length > 0 && (
        <details className="panel" open={showAll} onToggle={e => setShowAll((e.target as HTMLDetailsElement).open)}>
          <summary className="px-3 py-2 text-[13px] font-bold tracking-[1px] cursor-pointer">
            ALL {s.all.length} FAVOURITES IN THE BAND, BY CLASS
          </summary>
          <div className="overflow-x-auto">
            <table className="w-full text-[14px]">
              <thead className="text-[12px] text-(--text-secondary) text-left">
                <tr className="border-y border-(--border-color)">
                  <th className="px-3 py-1.5 font-normal">CLASS</th>
                  <th className="px-3 py-1.5 font-normal">MARKET</th>
                  <th className="px-3 py-1.5 font-normal text-right">FAVOURITE</th>
                  <th className="px-3 py-1.5 font-normal text-right">PAYS</th>
                  <th className="px-3 py-1.5 font-normal text-right">POLYWATCH</th>
                  <th className="px-3 py-1.5 font-normal text-right">EDGE</th>
                  <th className="px-3 py-1.5 font-normal text-right">LIQUIDITY</th>
                  <th className="px-3 py-1.5 font-normal text-right">CLOSES</th>
                </tr>
              </thead>
              <tbody>
                {s.all.map(p => (
                  <tr key={p.market.id} className="data-row cursor-pointer" onClick={() => onOpen(p.event)}>
                    <td className="px-3 py-1.5 text-[12px] font-bold" style={{ color: TIER[p.tier].color }} title={TIER[p.tier].help}>
                      {TIER[p.tier].label}
                      {s.picks.includes(p) && <span className="text-(--accent)"> · PICK</span>}
                      <div className="font-normal text-(--text-secondary) max-w-[260px] whitespace-normal">{p.reason}</div>
                    </td>
                    <td className="px-3 py-1.5 max-w-[460px] truncate">
                      {p.event.markets.length > 1 ? <b>{p.market.label}</b> : null}
                      {p.event.markets.length > 1 ? ' · ' : ''}
                      {p.event.title}
                    </td>
                    <td className="px-3 py-1.5 text-right font-bold">
                      {p.side} {cents(p.price)}
                    </td>
                    <td className="px-3 py-1.5 text-right text-(--green)">+{pct(p.payoff)}</td>
                    <td className="px-3 py-1.5 text-right">{p.pwChance === null ? '—' : pct(p.pwChance)}</td>
                    <td className="px-3 py-1.5 text-right" style={{ color: p.edge === null ? undefined : p.edge > 0 ? 'var(--green)' : 'var(--red)' }}>
                      {p.edge === null ? '—' : pts(p.edge)}
                    </td>
                    <td className="px-3 py-1.5 text-right">{usd(p.market.liquidity)}</td>
                    <td className="px-3 py-1.5 text-right">{closesIn(p.market.endDate, now)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
      <details className="text-[12px] text-(--text-secondary)">
        <summary className="cursor-pointer font-bold tracking-[1px]">HOW AN OPPORTUNITY QUALIFIES</summary>
        <p className="pt-1">
        The band is a filter, not evidence. An opportunity is a favourite in the band with at least {usd(MIN_PICK_LIQUIDITY)} liquidity and a current
        PolyWatch read (blended over the last 3 runs) that puts it 3+ points above its price with medium or high confidence, consistent with related
        markets; ranked by expected return per $1, weighted by confidence. The list can be empty. One you have seen keeps its seat until it leaves the
        band by more than {Math.round(PICK_BUFFER * 100)}¢ or stops qualifying, and the reason is shown.
        </p>
      </details>
      <p className="text-[12px] text-(--text-secondary)">Advisory only: PolyWatch never places bets.</p>
    </section>
  );
}
