import assert from 'node:assert/strict';
import test from 'node:test';

import { analystPrompt, derive, marketsFor, nextSlot, readSubmission, slotKey, SUBMIT_SCHEMA } from '../src/lib/insights.ts';
import { hasModel, hasServerFallback, runLocalUntilSubmit, runUntilSubmit } from '../src/lib/insightsRun.ts';

const NOW = Date.parse('2026-12-19T12:00:00Z');
const mkt = (id, yes, over = {}) => ({
  id, question: `Q${id}?`, slug: `q${id}`, label: `M${id}`,
  outcomes: [{ label: 'Yes', price: yes }, { label: 'No', price: 1 - yes }],
  yes, endDate: '2026-12-31T00:00:00Z', volume: 0, volume24hr: 1000, liquidity: 10000,
  change24h: 0.02, change7d: null, bestBid: null, bestAsk: null, closed: false, ...over,
});
const ev = (id, watchlist, markets) => ({ id, slug: `ev-${id}`, title: `Event ${id}`, description: 'Resolves YES if X.', resolutionSource: '', watchlist, markets });

test('derive: edge, side, EV and the lean threshold', () => {
  const a = derive(0.7, 0.6, 'medium');
  assert.ok(Math.abs(a.edge - 0.1) < 1e-9);
  assert.equal(a.signal, 'LEAN YES');
  assert.equal(a.side, 'Yes');
  assert.ok(Math.abs(a.ev - (0.7 / 0.6 - 1)) < 1e-9);

  const b = derive(0.2, 0.3, 'high');
  assert.equal(b.signal, 'LEAN NO');
  assert.equal(b.side, 'No');
  assert.ok(Math.abs(b.sidePrice - 0.7) < 1e-9);
  assert.ok(Math.abs(b.ev - (0.8 / 0.7 - 1)) < 1e-9);

  assert.equal(derive(0.63, 0.6, 'high').signal, 'PASS'); // 3 points is noise
  assert.equal(derive(0.9, 0.6, 'low').signal, 'PASS'); // low confidence never leans
  assert.equal(derive(0.85, 0.99, 'high').signal, 'PASS'); // No at 1¢ is a long shot, not a lean
  assert.ok(derive(0.8, 0.6, 'high').score > derive(0.8, 0.6, 'medium').score);
});

test('readSubmission keeps only known markets, clamps and cleans', () => {
  const picks = [{ event: ev('a', 'releases', [mkt('1', 0.4)]), market: mkt('1', 0.4) }, { event: ev('b', 'releases', [mkt('2', 0.5)]), market: mkt('2', 0.5) }];
  const r = readSubmission(
    {
      estimates: [
        { market_id: '1', probability: 0.995, confidence: 'high', rationale: ' r ', key_risk: 'k', evidence: [{ title: 't', url: 'https://x.com/a' }, { title: 'bad', url: 'javascript:1' }] },
        { market_id: '1', probability: 0.1, confidence: 'high', rationale: 'dup', key_risk: '', evidence: [] },
        { market_id: '999', probability: 0.5, confidence: 'high', rationale: '', key_risk: '', evidence: [] },
      ],
      watchlist_summary: 'sum',
      next_month_forecast: null,
    },
    picks,
  );
  assert.equal(r.estimates.length, 1);
  assert.equal(r.estimates[0].probability, 0.99);
  assert.equal(r.estimates[0].rationale, 'r');
  assert.equal(r.estimates[0].priceAtRun, 0.4);
  assert.deepEqual(r.estimates[0].evidence.map(e => e.url), ['https://x.com/a']);
  assert.deepEqual(r.missing, ['2']);
  assert.equal(r.forecast, undefined);
  assert.equal(readSubmission({ estimates: [{ market_id: '2', probability: 55, confidence: '??' }] }, picks).estimates[0].probability, 0.55);
});

test('marketsFor picks the watchlist by priority and caps it; the prompt names every market', () => {
  const events = [ev('a', 'releases', [mkt('1', 0.5, { liquidity: 100 }), mkt('2', 0.5, { liquidity: 900000 })]), ev('b', 'openai', [mkt('3', 0.5)])];
  const picks = marketsFor(events, 'releases', NOW, 30, 1);
  assert.deepEqual(picks.map(p => p.market.id), ['2']);
  const prompt = analystPrompt('best-model', marketsFor(events, 'releases', NOW, 30), [], new Date(NOW));
  assert.match(prompt, /market_id: 1/);
  assert.match(prompt, /market_id: 2/);
  assert.match(prompt, /January 2027/);
});

test('schedule slots in Nairobi time', () => {
  const tz = 'Africa/Nairobi';
  // 12:00 UTC = 15:00 Nairobi: the slot is 08:00 today, the next is 20:00 (17:00 UTC).
  assert.equal(slotKey(NOW, ['08:00', '20:00'], tz), '2026-12-19 08:00');
  assert.equal(nextSlot(NOW, ['08:00', '20:00'], tz), '2026-12-19T17:00:00.000Z');
  // 03:00 UTC = 06:00 Nairobi: no slot yet today.
  assert.equal(slotKey(Date.parse('2026-12-19T03:00:00Z'), ['08:00', '20:00'], tz), null);
  assert.equal(nextSlot(NOW, ['bad'], tz), null);
});

test('the submit schema is strict-ready: every object closed and fully required', () => {
  const walk = s => {
    if (s.type === 'object') {
      assert.equal(s.additionalProperties, false);
      assert.deepEqual([...s.required].sort(), Object.keys(s.properties).sort());
      Object.values(s.properties).forEach(walk);
    }
    if (s.items) walk(s.items);
    if (s.anyOf) s.anyOf.forEach(walk);
  };
  walk(SUBMIT_SCHEMA);
});

function fakeClient(replies) {
  const sent = [];
  return {
    sent,
    beta: { messages: { stream: params => { sent.push(structuredClone(params)); const r = replies.shift(); return { finalMessage: async () => r }; } } },
  };
}
const usage0 = () => ({ inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, webSearches: 0 });
const msg = (stop_reason, content, searches = 0) => ({
  stop_reason, content, stop_details: null,
  usage: { input_tokens: 10, output_tokens: 5, cache_creation_input_tokens: 0, cache_read_input_tokens: 2, server_tool_use: { web_search_requests: searches } },
});
const opts = { system: 's', prompt: 'p', toolName: 'submit_estimates', toolDescription: 'd', schema: SUBMIT_SCHEMA, webSearch: 3 };

test('runUntilSubmit resumes pause_turn, nudges once, and returns the tool input', async () => {
  const c = fakeClient([
    msg('pause_turn', [{ type: 'server_tool_use', id: 's1', name: 'web_search', input: {} }], 1),
    msg('end_turn', [{ type: 'text', text: 'thinking out loud' }], 1),
    msg('tool_use', [{ type: 'tool_use', id: 't1', name: 'submit_estimates', input: { ok: 1 } }]),
  ]);
  const u = usage0();
  assert.deepEqual(await runUntilSubmit(c, opts, u), { ok: 1 });
  assert.equal(c.sent.length, 3);
  assert.equal(c.sent[1].messages.at(-1).role, 'assistant'); // resumed with the paused turn, no extra user message
  assert.equal(c.sent[2].messages.at(-1).role, 'user'); // one nudge
  assert.equal(c.sent[0].tools[0].type, 'web_search_20260318');
  assert.equal(c.sent[0].tools[1].strict, true);
  assert.equal(c.sent[0].fallbacks, 'default');
  assert.deepEqual(u, { inputTokens: 30, outputTokens: 15, cacheReadTokens: 6, webSearches: 2 });
});

test('runUntilSubmit fails on a refusal and after an ignored nudge', async () => {
  await assert.rejects(runUntilSubmit(fakeClient([{ ...msg('refusal', []), stop_details: { category: 'cyber' } }]), opts, usage0()), /declined \(cyber\)/);
  await assert.rejects(
    runUntilSubmit(fakeClient([msg('end_turn', [{ type: 'text', text: 'a' }]), msg('end_turn', [{ type: 'text', text: 'b' }])]), { ...opts, webSearch: 0 }, usage0()),
    /without calling submit_estimates/,
  );
});

function fakeLocalClient(replies) {
  const sent = [];
  return {
    sent,
    messages: { stream: params => { sent.push(structuredClone(params)); const r = replies.shift(); return { finalMessage: async () => r }; } },
  };
}
const lmsg = (stop_reason, content) => ({ stop_reason, content, usage: { input_tokens: 10, output_tokens: 5 } });

test('runLocalUntilSubmit runs our own web_search tool within budget, without Claude-only params', async () => {
  const queries = [];
  const search = async q => { queries.push(q); return `- result for ${q}`; };
  const c = fakeLocalClient([
    lmsg('tool_use', [{ type: 'tool_use', id: 'a', name: 'web_search', input: { query: 'gpt-6 release' } }]),
    lmsg('tool_use', [{ type: 'tool_use', id: 'b', name: 'web_search', input: { query: 'x' } }, { type: 'tool_use', id: 'c', name: 'web_search', input: { query: 'y' } }]),
    lmsg('tool_use', [{ type: 'tool_use', id: 'd', name: 'submit_estimates', input: { ok: 2 } }]),
  ]);
  const u = usage0();
  assert.deepEqual(await runLocalUntilSubmit(c, { ...opts, webSearch: 2 }, u, search), { ok: 2 });
  assert.deepEqual(queries, ['gpt-6 release', 'x']); // third search is over budget
  const p = c.sent[0];
  assert.equal(p.tools[0].name, 'web_search');
  assert.equal(p.tools[1].strict, undefined);
  for (const k of ['betas', 'fallbacks', 'tool_choice', 'output_config']) assert.equal(p[k], undefined, k);
  assert.equal(typeof p.system, 'string'); // no cache_control blocks
  const last = c.sent[2].messages.at(-1).content;
  assert.equal(last.length, 2);
  assert.equal(last[1].is_error, true);
  assert.deepEqual(u, { inputTokens: 30, outputTokens: 15, cacheReadTokens: 0, webSearches: 2 });
});

test('runLocalUntilSubmit without search offers only the submit tool and nudges once', async () => {
  const c = fakeLocalClient([lmsg('end_turn', [{ type: 'text', text: 'hmm' }]), lmsg('end_turn', [{ type: 'text', text: 'still no' }])]);
  await assert.rejects(runLocalUntilSubmit(c, opts, usage0()), /without calling submit_estimates/);
  assert.deepEqual(c.sent[0].tools.map(t => t.name), ['submit_estimates']);
});

test('hasModel matches Ollama names, bare names mean :latest', () => {
  assert.equal(hasModel(['qwen3.5:9b', 'llama3.2:latest'], 'qwen3.5:9b'), true);
  assert.equal(hasModel(['qwen3.5:9b'], 'qwen3.5'), false);
  assert.equal(hasModel(['llama3.2:latest'], 'llama3.2'), true);
});

test('server-side fallback only for models that support it', () => {
  assert.equal(hasServerFallback('claude-opus-5-5'), true);
  assert.equal(hasServerFallback('claude-sonnet-5-5'), true);
  assert.equal(hasServerFallback('claude-haiku-5-5'), false);
  assert.equal(hasServerFallback('claude-sonnet-5'), false);
});

test('evidence keeps which way it points and why; the prompt puts matched news under its market', () => {
  const m = mkt('1', 0.4);
  const e = { ...ev('a', 'releases', [m]), title: 'Next Claude Opus released by...?' };
  const picks = [{ event: e, market: m }];
  const r = readSubmission(
    { estimates: [{ market_id: '1', probability: 0.6, confidence: 'medium', rationale: '', key_risk: '', evidence: [
      { title: 'a', url: 'https://a.com', points_to: 'YES', why: 'launched' },
      { title: 'b', url: 'https://b.com', points_to: 'maybe', why: '' },
    ] }] },
    picks,
  );
  assert.deepEqual(r.estimates[0].evidence.map(x => [x.pointsTo, x.why]), [['yes', 'launched'], ['context', '']]);
  const news = [
    { id: 'n1', title: 'Claude Opus 5.6 delayed to January', url: 'https://n1', source: 's', sourceId: 's', publishedAt: new Date(NOW - 3600e3).toISOString(), watchlists: [], flags: [] },
    { id: 'n2', title: 'Unrelated chip story', url: 'https://n2', source: 's', sourceId: 's', publishedAt: new Date(NOW).toISOString(), watchlists: [], flags: [] },
  ];
  const prompt = analystPrompt('releases', picks, news, new Date(NOW));
  const block = prompt.slice(prompt.indexOf('market_id: 1'), prompt.indexOf('Other recent headlines'));
  assert.match(block, /Claude Opus 5\.6 delayed.*keyword hint: no/);
  assert.doesNotMatch(block, /Unrelated chip story/);
  assert.match(prompt.slice(prompt.indexOf('Other recent headlines')), /Unrelated chip story/);
});

test('hosted mode reads published runs and has no scheduler', async () => {
  const { config, hosted, tickSchedule } = await import('../src/lib/insightsRun.ts');
  const saved = { V: process.env.VERCEL, H: process.env.INSIGHTS_HOSTED, D: process.env.INSIGHTS_DIR };
  try {
    delete process.env.INSIGHTS_DIR;
    delete process.env.VERCEL;
    delete process.env.INSIGHTS_HOSTED;
    assert.equal(hosted(), false);
    assert.match(config.dir(), /data[\\/]insights$/);
    process.env.VERCEL = '1';
    assert.equal(hosted(), true);
    assert.match(config.dir(), /published[\\/]insights$/);
    process.env.INSIGHTS_DIR = 'published/insights';
    assert.ok(config.dir().endsWith('published/insights') && config.dir().startsWith('/'));
    assert.equal(await tickSchedule(), undefined); // returns before any credential or file check
  } finally {
    for (const [k, v] of [['VERCEL', saved.V], ['INSIGHTS_HOSTED', saved.H], ['INSIGHTS_DIR', saved.D]]) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});

test('blendEstimates averages the last 3 runs (newest weighted most) and flags disagreement', async () => {
  const { blendEstimates, UNSTABLE_SPREAD } = await import('../src/lib/insights.ts');
  const e = (id, p, confidence = 'medium') => ({ marketId: id, eventSlug: '', eventTitle: '', label: '', watchlist: 'releases', probability: p, confidence, rationale: `r${p}`, keyRisk: '', evidence: [], priceAtRun: 0.5, endDate: null });
  const T = Date.parse('2026-12-20T17:00:00Z');
  const run = (hAgo, ests) => ({ finishedAt: new Date(T - hAgo * 3_600_000).toISOString(), estimates: ests });
  const out = blendEstimates(
    [
      run(24, [e('a', 0.5), e('b', 0.2)]),
      run(0, [e('a', 0.8)]), // newest
      run(12, [e('a', 0.7), e('b', 0.6)]),
      run(48, [e('a', 0.0)]), // too old: ignored
    ],
    T,
  );
  const a = out.find(x => x.marketId === 'a');
  assert.ok(Math.abs(a.probability - (0.8 * 3 + 0.7 * 2 + 0.5) / 6) < 1e-9);
  assert.equal(a.runs, 3);
  assert.equal(a.previous, 0.7);
  assert.equal(a.rationale, 'r0.8'); // text from the newest run
  assert.ok(a.spread > UNSTABLE_SPREAD - 1e-9 && a.spread < 0.31);
  assert.equal(a.unstable, true);
  assert.equal(a.confidence, 'low');
  // A market missing from the newest run is still carried from the earlier ones.
  const b = out.find(x => x.marketId === 'b');
  assert.ok(Math.abs(b.probability - (0.6 * 2 + 0.2 * 1) / 3) < 1e-9);
  assert.equal(b.unstable, true);
  // Agreeing runs keep their confidence.
  const calm = blendEstimates([run(0, [e('c', 0.7, 'high')]), run(12, [e('c', 0.66, 'high')])], T)[0];
  assert.equal(calm.unstable, false);
  assert.equal(calm.confidence, 'high');
});
