# Deploying PolyWatch to Vercel

The hosted site is the same app. Two things differ from running it on your PC:

- **Analyst runs happen in GitHub Actions, not in the app.** Vercel has no
  always-on server and cannot save files. The job `.github/workflows/insights.yml`
  runs Haiku around 08:15 and 20:15 Nairobi, commits the result to `published/insights/`
  on `main` (even when you start it from another branch), and that commit makes
  Vercel redeploy with it (a few minutes later). GitHub often starts scheduled
  runs late, by minutes to a few hours; "Run workflow" is always available.
- **The site is public to anyone with its link.** Picks, estimates and news are
  visible. Your portfolio, stars and alerts stay in your own browser.

## One-time setup (about 10 minutes)

1. **Merge PR 1 into `main`** on GitHub, and make `main` the **default branch**
   (Settings → General → Default branch). Vercel deploys `main`, and GitHub runs
   scheduled Actions only from the default branch.
2. **Add your Anthropic key to GitHub**: repository → Settings → Secrets and
   variables → Actions → New repository secret. Name `ANTHROPIC_API_KEY`, value
   your `sk-ant-...` key. (Create a separate key for this, so you can revoke it alone.)
3. **Let Actions push**: Settings → Actions → General → Workflow permissions →
   "Read and write permissions" → Save.
4. **First run**: Actions tab → "PolyWatch insights" → Run workflow. It takes about
   2 minutes and should end with a commit "insights: run ...".
5. **Vercel**: sign in at vercel.com with GitHub → Add New → Project → import
   `polywatch` (grant the Vercel app access to the repo if asked) → leave the
   defaults (Next.js) → Deploy. No environment variables are needed.
6. Open the `.vercel.app` link. Insights should show the run from step 4.

## On-time runs (Vercel Cron)

GitHub starts scheduled runs late, often by 4-7 hours. Vercel Cron calls
`/api/cron/insights` at 05:00 and 17:00 UTC (about 08:00 and 20:00 Nairobi;
Hobby crons fire within that hour), and that route asks GitHub to run the
workflow. Two one-time steps:

1. **GitHub token**: github.com → Settings → Developer settings → Personal access
   tokens → Fine-grained tokens → Generate new token. Name it `polywatch-cron`,
   Repository access → Only select repositories → `polywatch`, Permissions →
   Repository → **Actions: Read and write** (nothing else), expiry up to a year.
   Copy the token.
2. **Vercel**: project polywatch → Settings → Environment Variables, for
   Production: `GH_DISPATCH_TOKEN` = that token, and `CRON_SECRET` = any long
   random string (Vercel sends it with each cron call, so nobody else can trigger
   runs). Then Deployments → the latest → Redeploy, so the new values load.

Check: Vercel → project → Settings → Cron Jobs lists `/api/cron/insights`; after
the next 05:00 or 17:00 UTC the Actions tab shows a run started by
`workflow_dispatch`. Without these two values the route answers 503 and only
GitHub's schedule runs (it skips itself when a run finished in the last 6 hours,
so the two never pay twice).

## Paper trade

The insights workflow runs `npm run paper` after the analysts: it steps
`published/paper/ledger.json` (marks, settlements, exits, new entries) and
rewrites `published/paper/LESSONS.md`, committed with the run. A paper-trade
error never blocks the analyst run (`continue-on-error`). To run it locally:
`INSIGHTS_DIR=published/insights PAPER_DIR=/tmp/paper npm run paper`.

## Costs

| Item | Cost |
|---|---|
| Vercel Hobby | free (personal, non-commercial use) |
| GitHub Actions | ~4 min a run x 60 runs = ~240 of the 2,000 free minutes a month (private repo) |
| Claude Haiku 5.5 | ~$0.09 a run, ~$5.40 a month at twice a day |
| Repo growth | ~110 KB a run, ~7 MB a month in `published/insights/` |
| X news job (optional) | ~1 Actions minute an hour, ~720 minutes a month; X posts as in `docs/X.md` |

## Changing the analysts

Repository variables (Settings → Secrets and variables → Actions → Variables)
override the defaults without a code change: `INSIGHTS_MODEL`
(default `claude-haiku-5-5`), `INSIGHTS_EFFORT` (`medium`), `INSIGHTS_MAX_SEARCHES` (`1`).
To change the times, edit the two `cron` lines (they are in UTC: Nairobi is UTC+3).

## X on the hosted site (optional, paid, off)

Not needed: the free leak channels work on Vercel with no setup (the xAI code
watch runs by itself in `.github/workflows/xai-code.yml`, hourly, no secret). X is a paid
add-on; without the `X_BEARER_TOKEN` secret the job below skips and costs nothing.

X is read by its own GitHub Actions job, `.github/workflows/x-news.yml`, every
hour at :41. It keeps what it already read in `published/x/feed.json` (committed
to `main`), so each read asks X only for newer posts (`since_id`) and a quiet
hour costs nothing and commits nothing. The site reads that file; never put
`X_BEARER_TOKEN` in Vercel (cold starts would re-buy posts).

To turn it on:
1. Settings → Secrets and variables → Actions → New repository secret:
   `X_BEARER_TOKEN` = your X app's Bearer Token.
2. Actions → "PolyWatch X news" → Run workflow (branch `main`). It should end
   with a commit "x: news ...". Then News → SOURCES shows `X · ... (published)` rows.
3. Optional variables: `X_WATCHLISTS` (default `leaks,releases,openai,best-model`;
   add `musk,spacex,jensen` if you want them: @elonmusk alone posts a lot, and
   every post is billed) and `X_LEAKERS` (extra leak accounts, comma list).

Without the secret the job skips quietly. If no new post is published for 12
hours, the News page marks the X rows as a problem.

## How the code knows it is hosted

`VERCEL` is set on Vercel. Then `hosted()` in `src/lib/insightsRun.ts` turns
off the in-app scheduler and RUN NOW, and reads runs from `published/insights/`
(bundled into the API routes by `outputFileTracingIncludes` in `next.config.ts`).
`INSIGHTS_HOSTED=1` gives the same behaviour anywhere else.
