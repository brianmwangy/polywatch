'use client';

// Authoritative data for one market (refinements Step 5): the source it
// settles on, read directly. A feed that failed says so, never "no data".

import { useMemo } from 'react';
import { cardsFor, type DataCard, type DataSnapshot } from '@/lib/dataCards';
import { useFeed } from '@/lib/hooks';
import type { NewsItem, PwEvent, PwMarket } from '@/lib/types';
import { nairobi } from './FreshnessNote';

const r0 = (x: number) => Math.round(x);

function Card({ c }: { c: DataCard }) {
  if (c.kind === 'arena')
    return (
      <div className="px-3 py-2 text-[13px] flex flex-col gap-1">
        <div className="text-[12px] text-(--text-secondary)">
          {c.table} · published {c.published} ·{' '}
          <a className="underline" href="https://huggingface.co/datasets/lmarena-ai/leaderboard-dataset" target="_blank" rel="noopener noreferrer">
            Arena dataset
          </a>
        </div>
        <div>
          <b>#1 {c.leader.model}</b> ({c.leader.org}) {r0(c.leader.rating)}
          {c.gap !== null && <span className="text-(--text-secondary)"> · {r0(c.gap)} pts ahead of the next company</span>}
        </div>
        {c.subject && (
          <div>
            {c.subject.label}:{' '}
            {c.subject.best ? (
              <>
                {c.subject.best.model} #{c.subject.best.rank}, {r0(c.subject.best.rating)}
                {c.subject.behind ? ` (${r0(c.subject.behind)} behind #1)` : ' (leads)'}
              </>
            ) : (
              'not on the table'
            )}
          </div>
        )}
        <ol className="text-[12px] text-(--text-secondary)">
          {c.top.map(t => (
            <li key={t.model}>
              #{t.rank} {t.model} ({t.org}) {r0(t.rating)}
              {t.votes ? ` · ${t.votes.toLocaleString()} votes` : ''}
            </li>
          ))}
        </ol>
        {c.recentLeaders.length > 0 && (
          <div className="text-[12px] text-(--text-secondary)">Recent #1 companies: {c.recentLeaders.map(h => `${h.published} ${h.org}`).join(' · ')}</div>
        )}
      </div>
    );
  if (c.kind === 'launches')
    return (
      <div className="px-3 py-2 text-[13px] flex flex-col gap-1">
        <div className="text-[12px] text-(--text-secondary)">
          SpaceX schedule ·{' '}
          <a className="underline" href="https://thespacedevs.com/llapi" target="_blank" rel="noopener noreferrer">
            Launch Library 2
          </a>
        </div>
        <div>{c.next ? <><b>Next: {c.next.name}</b> · {nairobi(c.next.net)} Nairobi · {c.next.status}</> : 'No matching launch scheduled'}</div>
        <div className="text-[12px] text-(--text-secondary)">
          {c.scheduledBeforeClose !== null && `${c.scheduledBeforeClose} scheduled before this market closes`}
          {c.launchedThisMonth !== null && ` · ${c.launchedThisMonth} flown successfully this month`}
        </div>
        <ul className="text-[12px] text-(--text-secondary)">
          {c.upcoming.slice(1).map(l => (
            <li key={`${l.name}${l.net}`}>
              {l.name} · {nairobi(l.net)} · {l.status}
            </li>
          ))}
        </ul>
      </div>
    );
  return (
    <div className="px-3 py-2 text-[13px] flex flex-col gap-1">
      <div className="text-[12px] text-(--text-secondary)">Already listed in code or a model catalogue</div>
      {c.found.map(f => (
        <a key={f.id} href={f.url} target="_blank" rel="noopener noreferrer" className="hover:text-(--accent)">
          {f.title} <span className="text-[12px] text-(--text-secondary)">({f.source}, {nairobi(f.publishedAt)})</span>
        </a>
      ))}
    </div>
  );
}

export default function DataCards({ event, market, news, now }: { event: PwEvent; market: PwMarket; news: NewsItem[]; now: number }) {
  const feed = useFeed<DataSnapshot>('/api/data', 600_000);
  const { cards, failed } = useMemo(() => cardsFor(event, market, feed.data ?? null, news, now), [event, market, feed.data, news, now]);
  if (!cards.length && !failed.length) return null;
  return (
    <div className="panel">
      <div className="panel-header">SOURCE DATA</div>
      {feed.loading && !feed.data ? (
        <div className="p-3 text-[13px] text-(--text-secondary)">Reading the source…</div>
      ) : (
        <>
          {(failed.length > 0 || feed.error) && (
            <div className="px-3 py-1.5 text-[12px]" style={{ color: 'var(--red)' }}>
              FEED PROBLEM: {feed.error ?? failed.join('; ')}. The card may be missing or out of date.
            </div>
          )}
          {cards.map((c, i) => (
            <Card key={i} c={c} />
          ))}
        </>
      )}
      <div className="px-3 py-1.5 text-[12px] text-(--text-secondary)">Read straight from the source the market settles on (or the closest free one), cached 30 min. Not a forecast.</div>
    </div>
  );
}
