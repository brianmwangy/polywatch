// npm run insights: one analyst run now, from the command line (no server needed).
// Reads .env.local for keys and settings; prints a short summary.
import { credentialsProblem, runInsights } from '../src/lib/insightsRun.ts';
import { derive } from '../src/lib/insights.ts';

const problem = await credentialsProblem();
if (problem) {
  console.error(problem);
  process.exit(1);
}
console.log('Running PolyWatch analysts…');
const run = await runInsights('cli');
console.log(`Done in ${Math.round((Date.parse(run.finishedAt) - Date.parse(run.startedAt)) / 1000)}s, ${run.estimates.length} estimates, ~$${run.usage.estCostUsd}.`);
for (const p of run.problems) console.warn(`PROBLEM: ${p}`);
const top = run.estimates
  .map(e => ({ e, d: derive(e.probability, e.priceAtRun, e.confidence) }))
  .filter(x => x.d.signal !== 'PASS')
  .sort((a, b) => b.d.score - a.d.score)
  .slice(0, 10);
for (const { e, d } of top) {
  console.log(`${d.signal.padEnd(8)} ${(d.edge * 100).toFixed(1).padStart(6)}pts  ${e.eventTitle} · ${e.label}`);
}
if (run.brief) console.log(`\n${run.brief.headline}`);
