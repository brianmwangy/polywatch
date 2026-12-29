// npm run db:sync: copies what GitHub Actions publishes in published/ into the
// PolyWatch database (Supabase, supabase/migrations/): every analyst run and its
// estimates, the shown-forecast log (only if its hash chain checks out) and both
// paper books. Idempotent, so it doubles as the backfill. Run by
// .github/workflows/insights.yml after the forecast log. Without SUPABASE_URL and
// SUPABASE_SECRET_KEY it says the database is off and exits cleanly.
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { count, dbConfig, upsert } from '../src/lib/db.ts';
import { equityRows, estimateRows, forecastRow, runRow } from '../src/lib/dbRows.ts';
import { jsonlLines, verifyChain } from '../src/lib/forecastLog.ts';
import type { InsightsRun } from '../src/lib/types.ts';

const cfg = dbConfig();
if (!cfg) {
  console.log('Database off: set SUPABASE_URL and SUPABASE_SECRET_KEY to sync published/ to Supabase.');
  process.exit(0);
}

const readJson = <T>(file: string): T | null => {
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as T;
  } catch {
    return null;
  }
};
const problems: string[] = [];

// Runs and their estimates.
const runsDir = path.resolve(process.env.INSIGHTS_DIR || 'published/insights', 'runs');
const runs = (existsSync(runsDir) ? readdirSync(runsDir) : [])
  .filter(f => f.endsWith('.json'))
  .sort()
  .map(f => readJson<InsightsRun>(path.join(runsDir, f)))
  .filter((r): r is InsightsRun => !!r && typeof r.id === 'string' && Array.isArray(r.estimates));
const sentRuns = await upsert(cfg, 'runs', runs.map(runRow), { onConflict: 'id', mode: 'merge', size: 5 });
const sentEst = await upsert(cfg, 'estimates', runs.flatMap(estimateRows), { onConflict: 'run_id,market_id', mode: 'merge' });

// The shown-forecast log: only a log whose chain verifies is copied, and stored rows are never changed.
const fDir = path.resolve(process.env.FORECASTS_DIR || 'published/forecasts');
const fFiles = existsSync(fDir) ? readdirSync(fDir).filter(f => /^\d{4}-\d{2}\.jsonl$/.test(f)).sort() : [];
const check = verifyChain(fFiles.flatMap(f => jsonlLines(readFileSync(path.join(fDir, f), 'utf8'))), s => createHash('sha256').update(s).digest('hex'));
let sentF = 0;
if (check.ok) sentF = await upsert(cfg, 'forecasts', check.entries.map(forecastRow), { onConflict: 'hash', mode: 'ignore' });
else problems.push(`shown-forecast log fails its check at line ${(check.bad ?? 0) + 1} (${check.why}): not copied`);

// Paper books.
const paperDir = path.resolve(process.env.PAPER_DIR || 'published/paper');
let sentBooks = 0;
for (const [book, file] of [['trial', 'ledger.json'], ['advisor', 'advisor.json']] as const) {
  const data = readJson<{ equity?: { at: string; cash: number; value: number; equity: number }[] }>(path.join(paperDir, file));
  if (!data) {
    problems.push(`paper book ${book} (${file}) missing or unreadable`);
    continue;
  }
  sentBooks += await upsert(cfg, 'paper_books', [{ book, updated_at: new Date().toISOString(), data }], { onConflict: 'book', mode: 'merge' });
  await upsert(cfg, 'paper_equity', equityRows(book, data.equity), { onConflict: 'book,at', mode: 'ignore' });
}

const held = await Promise.all(['runs', 'estimates', 'forecasts', 'paper_books'].map(t => count(cfg, t)));
console.log(`Sent ${sentRuns} runs, ${sentEst} estimates, ${sentF} forecast entries, ${sentBooks} paper books.`);
console.log(`Database holds ${held[0]} runs, ${held[1]} estimates, ${held[2]} forecast entries, ${held[3]} paper books.`);
if (check.ok && held[2] < check.entries.length) problems.push(`database has ${held[2]} forecast entries, the log has ${check.entries.length}`);
for (const p of problems) console.error(`PROBLEM: ${p}`);
process.exit(problems.length ? 1 : 0);
