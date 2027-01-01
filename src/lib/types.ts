// Shapes shared by the API routes and the UI, defined once.

import type { WatchlistId } from './watchlists.ts';

export interface PwOutcome {
  label: string;
  /** Probability 0..1 (Polymarket price in dollars per share). */
  price: number;
  /** Polymarket CLOB token id for this outcome (price history); missing on old data. */
  token?: string;
}

export interface PwMarket {
  id: string;
  question: string;
  slug: string;
  /** Short name inside a multi-outcome event ("Google", "January 15"). */
  label: string;
  outcomes: PwOutcome[];
  /** Price of "Yes", or of the first outcome when there is no Yes. */
  yes: number;
  endDate: string | null;
  volume: number;
  volume24hr: number;
  liquidity: number;
  /** Yes price change over the last hour (Gamma oneHourPriceChange); absent on data saved before 0.21. */
  change1h?: number | null;
  change24h: number | null;
  change7d: number | null;
  bestBid: number | null;
  bestAsk: number | null;
  closed: boolean;
  /**
   * Polymarket's own resolution status (Gamma umaResolutionStatus): resolved =
   * officially settled; proposed / disputed = a result is pending on UMA; null =
   * none reported (open, or settled automatically). Absent on data saved before 0.20.
   */
  settlement?: 'resolved' | 'proposed' | 'disputed' | null;
}

export interface PwEvent {
  id: string;
  slug: string;
  title: string;
  description: string;
  resolutionSource: string;
  image: string | null;
  watchlist: WatchlistId;
  tags: string[];
  volume: number;
  volume24hr: number;
  liquidity: number;
  /** Earliest close among the markets shown. */
  closesAt: string;
  binary: boolean;
  /** One winner among its markets (Gamma negRisk): their Yes prices add up to about 100%. */
  exclusive?: boolean;
  /** Only the markets that close inside the window, highest Yes first. */
  markets: PwMarket[];
}

/** GET /api/markets */
export interface MarketsResponse {
  events: PwEvent[];
  days: number;
  updated: string;
  /** False when any Polymarket tag failed to load: the list may be incomplete. */
  sourceOk: boolean;
  error?: string;
}

/** GET /api/prices?ids= */
export interface PricesResponse {
  markets: PwMarket[];
  updated: string;
  sourceOk: boolean;
  error?: string;
}

/**
 * leak = sounds like a leak; leak-strong = a HARD LEAK: a concrete artefact from
 * a source tier that may stand alone, or a claim confirmed by a second
 * independent source; leak-claim = concrete wording from a reporting or general
 * source, not yet confirmed (shown UNCONFIRMED). See leakGrade, flagsFor, clusterNews.
 */
export type NewsFlag = 'official' | 'release' | 'leak' | 'leak-strong' | 'leak-claim';

/** Where a headline comes from, by trust (sources.ts tierOf explains each). */
export type SourceTier = 'official' | 'data' | 'reporting' | 'tracker' | 'general';

export interface NewsItem {
  id: string;
  title: string;
  url: string;
  /** Source display name ("Google News · OpenAI", "r/LocalLLaMA"). */
  source: string;
  sourceId: string;
  /** Publisher inside an aggregator (Google News "Reuters", X "@sama"). */
  publisher?: string;
  publishedAt: string | null;
  watchlists: WatchlistId[];
  flags: NewsFlag[];
  /** How far it can be trusted on its own (sources.ts tierOf). Absent on items saved before 0.17. */
  tier?: SourceTier;
  /** Set when other reports of the same story were folded into this one (clusterNews): reports in all, independent sources, their names. */
  cluster?: { reports: number; sources: number; names: string[] };
  /** Engagement where the source gives one: HN points, Reddit score, X likes. */
  score?: number;
}

export interface SourceStatus {
  id: string;
  name: string;
  kind: string;
  /** off = not configured (X without a key); never counted as a failure. */
  state: 'ok' | 'error' | 'off';
  error?: string;
  /** Works, but worth knowing: e.g. the code it watches has not changed for weeks. */
  note?: string;
  count: number;
  fetchedAt: string | null;
}

/** GET /api/news */
export interface NewsResponse {
  items: NewsItem[];
  sources: SourceStatus[];
  updated: string;
  /** False when any configured source failed: the list may be missing news. */
  sourceOk: boolean;
  error?: string;
}

export type Confidence = 'low' | 'medium' | 'high';

/** One analyst's estimate for one market, as saved in a run. */
export interface Estimate {
  marketId: string;
  eventSlug: string;
  eventTitle: string;
  label: string;
  watchlist: WatchlistId;
  /** PolyWatch's probability that the market resolves Yes, 0..1. */
  probability: number;
  confidence: Confidence;
  rationale: string;
  keyRisk: string;
  /** Sources the analyst cites; pointsTo / why say what each implies for this market (absent in runs before 2026-12-19). */
  evidence: { title: string; url: string; pointsTo?: 'yes' | 'no' | 'context'; why?: string; publishedAt?: string; tier?: SourceTier }[];
  /** Polymarket's Yes price when the estimate was made (for the track record). */
  priceAtRun: number;
  endDate: string | null;
  /** When the newest run that read this market finished (set on blended estimates): the analysis time shown beside it. */
  analysedAt?: string;
  /** Set on blended estimates (see blendEstimates): how many runs were averaged, their high-low range, the previous run's value, and whether they disagree too much to back a pick. */
  runs?: number;
  spread?: number;
  previous?: number;
  unstable?: boolean;
  /** Set by withTriggers (triggers.ts) when news since the analysis overturns it: official news or a hard leak (invalidated), or strong news against it (review). */
  trigger?: EstimateTrigger;
  /** The forecast validator's verdict at the run (validator.ts). Absent on runs before 0.20, which count as unchecked, not failed. */
  validation?: Validation;
}

export type CheckId = 'fresh' | 'consistent' | 'evidence' | 'source' | 'uncertainty';

/** One pass/fail per estimate from validator.ts: a failed estimate is published and shown, marked, but never a pick or an Advisor suggestion. */
export interface Validation {
  ok: boolean;
  at: string;
  failed: { check: CheckId; why: string }[];
  /** Checks that could not be run (a price lookup failed): said so, never read as passed. */
  unchecked: CheckId[];
}

export interface EstimateTrigger {
  status: 'invalidated' | 'review';
  kind: 'official' | 'hard-leak' | 'against';
  reason: string;
  title: string;
  url: string;
  at: string;
}

export interface NextMonthForecast {
  /** What the forecast is about, e.g. "LMArena text #1 at end of January 2027". */
  question: string;
  picks: { name: string; probability: number }[];
  reasoning: string;
}

export interface AnalystReport {
  watchlist: WatchlistId;
  summary: string;
  ok: boolean;
  error?: string;
  forecast?: NextMonthForecast;
  marketsSent: number;
}

/** One full run of the analysts, saved to data/insights/runs/<id>.json. */
export interface InsightsRun {
  id: string;
  startedAt: string;
  finishedAt: string;
  trigger: 'schedule' | 'manual' | 'cli';
  model: string;
  estimates: Estimate[];
  analysts: AnalystReport[];
  brief: { headline: string; picks: { marketId: string; why: string }[]; watchOut: string } | null;
  usage: { inputTokens: number; outputTokens: number; cacheReadTokens: number; webSearches: number; estCostUsd: number };
  /** Some analysts failed or a feed was down: the run is incomplete. */
  complete: boolean;
  problems: string[];
}

/** GET /api/insights */
export interface InsightsResponse {
  run: InsightsRun | null;
  running: boolean;
  /** Why runs cannot happen here (no Claude credentials, Ollama down or model not pulled), if so. */
  disabled?: string;
  /** The estimates every page uses: each market blended over the last few runs (newest counts most). */
  blended?: Estimate[];
  /** Set on the hosted site (Vercel): runs come from GitHub Actions, so there is no RUN NOW here. */
  hosted?: string;
  /** Which engine runs the analysts. */
  engine?: { provider: 'anthropic' | 'ollama'; model: string; webSearch: boolean };
  schedule: { times: string[]; timeZone: string; enabled: boolean; next: string | null };
  /** News triggers on `blended` (triggers.ts): whether they could be checked now. Unchecked must say so, never read as "nothing new". */
  triggers?: { checked: boolean; count: number; error?: string };
  error?: string;
}

/** GET /api/revisions?id= : every run's read on one market (revisions.ts). */
export interface RevisionsResponse {
  marketId: string;
  revisions: import('./revisions.ts').Revision[];
  updated: string;
  sourceOk: boolean;
  error?: string;
}

/** GET /api/book?token= : order-book depth for one outcome (book.ts). */
export interface BookResponse {
  depth: import('./book.ts').BookDepth | null;
  updated: string;
  sourceOk: boolean;
  error?: string;
}

/** GET /api/history */
export interface HistoryResponse {
  points: { t: number; p: number }[];
  interval: '1d' | '1w' | '1m' | 'max';
  updated: string;
  sourceOk: boolean;
  error?: string;
}
