# PolyWatch

An advisory dashboard for **Polymarket's tech and AI markets that close within a month**. It reads live odds, sorts them into watchlists, and tracks a paper portfolio. Later steps add news feeds and twice-daily agent reads that put PolyWatch's own probability next to the market's.

**PolyWatch never places bets.** It advises and records; every position is logged by hand. Nothing here is financial advice.

Built on the layout and conventions of [IRONSIGHT](https://github.com/brianmwangy/IRONSIGHT), with a Polymarket-style card grid in Space Mono.

## Run it

```bash
npm install
npm run dev        # http://localhost:3000
npm run build && npm start
npm test           # unit tests (node --test)
npm run lint
npm run typecheck
```

No API keys are needed for what is built so far.

## What it does today

| Page | What you get |
|---|---|
| **Markets** (`/`) | Every open Polymarket event in the AI and Tech sections (plus the watchlist tags below) with at least one market closing within 7, 14 or 30 days. Polymarket-style cards: a chance gauge and Yes/No prices for single markets, the top three outcomes with 24h moves for multi-outcome ones. Tabs per watchlist, search, sort by priority (default) / 24h volume / closing soonest / biggest 24h move. Side panels list what closes this week and the biggest 24h moves. Click a card for every market in the window, bid/ask, the resolution rules and source, and a form to log a paper position. |
| **Rankings** (`/rankings`) | Every market (one outcome of an event) ranked by **Priority**, **Surety**, **Probability** or **Payoff**, filterable by watchlist and minimum liquidity, with settled markets (favourite ≥ 97%) hidden by default. Rankings use Polymarket's own prices; they are not a forecast. |
| **Portfolio** (`/portfolio`) | Paper positions with entry price, current price for your side, cost, value and P&L, with totals. Stored in the browser (`localStorage`); Export / Import as JSON for backup. |

A failed or partial Polymarket read is shown as a red **FEED PROBLEM** banner, never as an empty or calm board. A position that cannot be priced is shown as `—` and left out of the totals, never valued at zero.

## Rankings

Defined in `src/lib/rank.ts` (tested in `tests/rank.test.mjs`).

| Ranking | Meaning |
|---|---|
| Priority (0-100) | Where to look first: liquidity 25 + 24h volume 20 + time to close 20 + settles on a public fact 20 (best model and releases score highest) + 24h move 15. Hover a bar on the page for its parts. |
| Surety (0-100) | How far the favourite is from 50%. 0 = coin flip, 100 = settled. |
| Probability | Chance of Yes, highest first. |
| Payoff | Return on the favourite if it wins at today's price, `(1 - p) / p`, before fees. Only favourites at 60% or more. |

Once the agent reads land (step 3), PolyWatch's own probability and the edge against the market become a further ranking.

## Watchlists

Defined in `src/lib/watchlists.ts`. An event goes to the first watchlist whose title pattern matches, then to the first whose Polymarket tag it carries. Tweet-count markets are dropped on purpose (`EXCLUDE_PATTERN`).

| Watchlist | Matches |
|---|---|
| Best model | Leaderboard markets: best model / AI lab, LMArena, LiveBench, OpenRouter share, Humanity's Last Exam |
| Model releases | "released by / on" markets for new models |
| OpenAI | Title mentions OpenAI, ChatGPT, Codex, GPT or Sam Altman |
| Elon Musk | Musk, xAI / Grok, Tesla (tweet-count markets are left out) |
| SpaceX | SpaceX, Starship, Starlink, Falcon |
| Jensen / NVIDIA | Jensen Huang, NVIDIA, GPU rental prices |
| Other AI / tech | Anything else in Polymarket's AI or Tech sections |

## Data sources

| Source | Used for | Refresh |
|---|---|---|
| Polymarket Gamma API (`gamma-api.polymarket.com`, public, no key) | Events, markets, prices | Markets every 2 min, portfolio prices every 1 min |

Gamma serves `/events` pages above 50 items gzip-only; the routes send `Accept-Encoding: gzip`.

## API routes

| Route | Returns |
|---|---|
| `GET /api/markets?days=30` | `MarketsResponse`: events with markets closing within `days` (1-90), `sourceOk`, `error` |
| `GET /api/prices?ids=1,2` | `PricesResponse`: current state of those markets, open or closed |

Shapes are in `src/lib/types.ts`.

## Roadmap

1. ✅ App shell, live tech/AI markets closing within 30 days, paper portfolio.
1b. ✅ Rankings: priority, surety, probability, payoff; tweet-count markets dropped.
2. News feeds per watchlist: lab newsrooms, Google News, Hacker News, Reddit, Hugging Face, GitHub releases, LMArena snapshots, and X (Basic plan, limited reads).
3. Twice-daily agent reads (8 AM and 8 PM Nairobi): own probability vs market price, edge, confidence and cited evidence, ranked by edge. Next-month forecast for the best-model markets.
4. Track record: every call and its resolution, calibration score and portfolio returns.

See `TODO.md` for the working list.

## Licence

MIT. Parts are derived from IRONSIGHT (MIT, Nobler Works); see `LICENSE`.
