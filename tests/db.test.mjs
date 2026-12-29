// 0.22.0: the Supabase mirror (dbRows.ts pure rows, db.ts REST client with a fake fetch).
import test from 'node:test';
import assert from 'node:assert/strict';
import { batches, equityRows, estimateRows, forecastRow, runRow } from '../src/lib/dbRows.ts';
import { count, dbConfig, dbHeaders, upsert } from '../src/lib/db.ts';

const est = (id, extra = {}) => ({
  marketId: id, eventSlug: 'e', eventTitle: 'E', label: 'L', watchlist: 'releases', probability: 0.7,
  confidence: 'medium', rationale: '', keyRisk: '', evidence: [], priceAtRun: 0.65, endDate: '2027-01-01T00:00:00Z', ...extra,
});
const RUN = {
  id: 'r1', startedAt: '2026-12-29T13:00:00Z', finishedAt: '2026-12-29T13:01:00Z', trigger: 'schedule', model: 'claude-haiku-5-5',
  estimates: [est('1', { validation: { ok: false, at: 'x', failed: [], unchecked: [] } }), est('1'), est('2', { probability: NaN }), est('3')],
  analysts: [], brief: null, usage: { inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, webSearches: 0, estCostUsd: 0.09 }, complete: true, problems: [],
};

test('run and estimate rows: one row per market, unpriced reads left out (never zero), validator verdict kept', () => {
  const r = runRow(RUN);
  assert.equal(r.estimates, 4);
  assert.equal(r.cost_usd, 0.09);
  assert.equal(r.data, RUN);
  const rows = estimateRows(RUN);
  assert.deepEqual(rows.map(x => x.market_id), ['1', '3']);
  assert.equal(rows[0].valid, false);
  assert.equal(rows[1].valid, null);
  assert.equal(rows[0].finished_at, RUN.finishedAt);
});

test('forecast and equity rows', () => {
  const f = forecastRow({ v: 1, shownAt: 't', runId: 'r', marketId: 'm', eventSlug: 'e', eventTitle: 'E', label: 'L', watchlist: 'w', endDate: null, p: 0.6, price: 0.55, priceAtRun: 0.5, analysedAt: null, confidence: 'low', tier: 'none', status: 'current', valid: null, prev: 'genesis', hash: 'abc' });
  assert.equal(f.hash, 'abc');
  assert.equal(f.prev, 'genesis');
  assert.equal(f.entry.price, 0.55);
  const q = equityRows('trial', [{ at: 'a', cash: 1, value: 2, equity: 3 }, { at: 'b', cash: NaN, value: 2, equity: 3 }]);
  assert.deepEqual(q, [{ book: 'trial', at: 'a', cash: 1, value: 2, equity: 3 }]);
  assert.deepEqual(equityRows('x', undefined), []);
  assert.deepEqual(batches([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
});

test('config: off without both values, rejects a URL that is not a Supabase project', () => {
  assert.equal(dbConfig({}), null);
  assert.equal(dbConfig({ SUPABASE_URL: 'https://abc.supabase.co' }), null);
  assert.deepEqual(dbConfig({ SUPABASE_URL: 'https://abc.supabase.co/', SUPABASE_SECRET_KEY: 'sb_secret_x' }), { url: 'https://abc.supabase.co', key: 'sb_secret_x' });
  assert.throws(() => dbConfig({ SUPABASE_URL: 'https://evil.example.com', SUPABASE_SECRET_KEY: 'k' }));
  assert.equal(dbHeaders({ url: 'u', key: 'sb_secret_x' }).Authorization, undefined);
  assert.equal(dbHeaders({ url: 'u', key: 'eyJabc' }).Authorization, 'Bearer eyJabc');
});

test('upsert batches rows with the right conflict mode; an error status throws', async () => {
  const calls = [];
  const ok = async (url, init) => { calls.push({ url, init }); return new Response(null, { status: 201 }); };
  const cfg = { url: 'https://abc.supabase.co', key: 'sb_secret_x' };
  const rows = Array.from({ length: 450 }, (_, i) => ({ hash: String(i) }));
  assert.equal(await upsert(cfg, 'forecasts', rows, { onConflict: 'hash', mode: 'ignore', fetcher: ok }), 450);
  assert.equal(calls.length, 3);
  assert.equal(calls[0].url, 'https://abc.supabase.co/rest/v1/forecasts?on_conflict=hash');
  assert.match(calls[0].init.headers.Prefer, /resolution=ignore-duplicates/);
  assert.equal(calls[0].init.headers.apikey, 'sb_secret_x');
  await upsert(cfg, 'runs', [{ id: 1 }], { onConflict: 'id', mode: 'merge', fetcher: ok });
  assert.match(calls.at(-1).init.headers.Prefer, /resolution=merge-duplicates/);
  const bad = async () => new Response('permission denied', { status: 401 });
  await assert.rejects(upsert(cfg, 'runs', [{ id: 1 }], { onConflict: 'id', mode: 'merge', fetcher: bad }), /runs: HTTP 401/);
  const counted = async () => new Response('[]', { status: 200, headers: { 'content-range': '*/42' } });
  assert.equal(await count(cfg, 'runs', counted), 42);
  await assert.rejects(count(cfg, 'runs', async () => new Response('[]', { status: 200 })), /no row count/);
});
