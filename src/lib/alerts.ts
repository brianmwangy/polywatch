// News alerts: a headline that bears DIRECTLY on one of your priority markets
// (starred, held in the paper portfolio, or a Top pick) and points clearly one
// way. Pure; tested in tests/alerts.test.mjs; served by /api/alerts.
//
// An alert needs all of:
//   - a close match to the market (relevance >= ALERT_MIN_SCORE: names its subject or outcome, recent),
//   - a direction (yes / no), not just background,
//   - published within ALERT_MAX_AGE_H,
//   - and either a strong wording signal (launched, delayed, tops LMArena) or an official / leak source.
// Severity is HIGH for a strong signal under HIGH_AGE_H old, otherwise WATCH.

import { matchNews, type NewsHint } from './signals.ts';
import type { NewsItem, PwEvent, PwMarket } from './types.ts';

export const ALERT_MIN_SCORE = 0.45;
export const ALERT_MAX_AGE_H = 24;
const HIGH_AGE_H = 6;

export type AlertReason = 'focus' | 'position' | 'pick';
export type Severity = 'high' | 'watch';

export interface Target {
  event: PwEvent;
  market: PwMarket;
  reasons: AlertReason[];
}

export interface NewsAlert {
  id: string;
  marketId: string;
  eventId: string;
  eventSlug: string;
  eventTitle: string;
  label: string;
  yes: number;
  reasons: AlertReason[];
  item: NewsItem;
  hint: NewsHint;
  score: number;
  severity: Severity;
}

export interface AlertsResponse {
  alerts: NewsAlert[];
  targets: number;
  updated: string;
  sourceOk: boolean;
  error?: string;
}

export function alertsFor(targets: Target[], news: NewsItem[], now: number): NewsAlert[] {
  const out: NewsAlert[] = [];
  for (const t of targets) {
    for (const m of matchNews(news, t.event, t.market, now, 10)) {
      if (m.score < ALERT_MIN_SCORE || m.hint.direction === 'context') continue;
      const ageH = m.item.publishedAt ? (now - Date.parse(m.item.publishedAt)) / 3_600_000 : Infinity;
      if (!(ageH <= ALERT_MAX_AGE_H)) continue;
      const sourced = m.item.flags.includes('official') || m.item.flags.includes('leak');
      if (!m.hint.strong && !sourced) continue;
      out.push({
        id: `${t.market.id}:${m.item.id}`,
        marketId: t.market.id,
        eventId: t.event.id,
        eventSlug: t.event.slug,
        eventTitle: t.event.title,
        label: t.market.label,
        yes: t.market.yes,
        reasons: t.reasons,
        item: m.item,
        hint: m.hint,
        score: m.score,
        severity: m.hint.strong && ageH <= HIGH_AGE_H ? 'high' : 'watch',
      });
    }
  }
  // Newest first within severity; one alert per headline per market.
  return out.sort(
    (a, b) =>
      Number(b.severity === 'high') - Number(a.severity === 'high') ||
      Date.parse(b.item.publishedAt ?? '') - Date.parse(a.item.publishedAt ?? ''),
  );
}

/** Merge focus ids, position ids and picks into one target list (a market listed once, with every reason). */
export function buildTargets(events: PwEvent[], ids: { focus: string[]; positions: string[]; picks: string[] }): Target[] {
  const byId = new Map(events.flatMap(e => e.markets.map(m => [m.id, { event: e, market: m }] as const)));
  const targets = new Map<string, Target>();
  const add = (list: string[], reason: AlertReason) => {
    for (const id of list) {
      const hit = byId.get(id);
      if (!hit) continue;
      const t = targets.get(id) ?? { ...hit, reasons: [] };
      if (!t.reasons.includes(reason)) t.reasons.push(reason);
      targets.set(id, t);
    }
  };
  add(ids.focus, 'focus');
  add(ids.positions, 'position');
  add(ids.picks, 'pick');
  return [...targets.values()];
}
