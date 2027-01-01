// Market-specific news: which headlines bear on ONE market, and which way
// they point. Pure and client-safe (the drawer and Top picks use it in the
// browser; the analysts get the same matches in their prompt).
//
// This is a keyword read, not a forecast: it finds the headlines worth
// reading for a market and guesses a direction from wording (launched,
// delayed, tops the leaderboard, prices rising). PolyWatch's analysts then
// read those same headlines and give the real call with a one-line why.
//
// Tested in tests/signals.test.mjs.

import { eventQuery } from './query.ts';
import { leakGrade } from './leaks.ts';
import type { NewsFlag, NewsItem, PwEvent, PwMarket } from './types.ts';

export type MarketKind = 'release' | 'best-model' | 'price' | 'other';
export type Direction = 'yes' | 'no' | 'context';

export interface MarketTerms {
  kind: MarketKind;
  /** Distinctive words of the question ("claude", "opus"). */
  subject: string[];
  /** The outcome's own entity and its aliases ("openai", "chatgpt", "gpt"), if the outcome names one. */
  entity: string[];
  /** The outcome reads as "no / not" (e.g. "No release by ..."): directions flip. */
  negated: boolean;
  /** "Above $8.40" style outcome: up-moves point to Yes. */
  above: boolean | null;
  /** Model versions the market names, per family ("grok" -> 5), with `plus` for "5.6+" (that version or later). */
  versions: ModelVersion[];
  /** The market itself is about crypto: crypto headlines are allowed. */
  crypto: boolean;
  /** Wording a headline must have to fit the market's resolution source (status-page markets take outage news only). */
  needs: RegExp | null;
}

export interface ModelVersion {
  family: string;
  version: number[];
  plus: boolean;
}

export interface NewsHint {
  direction: Direction;
  strong: boolean;
  /** Why, in a few words: "launch announced", "delay reported". */
  reason: string;
}

export interface MatchedNews {
  item: NewsItem;
  score: number;
  hint: NewsHint;
}

/** Companies and the product names news uses for them. */
const ALIASES: Record<string, string[]> = {
  openai: ['openai', 'chatgpt', 'gpt', 'sam altman', 'sora', 'codex'],
  google: ['google', 'gemini', 'deepmind'],
  anthropic: ['anthropic', 'claude'],
  xai: ['xai', 'grok', 'spacexai', 'spacexsi'],
  meta: ['meta', 'llama'],
  alibaba: ['alibaba', 'qwen'],
  moonshot: ['moonshot', 'kimi'],
  'z.ai': ['z.ai', 'zhipu', 'glm'],
  deepseek: ['deepseek'],
  mistral: ['mistral'],
  microsoft: ['microsoft', 'copilot'],
  nvidia: ['nvidia', 'jensen'],
  spacex: ['spacex', 'starship', 'falcon'],
  tesla: ['tesla'],
};
// Polymarket labels xAI's outcome "SpaceXAI" (seen 2027-01-01); news also writes "SpaceXSI".
ALIASES.spacexai = ALIASES.xai;
ALIASES.spacexsi = ALIASES.xai;
const ALL_LABS = ['openai', 'google', 'anthropic', 'xai', 'meta', 'alibaba', 'moonshot', 'z.ai', 'deepseek', 'mistral', 'microsoft'];

const MONTH = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/i;

const RELEASE_DONE = /\b(launch(es|ed)?|releas(es|ed)|is (now )?(out|live|available)|now available|rolls? out|rolling out|ships?|shipped|introduc(es|ed|ing)|unveil(s|ed)?|debuts?|generally available)\b/i;
const FUTURE = /\b(will|plans?|planning|expected|expects|could|may|might|soon|next week|upcoming|coming|set to|poised|prepar\w*|imminent|reportedly)\b/i;
const LEAK = /\b(leak\w*|spotted|rumou?r\w*|insider|teas(e|es|ed|er)|hint(s|ed)?|code (reveals|suggests|shows)|imminent|coming soon)\b/i;
const DELAY = /\b(delay\w*|postpon\w*|push(ed|es)? back|pushed to|slips?|slipped|not (until|before)|hold(s|ing)? off|paus\w*|cancel\w*|scrap\w*|shelv\w*|denies|no plans)\b/i;
const TOP = /(#\s?1\b|\bnumber one\b|\bno\.\s?1\b|\btops?\b|\btopped\b|\btakes? (the )?(top|lead|crown)\b|\bovertak\w*|\bdethron\w*|\bleads?\b|\bfirst place\b|\bbeats?\b|\bstate of the art\b|\bsota\b)/i;
const BOARD = /\b(lmarena|lm arena|chatbot arena|arena|leaderboard|elo|benchmark)\b/i;
const UP = /\b(ris(e|es|ing)|rose|surg\w*|jump\w*|spik\w*|soar\w*|climb\w*|shortage|tight\w*|record high|higher|up \d)/i;
const DOWN = /\b(fall\w*|fell|drop\w*|plung\w*|slump\w*|glut|cheaper|cuts?|slash\w*|lower|declin\w*|down \d)/i;
const CONFIRM = /\b(confirm\w*|announc\w*|approv\w*|success\w*|complet\w*|signs?|signed|wins?|won|achiev\w*)\b/i;
const NEGATIVE = /\b(fail\w*|scrub\w*|abort\w*|explod\w*|reject\w*|denied|blocked|lawsuit|investigat\w*)\b/i;

// Context checks (refinements Step 3): a headline that names the subject can
// still be about something else.
/** Crypto and token talk: "$GROK", memecoins, airdrops, price predictions. Blocks a match unless the market is about crypto. */
export const CRYPTO = /\b(memecoins?|meme ?coins?|crypto\w*|airdrops?|price predictions?|presales?|altcoins?|pump\.fun|tokenomics|on-?chain|blockchain|binance|solana|ethereum|bitcoin|\w+coin|(coin|token) (price|sale|launch|holders?|rall\w+|pump\w*))\b/i;
/** A ticker such as $GROK (capitals only, so "$5" and "$8.40" don't count). */
const TICKER = /\$[A-Z]{3,}\b/;
const OUTAGE = /\b(outages?|down|downtime|degraded|disruption|incidents?|status page|not working|errors?|went offline|offline|restored|back up)\b/i;
const STATUS_MARKET = /\b(status\.|statuspage|outages?|downtime|go(es)? down)\b/i;
const PRICE_WORDS = /\b(price|prices|pricing|cost|costs|rent\w*|per hour|\/hr|index|spot|cheaper|expensive)\b|\$\d/i;

const FAMILIES = 'gpt|grok|claude|fable|mythos|opus|sonnet|haiku|gemini|gemma|llama|deepseek|qwen|kimi|glm|mistral|sora|veo';
const VERSION_RE = new RegExp(`\\b(${FAMILIES})[\\s-]{0,2}v?(\\d+(?:\\.\\d+)?)(\\+)?`, 'gi');

/** Model (or product) versions named in a text, e.g. "Claude Opus (5.6+)" -> opus 5.6 plus. Pure. */
export function versionsIn(text: string): ModelVersion[] {
  // "Next Grok Model (4.8+)" -> "Grok 4.8+": drop the brackets, then a "Model" word before the number.
  const t = text.replace(/\(\s*(\d+(?:\.\d+)?\+?)\s*\)/g, ' $1').replace(/\s+models?\s+(?=\d)/gi, ' ');
  const out: ModelVersion[] = [];
  for (const m of t.matchAll(VERSION_RE)) out.push({ family: m[1].toLowerCase(), version: m[2].split('.').map(Number), plus: Boolean(m[3]) });
  return out;
}

/** True when the headline names a family the market versions, but only with other versions ("Grok 4.8" for a "Grok 5" market). */
export function versionMismatch(market: ModelVersion[], title: string): boolean {
  if (!market.length) return false;
  const seen = versionsIn(title);
  for (const fam of new Set(market.map(v => v.family))) {
    const theirs = seen.filter(v => v.family === fam);
    if (!theirs.length) continue;
    const ours = market.filter(v => v.family === fam);
    const fits = theirs.some(h =>
      ours.some(o => {
        // Compare at the market's precision: "Grok 5" takes 5.1, not 4.8; "Gemini 3.5" refuses a bare "Gemini 3".
        const n = o.version.length;
        const hv = [...h.version, 0, 0].slice(0, n);
        const cmp = hv.reduce((c, x, i) => c || Math.sign(x - o.version[i]), 0);
        return cmp === 0 || (o.plus && cmp > 0);
      }),
    );
    if (!fits) return true;
  }
  return false;
}

/** Why a headline that names the market still doesn't fit it, or null when it fits. Pure. */
export function contextMiss(title: string, t: MarketTerms): string | null {
  if (!t.crypto && (CRYPTO.test(title) || TICKER.test(title))) return 'crypto or token talk';
  if (versionMismatch(t.versions, title)) return 'another model version';
  if (t.needs && !t.needs.test(title)) return "doesn't fit the resolution source";
  return null;
}

function escape(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
/** Whole-word, case-insensitive. */
export function has(text: string, term: string): boolean {
  return new RegExp(`(^|[^\\p{L}\\p{N}])${escape(term)}($|[^\\p{L}\\p{N}])`, 'iu').test(text);
}
const hasAny = (text: string, terms: string[]) => terms.some(t => has(text, t));

export function marketTerms(event: PwEvent, market: PwMarket): MarketTerms {
  const title = event.title;
  const label = market.label === event.title ? '' : market.label;
  const kind: MarketKind = /best ai model|top ai model|#1 (ai|model)|best model/i.test(title)
    ? 'best-model'
    : /\breleas|\blaunch/i.test(title)
      ? 'release'
      : /\bprice|\brental|\$\d/i.test(title + ' ' + label)
        ? 'price'
        : 'other';
  const subject = eventQuery(title)
    .split(' ')
    .filter(Boolean)
    .map(w => w.toLowerCase());
  // The outcome names an entity only if it is not a date, a price or a yes/no phrase.
  let entity: string[] = [];
  const isDate = MONTH.test(label) || /\b(no release|by|before|after|q[1-4])\b/i.test(label);
  const isPrice = /\$|\d/.test(label);
  if (label && !isDate && !isPrice) {
    const key = label.toLowerCase().trim();
    entity = ALIASES[key] ?? [key];
  }
  const text = `${title} ${market.question ?? ''} ${label}`;
  const resolution = `${event.resolutionSource ?? ''} ${title}`;
  return {
    kind,
    subject,
    entity,
    versions: versionsIn(title),
    crypto: CRYPTO.test(text) || TICKER.test(text),
    needs: STATUS_MARKET.test(resolution) ? OUTAGE : kind === 'price' ? PRICE_WORDS : null,
    negated: /^\s*no\b|\bnot\b/i.test(label),
    above: /\babove\b|\bover\b|\bmore than\b|>/i.test(label) ? true : /\bbelow\b|\bunder\b|\bless than\b|</i.test(label) ? false : null,
  };
}

/** Which way one headline points for this market, by its wording (and its source's flags, when known). */
export function hintFor(title: string, t: MarketTerms, flags?: NewsFlag[]): NewsHint {
  const flip = (h: NewsHint): NewsHint => (t.negated && h.direction !== 'context' ? { ...h, direction: h.direction === 'yes' ? 'no' : 'yes' } : h);
  const subjectHit = t.subject.length > 0 && hasAny(title, t.subject);
  const entityHit = t.entity.length > 0 && hasAny(title, t.entity);
  const hard = flags ? flags.includes('leak-strong') : leakGrade(title) === 'strong';

  if (t.kind === 'release' && (subjectHit || entityHit)) {
    if (DELAY.test(title)) return flip({ direction: 'no', strong: true, reason: 'delay or denial reported' });
    if (RELEASE_DONE.test(title) && !FUTURE.test(title)) return flip({ direction: 'yes', strong: true, reason: 'launch reported' });
    if (hard) return flip({ direction: 'yes', strong: true, reason: 'hard leak (model found in code / API / builds): launch may be hours or days away' });
    if (LEAK.test(title) || FUTURE.test(title)) return flip({ direction: 'yes', strong: false, reason: 'leak or teaser: launch may be near' });
  }

  if (t.kind === 'best-model') {
    const rivals = ALL_LABS.filter(l => !t.entity.includes(l)).flatMap(l => ALIASES[l]);
    const rivalHit = hasAny(title, rivals);
    if (TOP.test(title) && entityHit) return { direction: 'yes', strong: BOARD.test(title), reason: 'leads or tops a ranking' };
    if (TOP.test(title) && rivalHit && BOARD.test(title)) return { direction: 'no', strong: false, reason: 'a rival tops the leaderboard' };
    if (RELEASE_DONE.test(title) && entityHit) return { direction: 'yes', strong: false, reason: 'new model could lift its score' };
    if (RELEASE_DONE.test(title) && rivalHit && !entityHit) return { direction: 'no', strong: false, reason: 'rival release could take #1' };
  }

  if (t.kind === 'price' && t.above !== null && subjectHit) {
    if (UP.test(title)) return { direction: t.above ? 'yes' : 'no', strong: false, reason: 'prices reported rising' };
    if (DOWN.test(title)) return { direction: t.above ? 'no' : 'yes', strong: false, reason: 'prices reported falling' };
  }

  if (t.kind === 'other' && (subjectHit || entityHit)) {
    if (NEGATIVE.test(title) || DELAY.test(title)) return flip({ direction: 'no', strong: hard, reason: hard ? 'hard leak or filing points to a setback' : 'setback reported' });
    if (CONFIRM.test(title) && !FUTURE.test(title)) return flip({ direction: 'yes', strong: hard, reason: hard ? 'hard leak or filing points to it happening' : 'confirmation reported' });
  }
  // A hard leak with no clear direction (a scoop, a filing, a stealth model) is still worth reading.
  if (hard && (subjectHit || entityHit)) return { direction: 'context', strong: true, reason: 'hard leak, scoop or filing: read it' };
  return { direction: 'context', strong: false, reason: 'background' };
}

const DAY = 86_400_000;
export const MIN_MATCH = 0.3;

/**
 * How closely one headline bears on this market (0..1), or 0 when it does
 * not name the market's subject or outcome at all. Recency halves the score
 * every three days; official sources and directional wording add a little.
 */
export function relevance(item: NewsItem, t: MarketTerms, now: number): number {
  const title = item.title;
  const subjHits = t.subject.filter(w => has(title, w)).length;
  const subj = t.subject.length ? subjHits / t.subject.length : 0;
  const entityHit = t.entity.length > 0 && hasAny(title, t.entity);
  const board = t.kind === 'best-model' && BOARD.test(title);
  if (!subjHits && !entityHit && !board) return 0;
  if (contextMiss(title, t)) return 0;
  // A multi-outcome market about one company needs that company named.
  if (t.entity.length && !entityHit && t.kind !== 'best-model') return 0;
  let s = 0.55 * subj + (entityHit ? 0.35 : 0) + (board ? 0.25 : 0);
  if (item.flags.includes('official')) s += 0.1;
  if (item.flags.includes('release') || item.flags.includes('leak')) s += 0.05;
  if (item.flags.includes('leak-strong')) s += 0.05;
  const age = item.publishedAt ? Math.max(0, now - Date.parse(item.publishedAt)) / DAY : 7;
  return Math.min(1, s) * Math.max(0.2, Math.pow(0.5, age / 3));
}

/** The headlines that bear on this market, best first, each with its hint. */
export function matchNews(items: NewsItem[], event: PwEvent, market: PwMarket, now: number, limit = 8): MatchedNews[] {
  const t = marketTerms(event, market);
  const seen = new Set<string>();
  return items
    .map(item => ({ item, score: relevance(item, t, now), hint: hintFor(item.title, t, item.flags) }))
    .filter(m => m.score >= MIN_MATCH)
    // Directional headlines get a small lift: they are the ones that can move the market.
    .sort((a, b) => b.score + (b.hint.direction !== 'context' ? 0.1 : 0) - (a.score + (a.hint.direction !== 'context' ? 0.1 : 0)))
    .filter(m => {
      const k = m.item.title.toLowerCase().slice(0, 60);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .slice(0, limit);
}

/** Counts for a one-line summary: how many headlines point each way. */
export function tally(matches: MatchedNews[]) {
  return {
    yes: matches.filter(m => m.hint.direction === 'yes').length,
    no: matches.filter(m => m.hint.direction === 'no').length,
    context: matches.filter(m => m.hint.direction === 'context').length,
  };
}
