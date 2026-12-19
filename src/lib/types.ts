// Shapes shared by the API routes and the UI, defined once.

import type { WatchlistId } from './watchlists.ts';

export interface PwOutcome {
  label: string;
  /** Probability 0..1 (Polymarket price in dollars per share). */
  price: number;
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
  change24h: number | null;
  change7d: number | null;
  bestBid: number | null;
  bestAsk: number | null;
  closed: boolean;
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
