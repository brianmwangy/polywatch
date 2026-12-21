// Leak detection, pure and client-safe (news.ts flags items with it; signals.ts
// and the browser read the flags). Tested in tests/leaks.test.mjs.
//
// A STRONG leak is a concrete artefact (a model ID or name found
// in an app build, API, console, docs or a cloud catalogue; a leaked benchmark,
// system card or launch date) or a leak-wording post from a known leaker. Those
// have preceded launches by hours to days (Claude Opus 5.6: model IDs spotted in
// a Claude Code build an hour before launch). Anything else that only sounds
// like a leak (rumour, insider, teaser) is WEAK: many such tips never land.
/** Sounds like a leak, rumour or teaser (weak on its own). */
export const LEAK = /\bleak|\bspotted\b|\brumou?r|\binsider|\breportedly\b|\bimminent\b|\bhidden\b|\bstrings?\b.*\b(code|app)\b|\bcode (reveals|suggests|shows)\b|\bteas(e|es|ed|er)\b|\bcoming soon\b|\bsources say\b/i;

const LEAKER_NAMES = /\b(testingcatalog|testing catalog|tibor blaho|btibor91)\b/i;
// Where an unreleased model's name turns up: found there = strong.
const PLACE =
  /\b(model (ids?|names?|strings?|identifiers?|slugs?)|codenames?|code ?base|source code|code|builds?|strings?|changelogs?|config|console|endpoints?|sdk|playground|ai studio|bedrock|vertex( ai)?|azure|app (update|teardown)|teardown|apk)\b/i;
const FOUND = /\b(spotted|found|appears?|appeared|shows? up|showed up|surfac(e|es|ed|ing)|listed|referenc(e|es|ed)|datamin\w*|discover\w*|uncover\w*)\b/i;
// What can leak whole: leaked = strong ("leaked benchmarks", "release date leaks").
const DOCUMENT = /\b(benchmarks?|evals?|system cards?|model cards?|release date|launch date|announcement|blog post|pricing|docs|documentation|api|screenshots?|internal (memo|docs?))\b/i;
const LEAKED = /\bleak(s|ed|ing)?\b/i;
const SOON = /\b(soon|imminent|coming|incoming|this week|tomorrow|today|tonight|hours?|any (day|moment)|preparing|prepar\w+ to)\b/i;

/** Known leak trackers on X, lower case, without "@". Add more with X_LEAKERS (comma list) in the environment. */
export function leakerHandles(extra = typeof process === 'undefined' ? '' : (process.env?.X_LEAKERS ?? '')): string[] {
  const base = ['testingcatalog', 'btibor91'];
  const more = extra
    .split(',')
    .map(s => s.trim().replace(/^@/, '').toLowerCase())
    .filter(s => /^\w{1,15}$/.test(s));
  return [...new Set([...base, ...more])];
}

export type LeakGrade = 'strong' | 'weak' | null;

export function leakGrade(title: string, publisher?: string): LeakGrade {
  const pub = (publisher ?? '').replace(/^@/, '').replace(/\s+/g, '').toLowerCase();
  const fromLeaker = LEAKER_NAMES.test(title) || (pub !== '' && leakerHandles().includes(pub));
  const leakWords = LEAK.test(title);
  // "Claude Code" is a product, not source code.
  const bare = title.replace(/\bclaude code\b/gi, 'claude-cli');
  if (PLACE.test(bare) && FOUND.test(bare)) return 'strong';
  if (DOCUMENT.test(title) && LEAKED.test(title)) return 'strong';
  if (fromLeaker && (leakWords || FOUND.test(title) || SOON.test(title))) return 'strong';
  return leakWords ? 'weak' : null;
}

