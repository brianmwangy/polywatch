// npm run paper: one step of PolyWatch's paper trade (src/lib/paper.ts).
// Reads the latest analyst run and its blend from INSIGHTS_DIR (default
// published/insights), live prices from Polymarket, and the ledger in
// published/paper/ledger.json; writes the ledger and LESSONS.md back.
// Run by .github/workflows/insights.yml right after each analyst run.
// Paper money only: there is no order code anywhere in PolyWatch.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { STALE_AFTER_MS } from '../src/lib/insights.ts';
import { blendedEstimates, latestRun } from '../src/lib/insightsRun.ts';
import { lessons, newLedger, paperStats, stepLedger, type Ledger } from '../src/lib/paper.ts';
import { fetchMarketsById } from '../src/lib/polymarket.ts';
import type { PwMarket } from '../src/lib/types.ts';

const dir = path.resolve(process.env.PAPER_DIR || 'published/paper');
const file = path.join(dir, 'ledger.json');
const now = Date.now();

const run = await latestRun();
if (!run) {
  console.error('No analyst run found: nothing to trade on.');
  process.exit(1);
}
const stale = now - Date.parse(run.finishedAt) > STALE_AFTER_MS;
const estimates = stale ? [] : await blendedEstimates(run);
if (stale) console.warn(`Latest run ${run.id} is stale: marking and settling only, no new trades.`);

const ledger: Ledger = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : newLedger(now);
const ids = [...new Set([...ledger.open.map(p => p.marketId), ...estimates.map(e => e.marketId)])];
const markets: PwMarket[] = [];
for (let i = 0; i < ids.length; i += 40) markets.push(...(await fetchMarketsById(ids.slice(i, i + 40))));
console.log(`${estimates.length} estimates, ${ids.length} markets asked, ${markets.length} priced.`);

const next = stepLedger(ledger, { id: run.id, estimates }, markets, now);
const log = next.runs.at(-1);
const s = paperStats(next);
console.log(`Opened ${log?.opened.length ?? 0}, closed ${log?.closed.length ?? 0}. Equity $${s.equity} (${(s.returnPct * 100).toFixed(1)}%), ${next.open.length} open.`);
if (log && Object.keys(log.skipped).length) console.log(`Skipped: ${Object.entries(log.skipped).map(([k, v]) => `${k} ${v}`).join(', ')}`);

mkdirSync(dir, { recursive: true });
writeFileSync(file, `${JSON.stringify(next, null, 1)}\n`);
writeFileSync(path.join(dir, 'LESSONS.md'), lessons(next, now));
console.log(`Wrote ${path.relative(process.cwd(), file)} and LESSONS.md.`);
