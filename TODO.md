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
- [ ] Lab newsrooms (OpenAI, Anthropic, Google DeepMind, xAI, NVIDIA, SpaceX), Google News per market, Hacker News, Reddit, Hugging Face new models, GitHub releases.
- [ ] Daily LMArena leaderboard snapshot (feeds the best-model forecast).
- [ ] X via the owner's Basic plan (limited reads): a short list of known leakers and lab/company accounts. Free tier as fallback. Key in `.env.local`, never committed. (Tweet-count markets are out of scope for now.)

## Step 3: twice-daily agent reads
- [ ] 8 AM and 8 PM Nairobi: one agent per area writes own probability, edge, confidence and cited evidence per market; dashboard ranks by edge.

## Step 4: track record
- [ ] Log every call and its resolution; calibration (Brier) score; portfolio returns over time.
