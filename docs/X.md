# X (Twitter) news in PolyWatch

> **Optional, paid, off by default.** The owner decided (2026-12-21) not to spend on X for now. Leaks come from free channels (TestingCatalog site and Telegram, OpenRouter, SDK commits, Google News scoops and filings; see README). Everything below is ready for when X is worth adding: without a key nothing is called and nothing is billed.

X is where model releases leak first (leak trackers, lab staff, the labs' own accounts). PolyWatch reads it as one more news source. It is optional: without a key, X shows as `off` on the News page and everything else works.

## What PolyWatch reads

One **recent-search** query for the leak trackers and one per watchlist, posts only (no reposts, no replies), from these accounts (`leakerHandles()` in `src/lib/leaks.ts`, `X_ACCOUNTS` in `src/lib/sources.ts`):

| Query | Accounts |
|---|---|
| Leak trackers (`x-leaks`) | @testingcatalog, @btibor91, plus any in `X_LEAKERS` (comma list, e.g. `X_LEAKERS=someleaker,another`) |
| Model releases | @AnthropicAI, @GoogleDeepMind, @xai, @deepseek_ai, @Alibaba_Qwen |
| Best model | @lmarena_ai, @ArtificialAnlys |
| OpenAI | @OpenAI, @sama, @OpenAIDevs |
| Musk | @elonmusk, @xai, @Tesla |
| SpaceX | @SpaceX, @NASASpaceflight |
| NVIDIA | @nvidia, @nvidianewsroom |

- Posts from the labs' own accounts are flagged **OFFICIAL**. Leaks are graded (`src/lib/leaks.ts`): **HARD LEAK** = a concrete artefact (a model ID or name found in an app build, code, an API, console or cloud catalogue; a leaked benchmark, system card or date) or a leak-wording post from a known leak tracker; **LEAK?** = rumour, insider or teaser wording only. Both feed the per-market news matching and the **ALERTS** bell: a hard leak on **any** open model-release market raises a **LEAK WATCH** alert (HIGH when under 6 hours old), starred or not. Example: "Claude Opus 5.6 and Sonnet 5.6 model IDs spotted in Claude Code build" came about an hour before the launch.
- `X_WATCHLISTS` (comma list of `leaks`, `releases`, `best-model`, `openai`, `musk`, `spacex`, `jensen`) keeps only those queries. Empty = all.
- Each watchlist is read at most once every `X_REFRESH_MINUTES` (default 180, minimum 15), up to 10 posts a read.
- Each read asks only for posts **newer than the last one seen** (`since_id`), and keeps the earlier ones for 7 days. So a refresh with nothing new costs nothing.

## What it costs

X moved to **pay-per-use** credits: about **$0.005 per post returned** (a post returned twice in the same UTC day is billed once), capped at 3 million reads a month ([pricing](https://docs.x.com/x-api/getting-started/pricing), [billing](https://docs.x.com/x-api/fundamentals/post-cap)). Older fixed plans (Basic) may still apply to existing subscribers: check which one your app is on in the [Developer Console](https://console.x.com).

Worst case with the defaults (6 watchlists, 8 reads a day, 10 new posts every read): 480 posts a day, about **$2.40/day or $72/month** on pay-per-use, or about 14,400 posts a month against a Basic read cap. Because of `since_id`, the real number is the accounts' actual new posts, usually far less. To spend less:

- `X_REFRESH_MINUTES=360` halves the worst case (two runs a day still see everything new; leaks just arrive later).
- Drop accounts you don't need from `X_ACCOUNTS` (fewer accounts, fewer posts).
- Watch usage in the Developer Console for the first week.

## On the hosted site

Vercel never calls X. The job `.github/workflows/x-news.yml` runs `npm run xnews` every hour at :41: it reads only posts newer than the ones saved in `published/x/feed.json` and commits the file to `main` when something is new, which redeploys the site. Setup: add the repository secret `X_BEARER_TOKEN` and run the workflow once (`docs/DEPLOY.md`). It defaults to `X_WATCHLISTS=leaks,releases,openai,best-model` (repository variable) to keep the bill down. Leaks reach the site within about an hour plus GitHub's start delay; your PC (with the key in `.env.local`) is quicker with a lower `X_REFRESH_MINUTES`.

## Set it up on your PC

1. In the [Developer Console](https://console.x.com), open your app → **Keys and tokens** → copy the **Bearer Token** (app-only; PolyWatch never posts).
2. In `.env.local` (never committed): `X_BEARER_TOKEN=...` and, optionally, `X_REFRESH_MINUTES=180`.
3. Restart the app (`npm run build && npm start`). Open **News → SOURCES**: the six `X · …` rows should be `ok`.
4. If a row shows an error: `401` = wrong token; `403` = your plan does not include recent search; `429` = rate limit (wait, or raise `X_REFRESH_MINUTES`). A wrong handle simply returns nothing: check each account once in the X app.

## Ideas for later

- Add accounts as they prove useful (lab staff who tease launches, leaderboard trackers).
- A per-market X search for your starred markets only (more targeted, but every search is billed).
