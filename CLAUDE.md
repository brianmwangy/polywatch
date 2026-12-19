# PolyWatch

## Overview
Advisory dashboard for Polymarket tech/AI markets closing within a month (watchlists: best model, model releases, OpenAI, Elon Musk, SpaceX, Jensen/NVIDIA). Public news as insight, positions tracked as a paper portfolio. **Never places bets**: no wallet, no order code, ever.

## Tech Stack
- Next.js 16 + TypeScript + Tailwind 4, Space Mono via `next/font` (self-hosted)
- No database, no separate backend: upstream calls are proxied by Next API routes (`src/app/api/*/route.ts`)
- Portfolio lives in `localStorage` (`src/lib/portfolio.ts`, key `polywatch-portfolio-v1`) with JSON export/import
- Colours are CSS variables in `src/app/globals.css` (dark default, `[data-mode="light"]`); `--accent` is chrome only, green/red/amber carry meaning

## Rules
- A failed or partial feed must say so, never read as calm: routes return an error status or `sourceOk: false`, and the UI shows a FEED PROBLEM banner. An unpriced position is shown as `—` and left out of totals, never valued at zero.
- Gamma `/events` pages above 50 items are gzip-only: always send `Accept-Encoding: gzip`.
- Gamma `/markets?id=` returns open markets only unless `closed=true`; `fetchMarketsById` asks for both.
- Lib files import each other with `.ts` extensions so `node --test` can load them directly.
- Watchlist rules live in `src/lib/watchlists.ts`; add a classification test in `tests/polymarket.test.mjs` when changing a pattern. Tweet-count markets are excluded at the owner's request (2026-12-19).
- Rankings (`src/lib/rank.ts`) use Polymarket's numbers only and must say they are not a forecast; PolyWatch's own probability/edge is a separate, later ranking.

## Commands
```bash
npm run dev | build | start
npm test          # node --test tests/*.test.mjs
npm run lint
npm run typecheck # tsc 7 (@typescript/native); `typescript` is aliased to @typescript/typescript6 for typescript-eslint and next build
```

## Structure
```
src/app/            pages (/ markets, /rankings, /portfolio) and api/ (markets, prices)
src/components/     Header, EventCard, EventDrawer, ModeToggle
src/lib/            polymarket.ts (Gamma client + pure helpers), watchlists.ts, rank.ts, portfolio.ts, types.ts, hooks.ts, format.ts
tests/              node:test suites
```

## Docs stay current
Update README, this CLAUDE.md and TODO.md in the same commit as the change that makes them wrong.
