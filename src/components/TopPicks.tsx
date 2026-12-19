'use client';

import { useMemo, useState } from 'react';
import { BANDS } from '@/lib/rank';
import { MIN_PICK_LIQUIDITY, shortlist, type Pick, type PickTier } from '@/lib/shortlist';
import { watchlist } from '@/lib/watchlists';
import { cents, closesIn, pct, pts, usd } from '@/lib/format';
import type { Estimate, PwEvent } from '@/lib/types';

const TIER: Record<PickTier, { label: string; color: string; help: string }> = {
  backed: { label: 'BACKED', color: 'var(--green)', help: 'PolyWatch puts the favourite 5+ points above its price, with medium or high confidence.' },
  agrees: { label: 'AGREES', color: 'var(--amber)', help: 'PolyWatch is at or above the price, but by less than 5 points or with low confidence.' },
  unread: { label: 'NO READ', color: 'var(--text-secondary)', help: 'No PolyWatch read for this market yet: market numbers only. Run the analysts first.' },
};

function PickCard({ p, rank, now, onOpen }: { p: Pick; rank: number; now: number; onOpen: () => void }) {
  const t = TIER[p.tier];
  const multi = p.event.markets.length > 1;
  return (
    <button type="button" onClick={onOpen} className="panel text-left p-3 flex flex-col gap-1.5 hover:border-(--accent) min-w-0">
      <div className="flex items-center gap-2 text-[10px]">
        <span className="font-bold text-(--accent)">#{rank}</span>
        <span className="font-bold tracking-[1px]" style={{ color: t.color }} title={t.help}>
          {t.label}
        </span>
        <span className="ml-auto text-(--text-secondary)">{watchlist(p.event.watchlist)?.label}</span>
      </div>
      <div className="text-[12px] font-bold leading-snug line-clamp-2">{multi ? `${p.market.label} · ${p.event.title}` : p.event.title}</div>
      <div className="flex items-baseline gap-2">
        <span className="text-[18px] font-bold">
          {p.side} {cents(p.price)}
        </span>
        <span className="text-[11px] text-(--green)">pays +{pct(p.payoff)}</span>
      </div>
      <div className="text-[11px]">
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
      {p.rationale && <div className="text-[10px] text-(--text-secondary) line-clamp-3">{p.rationale}</div>}
      <div className="mt-auto flex gap-3 text-[10px] text-(--text-secondary)">
        <span>closes {closesIn(p.market.endDate, now)}</span>
        <span>liq {usd(p.market.liquidity)}</span>
      </div>
    </button>
  );
}

export default function TopPicks({
  events,
  estimates,
  now,
  days,
  stale,
  onOpen,
}: {
  events: PwEvent[];
  estimates: Map<string, Estimate>;
  now: number;
  days: number;
  stale: boolean;
  onOpen: (e: PwEvent) => void;
}) {
  const [bandId, setBandId] = useState(BANDS[0].id);
  const band = (BANDS.find(b => b.id === bandId) ?? BANDS[0]).band;
  const s = useMemo(() => shortlist(events, estimates, now, days, { band }), [events, estimates, now, days, band]);
  const backed = s.picks.filter(p => p.tier === 'backed').length;

  return (
    <section className="flex flex-col gap-2" aria-label="Top picks">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[12px] font-bold tracking-[2px]">TOP {s.picks.length || ''} PICKS</span>
        <select
          value={bandId}
          onChange={e => setBandId(e.target.value)}
          className="bg-(--bg-panel) border border-(--border-color) rounded-md px-2 py-1 text-[11px]"
          aria-label="Favourite price band"
        >
          {BANDS.map(b => (
            <option key={b.id} value={b.id}>
              {b.label}
            </option>
          ))}
        </select>
        <span className="text-[10px] text-(--text-secondary)">
          {s.candidates} favourites in the band · {backed} backed by PolyWatch · {s.against} left out (PolyWatch below the price) · one per event, two
          per watchlist
        </span>
      </div>
      {stale && (
        <div role="alert" className="panel px-3 py-1.5 text-[11px]" style={{ color: 'var(--amber)' }}>
          PolyWatch&apos;s read is older than one schedule cycle: BACKED / AGREES use stale estimates against live prices.
        </div>
      )}
      {s.picks.length === 0 ? (
        <div className="panel px-3 py-3 text-[12px] text-(--text-secondary)">
          No favourite in this band passes the filters right now. Try another band, or a longer window.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5 gap-2">
          {s.picks.map((p, i) => (
            <PickCard key={p.market.id} p={p} rank={i + 1} now={now} onOpen={() => onOpen(p.event)} />
          ))}
        </div>
      )}
      <p className="text-[10px] text-(--text-secondary)">
        Picks are favourites priced in the band with at least {usd(MIN_PICK_LIQUIDITY)} liquidity, ranked BACKED first, then AGREES, then NO READ, and within
        each by expected return per $1 at PolyWatch&apos;s probability, weighted by confidence. Advisory only: PolyWatch never places bets.
      </p>
    </section>
  );
}
