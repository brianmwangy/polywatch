// Leak detection, pure and client-safe (news.ts flags items with it; signals.ts
// and the browser read the flags). Tested in tests/leaks.test.mjs.
//
// Leaks come from many channels, not only X: leak trackers' sites and Telegram
// channels, code (SDK commits, model catalogues such as OpenRouter), filings
// (trademarks, FAA / FCC / SEC, NOTAMs) and press scoops. Every market can have
// one, not only model releases.
//
// A STRONG leak is concrete: a model ID or name found in code, a build, an API,
// a console or a catalogue; a leaked document (benchmarks, date, system card,
// memo); an official filing or notice that only appears when something is
// about to happen; an exclusive from a top outlet; or a leak-style post from a
// known leak tracker. Those have preceded events by hours to days (Claude
// Opus 5.6: model IDs spotted in a Claude Code build an hour before launch).
// Anything that only SOUNDS like a leak (rumour, insider, teaser, "sources
// say" from anyone) is WEAK: many such tips never land.

/** Sounds like a leak, rumour, scoop or teaser (weak on its own). */
export const LEAK =
  /\bleak|\bspotted\b|\brumou?r|\binsider|\breportedly\b|\bimminent\b|\bhidden\b|\bstrings?\b.*\b(code|app)\b|\bcode (reveals|suggests|shows)\b|\bteas(e|es|ed|er)\b|\bcoming soon\b|\bsources say\b|\bexclusive\b|\bscoop\b|\bpeople familiar\b|\baccording to (people|sources|a person|documents)\b|\bmystery model\b|\bstealth model\b/i;

export const LEAKER_NAMES = /\b(testingcatalog|testing catalog|tibor blaho|btibor91)\b/i;
// Where an unreleased model's name turns up: found there = strong.
const PLACE =
  /\b(model (ids?|names?|strings?|identifiers?|slugs?)|codenames?|code ?base|source code|code|builds?|strings?|changelogs?|config|console|endpoints?|sdk|playground|ai studio|bedrock|vertex( ai)?|azure|openrouter|app (update|teardown)|teardown|apk)\b/i;
const FOUND = /\b(spotted|found|appears?|appeared|shows? up|showed up|surfac(e|es|ed|ing)|listed|lists|referenc(e|es|ed)|datamin\w*|discover\w*|uncover\w*)\b/i;
// What can leak whole: leaked = strong ("leaked benchmarks", "release date leaks", "leaked memo").
const DOCUMENT =
  /\b(benchmarks?|evals?|system cards?|model cards?|release date|launch date|announcement|blog post|pricing|docs|documentation|api|screenshots?|memo|email|deck|slides|recording|roadmap|internal (memo|docs?|email|slack))\b/i;
const LEAKED = /\bleak(s|ed|ing)?\b/i;
// Anonymous models on leaderboards and catalogues are usually unreleased ones.
const STEALTH = /\b(mystery|anonymous|stealth|cloaked|secret|unnamed) (model|llm|chatbot)s?\b/i;
// Paperwork that only appears shortly before something happens: strong on its own.
const FILING =
  /\b(trademark (filing|application)s?|files? (a )?trademark|filed (a )?trademark|notams?|marine (hazard|notice)s?|airspace (closure|warning)s?|faa (license|licence|approval|mishap|filing)s?|fcc (filing|application)s?|sec filing|8-k|s-1|court (filing|documents?)|job (listing|posting)s?|documents? (show|reveal|seen|reviewed)|filing (shows|reveals))\b/i;
// A scoop counts as strong only from an outlet with a record of breaking real ones.
const SCOOP = /\b(exclusive|scoop|people familiar|according to (people|sources|a person|documents)|sources (say|said|tell|told)|seen by|told (staff|employees))\b/i;
/** Outlets with a record of breaking real stories: their items are tier `reporting` (sources.ts tierOf). */
export const CREDIBLE_OUTLETS = /\b(reuters|bloomberg|the information|financial times|ft\.com|wall street journal|wsj|the verge|axios|semafor|cnbc|business insider|techcrunch|nytimes|new york times)\b/i;
// A model-ish name: what a commit or a catalogue entry must mention to count.
const MODEL_NAME = /\b(gpt[- ]?\d|o\d\b|claude|opus|sonnet|haiku|gemini|grok|llama|deepseek|qwen|mistral|kimi|glm|sora|veo|imagen)\b/i;
// Hedging: a post that only hopes or hears is not a hard leak, whoever posts it.
// HARD hedges ("hearing", "rumour", "unconfirmed", "allegedly") downgrade every
// rule. SOFT ones (a question mark, "could", "might", "possibly") downgrade the
// tracker and scoop rules, where the post itself is the only evidence; a model
// ID found in a build stays concrete even if the post asks "launch soon?".
// "may" is left out: it is also a month.
export const HEDGE_HARD = /\b(hearing|heard|rumou?r\w*|allegedly|unconfirmed|speculat\w*|not confirmed)\b/i;
export const HEDGE_SOFT = /\?|\b(could|might|possibly|maybe|perhaps|likely|reportedly|expected to|would|wonder\w*|guess\w*)\b/i;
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

/**
 * How a source relates to leaks: `tracker` = a leak tracker's own channel
 * (site, Telegram); `code` = commits or a model catalogue, where a model name
 * turning up is itself the leak.
 */
export type LeakSource = 'tracker' | 'code';

export function leakGrade(title: string, publisher?: string, source?: LeakSource): LeakGrade {
  const pub = (publisher ?? '').replace(/^@/, '').replace(/\s+/g, '').toLowerCase();
  const fromLeaker = source === 'tracker' || LEAKER_NAMES.test(title) || (pub !== '' && leakerHandles().includes(pub));
  const leakWords = LEAK.test(title);
  if (source === 'code') return MODEL_NAME.test(title) || STEALTH.test(title) ? 'strong' : null;
  const hard = HEDGE_HARD.test(title);
  const soft = HEDGE_SOFT.test(title);
  // A concrete rule matched: strong unless the wording hedges (then a weak leak).
  const concrete = (hedgedBy: boolean): LeakGrade => (hedgedBy ? 'weak' : 'strong');
  // "Claude Code" is a product, not source code.
  const bare = title.replace(/\bclaude code\b/gi, 'claude-cli');
  if (PLACE.test(bare) && FOUND.test(bare)) return concrete(hard);
  if (DOCUMENT.test(title) && LEAKED.test(title)) return concrete(hard);
  if (STEALTH.test(title)) return concrete(hard);
  if (FILING.test(title)) return concrete(hard);
  if (SCOOP.test(title) && (CREDIBLE_OUTLETS.test(title) || CREDIBLE_OUTLETS.test(publisher ?? ''))) return concrete(hard || soft);
  if (fromLeaker && (leakWords || FOUND.test(title) || SOON.test(title))) return concrete(hard || soft);
  return leakWords || ((hard || soft) && fromLeaker) ? 'weak' : null;
}
