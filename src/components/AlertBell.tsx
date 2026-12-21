'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { AlertsResponse, NewsAlert } from '@/lib/alerts';
import { ago, pct } from '@/lib/format';
import { useFeed, useFocus, useNow, usePortfolio } from '@/lib/hooks';
import { DirChip } from './MarketNews';

const SEEN_KEY = 'polywatch-alerts-seen';
const NOTIFY_KEY = 'polywatch-alerts-notify';
const POLL_MS = 180_000;

const REASON: Record<string, string> = { focus: '★ focus', position: 'position', pick: 'top pick', leak: 'LEAK WATCH' };

function readSeen(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(SEEN_KEY) ?? '[]'));
  } catch {
    return new Set();
  }
}
function writeSeen(ids: Iterable<string>) {
  try {
    localStorage.setItem(SEEN_KEY, JSON.stringify([...ids].slice(-500)));
  } catch {
    /* private mode */
  }
}

/** A short two-tone beep (Web Audio), only after the person turned desktop alerts on. */
function beep() {
  try {
    const ctx = new AudioContext();
    [880, 660].forEach((f, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = f;
      g.gain.value = 0.08;
      o.connect(g).connect(ctx.destination);
      o.start(ctx.currentTime + i * 0.18);
      o.stop(ctx.currentTime + i * 0.18 + 0.15);
    });
  } catch {
    /* no audio */
  }
}

const subscribeNone = () => () => {};

export default function AlertBell() {
  const now = useNow(60_000);
  const focus = useFocus();
  const { positions } = usePortfolio();
  const [open, setOpen] = useState(false);
  const [seen, setSeen] = useState<Set<string>>(() => new Set());
  const [notify, setNotify] = useState(false);
  const mounted = useSyncExternalStore(subscribeNone, () => true, () => false);
  const box = useRef<HTMLDivElement>(null);

  const url = useMemo(() => {
    const f = focus.items.map(i => i.marketId).join(',');
    const p = [...new Set(positions.map(x => x.marketId))].join(',');
    return `/api/alerts?focus=${f}&positions=${p}`;
  }, [focus.items, positions]);
  const { data, error } = useFeed<AlertsResponse>(mounted ? url : null, POLL_MS);
  const alerts = useMemo(() => data?.alerts ?? [], [data]);
  const unseen = alerts.filter(a => !seen.has(a.id));
  const high = unseen.filter(a => a.severity === 'high').length;

  // Load what was seen and the notify choice once on the client.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reading browser storage after mount
    setSeen(readSeen());
    setNotify(localStorage.getItem(NOTIFY_KEY) === 'on' && typeof Notification !== 'undefined' && Notification.permission === 'granted');
  }, []);

  // New HIGH alerts: desktop notification + beep, once each, only if turned on.
  const notified = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!notify) return;
    const fresh = alerts.filter(a => a.severity === 'high' && !seen.has(a.id) && !notified.current.has(a.id));
    if (!fresh.length) return;
    fresh.forEach(a => notified.current.add(a.id));
    const a = fresh[0];
    try {
      new Notification(`PolyWatch: ${a.hint.direction === 'yes' ? '→ YES' : '→ NO'} · ${a.label === a.eventTitle ? a.eventTitle : a.label}`, {
        body: `${a.item.title}${fresh.length > 1 ? ` (+${fresh.length - 1} more)` : ''}`,
        tag: 'polywatch-alert',
      });
    } catch {
      /* notifications unavailable */
    }
    beep();
  }, [alerts, notify, seen]);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => box.current && !box.current.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDoc);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const markAllSeen = () => {
    const next = new Set([...seen, ...alerts.map(a => a.id)]);
    setSeen(next);
    writeSeen(next);
  };
  const toggleNotify = async () => {
    if (notify) {
      setNotify(false);
      localStorage.setItem(NOTIFY_KEY, 'off');
      return;
    }
    if (typeof Notification === 'undefined') return;
    const perm = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
    const on = perm === 'granted';
    setNotify(on);
    localStorage.setItem(NOTIFY_KEY, on ? 'on' : 'off');
  };

  const down = Boolean(error) || data?.sourceOk === false;
  return (
    <div className="relative" ref={box}>
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        aria-expanded={open}
        aria-label={`News alerts: ${unseen.length} new${high ? `, ${high} high` : ''}`}
        title="News alerts"
        className="relative h-9 min-w-9 px-2 flex items-center justify-center gap-1 rounded-md border text-[13px] font-bold"
        style={{
          borderColor: high ? 'var(--red)' : 'var(--border-color)',
          color: high ? 'var(--red)' : unseen.length ? 'var(--amber)' : 'var(--text-secondary)',
          boxShadow: high ? '0 0 12px rgba(255,51,102,0.35)' : undefined,
        }}
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
          <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
        </svg>
        {unseen.length > 0 && <span>{unseen.length}</span>}
        {down && <span title="Some feeds failed: alerts may be missing">!</span>}
      </button>
      {open && (
        <div className="absolute right-0 mt-2 w-[min(92vw,460px)] max-h-[70vh] overflow-y-auto panel z-50 shadow-xl">
          <div className="flex items-center gap-2 px-3 py-2 border-b border-(--border-color)">
            <span className="text-[13px] font-bold tracking-[1px]">NEWS ALERTS</span>
            <span className="text-[12px] text-(--text-secondary)">{data ? `${data.targets} markets watched` : ''}</span>
            <button type="button" onClick={markAllSeen} className="ml-auto text-[12px] text-(--text-secondary) hover:text-(--accent)">
              MARK ALL READ
            </button>
          </div>
          {down && (
            <div className="px-3 py-1.5 text-[12px]" style={{ color: 'var(--red)' }}>
              FEED PROBLEM: {error ?? data?.error}. Alerts may be missing.
            </div>
          )}
          <div className="px-3 py-1.5 text-[12px] text-(--text-secondary) border-b border-(--border-color)">
            Strong, direct headlines from the last 24h on your ★ focus markets, paper positions and Top picks, plus hard leaks (a model found in code, an API or a catalogue; leaked documents; filings; top-outlet scoops; leak trackers) on any market. Direction is a keyword read.{' '}
            <button type="button" onClick={toggleNotify} className="underline hover:text-(--accent)">
              Desktop alerts: {notify ? 'ON' : 'OFF'}
            </button>
          </div>
          {alerts.length === 0 ? (
            <div className="px-3 py-3 text-[13px] text-(--text-secondary)">
              {data ? 'No strong, direct news on your priority markets right now.' : 'Checking…'}
            </div>
          ) : (
            <ul>
              {alerts.map((a: NewsAlert) => (
                <li key={a.id} className="data-row" style={!seen.has(a.id) ? { background: 'rgba(var(--accent-rgb),0.06)' } : undefined}>
                  <div className="flex items-center gap-1.5 text-[11px] mb-0.5">
                    <span className="font-bold" style={{ color: a.severity === 'high' ? 'var(--red)' : 'var(--amber)' }}>
                      {a.severity === 'high' ? 'HIGH' : 'WATCH'}
                    </span>
                    <DirChip dir={a.hint.direction} strong={a.hint.strong} />
                    <span className="text-(--text-secondary) truncate">{a.reasons.map(r => REASON[r]).join(' · ')}</span>
                    <span className="ml-auto text-(--text-secondary) shrink-0">{ago(a.item.publishedAt, now)}</span>
                  </div>
                  <Link href={`/?open=${a.eventId}`} onClick={() => setOpen(false)} className="block text-[13px] font-bold hover:text-(--accent)">
                    {a.label === a.eventTitle ? a.eventTitle : `${a.label} · ${a.eventTitle}`} <span className="font-normal">({pct(a.yes)} Yes)</span>
                  </Link>
                  <a href={a.item.url} target="_blank" rel="noopener noreferrer" className="block text-[13px] leading-snug hover:text-(--accent)">
                    {a.item.title}
                  </a>
                  <div className="text-[11px] text-(--text-secondary)">
                    {a.hint.reason} · {a.item.publisher ?? a.item.source}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
