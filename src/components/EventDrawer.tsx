'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { PwEvent, PwMarket } from '@/lib/types';
import { watchlist } from '@/lib/watchlists';
import { cents, closesIn, pct, polymarketUrl, pts, usd } from '@/lib/format';
import { useFeed, useNow, usePortfolio } from '@/lib/hooks';
import { eventQuery } from '@/lib/query';
import MarketNews from './MarketNews';
import StarButton from './StarButton';
import { matchNews } from '@/lib/signals';
import type { Estimate, NewsResponse } from '@/lib/types';
import EstimateBadge from './EstimateBadge';

function LogPosition({ event, market, onDone }: { event: PwEvent; market: PwMarket; onDone: () => void }) {
  const { add } = usePortfolio();
  const [outcome, setOutcome] = useState(market.outcomes[0]?.label ?? 'Yes');
  const priceOf = (o: string) => market.outcomes.find(x => x.label === o)?.price ?? 0;
  const [price, setPrice] = useState(() => (priceOf(outcome) * 100).toFixed(1));
  const [stake, setStake] = useState('10');
  const [note, setNote] = useState('');

  const p = parseFloat(price) / 100;
  const s = parseFloat(stake);
  const valid = p > 0 && p < 1 && s > 0;
  const shares = valid ? s / p : 0;

  return (
    <form
      className="mt-2 p-3 rounded-md bg-(--bg-raised) flex flex-col gap-2 text-[13px]"
      onSubmit={e => {
        e.preventDefault();
        if (!valid) return;
        add({
          marketId: market.id,
          eventSlug: event.slug,
          title: event.markets.length > 1 ? `${event.title} · ${market.label}` : market.question,
          outcome,
          entryPrice: p,
          shares,
          ...(note.trim() ? { note: note.trim() } : {}),
        });
        onDone();
      }}
    >
      <div className="font-bold text-(--accent) tracking-[1px]">LOG PAPER POSITION</div>
      <div className="flex gap-2">
        {market.outcomes.map(o => (
          <button
            key={o.label}
            type="button"
            onClick={() => {
              setOutcome(o.label);
              setPrice((o.price * 100).toFixed(1));
            }}
            className={`flex-1 rounded-md py-1.5 font-bold ${o.label.toLowerCase() === 'no' ? 'chip-no' : 'chip-yes'} ${
              outcome === o.label ? 'ring-1 ring-current' : 'opacity-70'
            }`}
            aria-pressed={outcome === o.label}
          >
            {o.label} {cents(o.price)}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label className="flex flex-col gap-1">
          <span className="text-(--text-secondary)">Entry price (¢)</span>
          <input
            inputMode="decimal"
            value={price}
            onChange={e => setPrice(e.target.value)}
            className="bg-(--bg-panel) border border-(--border-color) rounded px-2 py-1"
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-(--text-secondary)">Stake ($)</span>
          <input
            inputMode="decimal"
            value={stake}
            onChange={e => setStake(e.target.value)}
            className="bg-(--bg-panel) border border-(--border-color) rounded px-2 py-1"
          />
        </label>
      </div>
      <input
        placeholder="Why? (optional: the news or signal behind it)"
        value={note}
        onChange={e => setNote(e.target.value)}
        className="bg-(--bg-panel) border border-(--border-color) rounded px-2 py-1"
      />
      <div className="flex items-center justify-between text-(--text-secondary)">
        <span>
          {valid ? `${shares.toFixed(1)} shares · pays ${usd(shares, false)} if ${outcome}` : 'Enter a price between 0 and 100¢'}
        </span>
        <button
          type="submit"
          disabled={!valid}
          className="px-3 py-1.5 rounded-md bg-(--accent) text-(--on-accent) font-bold disabled:opacity-40"
        >
          Add to portfolio
        </button>
      </div>
    </form>
  );
}

export default function EventDrawer({
  event,
  onClose,
  estimates,
}: {
  event: PwEvent;
  onClose: () => void;
  estimates?: Map<string, Estimate>;
}) {
  const [logging, setLogging] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const now = useNow();
  // News is matched per market: pick which outcome to read about (default: the likeliest).
  const [newsFor, setNewsFor] = useState(() => [...event.markets].sort((a, b) => b.yes - a.yes)[0]?.id ?? '');
  const market = event.markets.find(m => m.id === newsFor) ?? event.markets[0];
  const entityLabel = market && !event.binary && !/\$|\d/.test(market.label) ? market.label : '';
  const query = eventQuery(event.title, entityLabel);
  const news = useFeed<NewsResponse>(query ? `/api/news?q=${encodeURIComponent(query)}` : null, 300_000);
  const wlNews = useFeed<NewsResponse>(`/api/news?watchlist=${event.watchlist}`, 300_000);
  const matches = useMemo(() => {
    if (!market) return [];
    const seen = new Set<string>();
    const pool = [...(news.data?.items ?? []), ...(wlNews.data?.items ?? [])].filter(n => !seen.has(n.url) && Boolean(seen.add(n.url)));
    return matchNews(pool, event, market, now, 10);
  }, [news.data, wlNews.data, event, market, now]);
  const wl = watchlist(event.watchlist);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-40 flex justify-end" role="dialog" aria-modal="true" aria-label={event.title}>
      <div className="absolute inset-0 bg-black/50" onClick={onClose} />
      <aside className="relative w-full max-w-xl h-full overflow-y-auto bg-(--bg-secondary) border-l border-(--border-color) p-4 flex flex-col gap-4">
        <div className="flex items-start gap-3">
          <div className="flex-1">
            <div className="text-[12px] text-(--accent) tracking-[1.5px] mb-1">{wl?.label.toUpperCase()}</div>
            <h2 className="text-lg font-bold leading-snug">{event.title}</h2>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            className="px-2 py-1 rounded-md border border-(--border-color) text-[13px] text-(--text-secondary) hover:text-(--accent)"
          >
            CLOSE
          </button>
        </div>

        <div className="grid grid-cols-3 gap-2 text-center text-[13px]">
          <div className="panel p-2">
            <div className="text-(--text-secondary) text-[11px]">24H VOLUME</div>
            <div className="font-bold">{usd(event.volume24hr)}</div>
          </div>
          <div className="panel p-2">
            <div className="text-(--text-secondary) text-[11px]">LIQUIDITY</div>
            <div className="font-bold">{usd(event.liquidity)}</div>
          </div>
          <div className="panel p-2">
            <div className="text-(--text-secondary) text-[11px]">FIRST CLOSE</div>
            <div className="font-bold">{closesIn(event.closesAt, now)}</div>
          </div>
        </div>

        {saved && (
          <div className="text-[13px] px-3 py-2 rounded-md chip-yes" role="status">
            Logged in your portfolio: {saved}
          </div>
        )}

        <div className="panel">
          <div className="panel-header">MARKETS CLOSING IN WINDOW ({event.markets.length})</div>
          {event.markets.map(m => (
            <div key={m.id} className="data-row">
              <div className="flex items-center gap-2">
                <div className="flex-1 min-w-0">
                  <div className="text-[14px] leading-tight">{m.label}</div>
                  <div className="text-[12px] text-(--text-secondary) mt-0.5">
                    closes {closesIn(m.endDate, now)} · {usd(m.volume)} vol
                    {m.bestBid !== null && m.bestAsk !== null && ` · bid ${cents(m.bestBid)} / ask ${cents(m.bestAsk)}`}
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-[16px] font-bold">{pct(m.yes)}</div>
                  <div className="text-[12px] text-(--text-secondary)">
                    {m.change24h !== null && <span className={m.change24h >= 0 ? 'value-up' : 'value-down'}>{pts(m.change24h)} 24h</span>}
                  </div>
                </div>
                <StarButton event={event} market={m} />
                <button
                  type="button"
                  onClick={() => setLogging(logging === m.id ? null : m.id)}
                  className="shrink-0 px-2 py-1 rounded-md border border-(--border-color) text-[12px] hover:text-(--accent)"
                  aria-expanded={logging === m.id}
                >
                  {logging === m.id ? 'CANCEL' : 'LOG'}
                </button>
              </div>
              {estimates?.get(m.id) && (
                <div className="mt-1.5 text-[13px] leading-snug">
                  <EstimateBadge est={estimates.get(m.id) as Estimate} yes={m.yes} />
                  <span className="ml-2 text-(--text-secondary)">{estimates.get(m.id)?.rationale}</span>
                </div>
              )}
              {logging === m.id && (
                <LogPosition
                  event={event}
                  market={m}
                  onDone={() => {
                    setSaved(m.label);
                    setLogging(null);
                  }}
                />
              )}
            </div>
          ))}
        </div>

        <div className="panel">
          <div className="panel-header justify-between gap-2">
            <span>NEWS FOR THIS MARKET</span>
            {event.markets.length > 1 && (
              <select
                value={market?.id}
                onChange={e => setNewsFor(e.target.value)}
                className="bg-(--bg-panel) border border-(--border-color) rounded-md px-1.5 py-0.5 text-[12px] font-normal normal-case tracking-normal max-w-[55%]"
                aria-label="Outcome to read news for"
              >
                {event.markets.map(m => (
                  <option key={m.id} value={m.id}>
                    {m.label} ({pct(m.yes)})
                  </option>
                ))}
              </select>
            )}
          </div>
          {(news.error || news.data?.sourceOk === false || wlNews.error || wlNews.data?.sourceOk === false) && (
            <div className="px-3 py-1.5 text-[12px]" style={{ color: 'var(--red)' }}>
              FEED PROBLEM: {news.error ?? news.data?.error ?? wlNews.error ?? wlNews.data?.error}. Some news may be missing.
            </div>
          )}
          {news.loading && wlNews.loading ? (
            <div className="p-3 text-[13px] text-(--text-secondary)">Searching…</div>
          ) : (
            <MarketNews matches={matches} est={market ? estimates?.get(market.id) : undefined} now={now} />
          )}
          <div className="px-3 py-1.5 text-[12px] text-(--text-secondary)">search: {query || '—'} + {wl?.label ?? event.watchlist} feeds</div>
        </div>

        <div className="panel">
          <div className="panel-header">HOW IT RESOLVES</div>
          <div className="p-3 text-[13px] leading-relaxed text-(--text-secondary) whitespace-pre-line">
            {event.description || 'Polymarket gives no description for this event.'}
            {/^https?:\/\//i.test(event.resolutionSource) && (
              <div className="mt-2">
                Source:{' '}
                <a href={event.resolutionSource} target="_blank" rel="noopener noreferrer" className="text-(--accent) underline break-all">
                  {event.resolutionSource}
                </a>
              </div>
            )}
          </div>
        </div>

        <a
          href={polymarketUrl(event.slug)}
          target="_blank"
          rel="noopener noreferrer"
          className="text-center px-3 py-2 rounded-md border border-(--accent) text-(--accent) text-[14px] font-bold hover:bg-(--accent) hover:text-(--on-accent)"
        >
          OPEN ON POLYMARKET ↗
        </a>
      </aside>
    </div>
  );
}
