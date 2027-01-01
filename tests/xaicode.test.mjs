import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { couldBeNext, grokVersions, parseXaiCode, releasedGrok, sightingsFrom, stepXaiCode, XAI_CODE_PATH, XAI_REPOS, xaiCodeState } from '../src/lib/xaiCode.ts';
import { marketTerms, matchNews } from '../src/lib/signals.ts';
import { alertsFor } from '../src/lib/alerts.ts';
import { mergeNews } from '../src/lib/news.ts';

const NOW = Date.parse('2026-09-29T12:00:00Z');
const H = 3_600_000;
const BUILD = XAI_REPOS[0];
const LIST = BUILD.listed[0];
const RELEASED = ['3', '4', '4.20', '4.3', '4.5', '4.6', '4.7'];
// Lines as they stood in xai-org/grok-build (git grep -z: path, NUL, line).
const line = (file, text) => `${file}\0${text}`;
const SEP_23 = [
  line(LIST, '      "id": "grok-4.6",'),
  line('effort.rs', 'model("grok-4.7")'),
  line('model.rs', 'model("grok-4.7-build")'),
  line('signals_tests.rs', 'assert_eq!(n, 3); // grok-3 not duplicated, grok-5 added'),
  line('update.rs', '"grok-1.0.40-windows-x86" "grok-9.9.9" "grok-9garbage" "grok-99-unknown"'),
].join('\n');
const SEP_29 = [SEP_23, line('tests/router.rs', '(Some(500_000), "grok-4.8", 500_000, None),'), line('model.rs', '("grok-4.8", "Grok 4.8");')].join('\n');
const read = (grep, sha = 'b', at = NOW - H) => ({ repo: BUILD.repo, sha, committedAt: new Date(at).toISOString(), found: sightingsFrom(grep, BUILD) });
const baseline = () => stepXaiCode(null, [read(SEP_23, 'a', NOW - 6 * 24 * H)], null, NOW - 5 * H).next;

test('grokVersions reads model versions, not CLI builds or joined words', () => {
  assert.deepEqual(grokVersions('grok-4.8 Grok 5 grok-4.7-build grok-4-0709'), ['4.8', '5', '4.7', '4']);
  assert.deepEqual(grokVersions('grok-1.0.40 grok-9.9.9 grok-9garbage grok-build Grok 500'), []);
});

test('the September 2026 case: Grok 4.8 in test files is one hard leak, and the baseline is none', () => {
  const first = baseline();
  assert.deepEqual(first.items, []);
  const { next, fresh } = stepXaiCode(first, [read(SEP_29)], RELEASED, NOW);
  assert.equal(fresh.length, 1);
  assert.match(fresh[0].title, /^Grok 4\.8 spotted in xAI's public code/);
  assert.deepEqual([fresh[0].flags, fresh[0].tier], [['leak', 'leak-strong'], 'data']);
  // The same names in a later commit are not news again.
  assert.equal(stepXaiCode(next, [read(SEP_29, 'c')], RELEASED, NOW + H).fresh.length, 0);
});

test('a name in one file is a weak leak; the same name in the model list later is a hard one', () => {
  const one = stepXaiCode(baseline(), [read(`${SEP_23}\n${line('x.rs', 'grok-4.9')}`)], RELEASED, NOW);
  assert.deepEqual(one.fresh[0].flags, ['leak']);
  // Grok 5 sat in one test comment from the start: a placeholder until xAI lists it.
  const listed = stepXaiCode(one.next, [read(`${SEP_23}\n${line(LIST, '"id": "grok-5",')}`, 'c')], RELEASED, NOW + H);
  assert.deepEqual(listed.fresh.map(n => [n.title.slice(0, 6), n.flags.at(-1)]), [['Grok 5', 'leak-strong']]);
});

test('released, older and placeholder versions never raise a leak', () => {
  const late = `${SEP_23}\n${line(LIST, '"id": "grok-4.7",')}\n${line(LIST, 'grok-4.4')}\n${line('a', 'grok-77')}`;
  assert.deepEqual(stepXaiCode(baseline(), [read(late)], RELEASED, NOW).fresh, []);
  assert.deepEqual(['4.8', '5', '4.7', '4.4', '3.5', '6', '99'].map(v => couldBeNext(v, RELEASED)), [true, true, false, false, false, false, false]);
});

test('no list of released models: nothing is claimed or forgotten, the source fails and the next round reports', () => {
  const first = baseline();
  const blind = stepXaiCode(first, [read(SEP_29)], null, NOW);
  assert.deepEqual([blind.fresh.length, blind.next.repos[BUILD.repo].sha], [0, 'a']);
  assert.match(xaiCodeState(blind.next, NOW).error, /released models could not be read/);
  const retry = stepXaiCode(blind.next, [read(SEP_29)], RELEASED, NOW + H);
  assert.equal(retry.fresh.length, 1);
  assert.equal(xaiCodeState(retry.next, NOW + H).error, undefined);
  assert.throws(() => releasedGrok({ data: [{ id: 'openai/gpt-6' }] }), /no Grok/);
  assert.deepEqual(releasedGrok({ data: [{ id: 'x-ai/grok-4.7' }, { id: 'x-ai/grok-4.7-fast' }] }), ['4.7']);
});

test('quiet hours write nothing, a day writes a heartbeat; stopped, failing and quiet are all said', () => {
  const first = baseline();
  const same = [{ repo: BUILD.repo, unchanged: true }];
  assert.equal(stepXaiCode(first, same, null, NOW).changed, false);
  assert.equal(stepXaiCode(first, same, null, NOW + 20 * H).changed, true);
  assert.match(xaiCodeState(null, NOW).error, /no published file/);
  assert.match(xaiCodeState(first, NOW + 60 * H).error, /not checked for/);
  const broken = stepXaiCode(first, [{ repo: BUILD.repo, error: 'git read failed' }], null, NOW);
  assert.ok(broken.changed);
  assert.match(xaiCodeState(broken.next, NOW).error, /git read failed/);
  const quiet = stepXaiCode(first, same, null, NOW + 30 * 24 * H).next;
  assert.match(xaiCodeState(quiet, NOW + 30 * 24 * H).note, /no code published by xAI for 36 days/);
});

const ev = (title, label) => {
  const market = { id: label, question: title, slug: '', label, outcomes: [], yes: 0.5, closed: false };
  return { event: { id: title, slug: 'e', title, description: '', resolutionSource: '', watchlist: 'releases', markets: [market], closesAt: '' }, market, reasons: ['leak'] };
};

test('each name reaches its own markets: 4.8 the "4.8+" one, 5 both', () => {
  const [item] = stepXaiCode(baseline(), [read(SEP_29)], RELEASED, NOW).fresh;
  const next = ev('Next Grok Model (4.8+) released by...?', 'January 31');
  const five = ev('Grok 5 released by...?', 'January 31');
  const hits = (title) => alertsFor([next], mergeNews([[{ ...item, title }]]), NOW + H).length + 10 * alertsFor([five], mergeNews([[{ ...item, title }]]), NOW + H).length;
  assert.equal(hits(item.title), 1);
  assert.equal(hits(item.title.replace('4.8', '5')), 11);
});

test('Polymarket\'s "SpaceXAI" outcome takes Grok and xAI headlines, not SpaceX ones', () => {
  const { event, market } = ev('Which company has best AI model end of January?', 'SpaceXAI');
  assert.ok(marketTerms(event, market).entity.includes('grok'));
  const item = title => ({ id: title, title, url: '', source: '', sourceId: '', publishedAt: new Date(NOW).toISOString(), watchlists: [], flags: [] });
  assert.equal(matchNews([item('Grok 5 tops LMArena')], event, market, NOW)[0].hint.direction, 'yes');
  assert.equal(matchNews([item('SpaceX launches Starship')], event, market, NOW).length, 0);
});

test('the committed file is valid', () => {
  assert.ok(parseXaiCode(JSON.parse(readFileSync(XAI_CODE_PATH, 'utf8'))));
});
