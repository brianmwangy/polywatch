# TODO

Working list for PolyWatch. Check items off with a date; add follow-ups as they surface.

## Step 1: app shell and live markets
- [x] 2026-12-19 Polymarket tech/AI events closing within 7/14/30 days, watchlist tabs, sort, search, closing-this-week and 24h-movers panels, event drawer with resolution rules.
- [x] 2026-12-19 Paper portfolio (localStorage, export/import), priced from Polymarket for open and closed markets.
- [ ] low - Dockerfile / docker-compose like IRONSIGHT's, if the app is to run as a service.

## Step 1b: rankings
- [x] 2026-12-19 Rankings page (priority, surety, probability, payoff) and priority sort on the grid; tweet-count markets dropped at the owner's request.
- [ ] Revisit the priority weights once there is a track record (step 4) showing which factors mattered.

## Step 2: news feeds per watchlist
- [x] 2026-12-19 Newsrooms (OpenAI, Google AI, DeepMind, NVIDIA x2), Google News per watchlist (covers Anthropic, xAI, SpaceX), Hacker News, Reddit, Hugging Face new models; News page, latest-news panel, related news per market, source health.
- [x] 2026-12-19 X via `X_BEARER_TOKEN` (optional), lab/company/leak-tracker accounts per watchlist, refreshed every `X_REFRESH_MINUTES` (default 180).
- [x] 2026-12-19 Owner's first run: 21 of 27 sources live; all six Reddit feeds refused. Reddit moved to app-only OAuth (off without keys, so not counted as a failure) and Hugging Face trending added.
- [ ] Reddit keys: new ones need Reddit's approval since 2025-11. Apply only if the community feeds turn out to matter.
- [ ] Check the X handles in `X_ACCOUNTS` once with a real key.
- [ ] Anthropic and xAI have no RSS feed. Add one if they publish it.
- [ ] GitHub releases skipped (60 requests/hour without a token); revisit if Hugging Face misses releases.
- [ ] Daily LMArena leaderboard snapshot (feeds the best-model forecast): moved to step 3, where the agent reads it.

## Step 3: twice-daily agent reads
- [ ] 8 AM and 8 PM Nairobi: one agent per area writes own probability, edge, confidence and cited evidence per market; dashboard ranks by edge.

## Step 4: track record
- [ ] Log every call and its resolution; calibration (Brier) score; portfolio returns over time.
