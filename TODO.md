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
- [x] 2026-12-19 Six analysts + strategist brief on Claude Opus 5.5 (web search, strict submit tool), edge ranking with LEAN/PASS, next-month LMArena forecast, estimates on cards and drawer, scheduler at 08:00/20:00 Nairobi, RUN NOW and `npm run insights`.
- [x] 2026-12-19 Local engine: Ollama (`INSIGHTS_PROVIDER=ollama`, the default engine since 2026-12-19 with `qwen3:8b`), optional Ollama web search, readiness check lists installed models. Tested against a mock Ollama server only.
- [ ] **First live run.** Built without Anthropic credentials in the build sandbox: the agent loop is tested with a fake client only. Check the first real run's cost and quality, and tune `INSIGHTS_MAX_SEARCHES` / effort.
- [ ] Prompt caching across analysts: confirm `cache_read_input_tokens` > 0 on the first real run (the shared system prompt may be under the minimum cacheable size).

## Step 4: track record
- [x] 2026-12-19 `/track`: final call per market scored against the market price at that run (Brier, skill, hit rate), calibration buckets, paper leans ($1 on the first LEAN), by engine and watchlist. Pure scoring in `src/lib/track.ts` (tests/track.test.mjs).
- [ ] Portfolio returns over time: the portfolio lives in the browser (localStorage), so a history needs saved snapshots. Add if wanted.
- [ ] Revisit LEAN thresholds (MIN_EDGE, confidence) once 30+ leans have resolved.

## Leaks and X
- [x] 2026-12-21 Hard vs weak leak grading, HARD LEAK badge, LEAK WATCH alerts on every open release market, `x-leaks` query, X on the hosted site via the hourly X news Action (0.10.0). Owner: add the `X_BEARER_TOKEN` Actions secret and run the workflow once.
- [x] 2026-12-21 Free leak channels (TestingCatalog RSS + Telegram, OpenRouter, SDK commits, Google News scoops & filings) and leak grading/alerts for every market. X stays an optional paid add-on (owner: no spend for now).
- [x] 2026-12-27 Price-jump watch (move alerts, 0.13.0): a market moving 10+ points in an hour with no matching headline is often a leak trading ahead of the news (Polymarket data API, free).
- [x] 2027-01-01 xAI code watch (0.24.0, owner asked after the Grok 4.8 / Grok 5 leaks): reads Grok names inside xAI's public repositories, hourly on Actions. Replayed on xAI's history it reports Grok 4.8 on 2026-09-29 and nothing for 4.5-4.7, which were already out. Also: "SpaceXAI" outcomes now match Grok / xAI news.
- [ ] xAI has not updated `grok-build` since 2026-09-29. If it stays quiet, try a tracker of Grok's web and app code (Tech Dev Notes, ArtificialWatch) if one has a free feed. Checked and left out: the `@xai-official/grok` npm program, where Grok 4.7 only appeared after its launch.
- [ ] More free channels to try: Bluesky public search (no key), more leak-tracker Telegram channels, LMArena's model list for anonymous models, app-store / changelog pages.
- [ ] Later, if worth paying: X (`docs/X.md`), extra leak accounts via `X_LEAKERS`.
- [ ] Check after a week whether hard-leak alerts fire too often on busy watchlists (Musk, NVIDIA).
- [ ] Alert on a hard leak for a model that has no Polymarket market yet.

## Top picks
- [x] 2026-12-20 Consistent picks (0.9.0): estimates blended over the last 3 runs, unstable flag, sticky picks with a 3¢ buffer, LAST CHANGE note with reasons.
- [ ] Move pick memory server-side (published with the runs) if the owner wants the same picks on every device.
- [x] 2026-12-19 Top 5 picks on the Markets page: favourites at 60-80¢ backed by PolyWatch's read, one per event, two per watchlist; analysts read band markets first.
- [ ] Once the track record has resolved picks, check whether BACKED picks beat the band's base rate; tune MIN_EDGE / band if not.

## Market news
- [x] 2026-12-19 News matched per market (subject/outcome + aliases), yes/no/context hints by wording, analyst-cited evidence with points_to + why, shown in the drawer, Top picks cards and Insights.
- [ ] Check the keyword hints against real feeds on the owner's PC (the cloud sandbox can't reach news hosts); widen `ALIASES` / patterns where good headlines are missed.

## Decision UX (2026-12-20)
- [x] Larger text (+2px across the app). (The A / A+ / A++ zoom button was dropped in 0.7.0: the default size is enough.)
- [x] Sort direction: Rankings column headers (click to sort, again to reverse) and a ↓/↑ on the market grid.
- [x] My focus: star markets; they lead the Markets page with PolyWatch's read and their news.
- [x] ALERTS bell: strong, direct, <24h news on focus / positions / Top picks; opt-in desktop notification + beep.
- [x] X: since_id reads (pay only for new posts), first-party accounts flagged OFFICIAL, guide in docs/X.md.
- [ ] Tune alert thresholds on real feeds (owner's PC); maybe a per-market X search for starred markets only.

## Branding + portfolio (2026-12-20, 0.7.0)
- [x] Logo (watch ring + breakout price line), favicon, app icons, share image, installable manifest.
- [x] Sun / moon icon for light/dark; bell icon for alerts; text-size control removed.
- [x] Portfolio: log market + amount placed + price paid + date; SOLD / REOPEN; WON / LOST on settlement; realized vs unrealized P&L, win/loss.
- [x] Odds trend chart in the market drawer with headlines pinned and the 6h price move after each.
- [x] 2026-12-29 (0.21.0) Deferred chart items: PolyWatch's read over time beside the market (one point per run) and a reads table, 1h / 24h / 7d moves, spread and order-book depth, times in Nairobi and ET, headline dots labelled as timing, not cause.
- [ ] Depth history: Polymarket publishes no past order books, so depth is today's only; log it with the shown-forecast log if the owner wants a trend.
- [x] 2026-12-21 Insights workflow always checks out and pushes `main`; cron moved to :13 past the hour. Owner: set default branch to `main` (it was the PR branch, so schedules ran there and production missed the runs).
- [x] Vercel-ready (0.8.0): hosted mode, Actions job publishing runs to `published/insights/`, docs/DEPLOY.md. Owner: merge PR 1, add the secret, import on Vercel.
- [ ] Prune old published runs if the repo grows too much (track record needs them).
- [ ] Portfolio value over time (needs saved snapshots).

## Paper trade + scheduling (2026-12-24, 0.11.0)
- [x] 2026-12-24 One-month paper trade (to 2027-01-24): rules-based $1,000 bankroll on blended estimates, `/paper` page, lessons draft after every run. First step published with this PR (2 positions).
- [x] 2026-12-24 Vercel Cron dispatches the insights workflow on time; GitHub's late schedule is a fallback that skips itself. Owner: add `GH_DISPATCH_TOKEN` and `CRON_SECRET` on Vercel (docs/DEPLOY.md).
- [ ] Weekly: read `published/paper/LESSONS.md`, decide which refinements to adopt; log each rule change in `rulesLog`.
- [ ] 2027-01-24: final report (return, Brier vs market, what to change before real use of the advice).
- [ ] Optional: a Haiku-written narrative of the lessons (costs a little per run); the rule-based draft is free.

## Breaking (2026-12-24, 0.12.0)
- [x] 2026-12-24 `/breaking`: biggest 24h movers (tech and culture only, owner's choice) closing within 30 days, momentum, week trend, news check (NEWS-DRIVEN / HARD LEAK / NO NEWS FOUND), PolyWatch estimate where read; analysts read big tech movers first.
- [x] 2026-12-27 Price-move alerts (0.13.0): 10+ pts in an hour / 20+ in a day on any tech or culture market (5 / 10 on ★ / held), with the headline behind it when found.
- [ ] Alerts only reach the owner while a PolyWatch tab is open (the bell polls every 3 min). For alerts with the site closed: web push (service worker + VAPID keys) or a free Telegram bot message from the hourly Action.
- [ ] Optional: analyst reads for non-tech breakers (costs more per run; the owner's watchlists are tech / AI).
- [ ] Check the noise rules on a few days of real lists (are any sports futures or daily markets still crowding it?).

## Advisor (2026-12-29, 0.14.0)
- [x] 2026-12-29 Capital-first advisor for the owner's principal: up to 3 sized 60-84¢ suggestions with KSh/$ stakes, payoff, break-even and risk; book analytics and warnings on Portfolio; top 3 on Paper; advisor paper book from 2026-12-29.
- [ ] Review the advisor book weekly with the owner; if it stays empty, discuss a 2-pt edge bar or more analyst coverage of the band (analysts read 60-84¢ first since 0.14.0).
- [ ] Optional: an exit plan per position (target / stop) once the owner holds 2-3 positions.

## Refinements plan (2026-12-29, from the owner's outside review)
- [x] 2026-12-29 Step 1 (0.15.0): freshness line and status on every estimate; only current reads feed picks, the Advisor and paper books; rationales labelled with their time and price; analysts told not to quote live prices.
- [x] 2026-12-29 Step 2 (0.16.0): qualified opportunities (evidence-backed / watch / insufficient / contradictory / stale) instead of a compulsory Top 5; consistency checks for one-winner events and "by" ladders, also used by the Advisor.
- [ ] Consistency: complement pairs across events ("by Dec 31" vs "no release by Dec 31") are not checked yet; needs a reliable way to pair them.
- [x] 2026-12-29 Step 3 (0.17.0): source tiers on every headline (official / data / reporting / tracker / general); hard leaks only from data or unhedged trackers, or confirmed by a second independent outlet; hedged leaks weak; crypto, model-version and status-page context checks; same-story clustering; rate limits on /api/* (`src/proxy.ts`); evidence dates kept on new runs.
- [ ] Rate limits are in memory per server instance (a guard, not a quota); move to a shared store only if abuse shows up.
- [ ] Resolution-source fit covers status-page and price markets only; add others as markets need them.
- [x] 2026-12-29 Step 4 (0.18.0): news triggers on every read (official news or hard leak after the analysis = invalidated; strong news against it = review), checked on /api/insights and /api/advisor (unchecked says so); invalidated / review reads go first in the next run (`flaggedMarkets`, `marketsFor`).
- [ ] Optional paid single-market re-read between runs (`REREAD` in `triggers.ts`, about $0.005-0.01 each, cap 5 a day): off; needs the owner's yes.
- [ ] Triggered reads have no alert of their own: hard leaks, strong news on starred / held / pick markets and price moves already alert. Add a "read overturned" alert kind if the owner wants one.
- [x] 2026-12-29 Step 5 (0.19.0): data cards from free sources: Arena leaderboard dataset (Hugging Face datasets-server), Launch Library 2 (SpaceX), releases from catalogue / code items; in the drawer and the analyst prompt; `/api/data`.
- [ ] Data cards still missing (no free feed we may read): GPU rental index (Ornn / Silicon Data are paid), LiveBench (no published table), Arena categories other than overall / math, FAA notices. Revisit if a free source appears.
- [ ] Data feeds were built against fixtures from the sources' published formats (the cloud sandbox can't reach Hugging Face or The Space Devs); check the drawer's SOURCE DATA panel on the live site.
- [x] 2026-12-29 Step 6 (0.20.0): forecast validator in code at the end of each run (`validator.ts`; failed reads never picks or Advisor suggestions), specialist analyst roles in the same six prompts, hash-chained shown-forecast log (`npm run forecasts`, `published/forecasts/`), report card on `/track` by horizon / tier / confidence / watchlist / checks, official settlement (Gamma `umaResolutionStatus`).
- [x] 2026-12-29 Paper books skip reads that fail the validator (`checkedOnly`) and settle only on Polymarket's official result (`officialSettle`); owner approved, logged in both `rulesLog`s.
- [x] 2026-12-29 Database (0.22.0): Supabase mirror of runs, estimates, the shown-forecast log (insert-only) and paper books, copied by `npm run db:sync` after each run (`docs/DATABASE.md`).
- [x] 2026-12-29 Supabase project set up (Frankfurt) with both migrations applied; security advisor clean apart from the intended RLS-without-policies notice.
- [ ] Owner: add `SUPABASE_URL` + `SUPABASE_SECRET_KEY` as Actions secrets, then run the workflow once (`docs/DATABASE.md`).
- [ ] The shown-forecast log grows about 70 KB a run (about 4 MB a month): once the database copy has run for a while, read the report card from it on the site and stop committing the log.
- [x] 2026-12-29 Homepage + menu (0.23.0): Today leads with a status line, qualified opportunities and focus; the menu is four sections with a page row.
- [x] 2026-12-29 0.23.1: owner preferred the old single row of tabs: back to one row, ordered by section with dividers.
- [ ] Order-book depth history in the database (a snapshot per logged market per run).
- [ ] The log is written twice a day, after each run; horizons use the newest entry in the 48h before them. Log more often (an hourly job) if the 24h horizon needs it.
