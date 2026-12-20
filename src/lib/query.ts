// Search words for one market, shared by the browser (drawer) and tests.

const STOP = new Set(
  (
    'as will which who what when how many much next new the a an by on in of at to for be is are was end before after ' +
    'released release launch launched announced announce company companies model models ai have has get any another ' +
    'out again reported more than above below between or and vs higher lower top best first # than its their there ' +
    'january february march april may june july august september october november december week month year'
  ).split(' '),
);

/**
 * A short search query for one market's event: its distinctive words.
 * "Next Claude Opus (5.6+) released by...?" -> "Claude Opus".
 */
export function eventQuery(title: string, extra?: string): string {
  const words = `${title} ${extra ?? ''}`
    .replace(/\(.*?\)/g, ' ')
    .replace(/[^\p{L}\p{N}.\-'’ ]+/gu, ' ')
    .split(/\s+/)
    .map(w => w.replace(/['’]s$/i, '').replace(/^[.\-'’]+|[.\-'’]+$/g, ''))
    .filter(w => w && !STOP.has(w.toLowerCase()) && !/^\d{4}$/.test(w) && !/^\d+(\.\d+)?$/.test(w));
  return [...new Set(words)].slice(0, 4).join(' ');
}
