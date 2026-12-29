// Refinements Step 5 (0.19.0): data cards from the sources markets settle on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { arenaCard, arenaVariant, cardsFor, cardText, launchCard, parseArenaRows, parseLaunches, releaseCard } from '../src/lib/dataCards.ts';
import { arenaUrl, launchesUrl } from '../src/lib/dataFeeds.ts';
import { analystPrompt } from '../src/lib/insights.ts';

const fx = f => JSON.parse(readFileSync(new URL(`./fixtures/${f}`, import.meta.url), 'utf8'));
const NOW = Date.parse('2026-12-29T12:00:00Z');
const mkt = (id, label, yes = 0.5, endDate = '2026-12-31T17:00:00Z') => ({
  id, question: label, slug: id, label, outcomes: [{ label: 'Yes', price: yes }, { label: 'No', price: 1 - yes }], yes, endDate, volume: 0, volume24hr: 0, liquidity: 20_000,
  change24h: null, change7d: null, bestBid: null, bestAsk: null, closed: false,
});
const ev = (title, description = '', resolutionSource = '', watchlist = 'best-model', markets = []) => ({ id: title, slug: title, title, description, resolutionSource, watchlist, markets, closesAt: '' });

const BEST = ev('Which company has best AI model end of 2026?', 'Results from the "Rank" section on the Leaderboard tab of https://lmarena.ai/leaderboard/text with the style control off will be used to resolve this market.');
const STYLE = ev('Which company has #1 AI model end of December? (Style Control On)', 'arena.ai Text Arena (Overall) (Style Control On) ... with style control on (Adjustments: Style Control)');
const MATH = ev('Which company has the best Text Arena Math AI model end of December?', 'arena.ai Text Arena (Math) with style control off');
const LIVEBENCH = ev('Which company has the best AI model on LiveBench (Coding) end of December?', 'Coding score on LiveBench.ai');

test('parseArenaRows reads the datasets-server answer and refuses an error', () => {
  const rows = parseArenaRows(fx('arena-text-latest.json'));
  assert.equal(rows.length, 7);
  assert.deepEqual([rows[0].model, rows[0].org, rows[0].rank, rows[0].votes], ['GPT-6.3 Astra (Max)', 'openai', 1, 5330]);
  assert.throws(() => parseArenaRows({ error: 'The dataset does not exist.' }), /does not exist/);
});

test('arenaVariant follows the market rules: style control off / on, math, and nothing for LiveBench', () => {
  assert.deepEqual(arenaVariant(BEST), { config: 'text', category: 'overall' });
  assert.deepEqual(arenaVariant(STYLE), { config: 'text_style_control', category: 'overall' });
  assert.deepEqual(arenaVariant(MATH), { config: 'text', category: 'math' });
  assert.equal(arenaVariant(LIVEBENCH), null);
});

test('arenaCard: leader, gap to the next company, the outcome company, recent leaders', () => {
  const rows = parseArenaRows(fx('arena-text-latest.json'));
  const history = [
    { ...rows[0], published: '2026-12-24' },
    { ...rows[1], rank: 1, published: '2026-12-17' },
  ];
  const c = arenaCard(rows, mkt('g', 'Google'), { config: 'text', category: 'overall' }, history);
  assert.equal(c.leader.org, 'openai');
  assert.equal(Math.round(c.gap), 8);
  assert.equal(c.subject.best.model, 'Gemini 4 Carbon (High)');
  assert.equal(Math.round(c.subject.behind), 8);
  assert.deepEqual(c.recentLeaders.map(h => h.org), ['openai', 'google']);
  assert.equal(arenaCard(rows, mkt('x', 'xAI'), { config: 'text', category: 'overall' }).subject.best, null, 'xAI not on this table');
  assert.equal(arenaCard(rows, mkt('d', 'December 31'), { config: 'text', category: 'overall' }).subject, null, 'a date is not a company');
  assert.match(cardText(c), /#1 GPT-6\.3 Astra \(Max\) \(openai, 1548, 5330 votes\), 8 pts ahead/);
});

test('parseLaunches and launchCard: next launch, scheduled before close, flown this month (failures not counted)', () => {
  const up = parseLaunches(fx('ll2-upcoming.json'));
  const prev = parseLaunches(fx('ll2-previous.json'));
  assert.equal(up[0].status, 'Go for Launch');
  assert.equal(up[0].pad, 'Space Launch Complex 4E, Vandenberg SFB, CA, USA');
  const count = launchCard(ev('How many SpaceX launches in December?', '', '', 'spacex'), mkt('c', '170+', 0.5, '2026-12-31T23:59:00Z'), up, prev, NOW);
  assert.equal(count.next.name, 'Falcon 9 Block 5 | USSF-494');
  assert.equal(count.scheduledBeforeClose, 2);
  assert.equal(count.launchedThisMonth, 2);
  const ship = launchCard(ev('Starship Flight 14 launch by...?', '', '', 'spacex'), mkt('s', 'January 15', 0.5, '2027-01-15T23:59:00Z'), up, prev, NOW);
  assert.equal(ship.next.name, 'Starship | Flight 14');
  assert.equal(ship.launchedThisMonth, 0);
  assert.throws(() => parseLaunches({ detail: 'Request was throttled.' }), /throttled/);
});

test('releaseCard: a qualifying model already in a catalogue or code, never another version or a news story', () => {
  const grok = ev('Next Grok Model (4.8+) released by...?', '', '', 'releases');
  const m = mkt('g', 'December 31');
  const items = [
    { id: '1', title: 'New model: xAI Grok 4.8', url: 'https://openrouter.ai/x-ai/grok-4.8', source: 'OpenRouter · new models', sourceId: 'openrouter', publishedAt: '2026-12-29T08:00:00Z', watchlists: [], flags: ['leak', 'leak-strong'], tier: 'data' },
    { id: '2', title: 'New model: xAI Grok 4.5 Fast', url: 'https://openrouter.ai/x', source: 'OpenRouter · new models', sourceId: 'openrouter', publishedAt: '2026-12-29T08:00:00Z', watchlists: [], flags: [], tier: 'data' },
    { id: '3', title: 'Grok 4.8 is coming, says Musk', url: 'https://x.test', source: 'Google News', sourceId: 'gn', publishedAt: '2026-12-29T08:00:00Z', watchlists: [], flags: [], tier: 'general' },
  ];
  assert.deepEqual(releaseCard(grok, m, items).found.map(f => f.id), ['1']);
  assert.equal(releaseCard(ev('Will OpenAI IPO by...?'), m, items), null);
});

test('cardsFor names a feed that failed, and the analyst prompt carries the card or the failure', () => {
  const rows = parseArenaRows(fx('arena-text-latest.json'));
  const ok = { ok: true, data: rows, fetchedAt: 'x' };
  const bad = { ok: false, data: [], error: 'HTTP 503', fetchedAt: null };
  const snap = {
    arena: { 'text:overall': ok, 'text:math': bad, 'text_style_control:overall': ok },
    arenaHistory: { ok: true, data: [], fetchedAt: 'x' },
    launches: { ok: true, data: [], fetchedAt: 'x' },
    launchesPrevious: { ok: true, data: [], fetchedAt: 'x' },
    updated: 'x', sourceOk: false,
  };
  const m = mkt('g', 'Google');
  const best = { ...BEST, markets: [m] };
  assert.equal(cardsFor(best, m, snap, [], NOW).cards[0].kind, 'arena');
  const math = { ...MATH, markets: [m] };
  const r = cardsFor(math, m, snap, [], NOW);
  assert.equal(r.cards.length, 0);
  assert.match(r.failed[0], /Arena leaderboard \(HTTP 503\)/);
  const prompt = analystPrompt('best-model', [{ event: best, market: m }, { event: math, market: m }], [], new Date(NOW), snap);
  assert.match(prompt, /source data: Text Arena, overall, style control off as published 2026-12-24: #1 GPT-6\.3/);
  assert.match(prompt, /source data: Arena leaderboard \(HTTP 503\) could not be read/);
  assert.doesNotMatch(analystPrompt('best-model', [{ event: best, market: m }], [], new Date(NOW)), /source data/, 'no snapshot, no lines');
});

test('feed URLs: Arena filter by category and rank, Launch Library SpaceX search', () => {
  const u = new URL(arenaUrl('text', 'latest', `"category"='overall'`, '"rank" ASC', 30));
  assert.equal(u.host, 'datasets-server.huggingface.co');
  assert.equal(u.searchParams.get('dataset'), 'lmarena-ai/leaderboard-dataset');
  assert.equal(u.searchParams.get('where'), `"category"='overall'`);
  assert.equal(new URL(launchesUrl('upcoming')).pathname, '/2.3.0/launches/upcoming/');
});
