import test from 'node:test';
import assert from 'node:assert/strict';
import { leakGrade, leakerHandles } from '../src/lib/leaks.ts';
import { flagsFor } from '../src/lib/news.ts';

test('leakGrade: artefacts and known leakers are strong, rumours weak, launches none', () => {
  const strong = [
    'Claude Opus 5.6 and Sonnet 5.6 model IDs spotted in Claude Code build, TestingCatalog reports', // led the real launch by ~1h
    'Grok 5 references found in xAI web app strings',
    'GPT-6.4 shows up on Azure model catalog',
    'Gemini 4 benchmarks leak ahead of launch',
  ];
  for (const t of strong) assert.equal(leakGrade(t), 'strong', t);
  assert.equal(leakGrade('New: Gemini 4 Flash is coming to AI Studio', '@testingcatalog'), 'strong');
  assert.equal(leakGrade('Insiders say GPT-6 could arrive soon'), 'weak');
  assert.equal(leakGrade('Rumour: DeepSeek V5 next month'), 'weak');
  assert.equal(leakGrade('Anthropic launches Claude Opus 5.6'), null);
  assert.equal(leakGrade('OpenAI announcement reveals new pricing'), null);
  assert.equal(leakGrade('Researchers found a bug in Claude Code'), null); // the product, not source code
  assert.equal(leakGrade('ChatGPT gets a new memory feature', '@testingcatalog'), null);
});

test('leakerHandles adds X_LEAKERS-style extras, cleaned', () => {
  assert.deepEqual(leakerHandles(' @Some_Leaker, bad handle!, '), ['testingcatalog', 'btibor91', 'some_leaker']);
});

test('flagsFor marks hard leaks, and never grades an official post as a leak tracker would', () => {
  assert.deepEqual(flagsFor('GPT-6.4 shows up on Azure model catalog', 'data'), ['leak', 'leak-strong']);
  assert.deepEqual(flagsFor('Insiders say GPT-6 could arrive soon', 'general'), ['leak']);
  assert.deepEqual(flagsFor('Gemini 4 is coming to AI Studio', 'official'), ['official']);
});

test('leakGrade beyond model releases: filings, stealth models, top-outlet scoops; code sources need a model name', () => {
  assert.equal(leakGrade('OpenAI files trademark for "GPT-7"'), 'strong');
  assert.equal(leakGrade('SpaceX NOTAM points to Starship flight next week'), 'strong');
  assert.equal(leakGrade('Mystery model on LMArena beats every Gemini'), 'strong');
  assert.equal(leakGrade('Exclusive: Nvidia to delay Rubin shipments, sources say', 'Reuters'), 'strong');
  assert.equal(leakGrade('Exclusive: Nvidia to delay Rubin shipments, sources say', 'randomblog.io'), 'weak');
  assert.equal(leakGrade('feat(api): add claude-opus-5-7 to model list', undefined, 'code'), 'strong');
  assert.equal(leakGrade('chore(internal): codegen update', undefined, 'code'), null);
  assert.equal(leakGrade('What we know about the next Gemini', undefined, 'tracker'), null); // no leak wording, even from a tracker
  assert.equal(leakGrade('Gemini 4 Pro is coming to AI Studio soon', undefined, 'tracker'), 'strong');
});
