// The watchlists PolyWatch follows. Each is a set of Polymarket tag ids (where
// Polymarket files the markets) plus a title pattern, because several of the
// AI markets (releases, leaderboards) only share the broad "AI" tag.
//
// An event goes to the first watchlist whose pattern matches its title, then to
// the first whose tag it carries, else to "other". Order matters: "Next Claude
// Opus released by...?" carries the Anthropic tag but belongs in RELEASES.

export interface Watchlist {
  id: WatchlistId;
  label: string;
  /** What PolyWatch reads for it (shown on the tab). */
  blurb: string;
  /** Polymarket tag ids, looked up from gamma-api.polymarket.com/tags/slug/<slug>. */
  tagIds: string[];
  /** Matched against the event title. */
  pattern: RegExp | null;
}

export type WatchlistId = 'best-model' | 'releases' | 'openai' | 'musk' | 'spacex' | 'jensen' | 'other';

export const WATCHLISTS: Watchlist[] = [
  {
    id: 'best-model',
    label: 'Best model',
    blurb: 'Monthly leaderboard markets (LMArena, LiveBench and others). Settle on a public ranking.',
    tagIds: [],
    pattern: /best\b.*\b(model|ai lab|ai company)|#\d ai (model|lab)|\btop\b.*\bmodel\b|arena|livebench|openrouter|humanity.?s last exam/i,
  },
  {
    id: 'releases',
    label: 'Model releases',
    blurb: 'Release-date markets for new models. Leaks and changelogs often move before the odds do.',
    tagIds: [],
    pattern: /\breleased?\b|\blaunch(es|ed)?\b.*\bmodel\b/i,
  },
  {
    id: 'openai',
    label: 'OpenAI',
    blurb: 'OpenAI company markets: valuation, IPO, products, outages, people.',
    // No tag fallback: Polymarket's OpenAI tag also covers general AI-policy markets.
    tagIds: [],
    pattern: /openai|sam altman|chatgpt|\bcodex\b|\bgpt\b/i,
  },
  {
    id: 'musk',
    label: 'Elon Musk',
    blurb: 'Musk markets: xAI / Grok, Tesla, his companies and net worth (tweet-count markets left out).',
    tagIds: ['282', '101866', '728'],
    pattern: /\belon\b|\bmusk\b|\bxai\b|\bgrok\b|\btesla\b/i,
  },
  {
    id: 'spacex',
    label: 'SpaceX',
    blurb: 'Starship flights, launches, Starlink and the SpaceX business.',
    tagIds: ['63'],
    pattern: /spacex|starship|starlink|falcon/i,
  },
  {
    id: 'jensen',
    label: 'Jensen / NVIDIA',
    blurb: 'Jensen Huang and NVIDIA markets, plus GPU rental prices.',
    tagIds: ['1330'],
    pattern: /jensen|nvidia|\b[abh]\d{2,3}\b.*rental|gpu rental/i,
  },
  {
    id: 'other',
    label: 'Other AI / tech',
    blurb: 'Everything else in Polymarket’s Tech and AI sections.',
    tagIds: [],
    pattern: null,
  },
];

/** Polymarket's broad sections, read on top of each watchlist's own tags. */
export const SECTION_TAG_IDS = ['439' /* AI */, '1401' /* Tech */];

/**
 * Read only for the events a watchlist pattern claims: the OpenAI tag (537)
 * is mostly general AI policy, and the Jensen Huang tag (106565) also holds
 * events where he is one option among many ("Who will Trump pardon?").
 */
export const NARROW_TAG_IDS = ['537', '106565'];

/**
 * Markets the owner chose not to follow (2026-12-19): tweet-count markets.
 * Dropped whatever tag they arrive under.
 */
export const EXCLUDE_PATTERN = /#\s*(of\s*)?tweets|\btweet count/i;

export function allTagIds(): string[] {
  return [...new Set([...SECTION_TAG_IDS, ...WATCHLISTS.flatMap(w => w.tagIds), ...NARROW_TAG_IDS])];
}

/** An event stays if it is not excluded and a watchlist claims it or it sits in Polymarket's AI / Tech sections. */
export function keepEvent(title: string, watchlistId: WatchlistId, tagIds: string[]): boolean {
  if (EXCLUDE_PATTERN.test(title)) return false;
  return watchlistId !== 'other' || tagIds.some(t => SECTION_TAG_IDS.includes(t));
}

export function classify(title: string, tagIds: string[]): WatchlistId {
  for (const w of WATCHLISTS) if (w.pattern?.test(title)) return w.id;
  for (const w of WATCHLISTS) if (w.tagIds.some(t => tagIds.includes(t))) return w.id;
  return 'other';
}

export function watchlist(id: string): Watchlist | undefined {
  return WATCHLISTS.find(w => w.id === id);
}
