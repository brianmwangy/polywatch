// Pure helpers for the agent reads: what each analyst is shown, the shape it
// must answer in, and how its probability turns into an edge and a signal.
// No network or SDK here, so tests/insights.test.mjs can load it directly.

import type { Confidence, Estimate, NewsItem, PwEvent, PwMarket, SourceTier } from './types.ts';
import { tierOfUrl } from './sources.ts';
import { inBand, rankMarket, READ_BAND } from './rank.ts';
import { matchNews } from './signals.ts';
import { cardsFor, cardText, type DataSnapshot } from './dataCards.ts';
import { MIN_VOLUME_24H } from './breaking.ts';
import { watchlist as watchlistDef, type WatchlistId } from './watchlists.ts';

/** Markets per analyst, highest priority first: keeps each read focused and its cost bounded. */
export const MAX_MARKETS_PER_ANALYST = 14;
export const MAX_NEWS_PER_ANALYST = 30;
/** Headlines matched to each market in the prompt, and the general ones after them. */
export const NEWS_PER_MARKET = 4;
export const GENERAL_NEWS = 10;
/** Insights older than this are shown as stale, never as current. */
export const STALE_AFTER_MS = 14 * 3_600_000;

export type Signal = 'LEAN YES' | 'LEAN NO' | 'PASS';

// ---- Freshness: is an estimate still a read of the market as it is now? ----
//
// Live prices move between the twice-daily runs. An estimate is only acted on
// (picks, Advisor, paper trades, pick alerts) while it is `current`; otherwise
// it stays visible, labelled, with the reason. Owner approved 2026-12-29 (Step 1
// of the refinements plan).

export type Freshness = 'current' | 'stale' | 'invalidated' | 'review';
export const FRESHNESS = {
  /** Older than this = stale (same as the run-level STALE_AFTER_MS). */
  staleH: 14,
  /** Price moved this far from the price at analysis = invalidated. */
  invalidateMove: 0.15,
  /** Price moved this far = pending review. */
  reviewMove: 0.1,
  /** Closing within this many hours, with an analysis older than reviewAgeH = pending review. */
  reviewCloseH: 24,
  reviewAgeH: 6,
};
export const FRESHNESS_LABEL: Record<Freshness, string> = { current: 'CURRENT', stale: 'STALE', invalidated: 'INVALIDATED', review: 'PENDING REVIEW' };

export interface FreshnessInfo {
  status: Freshness;
  /** Why it is not current (empty when current). */
  reason: string;
  analysedAt: string | null;
  ageH: number | null;
  priceAtRun: number;
  live: number | null;
  /** live - priceAtRun (Yes price), when there is a live price. */
  move: number | null;
  /** High-low range of the blended runs (stability), when blended over 2+. */
  spread: number | null;
  runs: number;
  /** Hours from the newest dated evidence to the analysis (null when no cited item is dated). */
  evidenceAgeH: number | null;
  /** The headline that overturned the read, when news did (Step 4). */
  trigger?: Estimate['trigger'];
}

/** Freshness of one estimate against the live Yes price (null = not priced now). Pure. */
export function freshnessOf(
  est: Pick<Estimate, 'analysedAt' | 'priceAtRun' | 'endDate' | 'spread' | 'runs'> & { evidence?: Estimate['evidence']; trigger?: Estimate['trigger'] },
  live: number | null,
  now: number,
  rules = FRESHNESS,
  opts: { ignoreAge?: boolean } = {},
): FreshnessInfo {
  const at = est.analysedAt ? Date.parse(est.analysedAt) : NaN;
  const ageH = Number.isFinite(at) ? (now - at) / 3_600_000 : null;
  const newest = Math.max(...(est.evidence ?? []).map(e => (e.publishedAt ? Date.parse(e.publishedAt) : NaN)).filter(Number.isFinite));
  const evidenceAgeH = Number.isFinite(newest) ? Math.max(0, ((Number.isFinite(at) ? at : now) - newest) / 3_600_000) : null;
  const move = live === null ? null : live - est.priceAtRun;
  const base = { analysedAt: est.analysedAt ?? null, ageH, priceAtRun: est.priceAtRun, live, move, spread: (est.runs ?? 1) > 1 ? (est.spread ?? null) : null, runs: est.runs ?? 1, evidenceAgeH };
  const pts = (v: number) => `${Math.round(Math.abs(v) * 100)} pts`;
  if (ageH === null) return { ...base, status: 'stale', reason: 'analysis time unknown' };
  if (ageH > rules.staleH && !opts.ignoreAge) return { ...base, status: 'stale', reason: `analysed ${Math.round(ageH)}h ago` };
  if (move !== null && Math.abs(move) >= rules.invalidateMove) return { ...base, status: 'invalidated', reason: `the price moved ${pts(move)} ${move > 0 ? 'up' : 'down'} since the analysis` };
  // News since the analysis (Step 4, set by withTriggers in triggers.ts).
  if (est.trigger?.status === 'invalidated') return { ...base, status: 'invalidated', reason: est.trigger.reason, trigger: est.trigger };
  if (move !== null && Math.abs(move) >= rules.reviewMove) return { ...base, status: 'review', reason: `the price moved ${pts(move)} since the analysis` };
  if (est.trigger?.status === 'review') return { ...base, status: 'review', reason: est.trigger.reason, trigger: est.trigger };
  const end = est.endDate ? Date.parse(est.endDate) : NaN;
  if (Number.isFinite(end) && end > now && end - now < rules.reviewCloseH * 3_600_000 && ageH > rules.reviewAgeH)
    return { ...base, status: 'review', reason: `closes within ${rules.reviewCloseH}h and the analysis is ${Math.round(ageH)}h old` };
  return { ...base, status: 'current', reason: '' };
}

/** True when an estimate may be acted on (picks, Advisor, paper trades). */
export const isCurrent = (est: Pick<Estimate, 'analysedAt' | 'priceAtRun' | 'endDate' | 'spread' | 'runs' | 'trigger'>, live: number | null, now: number) => freshnessOf(est, live, now).status === 'current';

/** Edge needed before PolyWatch leans either way: smaller gaps are noise at these spreads. */
export const MIN_EDGE = 0.05;
/**
 * No lean on a side priced under 3¢: a long shot's huge EV mostly reflects
 * how sure the model sounds, and those books are thin.
 */
export const MIN_SIDE_PRICE = 0.03;

export interface Derived {
  /** PolyWatch probability minus the live Yes price. Positive = Yes looks cheap. */
  edge: number;
  signal: Signal;
  /** Side PolyWatch prefers and its live price. */
  side: 'Yes' | 'No';
  sidePrice: number;
  /** Expected return per $1 on that side if PolyWatch's probability is right: p / price - 1. */
  ev: number;
  /** Edge weighted by confidence, for ranking. */
  score: number;
}

export const CONF_WEIGHT: Record<Confidence, number> = { low: 0.4, medium: 0.7, high: 1 };

export function derive(probability: number, yesPrice: number, confidence: Confidence): Derived {
  const edge = probability - yesPrice;
  const side = edge >= 0 ? 'Yes' : 'No';
  const sidePrice = side === 'Yes' ? yesPrice : 1 - yesPrice;
  const pSide = side === 'Yes' ? probability : 1 - probability;
  const ev = sidePrice > 0 ? pSide / sidePrice - 1 : 0;
  const leans = Math.abs(edge) >= MIN_EDGE && confidence !== 'low' && sidePrice >= MIN_SIDE_PRICE;
  const signal: Signal = leans ? (side === 'Yes' ? 'LEAN YES' : 'LEAN NO') : 'PASS';
  return { edge, signal, side, sidePrice, ev, score: Math.abs(edge) * CONF_WEIGHT[confidence] };
}

/**
 * Markets an analyst gets: its watchlist's, capped. Markets whose favourite is
 * in the read band (READ_BAND, 60-84¢: Top picks plus the advisor) come first so they always get a
 * read, then markets on the Breaking list (moved BREAKING_READ_MOVE+ in 24h
 * on real volume: something happened), then the rest by priority.
 */
export const BREAKING_READ_MOVE = 0.1;
const breakingMove = (m: PwMarket) => Math.abs(m.change24h ?? 0) >= BREAKING_READ_MOVE && m.volume24hr >= MIN_VOLUME_24H;

export function marketsFor(events: PwEvent[], wl: WatchlistId, now: number, days: number, cap = MAX_MARKETS_PER_ANALYST, flagged: Set<string> = new Set()) {
  return events
    .filter(e => e.watchlist === wl)
    .flatMap(e =>
      e.markets.map(m => ({ event: e, market: m, priority: rankMarket(e, m, now, days).priority, flag: flagged.has(m.id), band: inBand(m, READ_BAND), moved: breakingMove(m) })),
    )
    // Flagged reads (invalidated or pending review since the last run, triggers.ts) first, then the band, then big movers.
    .sort((a, b) => Number(b.flag) - Number(a.flag) || Number(b.band) - Number(a.band) || Number(b.moved) - Number(a.moved) || b.priority - a.priority)
    .slice(0, cap)
    .map(({ event, market, priority }) => ({ event, market, priority }));
}

const pct = (p: number) => `${(p * 100).toFixed(1)}%`;

function marketBlock(e: PwEvent, m: PwMarket, news: NewsItem[], now: number, used: Set<string>, data: DataSnapshot | null): string {
  const rules = (e.description || '').replace(/\s+/g, ' ').trim().slice(0, 1200);
  const matched = matchNews(news, e, m, now, NEWS_PER_MARKET);
  for (const x of matched) used.add(x.item.id);
  const newsLines = matched.length
    ? matched.map(
        x =>
          `    - [${x.item.publishedAt ?? 'undated'}] ${x.item.title} (${x.item.publisher ?? x.item.source}${srcNote(x.item)}) ${x.item.url} {keyword hint: ${x.hint.direction}${x.hint.direction !== 'context' ? `, ${x.hint.reason}` : ''}}`,
      )
    : ['    (none matched in the feeds)'];
  return [
    `- market_id: ${m.id}`,
    `  event: ${e.title}`,
    `  outcome: ${m.label === e.title ? m.question : m.label}`,
    `  yes_price: ${pct(m.yes)}${m.change24h !== null ? ` (24h ${m.change24h >= 0 ? '+' : ''}${(m.change24h * 100).toFixed(1)}pts)` : ''}`,
    `  closes: ${m.endDate ?? 'unknown'}`,
    `  liquidity_usd: ${Math.round(m.liquidity)}`,
    `  resolution: ${rules || 'not given'}${e.resolutionSource ? ` [source: ${e.resolutionSource}]` : ''}`,
    ...dataLines(e, m, news, now, data),
    `  news matched to this market:`,
    ...newsLines,
  ].join('\n');
}

/** Source data for the market (Step 5, dataCards.ts), and any feed that couldn't be read. */
function dataLines(e: PwEvent, m: PwMarket, news: NewsItem[], now: number, data: DataSnapshot | null): string[] {
  if (!data) return [];
  const { cards, failed } = cardsFor(e, m, data, news, now);
  return [...cards.map(c => `  source data: ${cardText(c)}`), ...failed.map(f => `  source data: ${f} could not be read; check it yourself`)];
}

/** "; tier reporting; 5 reports, 2 independent sources" for the prompt. */
function srcNote(n: NewsItem): string {
  return `${n.tier ? `; tier ${n.tier}` : ''}${n.cluster ? `; ${n.cluster.reports} reports, ${n.cluster.sources} independent sources` : ''}`;
}

function newsBlock(items: NewsItem[]): string {
  if (!items.length) return '(no headlines from the feeds in the last two days)';
  return items
    .map(n => `- [${n.publishedAt ?? 'undated'}] ${n.title} (${n.publisher ?? n.source}${n.flags.length ? `; ${n.flags.join(', ')}` : ''}${srcNote(n)}) ${n.url}`)
    .join('\n');
}

/** Stable instructions shared by every analyst (kept identical across calls so they cache). */
export const ANALYST_SYSTEM = `You are an analyst on PolyWatch, a research desk that advises one person on Polymarket technology and AI prediction markets. PolyWatch never places bets; the person decides.

For each market you are given, estimate the probability that it resolves YES under its written resolution rules, using the market data, the headlines provided, and web searches for anything that could move it (official announcements, credible leaks, leaderboard pages, launch schedules). Read the resolution rules closely: many markets turn on an exact source, date or wording.

How to work:
- Start from the market price as a prior; move away from it only for a reason you can name and cite.
- Treat leaks and rumours as weak evidence unless they come from sources with a track record or are corroborated. Headlines flagged leak-strong are concrete and come from a source that can stand alone (code or a catalogue, an unhedged leak tracker) or were confirmed by a second independent outlet: weigh them well above plain rumours, since such leaks have often come hours or days before the event. leak-claim means concrete wording that no second source has confirmed yet. Each headline carries its source tier (official > data > reporting > tracker > general); general items are context only. Several reports from one outlet are one source.
- Prefer few, targeted searches. Do not search for markets where nothing could plausibly have changed.
- Confidence: high = strong, recent, citable evidence; medium = reasonable inference; low = little information beyond the price.
- Probabilities between 0.01 and 0.99. Keep rationale to at most three sentences. Evidence must be real URLs you saw.
- "source data" lines are read straight from the source a market settles on (the Arena leaderboard dataset, the Launch Library 2 schedule) or from model catalogues and code: prefer them to news about the same thing, and say in the rationale when they decide it.
- Don't quote the market's current price or say your estimate is "close to the price" in the rationale: prices move after you write, and the app shows the live price beside it. Explain the evidence and the reasoning instead.
- PolyWatch's checks mark an estimate that fails these, and it can't become a pick: key_risk names what would make it wrong; high confidence cites at least one official, data or credible-reporting source (or rests on source data); a probability 10+ points away from the price cites evidence pointing that way that fits this market.
- Each market comes with the headlines matched to it. Their "keyword hint" is a rough guess from wording; judge each yourself against the resolution rules. In evidence, cite the one to three items that most move the market, each with points_to (yes, no or context for this market's YES) and why: one line on what it implies for the outcome (a launch already out, a delay, a leaderboard lead, a schedule). Prefer first-party and dated sources; skip items that do not bear on the outcome.

When you are done, call submit_estimates exactly once with one estimate for every market_id you were given.`;

/**
 * Each of the six analysts reads as a specialist (refinements Step 6): the same
 * six calls as before, so the cost is unchanged. News checking is done in code
 * (Step 3), not by another agent.
 */
export const ANALYST_ROLE: Partial<Record<WatchlistId, string>> = {
  'best-model': 'You are the benchmark analyst: leaderboards settle these markets, so read the exact table, its rating gaps and confidence intervals, vote counts, and which models are new or about to be added.',
  releases: 'You are the model-release analyst: release markets settle on a public launch, so weigh official announcements, model IDs in code, SDKs and catalogues, and track record on dates; a rumoured date is weak.',
  openai: 'You are the corporate analyst for OpenAI: weigh official posts, filings, executive statements and credible reporting; product launch and business markets each turn on exact wording.',
  musk: 'You are the corporate analyst for Elon Musk and his companies: weigh official posts and filings over his stated timelines, which often slip.',
  spacex: 'You are the space and regulatory analyst: weigh the launch schedule, FAA licences and notices, static fires and vehicle readiness; scheduled dates often move right.',
  jensen: 'You are the compute analyst for NVIDIA and GPUs: weigh official announcements, event schedules, filings and market data; for price markets, read the exact index and threshold.',
};

export function analystPrompt(wl: WatchlistId, picks: { event: PwEvent; market: PwMarket }[], news: NewsItem[], now: Date, data: DataSnapshot | null = null): string {
  const def = watchlistDef(wl);
  const used = new Set<string>();
  const nextMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)).toLocaleString('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
  const extra =
    wl === 'best-model'
      ? `\nAlso give next_month_forecast: which company is most likely to hold #1 on the LMArena text leaderboard (style control on) at the end of ${nextMonth}, as up to four companies with probabilities that sum to at most 1. Check the current leaderboard and the trend of recent scores and releases.`
      : '\nSet next_month_forecast to null.';
  return `Today is ${now.toISOString()}. Watchlist: ${def?.label ?? wl} (${def?.blurb ?? ''}).
${ANALYST_ROLE[wl] ? `${ANALYST_ROLE[wl]}\n` : ''}
Markets (${picks.length}):
${picks.map(p => marketBlock(p.event, p.market, news, now.getTime(), used, data)).join('\n')}

Other recent headlines for this watchlist:
${newsBlock(news.filter(n => !used.has(n.id)).slice(0, GENERAL_NEWS))}
${extra}
Also give watchlist_summary: two or three sentences on what matters most in this watchlist right now.`;
}

/** JSON schema for the submit_estimates tool (strict: every object closed, every field required). */
export const SUBMIT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['estimates', 'watchlist_summary', 'next_month_forecast'],
  properties: {
    estimates: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['market_id', 'probability', 'confidence', 'rationale', 'key_risk', 'evidence'],
        properties: {
          market_id: { type: 'string' },
          probability: { type: 'number', description: 'Probability of YES, 0.01 to 0.99' },
          confidence: { type: 'string', enum: ['low', 'medium', 'high'] },
          rationale: { type: 'string' },
          key_risk: { type: 'string', description: 'What would make this estimate wrong' },
          evidence: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['title', 'url', 'points_to', 'why'],
              properties: {
                title: { type: 'string' },
                url: { type: 'string' },
                points_to: { type: 'string', enum: ['yes', 'no', 'context'], description: "Which way this item points for the market's YES" },
                why: { type: 'string', description: 'One line: what it implies for the outcome' },
              },
            },
          },
        },
      },
    },
    watchlist_summary: { type: 'string' },
    next_month_forecast: {
      anyOf: [
        { type: 'null' },
        {
          type: 'object',
          additionalProperties: false,
          required: ['question', 'picks', 'reasoning'],
          properties: {
            question: { type: 'string' },
            reasoning: { type: 'string' },
            picks: {
              type: 'array',
              items: {
                type: 'object',
                additionalProperties: false,
                required: ['name', 'probability'],
                properties: { name: { type: 'string' }, probability: { type: 'number' } },
              },
            },
          },
        },
      ],
    },
  },
} as const;

interface RawSubmit {
  estimates?: { market_id?: unknown; probability?: unknown; confidence?: unknown; rationale?: unknown; key_risk?: unknown; evidence?: unknown }[];
  watchlist_summary?: unknown;
  next_month_forecast?: { question?: unknown; picks?: { name?: unknown; probability?: unknown }[]; reasoning?: unknown } | null;
}

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const clampP = (p: number) => Math.min(0.99, Math.max(0.01, p));

/**
 * Validates an analyst's submission against the markets it was given. Unknown
 * market ids, non-numeric probabilities and non-web evidence links are dropped,
 * never trusted.
 */
export function readSubmission(raw: unknown, picks: { event: PwEvent; market: PwMarket }[], news: NewsItem[] = []) {
  const r = (raw ?? {}) as RawSubmit;
  // Cited headlines keep their publication time, so the freshness line can say how old the newest evidence is.
  const dated = new Map(news.filter(n => n.publishedAt).map(n => [n.url, n.publishedAt as string]));
  // And their source tier (Step 6 validator): from the headline when it was in the pool, else by the link's site.
  const tiers = new Map(news.filter(n => n.tier).map(n => [n.url, n.tier as SourceTier]));
  const byId = new Map(picks.map(p => [p.market.id, p]));
  const estimates: Estimate[] = [];
  const seen = new Set<string>();
  for (const e of Array.isArray(r.estimates) ? r.estimates : []) {
    const id = str(e.market_id);
    const pick = byId.get(id);
    const p = typeof e.probability === 'number' ? e.probability : NaN;
    if (!pick || seen.has(id) || !Number.isFinite(p)) continue;
    seen.add(id);
    const conf = (['low', 'medium', 'high'] as const).includes(e.confidence as Confidence) ? (e.confidence as Confidence) : 'low';
    const evidence = (Array.isArray(e.evidence) ? e.evidence : [])
      .map(x => {
        const o = x as { title?: unknown; url?: unknown; points_to?: unknown; why?: unknown };
        const dir = str(o.points_to).toLowerCase();
        return {
          title: str(o.title),
          url: str(o.url),
          pointsTo: (dir === 'yes' || dir === 'no' ? dir : 'context') as 'yes' | 'no' | 'context',
          why: str(o.why).slice(0, 240),
          ...(dated.has(str(o.url)) ? { publishedAt: dated.get(str(o.url)) } : {}),
          tier: tiers.get(str(o.url)) ?? tierOfUrl(str(o.url)),
        };
      })
      .filter(x => /^https?:\/\//i.test(x.url))
      .slice(0, 6);
    estimates.push({
      marketId: id,
      eventSlug: pick.event.slug,
      eventTitle: pick.event.title,
      label: pick.market.label,
      watchlist: pick.event.watchlist,
      probability: clampP(p > 1 && p <= 100 ? p / 100 : p),
      confidence: conf,
      rationale: str(e.rationale),
      keyRisk: str(e.key_risk),
      evidence,
      priceAtRun: pick.market.yes,
      endDate: pick.market.endDate,
    });
  }
  const f = r.next_month_forecast;
  const forecast =
    f && typeof f === 'object' && Array.isArray(f.picks)
      ? {
          question: str(f.question),
          reasoning: str(f.reasoning),
          picks: f.picks
            .filter(x => str(x.name) && typeof x.probability === 'number')
            .map(x => ({ name: str(x.name), probability: clampP(x.probability as number) }))
            .slice(0, 4),
        }
      : undefined;
  const missing = picks.filter(p => !seen.has(p.market.id)).map(p => p.market.id);
  return { estimates, summary: str(r.watchlist_summary), forecast: forecast?.picks.length ? forecast : undefined, missing };
}

/** Next scheduled slot (ISO) after `now`, for times like "08:00" in `timeZone`. */
export function nextSlot(now: number, times: string[], timeZone: string): string | null {
  const mins = times
    .map(t => /^(\d{1,2}):(\d{2})$/.exec(t.trim()))
    .filter((m): m is RegExpExecArray => m !== null)
    .map(m => Number(m[1]) * 60 + Number(m[2]))
    .sort((a, b) => a - b);
  if (!mins.length) return null;
  // Step forward minute by minute through the next 48 hours in the target zone.
  for (let t = Math.ceil(now / 60_000) * 60_000; t < now + 2 * 86_400_000; t += 60_000) {
    if (mins.includes(localMinutes(t, timeZone))) return new Date(t).toISOString();
  }
  return null;
}

/** Minutes after local midnight in `timeZone`. */
export function localMinutes(t: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(t);
  const h = Number(parts.find(p => p.type === 'hour')?.value ?? 0);
  const m = Number(parts.find(p => p.type === 'minute')?.value ?? 0);
  return h * 60 + m;
}

/** "2026-12-19 08:00" in `timeZone`: the slot a run at `t` belongs to (latest slot at or before t). */
export function slotKey(t: number, times: string[], timeZone: string): string | null {
  const mins = times
    .map(x => /^(\d{1,2}):(\d{2})$/.exec(x.trim()))
    .filter((m): m is RegExpExecArray => m !== null)
    .map(m => Number(m[1]) * 60 + Number(m[2]));
  const day = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(t);
  const nowMin = localMinutes(t, timeZone);
  const past = mins.filter(m => m <= nowMin).sort((a, b) => b - a)[0];
  if (past === undefined) return null;
  return `${day} ${String(Math.floor(past / 60)).padStart(2, '0')}:${String(past % 60).padStart(2, '0')}`;
}

// ---- blending: one consistent set of numbers across runs ----
//
// A single run is one noisy read (a small model, one or two searches). Every
// page (Top picks, Insights, Rankings, alerts) uses the same blend: each
// market's probability averaged over the last BLEND_RUNS runs from the past
// BLEND_MAX_AGE_H hours, newest weighted most. If those runs disagree by more
// than UNSTABLE_SPREAD, the blend is marked unstable and its confidence drops
// to low, so it cannot back a pick until the runs agree again.

export const BLEND_RUNS = 3;
export const BLEND_MAX_AGE_H = 36;
export const UNSTABLE_SPREAD = 0.2;
const BLEND_WEIGHTS = [3, 2, 1];

export function blendEstimates(runs: { finishedAt: string; estimates: Estimate[] }[], now: number): Estimate[] {
  const recent = [...runs]
    .filter(r => now - Date.parse(r.finishedAt) <= BLEND_MAX_AGE_H * 3_600_000)
    .sort((a, b) => Date.parse(b.finishedAt) - Date.parse(a.finishedAt))
    .slice(0, BLEND_RUNS);
  const byMarket = new Map<string, { est: Estimate; w: number }[]>();
  recent.forEach((run, i) => {
    for (const est of run.estimates) {
      const list = byMarket.get(est.marketId) ?? [];
      // A market estimated twice in one run (should not happen) counts once.
      if (list.length && list[list.length - 1].w === BLEND_WEIGHTS[i]) continue;
      list.push({ est: { ...est, analysedAt: est.analysedAt ?? run.finishedAt }, w: BLEND_WEIGHTS[i] });
      byMarket.set(est.marketId, list);
    }
  });
  const out: Estimate[] = [];
  for (const list of byMarket.values()) {
    const newest = list[0].est;
    const wSum = list.reduce((s, x) => s + x.w, 0);
    const probability = list.reduce((s, x) => s + x.est.probability * x.w, 0) / wSum;
    const ps = list.map(x => x.est.probability);
    const spread = Math.max(...ps) - Math.min(...ps);
    const unstable = list.length > 1 && spread > UNSTABLE_SPREAD;
    out.push({
      ...newest,
      probability,
      confidence: unstable ? 'low' : newest.confidence,
      runs: list.length,
      spread,
      ...(list.length > 1 ? { previous: list[1].est.probability } : {}),
      unstable,
    });
  }
  return out;
}
