// Authoritative data cards (refinements Step 5, 0.19.0). Pure and client-safe;
// tested in tests/datacards.test.mjs. Fetching lives in dataFeeds.ts.
//
// Many markets settle on a public data source. Reading that source beats
// reading news about it, so each card shows the source's own numbers:
//   - Arena (LMArena) text leaderboard, from Arena's public dataset on Hugging
//     Face (lmarena-ai/leaderboard-dataset, read through the datasets-server
//     API): leader, gap, the market's company, and recent leaders.
//   - SpaceX launch schedule, from The Space Devs' Launch Library 2 (free, 15
//     requests an hour without a key, so it is cached for 30 minutes).
//   - Releases: a qualifying model already listed in code or a model catalogue
//     (OpenRouter, SDK commits), from the news PolyWatch already reads.
// Left out for now, no free feed we may read: GPU rental indices (Ornn,
// Silicon Data are paid) and LiveBench (no published table endpoint).
// A card that could not be read says so; it never shows as "no data".

import { CRYPTO, marketTerms, versionMismatch, versionsIn } from './signals.ts';
import type { NewsItem, PwEvent, PwMarket } from './types.ts';

// ---- Arena ----

export interface ArenaRow {
  model: string;
  org: string;
  license: string;
  rating: number;
  lower: number | null;
  upper: number | null;
  votes: number | null;
  rank: number;
  category: string;
  published: string;
}

/** Which Arena table a market settles on: style control off ("text") or on ("text_style_control"), and the category. */
export interface ArenaVariant {
  config: 'text' | 'text_style_control';
  category: 'overall' | 'math';
}

export const ARENA_VARIANTS: ArenaVariant[] = [
  { config: 'text', category: 'overall' },
  { config: 'text', category: 'math' },
  { config: 'text_style_control', category: 'overall' },
];

export const variantKey = (v: ArenaVariant) => `${v.config}:${v.category}`;

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : null);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');

/** Rows from the Hugging Face datasets-server /rows or /filter answer. Throws on anything else. */
export function parseArenaRows(json: unknown): ArenaRow[] {
  const rows = (json as { rows?: { row?: Record<string, unknown> }[] })?.rows;
  if (!Array.isArray(rows)) throw new Error((json as { error?: string })?.error || 'unexpected Arena dataset response');
  const out: ArenaRow[] = [];
  for (const r of rows) {
    const x = r?.row ?? {};
    const rating = num(x.rating ?? x.score ?? x.index_score);
    const rank = num(x.rank);
    const model = str(x.model_name);
    if (!model || rating === null || rank === null) continue;
    out.push({
      model,
      org: str(x.organization),
      license: str(x.license),
      rating,
      lower: num(x.rating_lower ?? x.index_score_ci_lower),
      upper: num(x.rating_upper ?? x.index_score_ci_upper),
      votes: num(x.vote_count ?? x.session_count),
      rank,
      category: str(x.category),
      published: str(x.leaderboard_publish_date),
    });
  }
  return out.sort((a, b) => a.rank - b.rank || b.rating - a.rating);
}

/** The Arena table a market settles on, from its title and rules, or null when it isn't an Arena market (or uses a table we don't read). */
export function arenaVariant(event: Pick<PwEvent, 'title' | 'description' | 'resolutionSource'>): ArenaVariant | null {
  const text = `${event.title} ${event.description} ${event.resolutionSource}`;
  if (!/\b(lmarena|arena\.ai|chatbot arena|text arena)\b/i.test(text)) return null;
  if (/\b(webdev|vision|search|image|video|document|coding)\b/i.test(event.title)) return null;
  const config = /style control on|adjustments: style control\)|\(style control on\)/i.test(text) ? 'text_style_control' : 'text';
  const category = /\bmath\b/i.test(event.title) ? 'math' : 'overall';
  if (config === 'text_style_control' && category !== 'overall') return null;
  return { config, category };
}

const orgKey = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
/** Arena organisation names for a company outcome ("Google" -> google; "xAI" -> xai, "SpaceXAI"). */
const ORG_ALIASES: Record<string, string[]> = {
  google: ['google', 'googledeepmind', 'deepmind'],
  openai: ['openai'],
  anthropic: ['anthropic'],
  xai: ['xai', 'spacexai'],
  meta: ['meta', 'metaai'],
  alibaba: ['alibaba', 'qwen'],
  deepseek: ['deepseek', 'deepseekai'],
  moonshot: ['moonshot', 'moonshotai'],
  zai: ['zai', 'zhipu', 'zhipuai'],
  mistral: ['mistral', 'mistralai'],
};
function orgsFor(label: string): string[] {
  const k = orgKey(label);
  for (const [key, list] of Object.entries(ORG_ALIASES)) if (key === k || list.includes(k)) return list;
  return [k];
}

export interface ArenaCard {
  kind: 'arena';
  table: string;
  published: string;
  leader: ArenaRow;
  /** Leader's rating minus the best rival company's best model. */
  gap: number | null;
  /** The top models, one row each (up to 5). */
  top: ArenaRow[];
  /** The market's own company or model, when the outcome names one. */
  subject: { label: string; best: ArenaRow | null; behind: number | null } | null;
  /** Companies at #1 on recent snapshots, newest first (from history). */
  recentLeaders: { published: string; org: string; model: string }[];
}

export const ARENA_TABLE_LABEL: Record<string, string> = {
  'text:overall': 'Text Arena, overall, style control off',
  'text:math': 'Text Arena, math, style control off',
  'text_style_control:overall': 'Text Arena, overall, style control on',
};

/** The card for one market from its table's latest rows (and optional history of #1 rows). Pure. */
export function arenaCard(rows: ArenaRow[], market: Pick<PwMarket, 'label'> | null, variant: ArenaVariant, history: ArenaRow[] = []): ArenaCard | null {
  if (!rows.length) return null;
  const leader = rows[0];
  const rival = rows.find(r => orgKey(r.org) !== orgKey(leader.org));
  const label = market?.label?.trim() ?? '';
  let subject: ArenaCard['subject'] = null;
  if (label && !/^(yes|no)$/i.test(label) && !/\d{4}|\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\w*\s+\d/i.test(label)) {
    const orgs = orgsFor(label);
    const byOrg = rows.find(r => orgs.includes(orgKey(r.org)));
    const byModel = rows.find(r => orgKey(r.model).startsWith(orgKey(label)) || orgKey(label).startsWith(orgKey(r.model).replace(/(max|high|xhigh|low|medium)$/, '')));
    const best = byOrg ?? byModel ?? null;
    subject = { label, best, behind: best ? leader.rating - best.rating : null };
  }
  const seen = new Set<string>();
  const recentLeaders = [...history]
    .filter(r => r.rank === 1)
    .sort((a, b) => b.published.localeCompare(a.published))
    .filter(r => !seen.has(r.published) && Boolean(seen.add(r.published)))
    .slice(0, 6)
    .map(r => ({ published: r.published, org: r.org, model: r.model }));
  return {
    kind: 'arena',
    table: ARENA_TABLE_LABEL[variantKey(variant)] ?? variantKey(variant),
    published: leader.published,
    leader,
    gap: rival ? leader.rating - rival.rating : null,
    top: rows.slice(0, 5),
    subject,
    recentLeaders,
  };
}

// ---- SpaceX launches (Launch Library 2) ----

export interface Launch {
  name: string;
  net: string | null;
  status: string;
  rocket: string;
  mission: string;
  pad: string;
  url: string;
}

/** Launch Library 2 `/launches/upcoming/` or `/previous/` answer. Throws on anything else. */
export function parseLaunches(json: unknown): Launch[] {
  const r = json as { results?: Record<string, unknown>[]; detail?: string };
  if (!Array.isArray(r?.results)) throw new Error(r?.detail || 'unexpected Launch Library response');
  return r.results.map(x => {
    const o = x as {
      name?: unknown; net?: unknown; url?: unknown;
      status?: { name?: unknown; abbrev?: unknown };
      rocket?: { configuration?: { name?: unknown } };
      mission?: { name?: unknown };
      pad?: { name?: unknown; location?: { name?: unknown } };
    };
    return {
      name: str(o.name),
      net: str(o.net) || null,
      status: str(o.status?.name) || str(o.status?.abbrev),
      rocket: str(o.rocket?.configuration?.name),
      mission: str(o.mission?.name),
      pad: [str(o.pad?.name), str(o.pad?.location?.name)].filter(Boolean).join(', '),
      url: str(o.url),
    };
  });
}

export interface LaunchCard {
  kind: 'launches';
  /** The next launch that fits the market (a Starship flight for Starship markets). */
  next: Launch | null;
  /** Scheduled before the market closes, for count markets. */
  scheduledBeforeClose: number | null;
  /** Launched this calendar month so far (UTC), when the previous list was read. */
  launchedThisMonth: number | null;
  upcoming: Launch[];
}

/** The card for a SpaceX market. `previous` = launches already flown (newest first). Pure. */
export function launchCard(event: Pick<PwEvent, 'title' | 'description'>, market: Pick<PwMarket, 'endDate'> | null, upcoming: Launch[], previous: Launch[] | null, now: number): LaunchCard | null {
  if (!/\b(spacex|starship|falcon|launch(es)?)\b/i.test(event.title)) return null;
  if (CRYPTO.test(event.title)) return null;
  const starship = /\bstarship\b/i.test(event.title);
  const fits = (l: Launch) => (starship ? /starship/i.test(`${l.name} ${l.rocket}`) : true);
  const future = upcoming.filter(l => fits(l) && (!l.net || Date.parse(l.net) >= now - 6 * 3_600_000));
  const end = market?.endDate ? Date.parse(market.endDate) : NaN;
  const d = new Date(now);
  const monthStart = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
  return {
    kind: 'launches',
    next: future[0] ?? null,
    scheduledBeforeClose: Number.isFinite(end) ? future.filter(l => l.net && Date.parse(l.net) <= end).length : null,
    launchedThisMonth: previous ? previous.filter(l => fits(l) && l.net && Date.parse(l.net) >= monthStart && Date.parse(l.net) <= now && /success/i.test(l.status)).length : null,
    upcoming: future.slice(0, 4),
  };
}

// ---- Releases (from code and catalogue items already read) ----

export interface ReleaseCard {
  kind: 'release';
  /** Code / catalogue items naming a qualifying model (family and version), newest first. */
  found: NewsItem[];
}

/** For a versioned release market: catalogue or code items that name a qualifying model. Pure. */
export function releaseCard(event: Pick<PwEvent, 'title'> & Partial<PwEvent>, market: PwMarket, news: NewsItem[]): ReleaseCard | null {
  const versions = versionsIn(event.title);
  if (!versions.length || !/\b(releas|launch)/i.test(event.title)) return null;
  const t = marketTerms(event as PwEvent, market);
  const found = news
    .filter(n => n.tier === 'data')
    .filter(n => versionsIn(n.title).some(v => versions.some(m => m.family === v.family)))
    .filter(n => !versionMismatch(t.versions, n.title));
  return { kind: 'release', found: found.slice(0, 4) };
}

// ---- One snapshot of every feed (GET /api/data) ----

export interface FeedState<T> {
  ok: boolean;
  data: T;
  error?: string;
  fetchedAt: string | null;
}

export interface DataSnapshot {
  arena: Record<string, FeedState<ArenaRow[]>>;
  arenaHistory: FeedState<ArenaRow[]>;
  launches: FeedState<Launch[]>;
  launchesPrevious: FeedState<Launch[]>;
  updated: string;
  /** False when any feed failed: a card from it says so. */
  sourceOk: boolean;
  error?: string;
}

export type DataCard = ArenaCard | LaunchCard | ReleaseCard;

/** Every card for one market, plus the feeds that failed for it (named, never silent). Pure. */
export function cardsFor(event: PwEvent, market: PwMarket, snap: DataSnapshot | null, news: NewsItem[], now: number): { cards: DataCard[]; failed: string[] } {
  const cards: DataCard[] = [];
  const failed: string[] = [];
  const v = arenaVariant(event);
  if (v) {
    const f = snap?.arena[variantKey(v)];
    if (!f || !f.ok) failed.push(`Arena leaderboard${f?.error ? ` (${f.error})` : ''}`);
    const c = f?.ok ? arenaCard(f.data, market, v, v.config === 'text' && v.category === 'overall' && snap?.arenaHistory.ok ? snap.arenaHistory.data : []) : null;
    if (c) cards.push(c);
  }
  if (/\b(spacex|starship)\b/i.test(event.title)) {
    const f = snap?.launches;
    if (!f || !f.ok) failed.push(`launch schedule${f?.error ? ` (${f.error})` : ''}`);
    const c = f?.ok ? launchCard(event, market, f.data, snap?.launchesPrevious.ok ? snap.launchesPrevious.data : null, now) : null;
    if (c) cards.push(c);
  }
  const r = releaseCard(event, market, news);
  if (r && r.found.length) cards.push(r);
  return { cards, failed };
}

const date = (iso: string | null) => (iso ? iso.slice(0, 16).replace('T', ' ') + ' UTC' : 'date unknown');
const r0 = (x: number) => Math.round(x);

/** One or two plain lines per card for the analyst prompt. Pure. */
export function cardText(c: DataCard): string {
  if (c.kind === 'arena') {
    const s = c.subject?.best
      ? ` ${c.subject.label}'s best: ${c.subject.best.model} (#${c.subject.best.rank}, ${r0(c.subject.best.rating)}${c.subject.behind ? `, ${r0(c.subject.behind)} behind` : ''}).`
      : c.subject
        ? ` ${c.subject.label}: not on the table.`
        : '';
    const hist = c.recentLeaders.length ? ` Recent #1s: ${c.recentLeaders.map(h => `${h.published} ${h.org}`).join(', ')}.` : '';
    return `${c.table} as published ${c.published}: #1 ${c.leader.model} (${c.leader.org}, ${r0(c.leader.rating)}${c.leader.votes ? `, ${c.leader.votes} votes` : ''})${c.gap !== null ? `, ${r0(c.gap)} pts ahead of the next company` : ''}. Top 5: ${c.top.map(t => `#${t.rank} ${t.model} (${t.org})`).join('; ')}.${s}${hist}`;
  }
  if (c.kind === 'launches') {
    const n = c.next ? `next ${c.next.name} at ${date(c.next.net)} (${c.next.status})` : 'no matching launch scheduled';
    return `Launch Library 2: ${n}${c.scheduledBeforeClose !== null ? `; ${c.scheduledBeforeClose} scheduled before the market closes` : ''}${c.launchedThisMonth !== null ? `; ${c.launchedThisMonth} flown successfully this month` : ''}.`;
  }
  return `Model catalogue / code already lists: ${c.found.map(f => `${f.title} (${f.source}, ${date(f.publishedAt)})`).join('; ')}.`;
}
