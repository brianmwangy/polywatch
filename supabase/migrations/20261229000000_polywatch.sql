-- PolyWatch database (Supabase Postgres), 0.22.0.
-- A mirror of what GitHub Actions publishes to published/ after each analyst run:
-- runs, their estimates (one row per market per run, for queries), the
-- shown-forecast log (insert-only, hash-chained) and the paper books.
-- Written only by `npm run db:sync` with the project's secret key. Row level
-- security is on with no policies, so the publishable (anon) key reads nothing.
-- Paste into Supabase > SQL Editor and run once (safe to re-run).

create table if not exists runs (
  id            text primary key,
  started_at    timestamptz not null,
  finished_at   timestamptz not null,
  model         text not null,
  complete      boolean not null,
  estimates     integer not null,
  cost_usd      numeric(10, 4),
  data          jsonb not null
);
create index if not exists runs_finished_idx on runs (finished_at desc);

create table if not exists estimates (
  run_id        text not null references runs (id) on delete cascade,
  market_id     text not null,
  finished_at   timestamptz not null,
  event_slug    text not null,
  label         text not null,
  watchlist     text not null,
  p             numeric(6, 4) not null,
  price_at_run  numeric(6, 4) not null,
  confidence    text not null,
  valid         boolean,
  end_date      timestamptz,
  primary key (run_id, market_id)
);
create index if not exists estimates_market_idx on estimates (market_id, finished_at);

-- The shown-forecast log: never updated or deleted (the trigger below refuses it).
create table if not exists forecasts (
  hash          text primary key,
  prev          text not null unique,
  shown_at      timestamptz not null,
  run_id        text not null,
  market_id     text not null,
  watchlist     text not null,
  p             numeric(6, 4) not null,
  price         numeric(6, 4) not null,
  status        text not null,
  valid         boolean,
  entry         jsonb not null
);
create index if not exists forecasts_market_idx on forecasts (market_id, shown_at);

create or replace function forecasts_insert_only() returns trigger
language plpgsql as $$
begin
  raise exception 'the shown-forecast log is insert-only';
end $$;
drop trigger if exists forecasts_insert_only on forecasts;
create trigger forecasts_insert_only before update or delete on forecasts
  for each row execute function forecasts_insert_only();

create table if not exists paper_books (
  book          text primary key,
  updated_at    timestamptz not null default now(),
  data          jsonb not null
);

create table if not exists paper_equity (
  book          text not null,
  at            timestamptz not null,
  cash          numeric(12, 2) not null,
  value         numeric(12, 2) not null,
  equity        numeric(12, 2) not null,
  primary key (book, at)
);

alter table runs enable row level security;
alter table estimates enable row level security;
alter table forecasts enable row level security;
alter table paper_books enable row level security;
alter table paper_equity enable row level security;
