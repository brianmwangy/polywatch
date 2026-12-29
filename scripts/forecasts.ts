// npm run forecasts: append what PolyWatch shows now to the shown-forecast log
// (src/lib/forecastLog.ts): each blended estimate with the live market price at
// this moment, hash-chained, in published/forecasts/<YYYY-MM>.jsonl. Run by
// .github/workflows/insights.yml after each analyst run. Never edits a line: if
// the existing log fails its chain check, it stops and says so.
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { chain, GENESIS, jsonlLines, logMonth, shownEntries, verifyChain } from '../src/lib/forecastLog.ts';
import { latestRun, triggeredBlend } from '../src/lib/insightsRun.ts';
import { fetchMarketsById } from '../src/lib/polymarket.ts';
import type { PwMarket } from '../src/lib/types.ts';

const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const dir = path.resolve(process.env.FORECASTS_DIR || 'published/forecasts');
const now = Date.now();

const files = existsSync(dir) ? readdirSync(dir).filter(f => /^\d{4}-\d{2}\.jsonl$/.test(f)).sort() : [];
const lines = files.flatMap(f => jsonlLines(readFileSync(path.join(dir, f), 'utf8')));
const check = verifyChain(lines, sha);
if (!check.ok) {
  console.error(`Shown-forecast log fails its check at line ${(check.bad ?? 0) + 1}: ${check.why}. Not appending.`);
  process.exit(1);
}

const run = await latestRun();
if (!run) {
  console.error('No analyst run found: nothing shown to log.');
  process.exit(1);
}
const { blended, triggers } = await triggeredBlend(run);
if (!triggers.checked) console.warn(`News triggers unchecked (${triggers.error}): statuses logged without them.`);
const ids = blended.map(e => e.marketId);
const markets: PwMarket[] = [];
for (let i = 0; i < ids.length; i += 40) markets.push(...(await fetchMarketsById(ids.slice(i, i + 40))));
const logged = new Set(check.entries.map(e => `${e.runId}|${e.marketId}`));
const fresh = shownEntries(blended, markets, run.id, now, logged);
const linked = chain(fresh, check.entries.at(-1)?.hash ?? GENESIS, sha);
mkdirSync(dir, { recursive: true });
if (linked.length) appendFileSync(path.join(dir, `${logMonth(now)}.jsonl`), linked.map(e => `${JSON.stringify(e)}\n`).join(''));
console.log(`${blended.length} shown, ${markets.length} priced, ${linked.length} logged (${check.entries.length + linked.length} in the log).`);
process.exit(0);
