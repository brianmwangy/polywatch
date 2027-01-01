// xAI code watch: Grok versions that turn up in xAI's public repositories
// before they launch. Free: git reads only, no key. Pure (tested in
// tests/xaicode.test.mjs); `npm run xaicode` (scripts/xaicode.ts, hourly in
// .github/workflows/xai-code.yml) does the reading and commits
// published/xai/code.json, which the news cache serves.
//
// Why not the commits feed, as for the other labs' SDKs: every grok-build
// commit is titled "Synced from monorepo", so the names are only in the files.
// Grok 4.8 appeared there on 2026-09-29, in test code, three months before its
// beta. Test code also holds placeholders ("grok-5" in one file since July
// 2026, "grok-9.9.9", "grok-99-unknown"), hence the levels below:
//   3 listed: in a file that defines the models xAI ships  -> HARD LEAK
//   2 used:   in two or more other files                   -> HARD LEAK
//   1 single: in one other file (may be a placeholder)     -> LEAK? only
// A name is reported when it is new or climbs a level, never twice at the same
// level, and never once the model is released (OpenRouter's catalogue).

import type { NewsItem } from './types.ts';

export interface XaiRepo {
  repo: string;
  /** Files that define the models on offer: a name here is not a placeholder. */
  listed: string[];
}

export const XAI_REPOS: XaiRepo[] = [
  { repo: 'xai-org/grok-build', listed: ['crates/codegen/xai-grok-models/default_models.json'] },
  { repo: 'xai-org/xai-sdk-python', listed: ['src/xai_sdk/types/model.py'] },
];

export const XAI_CODE_PATH = 'published/xai/code.json';
export const XAI_SOURCE_ID = 'xai-code';

export type Level = 1 | 2 | 3;

/** One Grok version in one repository. */
export interface Sighting {
  version: string;
  level: Level;
  /** Where it is, the model list first. */
  file: string;
  files: number;
}

export interface RepoState {
  /** Commit last read in full; an unchanged one is not read again. */
  sha: string;
  committedAt: string;
  /** Highest level each version has reached here. */
  seen: Record<string, Level>;
  error?: string;
}

export interface XaiCode {
  /** Last check that was written down (any change, else a heartbeat every HEARTBEAT_H). */
  checkedAt: string;
  repos: Record<string, RepoState>;
  items: NewsItem[];
}

/** A quiet day still commits once, so the site can tell "nothing new" from "the job stopped". */
export const HEARTBEAT_H = 20;
export const XAI_STALE_H = 48;
/** An unchanged repository this old is named as quiet: silence there proves little. */
export const XAI_QUIET_DAYS = 14;
const KEEP_DAYS = 14;

// "grok-4.8", "Grok 4.8", "grok-4.7-build"; not "grok-1.0.40" (a build of the
// CLI), "grok-9garbage" or "grok-4-0709" as anything but 4.
const NAME = /\bgrok[- ](\d{1,2}(?:\.\d{1,2})?)(?!\.?\d)(?![a-z_])/gi;

/** Grok versions named in a text, e.g. ["4.7", "5"]. */
export function grokVersions(text: string): string[] {
  return [...new Set([...text.matchAll(NAME)].map(m => m[1]))];
}

/** `git grep -z` output (path, NUL, line) to sightings. */
export function sightingsFrom(grep: string, repo: XaiRepo): Sighting[] {
  const where = new Map<string, Set<string>>();
  for (const line of grep.split('\n')) {
    const cut = line.indexOf('\0');
    if (cut < 0) continue;
    const file = line.slice(0, cut);
    for (const v of grokVersions(line.slice(cut + 1))) where.set(v, (where.get(v) ?? new Set()).add(file));
  }
  return [...where].map(([version, files]) => {
    const list = repo.listed.find(f => files.has(f));
    return { version, level: list ? 3 : files.size >= 2 ? 2 : 1, file: list ?? [...files][0], files: files.size };
  });
}

/** Grok versions OpenRouter offers = released. Throws on an answer without any, so a broken read is never "none released". */
export function releasedGrok(json: unknown): string[] {
  const data = (json as { data?: { id?: string }[] })?.data;
  if (!Array.isArray(data)) throw new Error('unexpected OpenRouter response');
  const out = [...new Set(data.flatMap(m => (typeof m.id === 'string' ? grokVersions(m.id) : [])))];
  if (!out.length) throw new Error('OpenRouter lists no Grok model');
  return out;
}

/** Could be the next model: not released, not older than every release, and at most one major ahead ("grok-99" is a placeholder). */
export function couldBeNext(version: string, released: string[]): boolean {
  if (released.includes(version)) return false;
  const major = (v: string) => Math.floor(Number(v));
  const top = Math.max(...released.map(major));
  if (major(version) !== top) return major(version) === top + 1;
  // As plain numbers, because xAI numbers that way: Grok 4.20 came before 4.3.
  return !released.some(r => major(r) === top && Number(r) > Number(version));
}

/** The versions that need a release check: new here, or at a higher level than before. */
export function climbed(state: RepoState | undefined, found: Sighting[]): Sighting[] {
  return state?.sha ? found.filter(s => s.level > (state.seen[s.version] ?? 0)) : [];
}

const WHERE: Record<Level, string> = { 3: 'model list', 2: 'several files', 1: 'one file, may be a placeholder' };

function itemFor(s: Sighting, repo: string, sha: string, at: string): NewsItem {
  return {
    id: `xai:${repo}:${s.version}:${s.level}`,
    title: `Grok ${s.version} spotted in xAI's public code (${repo.split('/')[1]}, ${WHERE[s.level]})`,
    url: `https://github.com/${repo}/blob/${sha}/${s.file.split('/').map(encodeURIComponent).join('/')}`,
    source: 'GitHub · xAI code',
    sourceId: XAI_SOURCE_ID,
    publisher: 'github.com/xai-org',
    publishedAt: at,
    watchlists: ['releases', 'musk'],
    flags: s.level >= 2 ? ['leak', 'leak-strong'] : ['leak'],
    tier: 'data',
  };
}

export type RepoRead =
  | { repo: string; error: string }
  | { repo: string; unchanged: true }
  | { repo: string; sha: string; committedAt: string; found: Sighting[] };

/**
 * Fold one round of reads into the published file. The first read of a
 * repository is the baseline: what is already there is old news. Without a
 * release list (`released` null) a repository with something to report is left
 * unread and marked failing, so the next round tries again.
 */
export function stepXaiCode(prev: XaiCode | null, reads: RepoRead[], released: string[] | null, now: number): { next: XaiCode; fresh: NewsItem[]; changed: boolean } {
  const repos: Record<string, RepoState> = { ...(prev?.repos ?? {}) };
  const fresh: NewsItem[] = [];
  let changed = !prev;
  const fail = (repo: string, error: string) => {
    const had = repos[repo] ?? { sha: '', committedAt: '', seen: {} };
    if (had.error !== error) changed = true;
    repos[repo] = { ...had, error };
  };
  for (const r of reads) {
    const had = repos[r.repo];
    if ('error' in r) {
      fail(r.repo, r.error);
      continue;
    }
    if ('unchanged' in r) {
      if (had?.error) {
        changed = true;
        repos[r.repo] = { sha: had.sha, committedAt: had.committedAt, seen: had.seen };
      }
      continue;
    }
    const up = climbed(had, r.found);
    if (up.length && !released) {
      fail(r.repo, 'new Grok names not reported yet: the list of released models could not be read');
      continue;
    }
    // Dated when it was found, because reads and triggers compare it with that
    // moment; after an outage of a day or more, the commit's own date is fairer.
    const at = now - Date.parse(r.committedAt) < 86_400_000 ? new Date(now).toISOString() : new Date(r.committedAt).toISOString();
    for (const s of up) if (couldBeNext(s.version, released ?? [])) fresh.push(itemFor(s, r.repo, r.sha, at));
    const seen = { ...(had?.seen ?? {}) };
    for (const s of r.found) seen[s.version] = Math.max(seen[s.version] ?? 0, s.level) as Level;
    repos[r.repo] = { sha: r.sha, committedAt: r.committedAt, seen };
    changed = true;
  }
  const due = !prev || now - Date.parse(prev.checkedAt) >= HEARTBEAT_H * 3_600_000;
  const items = [...fresh, ...(prev?.items ?? [])].filter(n => now - Date.parse(n.publishedAt as string) < KEEP_DAYS * 86_400_000);
  changed = changed || due;
  return { next: changed ? { checkedAt: new Date(now).toISOString(), repos, items } : (prev as XaiCode), fresh, changed };
}

export function parseXaiCode(json: unknown): XaiCode | null {
  const f = json as XaiCode;
  return f && typeof f.checkedAt === 'string' && f.repos && typeof f.repos === 'object' && Array.isArray(f.items) ? f : null;
}

/** How the site reports the watch: items, an error that names the problem, and a note when xAI's code has gone quiet. */
export function xaiCodeState(file: XaiCode | null, now: number): { items: NewsItem[]; error?: string; note?: string; fetchedAt: string | null } {
  if (!file) return { items: [], error: 'no published file: run the xAI code workflow', fetchedAt: null };
  const base = { items: file.items, fetchedAt: file.checkedAt };
  const ageH = (now - Date.parse(file.checkedAt)) / 3_600_000;
  if (!(ageH <= XAI_STALE_H)) return { ...base, error: `not checked for ${Math.round(ageH)}h: check the xAI code workflow` };
  const errors = Object.entries(file.repos).flatMap(([repo, s]) => (s.error ? [`${repo}: ${s.error}`] : []));
  if (errors.length) return { ...base, error: errors.join('; ') };
  const newest = Math.max(...Object.values(file.repos).map(s => Date.parse(s.committedAt)));
  const days = Math.floor((now - newest) / 86_400_000);
  return { ...base, ...(days >= XAI_QUIET_DAYS ? { note: `no code published by xAI for ${days} days` } : {}) };
}
