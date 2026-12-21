// npm run xnews: read X once (only posts newer than those already held) and
// update published/x/feed.json for the hosted site. Run by
// .github/workflows/x-news.yml; needs X_BEARER_TOKEN. Writes the file only when
// something changed (new posts or a change in errors), so a quiet hour makes
// no commit. Each returned post is billed by X, so never drop since_id.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fetchSource } from '../src/lib/news.ts';
import { xSources } from '../src/lib/sources.ts';
import { parseXFeed, sinceFor, stepXFeed, X_FEED_PATH, type XRead } from '../src/lib/xFeed.ts';

const token = process.env.X_BEARER_TOKEN?.trim();
if (!token) {
  console.error('X_BEARER_TOKEN is not set (repository secret, or .env.local).');
  process.exit(1);
}
const file = path.resolve(process.env.X_FEED_FILE || X_FEED_PATH);
const prev = existsSync(file) ? parseXFeed(JSON.parse(readFileSync(file, 'utf8'))) : null;
const sources = xSources(0, process.env.X_WATCHLISTS ?? '');
const now = Date.now();

const reads: XRead[] = await Promise.all(
  sources.map(src =>
    fetchSource(src, { xToken: token, sinceId: sinceFor(prev, src.id) })
      .then((items): XRead => ({ id: src.id, items }))
      .catch((err: unknown): XRead => ({ id: src.id, error: err instanceof Error ? err.message : 'failed' })),
  ),
);
const { feed, fresh, changed } = stepXFeed(prev, reads, now);
for (const r of reads) console.log(`${r.id.padEnd(14)} ${'error' in r ? `ERROR ${r.error}` : `${r.items.length} new`}`);
console.log(`${fresh} new post(s), about $${(fresh * 0.005).toFixed(3)} on pay-per-use.`);
if (!changed) {
  console.log('Nothing new: feed left as it was.');
} else {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(feed, null, 1)}\n`);
  console.log(`Wrote ${path.relative(process.cwd(), file)}.`);
}
if (reads.every(r => 'error' in r)) process.exit(1);
