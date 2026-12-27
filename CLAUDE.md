# PolyWatch

## Overview
Advisory dashboard for Polymarket tech/AI markets closing within a month (watchlists: best model, model releases, OpenAI, Elon Musk, SpaceX, Jensen/NVIDIA). Public news as insight, positions tracked as a paper portfolio. **Never places bets**: no wallet, no order code, ever.

## Tech Stack
- Next.js 16 + TypeScript + Tailwind 4, Space Mono via `next/font` (self-hosted)
- No database, no separate backend: upstream calls are proxied by Next API routes (`src/app/api/*/route.ts`)
- Portfolio lives in `localStorage` (`src/lib/portfolio.ts`, key `polywatch-portfolio-v1`) with JSON export/import. A position is open, sold (`exitPrice` set by the owner) or won / lost (market closed at >=99¢ / <=1¢); sold and settled P&L is realized, open P&L is marked to the live price. `LogForm` is the one logging form (drawer and Portfolio page).
- Colours are CSS variables in `src/app/globals.css` (dark default, `[data-mode="light"]`); `--accent` is chrome only, green/red/amber carry meaning

## Rules
- A failed or partial feed must say so, never read as calm: routes return an error status or `sourceOk: false`, and the UI shows a FEED PROBLEM banner. An unpriced position is shown as `—` and left out of totals, never valued at zero.
- Gamma `/events` pages above 50 items are gzip-only: always send `Accept-Encoding: gzip`.
- Gamma `/markets?id=` returns open markets only unless `closed=true`; `fetchMarketsById` asks for both.
- Lib files import each other with `.ts` extensions so `node --test` can load them directly.
- Watchlist rules live in `src/lib/watchlists.ts`; add a classification test in `tests/polymarket.test.mjs` when changing a pattern. Tweet-count markets are excluded at the owner's request (2026-12-19).
- News sources live in `src/lib/sources.ts`; parsers in `src/lib/news.ts` are pure and tested against fixtures (`tests/news.test.mjs`). `src/lib/newsCache.ts` caches each source for its `ttlMin` and keeps a failing source's last items while marking it down. `src/lib/query.ts` stays free of server imports because the drawer uses it in the browser.
- X and Reddit are optional: `X_BEARER_TOKEN`, `REDDIT_CLIENT_ID` / `REDDIT_CLIENT_SECRET` in `.env.local` (never committed). Without them those sources are `off` (`KEYED_KINDS` in `sources.ts`), which is not a failure. Reddit blocks anonymous server reads (RSS and .json), so it goes through app-only OAuth on oauth.reddit.com. Keep X reads inside the plan's cap with `X_REFRESH_MINUTES` (default 180).
- Agent reads: `src/lib/insightsRun.ts` (server-only: Anthropic SDK, against a local Ollama model (the default engine, `qwen3:8b`, owner's choice) via its Anthropic-compatible endpoint, or Claude with `INSIGHTS_PROVIDER=anthropic` (the Ollama endpoint has no tool_choice, caching, betas or server tools, so `runLocalUntilSubmit` sends plain Messages requests, runs analysts one at a time, and backs a client `web_search` tool with Ollama's search API when `OLLAMA_API_KEY` is set), files in `data/insights/`, scheduler via `src/instrumentation.ts`); pure parts in `src/lib/insights.ts`. Analysts answer through a strict submit tool (no structured-output format, which would clash with web-search citations). Keep every assistant turn unchanged when resuming (`pause_turn`). Edge is always shown against the live price, with the run-time price kept for the record; stale (>14h) or incomplete runs must say so.
- Track record (`src/lib/track.ts`, pure; route `api/track`): a market is resolved only when closed and settled to >=0.99 / <=0.01; each market is scored once on its final call vs `priceAtRun`; paper leans are $1 on the first LEAN; open leans without a live price are left out, never valued at zero. Per-engine scores rebuild rows from that engine's runs only.
- Market news (`src/lib/signals.ts`, pure, client-safe): a headline is shown for a market only if it names its subject or outcome entity (aliases in `ALIASES`); `hintFor` gives yes / no / context by wording and is labelled a keyword read, never a forecast; a negated outcome ("No release ...") flips it. Analysts get matched headlines per market (`NEWS_PER_MARKET`) plus up to `MAX_MARKET_SEARCHES` targeted searches, and cite evidence with `points_to` + `why`.
- Focus + alerts: starred markets live in `localStorage` (`polywatch-focus-v1`, `useFocus` in `hooks.ts`). `src/lib/alerts.ts` (pure) raises an alert only for a directional, close (score >= 0.45), <24h headline on a focus / position / pick market with a strong wording signal or an official / leak source; route `api/alerts`. Desktop notifications are opt-in, never requested on load. Move alerts (owner asked 2026-12-27 after a Frank Ocean song jumped the odds with no alert): `moveAlertsFor` turns Breaking items into `kind: 'move'` alerts (`MOVE_1H` / `MOVE_24H`, `WATCHED_*` for focus / held), id = market + side + 10¢ band; the route (`breakingScan.ts` shares the Breaking scan) searches news for the top `MOVE_NEWS` and attaches the explaining headline; a failed search leaves `read: 'unchecked'`, never "no news". `NewsAlert.item` is null for a move without a headline; `href` says where it opens.
- X reads use `since_id` (`newestXId` / `mergeX` in `news.ts`) because every returned post is billed; first-party handles are `X_OFFICIAL` in `sources.ts`; leak trackers are the `x-leaks` query (`leakerHandles()` in `leaks.ts`, plus `X_LEAKERS`); `X_WATCHLISTS` keeps a subset of queries. Guide: `docs/X.md`.
- Leaks (`src/lib/leaks.ts`, pure, client-safe), for every market: `leakGrade` = strong for a model found in code / API / builds / catalogues, a leaked document, a filing or notice (trademark, FAA, NOTAM, SEC), a top-outlet exclusive, a stealth model, or a leak-wording post from a leak tracker; weak for rumour wording only. A source's `leaks` field: `tracker` (a tracker's own feed) or `code` (SDK commits, OpenRouter: a model name is itself the leak). Flags `leak` + `leak-strong` (shown HARD LEAK). `hintFor`: hard leak = strong yes on release markets, strong yes/no by wording on others, else strong CONTEXT. Every open market is an alert target with reason `leak` (`leakWatchIds`), alerting on hard leaks only (CONTEXT allowed), once per headline on its best market.
- Leak channels are free and keyless (owner: no spend on X, 2026-12-21): TestingCatalog RSS + Telegram (`telegram` kind, `parseTelegram`, borrowed from IRONSIGHT), OpenRouter models (`openrouter` kind, last 7 days), SDK commit Atom feeds, Google News `gn-scoops`. X is an optional paid add-on, off without a key.
- Hosted X (`src/lib/xFeed.ts`, pure; `scripts/xnews.ts`; `.github/workflows/x-news.yml`, hourly): Actions reads X with since_id from `published/x/feed.json` and commits it to main only when something changed. Without `X_BEARER_TOKEN` the news cache serves that file (rows named `(published)`); no new post for `X_FEED_STALE_H` (12h) or a stored error shows as a source error. Never call X from Vercel.
- Text: base sizes are 12-14px (raised 2px in 0.6.0 for readability); no text-size control (dropped at the owner's request, 2026-12-20).
- Price history (`src/lib/history.ts`, pure; route `api/history`): Polymarket's data API `v2/prices-history` by outcome token id (`PwOutcome.token` from Gamma `clobTokenIds`); the old CLOB endpoint is retired. `newsMoves` gives the price move in the 6h after each matched headline: correlation, never labelled as cause.
- Branding: mark in `src/components/Logo.tsx` (theme colours) and the same drawing on a dark tile in `src/app/icon.svg`; PNGs (`app/apple-icon.png`, `public/icon-192.png`, `public/icon-512.png`, `app/opengraph-image.png`) are rendered from it. `app/manifest.ts` makes the app installable.
- Top picks (`src/lib/shortlist.ts`, pure; `TopPicks` on the Markets page): favourites in `PICK_BAND` (60-80¢, owner's choice) with liquidity >= $5K; tiers backed / agrees / unread from the latest estimates; a market where PolyWatch is below the price is tier `against`: listed in the band table, never a pick; one per event, two per watchlist. `marketsFor` sends band markets to analysts first. Stability (0.9.0, owner asked for consistent picks): `incumbents` (last shown picks, `usePickMemory` in `hooks.ts`, key `polywatch-picks-v1` per band:window) keep their seat within their tier and get a `PICK_BUFFER` (3¢) band margin; every dropped incumbent gets a reason in `dropped`, shown as LAST CHANGE. The memory is only written when markets and insights have both loaded and the markets feed is not partial.
- Blended estimates (`blendEstimates` in `insights.ts`, `blendedEstimates` in `insightsRun.ts`, `InsightsResponse.blended`): the last `BLEND_RUNS` (3) runs within 36h, weights 3:2:1 by run position; spread > 0.2 = `unstable`, confidence low. Every consumer (Insights, Top picks, Rankings, focus, alerts) uses `blended`, never a single run's numbers; the track record still scores each run's own calls.
- Hosting (Vercel, `docs/DEPLOY.md`): `hosted()` (env `VERCEL` or `INSIGHTS_HOSTED=1`) turns off the in-app scheduler and RUN NOW and reads runs from `published/insights/` (committed by `.github/workflows/insights.yml`, Haiku twice daily; traced into the API routes in `next.config.ts`). Never write files on the hosted path. Vercel never calls X; X reaches it through the published X feed (below).
- Breaking (`src/lib/breaking.ts`, pure; route `api/breaking`; page `/breaking`, owner asked 2026-12-24): biggest 24h movers in tech and culture only (`SHOWN`; owner dropped politics, world, sports, crypto, finance on 2026-12-24) closing within 30 days. Gamma has no breaking list, so the route scans 6 pages of `/events` by 24h volume in the window. Noise rules: `NOISE_TAGS` (up/down, temperature, `games`, exact score), recurring markets closing within `RECURRING_MIN_DAYS`, `MIN_VOLUME_24H` / `MIN_MOVE`, one market per event. "Why it moved" is a per-card `/api/news?q=` search matched with `matchNews`; `moveRead` = leak / news (<36h) / no news, and a failed search says so. `marketsFor` puts watchlist markets that moved `BREAKING_READ_MOVE`+ right after the band.
- Paper trade (`src/lib/paper.ts`, pure; `scripts/paper.ts` = `npm run paper`, run by `insights.yml` after the analysts; route `api/paper`; page `/paper`): owner's one-month trial 2026-12-24 to 2027-01-24, $1,000 virtual, trades on `blended` estimates only. Rules in `PAPER`, fixed for the trial: a change needs the owner's yes and a `rulesLog` entry. Each run id trades once (`seenRuns`); unpriced positions stay out of value, never zero. `lessons()` rewrites `published/paper/LESSONS.md` every run; its refinements are drafts, never applied automatically. Paper money only.
- Scheduling: Vercel Cron (`vercel.json`) hits `api/cron/insights` (Bearer `CRON_SECRET`), which dispatches `insights.yml` with `GH_DISPATCH_TOKEN` (fine-grained, Actions read/write, this repo only), both Vercel env vars. GitHub's own cron is the fallback and skips itself if a run finished <6h ago.
- Rankings (`src/lib/rank.ts`) use Polymarket's numbers only and must say they are not a forecast; PolyWatch's own probability/edge is a separate, later ranking.

## Commands
```bash
npm run dev | build | start
npm test          # node --test tests/*.test.mjs
npm run lint
npm run paper     # one paper-trade step into published/paper/ (after an analyst run)
npm run xnews     # one X read into published/x/feed.json (needs X_BEARER_TOKEN)
npm run insights  # one analyst run (needs Ollama running with OLLAMA_MODEL pulled; or INSIGHTS_PROVIDER=anthropic + `ant auth login` / ANTHROPIC_API_KEY)
npm run typecheck # tsc 7 (@typescript/native); `typescript` is aliased to @typescript/typescript6 for typescript-eslint and next build
```

## Structure
```
src/app/            pages (/ markets, /breaking, /insights, /rankings, /track, /paper, /news, /portfolio) and api/ (markets, breaking, prices, history, news, insights, track, alerts, paper, cron/insights)
docs/X.md           X news: accounts, costs, setup
docs/DEPLOY.md      Vercel + GitHub Actions setup
published/insights/ analyst runs published by Actions for the hosted site (committed)
published/x/         X feed published hourly by Actions (committed)
published/paper/    paper-trade ledger + LESSONS.md, stepped after each analyst run (committed)
.github/workflows/  ci.yml, insights.yml (twice-daily hosted run + paper step; started by Vercel Cron), x-news.yml (hourly X read)
vercel.json         Vercel Cron for api/cron/insights
src/components/     Header, AlertBell, Logo, StarButton, LogForm, AddPosition, PriceTrend, FocusPanel, TopPicks, MarketNews, EventCard, EventDrawer, EstimateBadge, NewsList, ModeToggle
src/lib/            breaking.ts, breakingScan.ts (server), paper.ts, polymarket.ts (Gamma client + pure helpers), watchlists.ts, rank.ts, insights.ts, insightsRun.ts, shortlist.ts, signals.ts, leaks.ts, xFeed.ts, alerts.ts, track.ts, history.ts, sources.ts, news.ts, newsCache.ts, query.ts, portfolio.ts, types.ts, hooks.ts, format.ts
tests/              node:test suites
scripts/insights.ts `npm run insights`; scripts/xnews.ts `npm run xnews`; scripts/paper.ts `npm run paper`
data/               run output (git-ignored)
```

## Docs stay current
Update README, this CLAUDE.md and TODO.md in the same commit as the change that makes them wrong.
