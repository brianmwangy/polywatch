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

// Move alerts (moveAlertsFor): a sharp price jump on a tech or culture market
// from the Breaking scan alerts whether or not a headline has been found yet,
// because the price often moves minutes before the news reaches the feeds.
// The route then searches the news for the biggest moves and attaches the
// headline that explains it, or says none was found.

import type { BreakingItem, MoveRead } from './breaking.ts';
import { matchNews, type NewsHint } from './signals.ts';
import type { NewsItem, PwEvent, PwMarket } from './types.ts';

export const ALERT_MIN_SCORE = 0.45;
export const ALERT_MAX_AGE_H = 24;
const HIGH_AGE_H = 6;

export type AlertReason = 'focus' | 'position' | 'pick' | 'leak' | 'move';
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
  /** 'news': a headline on a priority market; 'move': a sharp price jump. */
  kind: 'news' | 'move';
  /** The headline; for a move, the one that explains it, or null when none was found (yet). */
  item: NewsItem | null;
  hint: NewsHint;
  score: number;
  severity: Severity;
  /** Where the alert opens: the market on the Markets page, or Polymarket for markets PolyWatch does not list. */
  href: string;
  /** Move alerts only. */
  move?: { change1h: number | null; change24h: number; priceBefore: number; read: MoveRead | 'unchecked'; at: string };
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
        kind: 'news',
        item: m.item,
        hint: m.hint,
        score: m.score,
        severity: m.hint.strong && ageH <= HIGH_AGE_H ? 'high' : 'watch',
        href: `/?open=${t.event.id}`,
      };
      if (!leakOnly) out.push(alert);
      else if ((leakBest.get(m.item.id)?.score ?? -1) < alert.score) leakBest.set(m.item.id, alert);
    }
  }
  // A headline already alerting on a priority market needs no extra leak alert.
  const direct = new Set(out.map(a => a.item?.id));
  out.push(...[...leakBest.values()].filter(a => !direct.has(a.item?.id)));
  return sortAlerts(out);
}

/** HIGH first, then newest (a move counts from when it was seen). */
export function sortAlerts(list: NewsAlert[]): NewsAlert[] {
  const when = (a: NewsAlert) => Date.parse(a.move?.at ?? a.item?.publishedAt ?? '') || 0;
  return [...list].sort((a, b) => Number(b.severity === 'high') - Number(a.severity === 'high') || when(b) - when(a));
}

/** A jump this big alerts on any tech / culture market (price points). */
export const MOVE_1H = 0.1;
export const MOVE_24H = 0.2;
/** Lower bars for a starred or held market. */
export const WATCHED_1H = 0.05;
export const WATCHED_24H = 0.1;

const signedPts = (d: number) => `${d >= 0 ? '+' : '−'}${Math.abs(Math.round(d * 100))} pts`;

/**
 * Sharp moves from the Breaking scan. HIGH: the last hour moved MOVE_1H+
 * (WATCHED_1H+ on a starred / held market): something is happening now.
 * WATCH: the day moved MOVE_24H+ (WATCHED_24H+). The id carries the side and
 * the 10¢ price band, so one move alerts once and a further leg alerts again.
 */
export function moveAlertsFor(items: BreakingItem[], watched: { focus: string[]; positions: string[] }, now: number, listedEventIds: Set<string> = new Set()): NewsAlert[] {
  const focus = new Set(watched.focus);
  const held = new Set(watched.positions);
  const out: NewsAlert[] = [];
  for (const it of items) {
    const m = it.market;
    const mine = focus.has(m.id) || held.has(m.id);
    const h = it.change1h ?? 0;
    const high = Math.abs(h) >= (mine ? WATCHED_1H : MOVE_1H);
    const watch = Math.abs(it.change24h) >= (mine ? WATCHED_24H : MOVE_24H);
    if (!high && !watch) continue;
    const d = high ? h : it.change24h;
    const reasons: AlertReason[] = [...(focus.has(m.id) ? (['focus'] as const) : []), ...(held.has(m.id) ? (['position'] as const) : []), 'move'];
    out.push({
      id: `move:${m.id}:${d > 0 ? 'up' : 'down'}:${Math.floor(m.yes * 10)}`,
      marketId: m.id,
      eventId: it.eventId,
      eventSlug: it.eventSlug,
      eventTitle: it.eventTitle,
      label: m.label,
      yes: m.yes,
      reasons,
      kind: 'move',
      item: null,
      hint: { direction: d > 0 ? 'yes' : 'no', strong: high, reason: high ? `${signedPts(h)} in the last hour (${signedPts(it.change24h)} in 24h)` : `${signedPts(it.change24h)} in 24h` },
      score: Math.abs(d),
      severity: high ? 'high' : 'watch',
      href: listedEventIds.has(it.eventId) ? `/?open=${it.eventId}` : `https://polymarket.com/event/${encodeURIComponent(it.eventSlug)}`,
      move: { change1h: it.change1h, change24h: it.change24h, priceBefore: it.priceBefore, read: 'unchecked', at: new Date(now).toISOString() },
    });
  }
  return out.sort((a, b) => Number(b.severity === 'high') - Number(a.severity === 'high') || b.score - a.score);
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
