// The agent run: one analyst per watchlist (in parallel), each reading its
// markets and headlines, searching the web where it helps, and submitting a
// probability per market through a strict tool; then a strategist writes the
// brief from all estimates. Server-only (Node): Claude API calls and files.
//
// Credentials: the SDK's default chain (ANTHROPIC_API_KEY, or an `ant auth
// login` profile). Model, effort and search budget come from env (.env.example).

import Anthropic from '@anthropic-ai/sdk';
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, rename, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { ANALYST_SYSTEM, analystPrompt, derive, localMinutes, marketsFor, nextSlot, readSubmission, slotKey, SUBMIT_SCHEMA } from './insights.ts';
import { buildEvents, fetchEvents } from './polymarket.ts';
import { newsFor } from './newsCache.ts';
import { allTagIds, WATCHLISTS, type WatchlistId } from './watchlists.ts';
import type { AnalystReport, Estimate, InsightsResponse, InsightsRun } from './types.ts';

const WINDOW_DAYS = 30;

export const config = {
  model: () => process.env.INSIGHTS_MODEL?.trim() || 'claude-opus-5-5',
  effort: () => {
    const e = process.env.INSIGHTS_EFFORT?.trim();
    return e === 'low' || e === 'medium' || e === 'high' || e === 'xhigh' || e === 'max' ? e : 'high';
  },
  searches: () => {
    const n = Number(process.env.INSIGHTS_MAX_SEARCHES);
    return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 5;
  },
  times: () => (process.env.INSIGHTS_TIMES?.trim() || '08:00,20:00').split(',').map(s => s.trim()).filter(Boolean),
  timeZone: () => process.env.INSIGHTS_TZ?.trim() || 'Africa/Nairobi',
  scheduleOn: () => (process.env.INSIGHTS_SCHEDULE?.trim() || 'on') !== 'off',
  dir: () => process.env.INSIGHTS_DIR?.trim() || path.join(process.cwd(), 'data', 'insights'),
};

/** $ per million tokens (input, output, cache read) for cost estimates; web search is $10 per 1,000. */
const PRICES: Record<string, [number, number, number]> = {
  'claude-opus-5-5': [4, 20, 0.2],
  'claude-sonnet-5-5': [2, 10, 0.1],
  'claude-haiku-5-5': [0.1, 0.5, 0.01],
};

export function credentialsProblem(): string | undefined {
  if (process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN) return undefined;
  if (existsSync(path.join(os.homedir(), '.config', 'anthropic'))) return undefined;
  return 'No Anthropic credentials: run `ant auth login`, or set ANTHROPIC_API_KEY in .env.local';
}

// ---- storage ----

async function readJson<T>(file: string): Promise<T | null> {
  try {
    return JSON.parse(await readFile(file, 'utf8')) as T;
  } catch {
    return null;
  }
}

async function writeJson(file: string, data: unknown) {
  await mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  await writeFile(tmp, JSON.stringify(data, null, 2));
  await rename(tmp, file);
}

export function latestRun(): Promise<InsightsRun | null> {
  return readJson<InsightsRun>(path.join(config.dir(), 'latest.json'));
}

/** Every saved run, oldest first (for the track record). */
export async function allRuns(): Promise<InsightsRun[]> {
  const dir = path.join(config.dir(), 'runs');
  const files = (await readdir(dir).catch(() => [] as string[])).filter(f => f.endsWith('.json')).sort();
  const runs = await Promise.all(files.map(f => readJson<InsightsRun>(path.join(dir, f))));
  return runs.filter((r): r is InsightsRun => r !== null);
}

// ---- one agent call with a strict submit tool ----

interface Usage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  webSearches: number;
}

function addUsage(u: Usage, msg: Anthropic.Beta.BetaMessage) {
  u.inputTokens += (msg.usage.input_tokens ?? 0) + (msg.usage.cache_creation_input_tokens ?? 0);
  u.outputTokens += msg.usage.output_tokens ?? 0;
  u.cacheReadTokens += msg.usage.cache_read_input_tokens ?? 0;
  u.webSearches += msg.usage.server_tool_use?.web_search_requests ?? 0;
}

/**
 * Runs a request until Claude calls `toolName`, resuming server-tool pauses
 * and nudging once if it stops without submitting. Returns the tool input.
 */
export async function runUntilSubmit(
  client: Anthropic,
  opts: { system: string; prompt: string; toolName: string; toolDescription: string; schema: object; webSearch: number },
  usage: Usage,
): Promise<unknown> {
  const tools: Anthropic.Beta.BetaToolUnion[] = [
    {
      name: opts.toolName,
      description: opts.toolDescription,
      strict: true,
      input_schema: opts.schema as Anthropic.Beta.BetaTool.InputSchema,
    },
  ];
  if (opts.webSearch > 0) tools.unshift({ type: 'web_search_20260318', name: 'web_search', max_uses: opts.webSearch });
  const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: 'user', content: opts.prompt }];
  let nudged = false;

  for (let turn = 0; turn < 8; turn++) {
    const msg = await client.beta.messages
      .stream({
        model: config.model(),
        max_tokens: 32_000,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        output_config: { effort: config.effort() },
        // Stable system prompt first so it caches across the analysts.
        system: [{ type: 'text', text: opts.system, cache_control: { type: 'ephemeral' } }],
        tools,
        tool_choice: { type: 'auto' },
        messages,
      })
      .finalMessage();
    addUsage(usage, msg);

    const submit = msg.content.find(
      (b): b is Anthropic.Beta.BetaToolUseBlock => b.type === 'tool_use' && b.name === opts.toolName,
    );
    if (submit) return submit.input;
    if (msg.stop_reason === 'refusal') throw new Error(`declined (${msg.stop_details?.category ?? 'no category'})`);

    // Keep the assistant turn exactly as returned (thinking and server-tool blocks included).
    messages.push({ role: 'assistant', content: msg.content });
    if (msg.stop_reason === 'pause_turn') continue;
    if (nudged) throw new Error(`finished without calling ${opts.toolName} (stop: ${msg.stop_reason})`);
    nudged = true;
    messages.push({ role: 'user', content: `Call ${opts.toolName} now with your answer. Keep text fields short.` });
  }
  throw new Error('too many turns without a submission');
}

// ---- analysts + strategist ----

const BRIEF_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['headline', 'picks', 'watch_out'],
  properties: {
    headline: { type: 'string', description: 'One or two sentences: the state of the desk today.' },
    picks: {
      type: 'array',
      description: 'Up to five markets worth acting on, best first.',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['market_id', 'why'],
        properties: { market_id: { type: 'string' }, why: { type: 'string' } },
      },
    },
    watch_out: { type: 'string', description: 'The main risk or upcoming event across the portfolio.' },
  },
} as const;

const STRATEGIST_SYSTEM = `You are the lead strategist on PolyWatch, an advisory desk for Polymarket technology and AI markets. PolyWatch never places bets. Given the analysts' estimates (with edge = PolyWatch probability minus market price), pick at most five markets where acting looks most worthwhile, weighing edge, confidence, liquidity and time to close, and note the biggest risk. Be concrete and brief. Call submit_brief once.`;

async function runAnalyst(
  client: Anthropic,
  wl: WatchlistId,
  events: ReturnType<typeof buildEvents>,
  usage: Usage,
  now: Date,
): Promise<{ report: AnalystReport; estimates: Estimate[] }> {
  const picks = marketsFor(events, wl, now.getTime(), WINDOW_DAYS);
  if (!picks.length) return { report: { watchlist: wl, summary: 'No markets closing in the window.', ok: true, marketsSent: 0 }, estimates: [] };
  try {
    const news = await newsFor(wl);
    const input = await runUntilSubmit(
      client,
      {
        system: ANALYST_SYSTEM,
        prompt: analystPrompt(wl, picks, news.items, now),
        toolName: 'submit_estimates',
        toolDescription: 'Submit one probability estimate per market, plus the watchlist summary and (best model only) the next-month forecast.',
        schema: SUBMIT_SCHEMA,
        webSearch: config.searches(),
      },
      usage,
    );
    const r = readSubmission(input, picks);
    const notes = [r.missing.length ? `${r.missing.length} market(s) not estimated` : '', news.sourceOk ? '' : `news: ${news.error}`]
      .filter(Boolean)
      .join('; ');
    return {
      report: { watchlist: wl, summary: r.summary, ok: r.missing.length === 0, ...(notes ? { error: notes } : {}), forecast: r.forecast, marketsSent: picks.length },
      estimates: r.estimates,
    };
  } catch (err) {
    return {
      report: { watchlist: wl, summary: '', ok: false, error: errorText(err), marketsSent: picks.length },
      estimates: [],
    };
  }
}

function errorText(err: unknown): string {
  if (err instanceof Anthropic.AuthenticationError) return 'Anthropic credentials rejected';
  if (err instanceof Anthropic.RateLimitError) return 'Anthropic rate limit hit';
  if (err instanceof Anthropic.APIError) return `Anthropic API error ${err.status ?? ''}: ${err.message}`.trim();
  return err instanceof Error ? err.message : 'failed';
}

const G = globalThis as unknown as { __pwInsightsRunning?: Promise<InsightsRun> | null };

export function isRunning(): boolean {
  return Boolean(G.__pwInsightsRunning);
}

/** Starts a run unless one is going; resolves with the saved run. */
export function runInsights(trigger: InsightsRun['trigger']): Promise<InsightsRun> {
  if (G.__pwInsightsRunning) return G.__pwInsightsRunning;
  G.__pwInsightsRunning = doRun(trigger).finally(() => {
    G.__pwInsightsRunning = null;
  });
  return G.__pwInsightsRunning;
}

async function doRun(trigger: InsightsRun['trigger']): Promise<InsightsRun> {
  const started = new Date();
  const problems: string[] = [];
  const usage: Usage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, webSearches: 0 };
  const client = new Anthropic();

  const { events: raw, failedTags } = await fetchEvents(allTagIds());
  if (failedTags.length) problems.push(`Polymarket: ${failedTags.length} section(s) failed to load`);
  const events = buildEvents(raw, started.getTime(), WINDOW_DAYS);

  const wls = WATCHLISTS.map(w => w.id).filter(id => id !== 'other');
  const results = await Promise.all(wls.map(wl => runAnalyst(client, wl, events, usage, started)));
  const estimates = results.flatMap(r => r.estimates);
  const analysts = results.map(r => r.report);
  for (const a of analysts) if (a.error) problems.push(`${a.watchlist}: ${a.error}`);

  let brief: InsightsRun['brief'] = null;
  if (estimates.length) {
    try {
      const lines = estimates
        .map(e => {
          const ev = events.find(x => x.slug === e.eventSlug);
          const m = ev?.markets.find(x => x.id === e.marketId);
          const d = derive(e.probability, e.priceAtRun, e.confidence);
          return `- ${e.marketId} | ${e.eventTitle} | ${e.label} | price ${(e.priceAtRun * 100).toFixed(1)}% | PolyWatch ${(e.probability * 100).toFixed(1)}% | edge ${(d.edge * 100).toFixed(1)}pts | ${e.confidence} | liquidity $${Math.round(m?.liquidity ?? 0)} | closes ${e.endDate} | ${e.rationale}`;
        })
        .join('\n');
      const input = (await runUntilSubmit(
        client,
        {
          system: STRATEGIST_SYSTEM,
          prompt: `Today is ${started.toISOString()}.\n\nEstimates:\n${lines}`,
          toolName: 'submit_brief',
          toolDescription: 'Submit the desk brief.',
          schema: BRIEF_SCHEMA,
          webSearch: 0,
        },
        usage,
      )) as { headline?: unknown; picks?: { market_id?: unknown; why?: unknown }[]; watch_out?: unknown };
      const ids = new Set(estimates.map(e => e.marketId));
      brief = {
        headline: typeof input.headline === 'string' ? input.headline : '',
        watchOut: typeof input.watch_out === 'string' ? input.watch_out : '',
        picks: (Array.isArray(input.picks) ? input.picks : [])
          .filter(p => typeof p.market_id === 'string' && ids.has(p.market_id))
          .map(p => ({ marketId: p.market_id as string, why: typeof p.why === 'string' ? p.why : '' }))
          .slice(0, 5),
      };
    } catch (err) {
      problems.push(`brief: ${errorText(err)}`);
    }
  }

  const [pin, pout, pcache] = PRICES[config.model()] ?? PRICES['claude-opus-5-5'];
  const estCostUsd =
    (usage.inputTokens * pin + usage.outputTokens * pout + usage.cacheReadTokens * pcache) / 1_000_000 + usage.webSearches * 0.01;
  const run: InsightsRun = {
    id: started.toISOString().replace(/[:.]/g, '-'),
    startedAt: started.toISOString(),
    finishedAt: new Date().toISOString(),
    trigger,
    model: config.model(),
    estimates,
    analysts,
    brief,
    usage: { ...usage, estCostUsd: Math.round(estCostUsd * 100) / 100 },
    complete: problems.length === 0,
    problems,
  };
  await writeJson(path.join(config.dir(), 'runs', `${run.id}.json`), run);
  await writeJson(path.join(config.dir(), 'latest.json'), run);
  return run;
}

export async function insightsStatus(): Promise<InsightsResponse> {
  const times = config.times();
  const timeZone = config.timeZone();
  const disabled = credentialsProblem();
  return {
    run: await latestRun(),
    running: isRunning(),
    ...(disabled ? { disabled } : {}),
    schedule: { times, timeZone, enabled: config.scheduleOn() && !disabled, next: nextSlot(Date.now(), times, timeZone) },
  };
}

/** Called every minute by the scheduler: runs once per slot, at most two hours late. */
export async function tickSchedule(now = Date.now()) {
  if (!config.scheduleOn() || credentialsProblem() || isRunning()) return;
  const times = config.times();
  const tz = config.timeZone();
  const slot = slotKey(now, times, tz);
  if (!slot) return;
  const [, hm] = slot.split(' ');
  const [h, m] = hm.split(':').map(Number);
  const minsLate = (localMinutes(now, tz) - (h * 60 + m) + 1440) % 1440;
  if (minsLate > 120) return;
  const last = await latestRun();
  if (last && slotKey(Date.parse(last.startedAt), times, tz) === slot) return;
  await runInsights('schedule').catch(() => undefined);
}
