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
//
// Leak watch: every open market is also a target (reason 'leak'), but for those
// only a STRONG leak (leaks.ts: a model found in code, an API, a build or a
// catalogue; a leaked document; a filing; a top-outlet scoop; a known leak
// tracker) raises an alert, even one with no clear direction, once
// per headline, on the market it matches best. Weak "rumour" headlines never do.

import { matchNews, type NewsHint } from './signals.ts';
import type { NewsItem, PwEvent, PwMarket } from './types.ts';

export const ALERT_MIN_SCORE = 0.45;
export const ALERT_MAX_AGE_H = 24;
const HIGH_AGE_H = 6;

export type AlertReason = 'focus' | 'position' | 'pick' | 'leak';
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
  // Leak-only targets: one alert per headline, on the market it matches best.
  const leakBest = new Map<string, NewsAlert>();
  for (const t of targets) {
    const leakOnly = t.reasons.every(r => r === 'leak');
    for (const m of matchNews(news, t.event, t.market, now, 10)) {
      const hardLeak = m.item.flags.includes('leak-strong');
      if (m.score < ALERT_MIN_SCORE || (m.hint.direction === 'context' && !hardLeak)) continue;
      if (leakOnly && !hardLeak) continue;
      const ageH = m.item.publishedAt ? (now - Date.parse(m.item.publishedAt)) / 3_600_000 : Infinity;
      if (!(ageH <= ALERT_MAX_AGE_H)) continue;
      const sourced = m.item.flags.includes('official') || m.item.flags.includes('leak');
      if (!m.hint.strong && !sourced) continue;
      const alert: NewsAlert = {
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
      };
      if (!leakOnly) out.push(alert);
      else if ((leakBest.get(m.item.id)?.score ?? -1) < alert.score) leakBest.set(m.item.id, alert);
    }
  }
  // A headline already alerting on a priority market needs no extra leak alert.
  const direct = new Set(out.map(a => a.item.id));
  out.push(...[...leakBest.values()].filter(a => !direct.has(a.item.id)));
  // Newest first within severity; one alert per headline per market.
  return out.sort(
    (a, b) =>
      Number(b.severity === 'high') - Number(a.severity === 'high') ||
      Date.parse(b.item.publishedAt ?? '') - Date.parse(a.item.publishedAt ?? ''),
  );
}

/** Merge focus ids, position ids and picks into one target list (a market listed once, with every reason). */
export function buildTargets(events: PwEvent[], ids: { focus: string[]; positions: string[]; picks: string[]; leaks?: string[] }): Target[] {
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
  add(ids.leaks ?? [], 'leak');
  return [...targets.values()];
}

/** Every open market: watched for hard leaks even when not starred, held or picked. */
export function leakWatchIds(events: PwEvent[]): string[] {
  return events.flatMap(e => e.markets.filter(m => !m.closed).map(m => m.id));
}
