# PolyWatch

An advisory dashboard for **Polymarket's tech and AI markets that close within a month**. It reads live odds, sorts them into watchlists, and tracks a paper portfolio. It adds news feeds per watchlist, twice-daily agent reads that put PolyWatch's own probability next to the market's, and a track record that scores those calls once the markets resolve.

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
npm run insights   # one analyst run now, from the command line
```

Polymarket and the news feeds need no API keys. Insights run on a free local model through [Ollama](https://ollama.com) by default (see below). Claude is optional (`INSIGHTS_PROVIDER=anthropic`, then `ant auth login` once or `ANTHROPIC_API_KEY` in `.env.local`). X is optional. To use your X API plan, copy `.env.example` to `.env.local` and set `X_BEARER_TOKEN` (setup, accounts and costs: [docs/X.md](docs/X.md)). Without it, X shows as "off" on the News page and everything else still works.

Reddit works the same way, with `REDDIT_CLIENT_ID` and `REDDIT_CLIENT_SECRET`. Reddit refuses anonymous reads from servers, and since November 2025 it approves new API keys by hand. Keys made before then still work. Without keys, Reddit shows as "off", not as a failure.

## Hosting

Deployed on Vercel, with the twice-daily analyst runs and the paper trade in GitHub Actions: see [docs/DEPLOY.md](docs/DEPLOY.md). On the hosted site there is no RUN NOW; runs arrive from Actions. Vercel Cron (`vercel.json`) starts the workflow at about 08:00 and 20:00 Nairobi through `/api/cron/insights`, because GitHub's own schedule often starts hours late; GitHub's schedule stays as a fallback and skips itself when a run finished in the last 6 hours.

Database (optional): after each run, `npm run db:sync` copies the runs, every estimate, the shown-forecast log and the paper books into Supabase Postgres, so history can be queried. The site still reads `published/`. Setup and tables: [docs/DATABASE.md](docs/DATABASE.md).

## What it does today

| Page | What you get |
|---|---|
| **Menu** | One row of tabs, ordered by what they're for, with a thin divider between groups: MARKETS, BREAKING, RANKINGS · INSIGHTS, NEWS · TRACK, PAPER · PORTFOLIO. Hover a tab for what it holds; on a phone the row scrolls and keeps the current tab in view. Logic: `src/lib/nav.ts`. |
| **Markets** (`/`, the homepage) | Leads with what needs attention, in order: a **status line** (when PolyWatch's last analyst run finished, in Nairobi time, and when the next is due; amber when the run is incomplete, red when it is stale or missing, plus any feed problem; it is never green when something is wrong), with your open positions, starred markets, markets closing within 7 days (click to sort by closing) and 24h volume; then **Qualified opportunities**; then **My focus**; then **All markets** to browse. Logic: `src/lib/desk.ts`. |
| **All markets** (bottom of the homepage) | Every open Polymarket event in the AI and Tech sections (plus the watchlist tags below) with at least one market closing within 7, 14 or 30 days. Polymarket-style cards: a chance gauge and Yes/No prices for single markets, the top three outcomes with 24h moves for multi-outcome ones. Tabs per watchlist, search, sort by priority (default) / 24h volume / closing soonest / biggest 24h move. Side panels list what closes this week and the biggest 24h moves. Click a card for every market in the window, bid/ask, the resolution rules and source, and a form to log a paper position. |
| **Qualified opportunities** (homepage, after the status line) | The band (**60–80¢**, or 70–90 / 50–70, at least $5K liquidity) is a filter, not evidence. Every favourite in it gets one class: **EVIDENCE-BACKED** (a current PolyWatch read puts it 3+ points above its price, medium or high confidence, consistent with related markets), **WATCH** (agrees, under 3 points), **INSUFFICIENT EVIDENCE** (no read, low confidence or unstable runs), **CONTRADICTORY** (PolyWatch below the price, or its estimate clashes with a related market: outcomes of a one-winner event adding up to over 115%, or a later "by" date rated less likely than an earlier one) or **STALE ANALYSIS**. Only evidence-backed markets are opportunities, up to 5 (one per event, two per watchlist), and the list can be empty; the band table shows every market's class and why. An opportunity you have seen keeps its seat inside a 3¢ band margin while it still qualifies, and LAST CHANGE says why one left. Logic: `src/lib/shortlist.ts`, `src/lib/consistency.ts`. |
| **News for each market** (market drawer, Top picks cards) | Only headlines that name the market's own subject (e.g. "Claude Opus") or its outcome (e.g. "OpenAI", with aliases like ChatGPT/GPT) are shown; unrelated news is left out on purpose. Each gets a direction for that market's Yes from its wording: **→ YES** (launch reported, tops the leaderboard, prices rising for an "Above $X" outcome), **→ NO** (delay or denial, a rival takes #1, prices falling), or **CONTEXT**; solid chips are strong signals, dashed ones weak (leaks, teasers). Outcomes like "No release by ..." flip. The drawer lets you pick which outcome to read about. Above them, **PolyWatch's read of the news**: the one to three items the analyst says move the market, with which way they point and why. Analysts see the matched headlines under each market in their prompt, plus a targeted news search per market subject. Logic: `src/lib/signals.ts`. |
| **My focus** (homepage, after the opportunities) | Star (☆) the few markets you want to decide on, from the market drawer, a Top pick or a Rankings row. They show on the homepage with price, 24h move, PolyWatch's read (edge, LEAN/PASS) and their news, and the alert bell watches them. Stored in your browser (`polywatch-focus-v1`). |
| **ALERTS** (header bell) | Headlines from the last 24h that bear directly on a priority market (★ focus, paper positions, Top picks) and point clearly one way: a strong wording signal (launched, delayed, tops LMArena) or an official / leak source. Plus **LEAK WATCH**: a **HARD LEAK** on **any** open market, starred or not: a model found in code, an SDK commit, an API or a catalogue (OpenRouter); a leaked document (benchmarks, date, memo); a filing or notice (trademark, FAA, NOTAM); an exclusive from a top outlet (Reuters, Bloomberg, The Information, ...); or a leak tracker's post (TestingCatalog). A hard leak with no clear direction still alerts, as CONTEXT ("read it"). Rumours alone (**LEAK?**) never alert there. Plus **PRICE MOVE**: any tech or culture market (from the Breaking scan) that jumps 10+ points in an hour (**HIGH**) or 20+ in a day (**WATCH**), 5 / 10 points on your ★ and held markets, alerts whether or not the news has it yet; the bell then searches the news for the biggest moves and shows the headline behind it (NEWS FOUND, HARD LEAK) or NO NEWS YET. Since 0.17 a hard leak must also come from a source that can stand alone (see **Source trust**). Leak grading: `src/lib/leaks.ts`. **HIGH** = strong and under 6h old; **WATCH** otherwise. Unread count on the bell; optional desktop notification + beep (off until you turn it on). Click an alert to open its market. Logic: `src/lib/alerts.ts`, route `/api/alerts`. |
| **Insights** (`/insights`) | PolyWatch's own read. Six analysts (one per watchlist) each get their markets (up to 14, highest priority first), the latest headlines and up to 5 web searches, and give a probability, confidence, rationale, key risk and evidence links for each market. A strategist then writes the **desk brief** (top picks and the main risk). The page ranks markets by **edge** (PolyWatch probability minus the live price), with a **LEAN YES / LEAN NO / PASS** signal and the expected return per $1. Best model also gets a **next-month forecast** of the LMArena #1. Runs at 08:00 and 20:00 Nairobi time while the app is running, or on **RUN NOW** / `npm run insights`. PolyWatch estimates also appear on market cards and in each market's drawer. Everywhere (Insights, Top picks, Rankings, alerts) the number shown is the **blend of the last 3 runs within 36h** (weights 3:2:1, newest first); the Insights row says how many runs it blends and what the previous run said, and a market whose runs disagree by more than 20 points is marked **unstable** with low confidence. A market a run skipped keeps its blended read from the earlier runs. |
| **Freshness** (every PolyWatch read) | Each estimate shows when it was analysed (Nairobi time), the Yes price then and now, how far the blended runs agree, how old the newest cited evidence was when analysed (runs from 0.17 on), and a status: **CURRENT**, **STALE** (over 14h old), **INVALIDATED** (the price moved 15+ points since the analysis) or **PENDING REVIEW** (moved 10+ points, or the market closes within 24h and the read is over 6h old). News since the analysis counts too (0.18): official news or a **HARD LEAK** about the market after its analysis makes the read INVALIDATED, and a strong headline pointing the other way from the estimate makes it PENDING REVIEW, with the headline shown. If the news can't be checked, the Insights page says NEWS TRIGGERS UNCHECKED. Reads that are invalidated or pending review go first in their analyst's list at the next scheduled run, so the run costs the same and only the order changes (a paid re-read of single markets between runs exists only as a switch, off). Only CURRENT reads can become a Top pick, an Advisor suggestion or a paper trade; the others stay visible, greyed, with the reason. Rationales are labelled with the time and price they were written at. Logic: `freshnessOf` in `src/lib/insights.ts`, `src/lib/triggers.ts`. |
| **Source trust** (every headline) | Each headline carries a source tier: **Official** (newsrooms, first-party X accounts), **Code / data** (SDK commits, OpenRouter, Hugging Face), **Credible reporting** (Reuters, Bloomberg, The Information, The Verge, ... inside Google News), **Leak tracker** (TestingCatalog and known leakers) or **General / social** (other outlets, Hacker News, Reddit: context only). A concrete leak is a **HARD LEAK** on its own only from code / data or an unhedged leak tracker; from reporting or general sources it shows **UNCONFIRMED** until a second independent outlet reports it and one of them is credible. Hedged posts ("hearing", "rumour", "could", a question) are **LEAK?**, except a concrete find such as a model ID in a build. Reports of the same story within 24h are folded into one ("5 reports, 2 independent sources"). Before a headline is matched to a market it must fit it: crypto and token talk ($GROK, memecoins, price predictions) is left out unless the market is about crypto, a different model version doesn't count ("Grok 4.8" for a "Grok 5" market; "Opus (5.6+)" takes 5.7), and a status-page market takes outage news only. Logic: `tierOf` in `src/lib/sources.ts`, `clusterNews` in `src/lib/news.ts`, `contextMiss` in `src/lib/signals.ts`. |
| **Source data** (market drawer, analysts' prompts) | Markets that settle on a public source get its own numbers, read directly: **Arena** markets (the table their rules name: style control off or on, overall or math) show the #1 model and company, the gap to the next company, where the outcome's company stands, the top 5 and recent #1 companies; **SpaceX** markets show the next matching launch (a Starship flight for Starship markets), how many are scheduled before the market closes and how many flew successfully this month; **versioned release** markets show a qualifying model already listed in a model catalogue or code (OpenRouter, SDK commits). The analysts get the same numbers as "source data" lines and are told to prefer them to news. A feed that can't be read shows FEED PROBLEM and is named in the prompt. Not covered yet (no free feed we may read): GPU rental indices (Ornn, Silicon Data) and LiveBench. Logic: `src/lib/dataCards.ts`, `src/lib/dataFeeds.ts`. |
| **Breaking** (`/breaking`) | The **tech** and **culture** markets that moved most in the last 24 hours (owner's choice: other topics are dropped), closing within 7 / 14 / 30 days, like polymarket.com/breaking. Left out: up/down, temperature and single-game markets, daily recurring strikes, and moves on under $5K of 24h volume; one market per event. Each card: the move (24h, 1h, 7d, price before → now), a one-week trend line with the last day shaded, volume, liquidity, close, **momentum** (accelerating, reversing, new move, trend, settling), and **why it moved**: a Google News / Hacker News search matched to the market, marked NEWS-DRIVEN, HARD LEAK, or **NO NEWS FOUND** (a move nobody has reported: a leak, informed money, or a thin book). PolyWatch's estimate and edge show where the analysts have read the market, and tech markets that moved 10+ points are read first in the next run. Logic: `src/lib/breaking.ts`. |
| **Paper trade** (`/paper`) | PolyWatch's own one-month trial (2026-12-24 to 2027-01-24): a virtual $1,000 that follows the **blended** estimates by fixed rules. Enters where PolyWatch beats the ask by 6+ points with medium or high confidence (not unstable), price 5-95¢, liquidity $5K+, closing within 31 days; quarter-Kelly size, max 5% of equity a trade, 60% total, 2 per event. Exits: settles at $1 / $0 on Polymarket's official result (a proposed or disputed result waits), sells at the bid when the estimate falls 3+ points below it (thesis broke) or the price reaches 97¢, and marks everything to market at the end. Equity line, open and closed trades, P&L by watchlist / edge / confidence, Brier score, and a **lessons draft** rewritten after every run with rule changes to consider (the rules themselves change only by a logged decision). Runs in the insights workflow after the analysts (`npm run paper`); published to `published/paper/`. Logic: `src/lib/paper.ts`. Pretend money only. |
| **Advisor** (Portfolio and Paper pages) | A capital-first plan for your own money (you enter your principal in KSh or $ with the exchange rate; it is kept in this browser only, never in the repo). Suggests up to **3 priority markets**: favourites at **60-84¢** where the blended PolyWatch estimate beats the ask by 3+ points, medium/high confidence (not unstable), liquidity $10K+, spread under 4¢, closing in 12h-30d; one per event, one best-model bet at a time, nothing you already hold. Each comes with a stake in KSh and $ (quarter Kelly, max 10% of the principal, and at least 50% always in cash), profit if it wins, loss if it loses, expected profit, break-even, loss chance, risk level, rationale and key risk; near misses say why they failed. On the Portfolio page it also reads your book: cash out of risk, staked share, worst case if every open position loses, expected P&L at PolyWatch's estimates, chance of any loss, return on principal, and warnings (over the 10% cap, PolyWatch below your price, correlated bets, resolving soon). The **advisor book** on `/paper` trades the same plan on a paper $500 from 2026-12-29 (`ADVISOR_PAPER`, `published/paper/advisor.json`, `ADVISOR-LESSONS.md`). Logic: `src/lib/advisor.ts`. No market protects the principal by its odds; size does. Not financial advice. |
| **Track record** (`/track`) | How PolyWatch's calls did. Each market is scored once, on the **last call before it resolved**, against Polymarket's own price at that same run: **Brier** score (squared error) for PolyWatch and for the market, **skill** (1 - Brier / market Brier; above 0 beats the market), hit rate, a **calibration** table (when PolyWatch says 30-40%, how often was it Yes?), and **paper leans** ($1 on the first LEAN per market at that run's price: wins, losses, ROI, open leans marked at the live price). Broken down **by engine** (Claude vs your Ollama model) and **by watchlist**, with every call listed. A market counts as resolved only once it is closed, Polymarket's own resolution status is not still pending (a **proposed** or **disputed** result stays open), and its price has settled to 1 or 0; each row says whether the result is official or automatic. On top, the **report card** answers "does PolyWatch beat the market?" from the **shown-forecast log** only: the estimate the site showed, against the market price at that same moment, at **7 days, 3 days and 24 hours** before the close and on the last read shown, by evidence tier, confidence, watchlist and validator verdict, with the number of markets, a 95% range, and a small-sample warning under 30. |
| **Forecast validator** | Code, not another AI agent: at the end of every analyst run, before anything is written, each estimate gets one pass/fail from five checks: **fresh** (no big price move during the run), **consistent** with related markets, **evidence** (high confidence cites an official, data or credible-reporting source, or rests on the data the market settles on; a read 10+ points from the price cites non-general evidence pointing that way), **fits the market** (no crypto talk or other model versions among the cited evidence; a high-confidence read of a data-card market needs that feed to have loaded) and **risk stated**. A failed estimate is still shown, marked FAILED CHECKS with why, but is never a Top pick, an Advisor suggestion or a paper trade. A check that could not run says so. Logic: `src/lib/validator.ts`. |
| **Shown-forecast log** | After each run, `npm run forecasts` saves every estimate the site now shows with the live price at that moment to `published/forecasts/<YYYY-MM>.jsonl`. Lines are hash-chained and never edited: the script refuses to append to a broken log and CI checks the chain, so the report card can't be rewritten with hindsight. Logic: `src/lib/forecastLog.ts`, scoring in `src/lib/scorecard.ts`. |
| **Rankings** (`/rankings`) | Every market (one outcome of an event) ranked by **Priority**, **Surety**, **Probability** or **Payoff** (or click any column: YES, SURETY, PAYOFF, PRIORITY, 24H, LIQUIDITY, CLOSES; click again to flip high→low / low→high), filterable by watchlist and minimum liquidity, with settled markets (favourite ≥ 97%) hidden by default. Rankings use Polymarket's own prices; they are not a forecast. |
| **News** (`/news`) | One column per watchlist, newest first, from the sources below. Each headline is tagged **OFFICIAL** (the company itself), **RELEASE** (launch words) or **LEAK?** (rumour words such as "leaked", "spotted" or "imminent"), and you can filter by tag. A source-health list shows every feed as ok, down (with the error) or off. The Markets page side panel shows the latest news for the selected tab, and each market's drawer runs a **related news** search on that market's key words (for example "Claude Opus"). |
| **Portfolio** (`/portfolio`) | Log what you placed on Polymarket: **+ Log a position** → search the market → side, amount placed ($), price paid, date, note (or LOG in a market's drawer). Open positions are marked at today's price (unrealized P&L); press **SOLD** with your exit price when you sell early; settled markets close themselves at 100¢ / 0¢ (WON / LOST). Totals: at stake, open value, unrealized, realized, total P&L and win/loss count. Stored in the browser (`localStorage`); Export / Import as JSON for backup. PolyWatch never trades. |
| **Odds trend** (market drawer) | The outcome's price over 1D / 1W / 1M / ALL (Polymarket data API `v2/prices-history`), hover for exact values in Nairobi and New York (ET) time, and **PolyWatch's read over time** as a purple step line, one point per run (red = failed the forecast checks), with the blended estimate the site uses as a dashed line. Each matched headline is pinned where it came out with the price move in the 6h after, labelled as timing, not cause. Above the chart: **1h / 24h / 7d moves**, the **spread** and the **order-book depth** within 5¢ of the mid (a thin book is flagged). Below it: **PolyWatch's reads**, every run's estimate with its change, the market price then, confidence, rationale and any failed checks. Liquidity and 24h volume are today's numbers. Logic: `src/lib/history.ts`, `src/lib/revisions.ts`, `src/lib/book.ts`; routes `/api/history`, `/api/revisions`, `/api/book`. |

A failed or partial Polymarket read is shown as a red **FEED PROBLEM** banner, never as an empty or calm board. A position that cannot be priced is shown as `—` and left out of the totals, never valued at zero.

**Readability**: text is sized close to Polymarket's. The sun / moon button in the header switches light and dark mode. The market grid's ↓/↑ button reverses its sort.

## Insights (agent reads)

Engine: `src/lib/insightsRun.ts` (model calls, files, schedule); prompts, schema, edge maths and schedule slots: `src/lib/insights.ts` (tested in `tests/insights.test.mjs`).

- **Local model (free, the default)**: `INSIGHTS_PROVIDER=ollama`. PolyWatch talks to Ollama's Anthropic-compatible endpoint (`OLLAMA_HOST`, default `http://localhost:11434`) with `OLLAMA_MODEL` (default `qwen3:8b`, a 5.2 GB download with tool calling and thinking; `qwen3.5:9b` is a newer alternative). Models without tool calling (llama3, codellama) can't be used. Setup:
  1. `ollama pull qwen3:8b`
  2. Raise Ollama's context length to at least 32K (Ollama app Settings slider, or `OLLAMA_CONTEXT_LENGTH=32768`). The default is 4K on GPUs under 24 GB, which cuts off the prompt.
  3. Optional web search: a free Ollama account key as `OLLAMA_API_KEY` turns on a `web_search` tool (Ollama's search API, up to `INSIGHTS_MAX_SEARCHES` per analyst). Without it, analysts work from the market data and the news feeds only and are told to lower confidence.
  Analysts run one after another (a local model serves one request well), so a run takes longer. The Insights page shows the engine, and says so if Ollama is not running or the model is not pulled (listing the models you have). Runs are saved with the model as `ollama/<name>` so the track record can compare engines. Small local models are weaker forecasters than Claude: treat their edges with more caution.
- **Claude (optional, `INSIGHTS_PROVIDER=anthropic`)**: `claude-opus-5-5` at effort `high` with adaptive thinking (change with `INSIGHTS_MODEL` / `INSIGHTS_EFFORT`). Server-side refusal fallback is on for Opus 5.5 and Sonnet 5.5 (Haiku has none: a refusal fails that analyst and the run says so).
- **Cheaper Claude runs** (estimates, not measured yet; a run is roughly 150-300K input and 30-60K output tokens plus searches at $0.01 each): Opus 5.5 about $1-3, Sonnet 5.5 (`INSIGHTS_MODEL=claude-sonnet-5-5`) about $0.50-1.50, Haiku 5.5 (`claude-haiku-5-5`) about $0.10-0.40, mostly web searches. `INSIGHTS_EFFORT=medium` and `INSIGHTS_MAX_SEARCHES=2` cut further. The Insights page shows each run's real cost, and the track record compares engines.
- **How an analyst answers**: through a strict `submit_estimates` tool, so the answer always matches the schema. Unknown market ids, non-numbers and non-web links are dropped.
- **Signal**: LEAN needs an edge of at least 5 points, medium or high confidence, and the side priced at 3¢ or more. Everything else is PASS.
- **Saved runs**: `data/insights/runs/<time>.json` plus `latest.json` (git-ignored). Each estimate keeps the price at run time for the track record.
- **Honest staleness**: a run older than 14 hours shows as STALE; a run with a failed analyst or feed shows as INCOMPLETE with the reasons.
- **Cost**: each run shows its token use and an estimated dollar cost. With 6 analysts, up to 5 searches each, plus the brief, expect roughly $1-3 a run on Opus 5.5, or about $60-180 a month at two runs a day. Lower `INSIGHTS_MAX_SEARCHES` or use `INSIGHTS_MODEL=claude-sonnet-5-5` to spend less, or run locally with Ollama for $0.
- **Schedule**: the Next server checks every minute and runs once per slot (`INSIGHTS_TIMES`, `INSIGHTS_TZ`), at most two hours late; it never runs when there are no credentials (or Ollama is down / the model is not pulled) or `INSIGHTS_SCHEDULE=off`. The app must be running (`npm start`) at those times.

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
| Polymarket data API (`data-api.polymarket.com/v2/prices-history`, public, no key) | Price history for the odds trend | On opening a market, cached 5 min |
| Polymarket CLOB (`clob.polymarket.com/book`, public, no key) | Spread and order-book depth in the drawer | On opening a market, every minute while open |
| Newsrooms (RSS): OpenAI, Google AI blog, Google DeepMind, NVIDIA Newsroom, NVIDIA Blog | Official announcements | 15-30 min |
| Google News RSS search per watchlist (also covers Anthropic, xAI and SpaceX, which have no feed) | Press coverage | 10 min |
| Hacker News (Algolia API): stories from the last 2 days with 30+ points, sorted by keyword | Tech community | 10 min |
| Hugging Face API: trending models, plus the newest from openai, google, meta-llama, deepseek-ai, Qwen, mistralai, xai-org, nvidia | Open-weight releases | 30 min |
| **Leak channels, free, no key**: TestingCatalog site (RSS) and Telegram channel (`t.me/s/testingcatalog`, parser from IRONSIGHT); OpenRouter's model list (new and "stealth" models); commits to the official OpenAI, Anthropic and Google GenAI Python SDKs (GitHub Atom); Google News "scoops & filings" (exclusives, trademarks, FAA, NOTAMs) | Leaks before launches and announcements, for every watchlist | 15-30 min |
| **xAI code watch, free, no key** (`src/lib/xaiCode.ts`): Grok versions inside the files of xAI's public repositories (`grok-build`, `xai-sdk-python`), from `published/xai/code.json`, written by the xAI code Action. In xAI's model list or in two or more files = HARD LEAK, one file = LEAK? (may be a placeholder); released models (OpenRouter's list) are skipped. SOURCES says when xAI has published no code for 14+ days (`grok-build` last changed on 2026-09-29) | Grok models before launch | hourly |
| **Source data, free, no key**: Arena's leaderboard dataset on Hugging Face (`lmarena-ai/leaderboard-dataset`, via the datasets-server API: Text Arena overall and math with style control off, overall with style control on, plus past #1s); The Space Devs' Launch Library 2 (SpaceX upcoming and past launches; 15 requests an hour without a key) | Data cards in the market drawer and in the analysts' prompts | 30 min |
| Reddit API (optional, your keys): r/LocalLLaMA, r/singularity, r/OpenAI, r/spacex, r/nvidia, r/teslamotors | Community, early leaks | 15 min |
| X API v2 recent search (optional, **paid**: about $0.005 per post read; off unless you add a key; a future add-on): leak trackers (`x-leaks`, extend with `X_LEAKERS`) and lab/company accounts per watchlist (`X_ACCOUNTS` in `src/lib/sources.ts`); on the hosted site from `published/x/feed.json`, written hourly by the X news Action | Leaks, first-party posts | `X_REFRESH_MINUTES`, default 180 (PC); hourly (hosted) |

Sources are listed in `src/lib/sources.ts`. The server caches each one for its refresh time, so the pages can poll without hitting the upstream every time. A failing source keeps showing its last good items, marked as down, and is retried every minute.

**X budget.** Every read asks only for posts newer than the last one seen, so you pay for each account's real new posts, not for how often you check. The worst case (every query returning 10 new posts every 3 hours) is about 17,000 posts a month. `X_WATCHLISTS` drops queries you don't need (`docs/X.md`).

Gamma serves `/events` pages above 50 items gzip-only; the routes send `Accept-Encoding: gzip`.

## API routes

| Route | Returns |
|---|---|
| `GET /api/markets?days=30` | `MarketsResponse`: events with markets closing within `days` (1-90), `sourceOk`, `error` |
| `GET /api/prices?ids=1,2` | `PricesResponse`: current state of those markets, open or closed |
| `GET /api/news?watchlist=<id>` | `NewsResponse`: news for one watchlist (or all when omitted), with per-source status and `sourceOk` |
| `GET /api/insights` / `POST /api/insights` | Latest run, running flag and schedule / start a run now (same-origin only) |
| `GET /api/history?token=&interval=1d\|1w\|1m\|max` | `HistoryResponse`: price points of one outcome (CLOB token id) |
| `GET /api/revisions?id=` | `RevisionsResponse`: every saved run's read on one market, oldest first |
| `GET /api/book?token=` | `BookResponse`: best bid / ask, spread and depth within 5¢ of the mid for one outcome |
| `GET /api/data` | Data-card feeds (Arena leaderboards, SpaceX launch schedule) with per-feed state; `sourceOk: false` when any failed |
| `GET /api/alerts?focus=&positions=` | Strong, direct news alerts on your starred markets, paper positions and the Top picks; hard leaks on any market; price-move alerts (`kind: 'move'`) on tech and culture markets |
| `GET /api/track` | Every saved run scored against the markets' current state (settled markets are cached per server process), plus the report card from the shown-forecast log and whether its chain check passed |
| `GET /api/breaking?days=30&category=all` | `BreakingResponse`: the top 25 movers of a category (`all`, `tech`, `culture`), counts per category, PolyWatch's blended estimates for listed markets; 600 events scanned, cached 3 min |
| `GET /api/advisor` | The advisor's ranked candidates in the 60-84¢ band (`candidates`, `rejected` with reasons) and the blended `estimates`; no candidates when the latest run is over 14h old (`sourceOk: false`) |
| `GET /api/paper?book=trial\|advisor` | The paper trade (or the advisor book) as last published (`ledger`, `stats`, `lessons`), with open positions re-marked to live prices (`live`, `liveStats`); `sourceOk: false` when the ledger is more than 14h old |
| `GET /api/cron/insights` | Vercel Cron only (Bearer `CRON_SECRET`): asks GitHub to run the insights workflow now (`GH_DISPATCH_TOKEN`) |
| `GET /api/news?q=<words>` | `NewsResponse`: a targeted Google News and Hacker News search for one market |

Shapes are in `src/lib/types.ts`.

## Roadmap

1. ✅ App shell, live tech/AI markets closing within 30 days, paper portfolio.
1b. ✅ Rankings: priority, surety, probability, payoff; tweet-count markets dropped.
2. ✅ News feeds per watchlist: lab newsrooms, Google News, Hacker News, Reddit, Hugging Face, and X (your plan, optional). Related news per market. (LMArena snapshots move to step 3.)
3. ✅ Twice-daily agent reads (8 AM and 8 PM Nairobi): own probability vs market price, edge, confidence and cited evidence, ranked by edge; desk brief; next-month forecast for best model.
4. ✅ Track record: every call and its resolution, calibration score.
5. ✅ Paper trade: a one-month, rules-based paper bankroll on PolyWatch's own estimates, with a lessons draft after every run (from 2026-12-24).
6. ✅ Advisor: a capital-first plan for the owner's principal: 2-3 sized 60-84¢ suggestions, book analytics, and a paper advisor book (from 2026-12-29).
7. ✅ Database: a Supabase mirror of runs, estimates, the shown-forecast log and the paper books (0.22.0). Next: read the report card from it.

See `TODO.md` for the working list.

## Licence

MIT. Parts are derived from IRONSIGHT (MIT, Nobler Works); see `LICENSE`.
