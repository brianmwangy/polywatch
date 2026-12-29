// The agent run: one analyst per watchlist (in parallel), each reading its
// markets and headlines, searching the web where it helps, and submitting a
// probability per market through a strict tool; then a strategist writes the
// brief from all estimates. Server-only (Node): Claude API calls and files.
//
// Two engines (INSIGHTS_PROVIDER):
// - ollama (default, owner's choice 2026-12-19): a local model, see below.
// - anthropic: Claude through the SDK's default credential chain
//   (ANTHROPIC_API_KEY, or an `ant auth login` profile), with server-side web search.
// - ollama: a local model through Ollama's Anthropic-compatible endpoint. Free,
//   no prompt caching, no tool_choice, no server tools; web search is a client
//   tool backed by Ollama's web search API when OLLAMA_API_KEY is set.
// Model, effort and search budget come from env (.env.example).

import Anthropic from '@anthropic-ai/sdk';
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, rename, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { ANALYST_SYSTEM, analystPrompt, BLEND_RUNS, blendEstimates, derive, localMinutes, marketsFor, nextSlot, readSubmission, slotKey, SUBMIT_SCHEMA } from './insights.ts';
import { buildEvents, fetchEvents, fetchMarketsById } from './polymarket.ts';
import { validateRun } from './validator.ts';
import { newsFor, newsForQuery } from './newsCache.ts';
import { eventQuery } from './query.ts';
import { allTagIds, WATCHLISTS, type WatchlistId } from './watchlists.ts';
import type { AnalystReport, Estimate, InsightsResponse, InsightsRun, PwEvent } from './types.ts';
import { flaggedMarkets, withTriggers } from './triggers.ts';
import { dataSnapshot } from './dataFeeds.ts';
import type { DataSnapshot } from './dataCards.ts';

const WINDOW_DAYS = 30;
/** Targeted news searches per analyst (Google News + HN, cached 15 min). */
const MAX_MARKET_SEARCHES = 8;

export type Provider = 'anthropic' | 'ollama';

/** True on Vercel (or with INSIGHTS_HOSTED=1): read-only, no scheduler; GitHub Actions does the runs. */
export function hosted(): boolean {
  return Boolean(process.env.VERCEL) || process.env.INSIGHTS_HOSTED === '1';
}

export const HOSTED_NOTE =
  'On the hosted site the analysts run in GitHub Actions (workflow "PolyWatch insights"), and each run is published here a few minutes later. To run one now: GitHub → Actions → PolyWatch insights → Run workflow.';

export const config = {
  provider: (): Provider => (process.env.INSIGHTS_PROVIDER?.trim().toLowerCase() === 'anthropic' ? 'anthropic' : 'ollama'),
  model: () => (config.provider() === 'ollama' ? config.ollamaModel() : config.claudeModel()),
  ollamaModel: () => process.env.OLLAMA_MODEL?.trim() || 'qwen3:8b',
  claudeModel: () => process.env.INSIGHTS_MODEL?.trim() || 'claude-opus-5-5',
  ollamaHost: () => (process.env.OLLAMA_HOST?.trim() || 'http://localhost:11434').replace(/\/+$/, '').replace(/^(?!https?:\/\/)/, 'http://'),
  ollamaKey: () => process.env.OLLAMA_API_KEY?.trim() || '',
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
  // Locally runs go to data/insights (git-ignored). The hosted copy reads published/insights,
  // which the GitHub Actions job commits after each run.
  dir: () => {
    const d = process.env.INSIGHTS_DIR?.trim();
    if (d) return path.isAbsolute(d) ? d : path.join(/* turbopackIgnore: true */ process.cwd(), d);
    return path.join(/* turbopackIgnore: true */ process.cwd(), ...(hosted() ? ['published', 'insights'] : ['data', 'insights']));
  },
};

/** Models that take the server-side refusal fallback (Haiku has none: a refusal just fails that analyst). */
export function hasServerFallback(model: string): boolean {
  return /^claude-(opus-5(-5)?|sonnet-5-5|fable-5(-[12])?|mythos-5-[12])$/.test(model);
}

/** $ per million tokens (input, output, cache read) for cost estimates; web search is $10 per 1,000. */
const PRICES: Record<string, [number, number, number]> = {
  'claude-opus-5-5': [4, 20, 0.2],
  'claude-sonnet-5-5': [2, 10, 0.1],
  'claude-haiku-5-5': [0.1, 0.5, 0.01],
};

/** Names as Ollama lists them ("qwen3:8b"); a bare name means ":latest". */
export function hasModel(installed: string[], model: string): boolean {
  const want = model.includes(':') ? model : `${model}:latest`;
  return installed.some(n => n === want || n === model);
}

/** Models pulled into the local Ollama, or an error if it can't be reached. */
export async function ollamaModels(): Promise<{ models: string[] } | { error: string }> {
  try {
    const res = await fetch(`${config.ollamaHost()}/api/tags`, { signal: AbortSignal.timeout(3000), cache: 'no-store' });
    if (!res.ok) return { error: `Ollama answered HTTP ${res.status}` };
    const json = (await res.json()) as { models?: { name?: string }[] };
    return { models: (json.models ?? []).map(m => m.name ?? '').filter(Boolean).sort() };
  } catch {
    return { error: `Ollama is not reachable at ${config.ollamaHost()}: start the Ollama app (or set OLLAMA_HOST)` };
  }
}

/** Why a run can't start here, if so: missing Claude credentials, or Ollama down / model not pulled. */
export async function credentialsProblem(): Promise<string | undefined> {
  if (config.provider() === 'ollama') {
    const r = await ollamaModels();
    if ('error' in r) return r.error;
    const model = config.model();
    if (!hasModel(r.models, model)) {
      const have = r.models.length ? ` (installed: ${r.models.join(', ')})` : ' (no models installed yet)';
      return `Ollama model ${model} is not pulled: run \`ollama pull ${model}\` or set OLLAMA_MODEL${have}`;
    }
    return undefined;
  }
  if (process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN) return undefined;
  if (existsSync(path.join(os.homedir(), '.config', 'anthropic'))) return undefined;
  return 'No Anthropic credentials: run `ant auth login`, or set ANTHROPIC_API_KEY in .env.local (or use the free local model: INSIGHTS_PROVIDER=ollama)';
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

/** Every saved run, oldest first (for the track record); `last` keeps only the newest n. */
export async function allRuns(last?: number): Promise<InsightsRun[]> {
  const dir = path.join(config.dir(), 'runs');
  let files = (await readdir(dir).catch(() => [] as string[])).filter(f => f.endsWith('.json')).sort();
  if (last) files = files.slice(-last);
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
        model: config.claudeModel(),
        max_tokens: 32_000,
        ...(hasServerFallback(config.claudeModel()) ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const } : {}),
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

// ---- the same contract on a local Ollama model ----

export type SearchFn = (query: string) => Promise<string>;

/** Ollama's hosted web search (free account key), formatted for the model. */
export function ollamaSearch(key: string): SearchFn {
  return async query => {
    const res = await fetch('https://ollama.com/api/web_search', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query, max_results: 5 }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) throw new Error(`web search HTTP ${res.status}`);
    const json = (await res.json()) as { results?: { title?: string; url?: string; content?: string }[] };
    const rows = (json.results ?? []).map(r => `- ${r.title ?? ''} (${r.url ?? ''})\n  ${(r.content ?? '').replace(/\s+/g, ' ').slice(0, 600)}`);
    return rows.length ? rows.join('\n') : 'No results.';
  };
}

const SEARCH_TOOL: Anthropic.Tool = {
  name: 'web_search',
  description: 'Search the web for recent news. Returns titles, URLs and snippets. Use sparingly.',
  input_schema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] },
};

/**
 * Local-model version of runUntilSubmit: plain Messages API (what Ollama's
 * Anthropic-compatible endpoint supports), our own web_search tool when a
 * search function is given, and the same nudge-once rule.
 */
export async function runLocalUntilSubmit(
  client: Anthropic,
  opts: { system: string; prompt: string; toolName: string; toolDescription: string; schema: object; webSearch: number },
  usage: Usage,
  search?: SearchFn,
): Promise<unknown> {
  const canSearch = Boolean(search) && opts.webSearch > 0;
  const tools: Anthropic.Tool[] = [
    { name: opts.toolName, description: opts.toolDescription, input_schema: opts.schema as Anthropic.Tool.InputSchema },
  ];
  if (canSearch) tools.unshift(SEARCH_TOOL);
  const messages: Anthropic.MessageParam[] = [{ role: 'user', content: opts.prompt }];
  let nudged = false;
  let searches = 0;

  for (let turn = 0; turn < 8 + opts.webSearch; turn++) {
    const msg = await client.messages.stream({ model: config.ollamaModel(), max_tokens: 16_000, system: opts.system, tools, messages }).finalMessage();
    usage.inputTokens += msg.usage?.input_tokens ?? 0;
    usage.outputTokens += msg.usage?.output_tokens ?? 0;

    const uses = msg.content.filter((b): b is Anthropic.ToolUseBlock => b.type === 'tool_use');
    const submit = uses.find(b => b.name === opts.toolName);
    if (submit) return submit.input;
    messages.push({ role: 'assistant', content: msg.content });

    if (uses.length) {
      const results: Anthropic.ToolResultBlockParam[] = [];
      for (const u of uses) {
        const q = (u.input as { query?: unknown })?.query;
        if (u.name !== 'web_search' || !canSearch || typeof q !== 'string') {
          results.push({ type: 'tool_result', tool_use_id: u.id, is_error: true, content: `Unknown tool. Call ${opts.toolName}.` });
        } else if (searches >= opts.webSearch) {
          results.push({ type: 'tool_result', tool_use_id: u.id, is_error: true, content: `Search budget used up. Call ${opts.toolName} now.` });
        } else {
          searches++;
          usage.webSearches++;
          const text = await search!(q).catch(err => `Search failed: ${err instanceof Error ? err.message : 'error'}`);
          results.push({ type: 'tool_result', tool_use_id: u.id, content: text });
        }
      }
      messages.push({ role: 'user', content: results });
      continue;
    }
    if (nudged) throw new Error(`finished without calling ${opts.toolName} (stop: ${msg.stop_reason})`);
    nudged = true;
    messages.push({ role: 'user', content: `Call ${opts.toolName} now with your answer. Keep text fields short.` });
  }
  throw new Error('too many turns without a submission');
}

/** Picks the loop for the configured engine. */
function submitVia(client: Anthropic, opts: Parameters<typeof runUntilSubmit>[1], usage: Usage): Promise<unknown> {
  if (config.provider() !== 'ollama') return runUntilSubmit(client, opts, usage);
  const key = config.ollamaKey();
  return runLocalUntilSubmit(client, opts, usage, key ? ollamaSearch(key) : undefined);
}

/** Without a search tool the analyst must work from what it was given. */
function searchAvailable(): boolean {
  return config.searches() > 0 && (config.provider() !== 'ollama' || Boolean(config.ollamaKey()));
}

const NO_SEARCH_NOTE =
  '\n\nWeb search is not available in this run: work only from the market data and headlines above, and use low confidence where you would need to check something you cannot see.';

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
  flagged: Set<string> = new Set(),
  data: DataSnapshot | null = null,
): Promise<{ report: AnalystReport; estimates: Estimate[] }> {
  const picks = marketsFor(events, wl, now.getTime(), WINDOW_DAYS, undefined, flagged);
  if (!picks.length) return { report: { watchlist: wl, summary: 'No markets closing in the window.', ok: true, marketsSent: 0 }, estimates: [] };
  try {
    const news = await newsFor(wl);
    // Plus a targeted search per market subject, so each market gets news about itself, not just its watchlist.
    const queries = [
      ...new Set(
        picks.map(p => eventQuery(p.event.title, /\$|\d|\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/i.test(p.market.label) ? '' : p.market.label)),
      ),
    ]
      .filter(Boolean)
      .slice(0, MAX_MARKET_SEARCHES);
    const extra = await Promise.allSettled(queries.map(q => newsForQuery(q)));
    const seen = new Set(news.items.map(n => n.url));
    const pool = [...news.items];
    for (const r of extra) {
      if (r.status !== 'fulfilled') continue;
      for (const n of r.value.items) {
        if (seen.has(n.url)) continue;
        seen.add(n.url);
        pool.push(n);
      }
    }
    const input = await submitVia(
      client,
      {
        system: ANALYST_SYSTEM,
        prompt: analystPrompt(wl, picks, pool, now, data) + (searchAvailable() ? '' : NO_SEARCH_NOTE),
        toolName: 'submit_estimates',
        toolDescription: 'Submit one probability estimate per market, plus the watchlist summary and (best model only) the next-month forecast.',
        schema: SUBMIT_SCHEMA,
        webSearch: searchAvailable() ? config.searches() : 0,
      },
      usage,
    );
    const r = readSubmission(input, picks, pool);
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
  if (config.provider() === 'ollama') {
    if (err instanceof Anthropic.APIConnectionError) return `Ollama not reachable at ${config.ollamaHost()}`;
    if (err instanceof Anthropic.APIError) return `Ollama error ${err.status ?? ''}: ${err.message}`.trim();
  }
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
  const local = config.provider() === 'ollama';
  // Ollama ignores the key but the SDK wants one; local models can be slow, so allow longer calls.
  const client = local ? new Anthropic({ baseURL: config.ollamaHost(), apiKey: 'ollama', timeout: 30 * 60_000, maxRetries: 0 }) : new Anthropic();

  const { events: raw, failedTags } = await fetchEvents(allTagIds());
  if (failedTags.length) problems.push(`Polymarket: ${failedTags.length} section(s) failed to load`);
  const events = buildEvents(raw, started.getTime(), WINDOW_DAYS);
  // Step 4: reads overturned since the last run (price moves, deadlines, news) go first in their analyst's list.
  const flagged = await flaggedSinceLastRun(events, started.getTime()).catch(() => new Set<string>());
  // Step 5: source data (Arena leaderboards, launch schedule) for the prompts; a failed feed is named in the prompt.
  const data = await dataSnapshot();
  if (!data.sourceOk) problems.push(data.error ?? 'data feeds failed');

  const wls = WATCHLISTS.map(w => w.id).filter(id => id !== 'other');
  // A local model serves one request at a time well; Claude takes the six at once.
  const results: Awaited<ReturnType<typeof runAnalyst>>[] = [];
  if (local) for (const wl of wls) results.push(await runAnalyst(client, wl, events, usage, started, flagged, data));
  else results.push(...(await Promise.all(wls.map(wl => runAnalyst(client, wl, events, usage, started, flagged, data)))));
  const analysts = results.map(r => r.report);
  // Step 6: the validator, on prices read now (the run took minutes), before anything is written.
  const live = new Map<string, number>();
  const ids = [...new Set(results.flatMap(r => r.estimates.map(e => e.marketId)))];
  try {
    for (let i = 0; i < ids.length; i += 40) for (const m of await fetchMarketsById(ids.slice(i, i + 40))) live.set(m.id, m.yes);
  } catch (err) {
    problems.push(`validator: live prices failed (${err instanceof Error ? err.message : 'error'}); freshness left unchecked`);
  }
  const estimates = validateRun(
    results.flatMap(r => r.estimates),
    events,
    { live, now: Date.now(), data },
  );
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
      const input = (await submitVia(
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

  const [pin, pout, pcache] = local ? [0, 0, 0] : (PRICES[config.model()] ?? PRICES['claude-opus-5-5']);
  const estCostUsd = local
    ? 0
    : (usage.inputTokens * pin + usage.outputTokens * pout + usage.cacheReadTokens * pcache) / 1_000_000 + usage.webSearches * 0.01;
  const run: InsightsRun = {
    id: started.toISOString().replace(/[:.]/g, '-'),
    startedAt: started.toISOString(),
    finishedAt: new Date().toISOString(),
    trigger,
    model: local ? `ollama/${config.model()}` : config.model(),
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

/** The latest run's estimates blended with the runs before it (see blendEstimates). */
export async function blendedEstimates(run: InsightsRun | null): Promise<Estimate[]> {
  if (!run) return [];
  const recent = await allRuns(BLEND_RUNS + 1);
  // latest.json can be newer than the runs/ folder for a moment; make sure it is included.
  if (!recent.some(r => r.id === run.id)) recent.push(run);
  return blendEstimates(recent, Date.parse(run.finishedAt));
}

/** How long a page waits for news triggers before saying they are unchecked. */
const TRIGGER_WAIT_MS = 8_000;

/**
 * Blended estimates with their news triggers (Step 4, triggers.ts), against
 * the markets (fetched unless given) and the cached news. If either can't be
 * read in time the estimates come back untouched and `triggers.checked` is
 * false with the reason: unchecked never reads as "nothing new".
 */
export async function triggeredBlend(run: InsightsRun | null, events?: PwEvent[]): Promise<{ blended: Estimate[]; triggers: NonNullable<InsightsResponse['triggers']> }> {
  const blended = await blendedEstimates(run);
  if (!blended.length) return { blended, triggers: { checked: true, count: 0 } };
  const now = Date.now();
  const work = (async () => {
    const evs = events ?? buildEvents((await fetchEvents(allTagIds())).events, now, WINDOW_DAYS);
    const news = await newsFor(null);
    const out = withTriggers(blended, evs, news.items, now);
    const count = out.filter(e => e.trigger).length;
    return { blended: out, triggers: { checked: true, count, ...(news.sourceOk ? {} : { error: `checked with partial news: ${news.error}` }) } };
  })();
  const timeout = new Promise<never>((_, reject) => setTimeout(() => reject(new Error('news triggers timed out')), TRIGGER_WAIT_MS));
  try {
    return await Promise.race([work, timeout]);
  } catch (err) {
    return { blended, triggers: { checked: false, count: 0, error: err instanceof Error ? err.message : 'news triggers unavailable' } };
  }
}

/** Markets whose last read is invalidated or pending review now: read them first this run. */
async function flaggedSinceLastRun(events: PwEvent[], now: number): Promise<Set<string>> {
  const { blended } = await triggeredBlend(await latestRun(), events);
  return flaggedMarkets(blended, events, now);
}

export async function insightsStatus(): Promise<InsightsResponse> {
  const times = config.times();
  const timeZone = config.timeZone();
  if (hosted()) {
    const run = await latestRun();
    const t = await triggeredBlend(run);
    return {
      run,
      blended: t.blended,
      triggers: t.triggers,
      running: false,
      hosted: HOSTED_NOTE,
      ...(run
        ? { engine: { provider: run.model.startsWith('claude') ? 'anthropic' : 'ollama', model: run.model, webSearch: run.usage.webSearches > 0 } }
        : {}),
      schedule: { times, timeZone, enabled: true, next: nextSlot(Date.now(), times, timeZone) },
    };
  }
  const disabled = await credentialsProblem();
  const run = await latestRun();
  const t = await triggeredBlend(run);
  return {
    run,
    blended: t.blended,
    triggers: t.triggers,
    running: isRunning(),
    ...(disabled ? { disabled } : {}),
    engine: { provider: config.provider(), model: config.model(), webSearch: searchAvailable() },
    schedule: { times, timeZone, enabled: config.scheduleOn() && !disabled, next: nextSlot(Date.now(), times, timeZone) },
  };
}

/** Called every minute by the scheduler: runs once per slot, at most two hours late. */
export async function tickSchedule(now = Date.now()) {
  if (hosted() || !config.scheduleOn() || isRunning() || (await credentialsProblem())) return;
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
