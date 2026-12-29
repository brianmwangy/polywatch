// The status line at the top of the homepage (0.23.0): how fresh PolyWatch's
// last analyst run is, when the next one is due, and whether the feeds are whole.
// Pure, tested in tests/nav.test.mjs. A missing, stale or incomplete run, or a
// failed feed, must say so: the line is never green when something is wrong.
import { STALE_AFTER_MS } from './insights.ts';
import type { InsightsResponse } from './types.ts';

export type DeskTone = 'ok' | 'warn' | 'bad';

export interface DeskStatus {
  tone: DeskTone;
  /** The headline: the state of PolyWatch's read. */
  read: string;
  /** Problems to show beside it (feeds, triggers), worst first. */
  problems: string[];
}

const ago = (ms: number) => {
  const h = ms / 3_600_000;
  return h < 1 ? `${Math.max(1, Math.round(ms / 60_000))} min ago` : h < 48 ? `${Math.round(h)}h ago` : `${Math.round(h / 24)} days ago`;
};

export function deskStatus(opts: {
  insights: InsightsResponse | null;
  insightsError: string | null;
  marketsOk: boolean | null;
  marketsError: string | null;
  now: number;
  /** Formats an ISO time for the reader (Nairobi). */
  fmt: (iso: string) => string;
}): DeskStatus {
  const { insights, now, fmt } = opts;
  const problems: string[] = [];
  if (opts.marketsError) problems.push(`markets feed failed: ${opts.marketsError}`);
  else if (opts.marketsOk === false) problems.push('markets feed partial: some markets may be missing');
  if (opts.insightsError) problems.push(`analyst reads could not be loaded: ${opts.insightsError}`);
  if (insights?.triggers && !insights.triggers.checked) problems.push('news since the last run could not be checked');

  const run = insights?.run ?? null;
  const next = insights?.schedule?.next ? ` · next run ${fmt(insights.schedule.next)}` : '';
  if (!insights) return { tone: problems.length ? 'bad' : 'warn', read: opts.insightsError ? 'Analyst reads unavailable' : 'Loading analyst reads…', problems };
  if (!run) return { tone: 'bad', read: `No analyst run yet${next}`, problems };
  const age = now - Date.parse(run.finishedAt);
  const when = `Last analyst run ${fmt(run.finishedAt)} (${ago(age)})`;
  if (age > STALE_AFTER_MS) return { tone: 'bad', read: `${when}: STALE, every read is out of date${next}`, problems };
  if (!run.complete) return { tone: 'warn', read: `${when}: INCOMPLETE (${run.problems.length} problem${run.problems.length === 1 ? '' : 's'})${next}`, problems };
  return { tone: problems.length ? 'warn' : 'ok', read: `${when}${next}`, problems };
}
