# Database (Supabase)

PolyWatch keeps a copy of everything GitHub Actions publishes in a Supabase Postgres
database. The files in `published/` are still what the site reads; the database is a
mirror that can be queried, so it is the place where history accumulates (every
analyst run, every estimate, the shown-forecast log and the paper books).

It is optional. Without the two secrets below, the workflow step says "Database off"
and the run publishes as before.

## What is stored

| Table | One row per | Written as |
| --- | --- | --- |
| `runs` | analyst run (the whole run as `data` jsonb) | update if it exists |
| `estimates` | market per run: probability, run price, confidence, validator verdict | update if it exists |
| `forecasts` | shown-forecast log entry (`published/forecasts/*.jsonl`), hash-chained | insert only: a trigger refuses any update or delete, and `prev` is unique, so a second chain can't be slipped in |
| `paper_books` | paper book (`trial`, `advisor`, the whole ledger as jsonb) | update |
| `paper_equity` | equity point per book | insert only |

The schema is the files in `supabase/migrations/`, applied in name order (a change is always a new file). Row level security is on
with no policies, so the publishable (anon) key can read nothing; only the secret key,
which never leaves GitHub Actions or your `.env.local`, can write or read.

`npm run db:sync` (`scripts/dbsync.ts`) copies everything in `published/` each time, so it
is also the backfill. The forecast log is copied only when its hash chain checks out.

## Setup (once, about 5 minutes)

1. **Create the project.** In Supabase, in your organization, choose **New project**. Name
   it `polywatch`, pick a region near you (for example Frankfurt `eu-central-1`), let it
   generate a database password (you won't need it), and keep the **Free** plan.
2. **Create the tables.** Open **SQL Editor**, paste each file in `supabase/migrations/` in
   name order, and press **Run** for each. They are safe to run again.
3. **Copy two values** from **Project Settings > API Keys** (and **Data API** for the URL):
   - the project URL, `https://<project>.supabase.co`
   - a **secret key** (`sb_secret_...`; create one if the list is empty). Keep it secret:
     it bypasses row level security.
4. **Add them to GitHub.** In the polywatch repository: **Settings > Secrets and variables >
   Actions > New repository secret**: `SUPABASE_URL` and `SUPABASE_SECRET_KEY`.
5. **Fill it.** **Actions > PolyWatch insights > Run workflow** (branch `main`), or wait for
   the next scheduled run. The "Copy to the database" step should print
   "Database holds N runs, ...". Then the tables in **Table Editor** have rows.

To sync from your PC instead, put the same two lines in `.env.local` and run `npm run db:sync`.

Don't add these to Vercel: the site doesn't read the database yet.

## Free plan limits

500 MB of database, and a project with no activity for 7 days is paused (twice-daily
syncs keep it active). Today's data is about 3 MB, growing by roughly 4 MB a month, mostly the
shown-forecast log.

## Next steps (not built yet)

- Read the track record and report card from the database on the site (needs the
  secrets on Vercel too), then stop committing the shown-forecast log to the repo.
- Order-book depth history: snapshot each logged market's spread and depth at every run.
