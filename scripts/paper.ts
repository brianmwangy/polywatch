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
import { ADVISOR_PAPER } from '../src/lib/advisor.ts';
import { lessons, newLedger, PAPER, paperStats, stepLedger, type Ledger } from '../src/lib/paper.ts';
import { fetchMarketsById } from '../src/lib/polymarket.ts';
import type { PwMarket } from '../src/lib/types.ts';

const dir = path.resolve(process.env.PAPER_DIR || 'published/paper');
const now = Date.now();

const run = await latestRun();
if (!run) {
  console.error('No analyst run found: nothing to trade on.');
  process.exit(1);
}
const stale = now - Date.parse(run.finishedAt) > STALE_AFTER_MS;
const estimates = stale ? [] : await blendedEstimates(run);
if (stale) console.warn(`Latest run ${run.id} is stale: marking and settling only, no new trades.`);

// Two books: the trial (src/lib/paper.ts PAPER, from 2026-12-24) and the
// advisor book (ADVISOR_PAPER: the owner's 60-84¢ capital-first plan on a
// $500 paper bankroll, from 2026-12-29).
const books = [
  { file: 'ledger.json', lessons: 'LESSONS.md', rules: PAPER, title: 'PolyWatch paper trade' },
  { file: 'advisor.json', lessons: 'ADVISOR-LESSONS.md', rules: ADVISOR_PAPER, title: 'Advisor book (60-84¢, capital first)' },
];
const ledgers = books.map(b => {
  const f = path.join(dir, b.file);
  const L = existsSync(f) ? (JSON.parse(readFileSync(f, 'utf8')) as Ledger) : newLedger(now, b.rules);
  // Rule added during the books with the owner's yes (2026-12-29, refinements Step 1): logged once.
  if (!L.rules.freshOnly) {
    L.rules = { ...L.rules, freshOnly: true };
    L.rulesLog.push({ at: new Date(now).toISOString(), change: 'freshOnly: trade only on current estimates (not stale, not invalidated by a 15+ pt price move, not pending review); owner approved 2026-12-29' });
  }
  // Refinements Step 6 rules, owner approved 2026-12-29 (decision card): logged once each.
  if (!L.rules.checkedOnly) {
    L.rules = { ...L.rules, checkedOnly: true };
    L.rulesLog.push({ at: new Date(now).toISOString(), change: 'checkedOnly: skip estimates that fail the forecast validator (fresh, consistent, evidence, fits the market, risk stated); owner approved 2026-12-29' });
  }
  if (!L.rules.officialSettle) {
    L.rules = { ...L.rules, officialSettle: true };
    L.rulesLog.push({ at: new Date(now).toISOString(), change: "officialSettle: settle only on Polymarket's own result; a proposed or disputed result waits; owner approved 2026-12-29" });
  }
  return L;
});
const ids = [...new Set([...ledgers.flatMap(l => l.open.map(p => p.marketId)), ...estimates.map(e => e.marketId)])];
const markets: PwMarket[] = [];
for (let i = 0; i < ids.length; i += 40) markets.push(...(await fetchMarketsById(ids.slice(i, i + 40))));
console.log(`${estimates.length} estimates, ${ids.length} markets asked, ${markets.length} priced.`);

mkdirSync(dir, { recursive: true });
books.forEach((b, i) => {
  const next = stepLedger(ledgers[i], { id: run.id, estimates }, markets, now);
  const log = next.runs.at(-1);
  const s = paperStats(next);
  console.log(`[${b.title}] Opened ${log?.opened.length ?? 0}, closed ${log?.closed.length ?? 0}. Equity $${s.equity} (${(s.returnPct * 100).toFixed(1)}%), ${next.open.length} open.`);
  if (log && Object.keys(log.skipped).length) console.log(`  Skipped: ${Object.entries(log.skipped).map(([k, v]) => `${k} ${v}`).join(', ')}`);
  writeFileSync(path.join(dir, b.file), `${JSON.stringify(next, null, 1)}\n`);
  writeFileSync(path.join(dir, b.lessons), lessons(next, now, b.title));
});
console.log(`Wrote ${books.map(b => b.file).join(', ')} in ${path.relative(process.cwd(), dir) || '.'}.`);
