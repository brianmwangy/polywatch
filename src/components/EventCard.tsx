'use client';

/* eslint-disable @next/next/no-img-element -- Polymarket images come from many hosts; next/image would need each one allow-listed. */

import type { Estimate, PwEvent } from '@/lib/types';
import EstimateBadge from './EstimateBadge';
import { watchlist } from '@/lib/watchlists';
import { cents, closesIn, pct, pts, usd } from '@/lib/format';

function probColor(p: number) {
  return p >= 0.7 ? 'var(--green)' : p >= 0.35 ? 'var(--amber)' : 'var(--red)';
}

function Gauge({ p }: { p: number }) {
  // Half-circle "chance" meter, as on Polymarket's binary cards.
  const r = 22;
  const len = Math.PI * r;
  return (
    <svg width="56" height="32" viewBox="0 0 56 32" aria-hidden="true">
      <path d={`M6 30 A${r} ${r} 0 0 1 50 30`} fill="none" stroke="rgba(var(--tint-rgb),0.12)" strokeWidth="5" strokeLinecap="round" />
      <path
        d={`M6 30 A${r} ${r} 0 0 1 50 30`}
        fill="none"
        stroke={probColor(p)}
        strokeWidth="5"
        strokeLinecap="round"
        strokeDasharray={`${len * p} ${len}`}
      />
    </svg>
  );
}

function Change({ v }: { v: number | null }) {
  if (v === null || Math.abs(v) < 0.005) return null;
  return <span className={`text-[12px] ${v > 0 ? 'value-up' : 'value-down'}`}>{pts(v)}</span>;
}

export default function EventCard({
  event,
  now,
  onOpen,
  estimates,
}: {
  event: PwEvent;
  now: number;
  onOpen: (e: PwEvent) => void;
  estimates?: Map<string, Estimate>;
}) {
  const wl = watchlist(event.watchlist);
  const soon = Date.parse(event.closesAt) - now < 3 * 86_400_000;
  const top = event.markets.slice(0, 3);
  const single = event.binary ? event.markets[0] : null;

  return (
    <button
      type="button"
      onClick={() => onOpen(event)}
      className="card text-left p-3 flex flex-col gap-3 h-full w-full"
      aria-label={`${event.title}. Open details`}
    >
      <div className="flex items-start gap-3">
        {event.image ? (
          <img src={event.image} alt="" className="w-10 h-10 rounded-md object-cover shrink-0 bg-(--bg-raised)" loading="lazy" />
        ) : (
          <div className="w-10 h-10 rounded-md shrink-0 bg-(--bg-raised)" />
        )}
        <div className="flex-1 min-w-0 text-[15px] font-bold leading-snug line-clamp-3">{event.title}</div>
        {single && (
          <div className="shrink-0 flex flex-col items-center -mt-1">
            <Gauge p={single.yes} />
            <div className="text-[15px] font-bold -mt-1" style={{ color: probColor(single.yes) }}>
              {pct(single.yes)}
            </div>
            <div className="text-[11px] text-(--text-secondary)">chance</div>
          </div>
        )}
      </div>

      {single && estimates?.get(single.id) && (
        <div>
          <EstimateBadge est={estimates.get(single.id) as Estimate} yes={single.yes} />
        </div>
      )}

      {single ? (
        <div className="grid grid-cols-2 gap-2 mt-auto">
          <span className="chip-yes rounded-md py-1.5 text-center text-[14px] font-bold">Yes {cents(single.yes)}</span>
          <span className="chip-no rounded-md py-1.5 text-center text-[14px] font-bold">No {cents(1 - single.yes)}</span>
        </div>
      ) : (
        <div className="flex flex-col gap-1.5 mt-auto">
          {top.map(m => (
            <div key={m.id} className="flex items-center gap-2 text-[14px]">
              <span className="flex-1 min-w-0 truncate">{m.label}</span>
              {estimates?.get(m.id) && <EstimateBadge est={estimates.get(m.id) as Estimate} yes={m.yes} compact />}
              <Change v={m.change24h} />
              <span className="font-bold w-10 text-right">{pct(m.yes)}</span>
              <span className="chip-yes rounded px-1.5 py-0.5 text-[12px] font-bold">Yes</span>
              <span className="chip-no rounded px-1.5 py-0.5 text-[12px] font-bold">No</span>
            </div>
          ))}
          {event.markets.length > 3 && (
            <div className="text-[12px] text-(--text-secondary)">+{event.markets.length - 3} more closing in window</div>
          )}
        </div>
      )}

      <div className="flex items-center gap-2 text-[12px] text-(--text-secondary) border-t border-(--border-color) pt-2">
        <span className="px-1.5 py-0.5 rounded bg-(--bg-raised) text-(--accent) truncate max-w-[45%]">{wl?.label}</span>
        <span>{usd(event.volume24hr)} 24h</span>
        <span className="ml-auto" style={soon ? { color: 'var(--amber)' } : undefined}>
          closes {closesIn(event.closesAt, now)}
        </span>
      </div>
    </button>
  );
}
