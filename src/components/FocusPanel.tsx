'use client';

import { useMemo } from 'react';
import { useFeed, useFocus } from '@/lib/hooks';
import { derive } from '@/lib/insights';
import { matchNews } from '@/lib/signals';
import { closesIn, pct, pts } from '@/lib/format';
import type { Estimate, NewsResponse, PwEvent } from '@/lib/types';
import { DirChip, TallyLine } from './MarketNews';
import StarButton from './StarButton';

/** Your starred markets, each with price, PolyWatch's read and the news that bears on it. */
export default function FocusPanel({
  events,
  estimates,
  now,
  onOpen,
}: {
  events: PwEvent[];
  estimates: Map<string, Estimate>;
  now: number;
  onOpen: (e: PwEvent) => void;
}) {
  const focus = useFocus();
  const feed = useFeed<NewsResponse>(focus.items.length ? '/api/news' : null, 300_000);
  const rows = useMemo(() => {
    const byId = new Map(events.flatMap(e => e.markets.map(m => [m.id, { event: e, market: m }] as const)));
    return focus.items.map(f => {
      const hit = byId.get(f.marketId);
      return { f, hit, news: hit ? matchNews(feed.data?.items ?? [], hit.event, hit.market, now, 6) : [] };
    });
  }, [focus.items, events, feed.data, now]);

  if (!focus.items.length) {
    return (
      <section className="panel px-3 py-2 text-[13px] text-(--text-secondary)">
        <b className="text-(--text-primary) tracking-[1px]">MY FOCUS</b> · Star (☆) the few markets you want to decide on, from any card, pick or
        ranking. They show here first with PolyWatch&apos;s read and their news, and the alert bell watches them.
      </section>
    );
  }
  return (
    <section className="flex flex-col gap-2" aria-label="My focus">
      <div className="text-[14px] font-bold tracking-[2px]">MY FOCUS ({focus.items.length})</div>
      <div className="grid grid-cols-1 md:grid-cols-2 2xl:grid-cols-3 gap-2">
        {rows.map(({ f, hit, news }) => {
          if (!hit) {
            return (
              <div key={f.marketId} className="panel p-3 text-[13px] flex items-start gap-2">
                <div className="flex-1">
                  <div className="font-bold">{f.label === f.eventTitle ? f.eventTitle : `${f.label} · ${f.eventTitle}`}</div>
                  <div className="text-(--text-secondary) text-[12px]">Closed or outside the window: check Track record or Polymarket.</div>
                </div>
              </div>
            );
          }
          const { event, market } = hit;
          const est = estimates.get(market.id);
          const d = est ? derive(est.probability, market.yes, est.confidence) : null;
          const lead = news[0];
          return (
            <div key={f.marketId} className="panel p-3 flex flex-col gap-1.5 cursor-pointer hover:border-(--accent)" onClick={() => onOpen(event)}>
              <div className="flex items-start gap-2">
                <div className="flex-1 text-[14px] font-bold leading-snug">{market.label === event.title ? event.title : `${market.label} · ${event.title}`}</div>
                <StarButton event={event} market={market} />
              </div>
              <div className="flex items-baseline gap-3 text-[13px]">
                <span className="text-[20px] font-bold">Yes {pct(market.yes)}</span>
                {market.change24h !== null && <span className={market.change24h >= 0 ? 'value-up' : 'value-down'}>{pts(market.change24h)} 24h</span>}
                <span className="ml-auto text-(--text-secondary)">closes {closesIn(market.endDate, now)}</span>
              </div>
              <div className="text-[13px]">
                {est && d ? (
                  <>
                    PolyWatch <b>{pct(est.probability)}</b>{' '}
                    <span style={{ color: d.edge > 0 ? 'var(--green)' : d.edge < 0 ? 'var(--red)' : undefined }}>({pts(d.edge)})</span> ·{' '}
                    <b style={{ color: d.signal === 'PASS' ? 'var(--text-secondary)' : 'var(--accent)' }}>{d.signal}</b>
                    <span className="text-(--text-secondary)"> · {est.confidence}</span>
                  </>
                ) : (
                  <span className="text-(--text-secondary)">No PolyWatch read yet</span>
                )}
              </div>
              <div className="text-[12px] border-t border-(--border-color) pt-1.5">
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
            </div>
          );
        })}
      </div>
    </section>
  );
}
