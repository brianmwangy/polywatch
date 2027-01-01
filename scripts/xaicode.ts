// npm run xaicode: look for new Grok versions in xAI's public repositories and
// update published/xai/code.json. Run hourly by .github/workflows/xai-code.yml.
// Needs git, no key. A repository is cloned (latest commit only) only when its
// newest commit changed; its files are searched as data, never run.
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { climbed, parseXaiCode, releasedGrok, sightingsFrom, stepXaiCode, XAI_CODE_PATH, XAI_REPOS, type RepoRead, type XaiRepo } from '../src/lib/xaiCode.ts';

const run = promisify(execFile);
const git = async (...args: string[]) =>
  (await run('git', args, { timeout: 300_000, maxBuffer: 64 * 1024 * 1024, env: { ...process.env, GIT_LFS_SKIP_SMUDGE: '1', GIT_TERMINAL_PROMPT: '0' } })).stdout;

const file = path.resolve(process.env.XAI_CODE_FILE || XAI_CODE_PATH);
// A file that is there but unreadable must stop the job: starting over would make a new name part of the baseline.
const prev = existsSync(file) ? parseXaiCode(JSON.parse(readFileSync(file, 'utf8'))) : null;
if (existsSync(file) && !prev) throw new Error(`${file} is not a valid xAI code file`);
const tmp = mkdtempSync(path.join(os.tmpdir(), 'xaicode-'));

async function read(r: XaiRepo): Promise<RepoRead> {
  try {
    const url = `https://github.com/${r.repo}.git`;
    const head = (await git('ls-remote', url, 'HEAD')).split(/\s/)[0];
    if (!/^[0-9a-f]{40}$/.test(head)) throw new Error('no HEAD commit');
    const had = prev?.repos[r.repo];
    if (had?.sha === head) return { repo: r.repo, unchanged: true };
    const dir = path.join(tmp, r.repo.replace('/', '__'));
    await git('clone', '--quiet', '--depth', '1', '--no-checkout', url, dir);
    const [sha, committedAt] = (await git('-C', dir, 'log', '-1', '--format=%H %cI')).trim().split(' ');
    // -I skips binaries, -z ends each path with a NUL; searching a commit puts "HEAD:" before the path.
    const grep = await git('-C', dir, 'grep', '-I', '-i', '-z', '-E', 'grok[- ][0-9]', 'HEAD');
    return { repo: r.repo, sha, committedAt, found: sightingsFrom(grep.replace(/^HEAD:/gm, ''), r) };
  } catch (err) {
    const e = err as Error & { stderr?: string };
    return { repo: r.repo, error: `git read failed (${(e.stderr || e.message).trim().split('\n').at(-1)?.slice(0, 120)})` };
  }
}

try {
  const reads = await Promise.all(XAI_REPOS.map(read));
  let released: string[] | null = null;
  if (reads.some(r => 'found' in r && climbed(prev?.repos[r.repo], r.found).length)) {
    try {
      const res = await fetch('https://openrouter.ai/api/v1/models', { signal: AbortSignal.timeout(20_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      released = releasedGrok(await res.json());
    } catch (err) {
      console.error(`Released models not read: ${(err as Error).message}`);
    }
  }
  const { next, fresh, changed } = stepXaiCode(prev, reads, released, Date.now());
  for (const r of reads) console.log(`${r.repo.padEnd(24)} ${'error' in r ? `ERROR ${r.error}` : 'unchanged' in r ? 'unchanged' : `${r.found.length} Grok versions at ${r.sha.slice(0, 8)}`}`);
  for (const n of fresh) console.log(`NEW ${n.title}`);
  if (changed) {
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, `${JSON.stringify(next, null, 1)}\n`);
    console.log(`Wrote ${path.relative(process.cwd(), file)}.`);
  } else console.log('Nothing new: file left as it was.');
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
