// The site's navigation (0.23.1): one row of tabs, as before 0.23.0 (owner's
// choice), ordered by section with a divider between sections so related pages
// sit together. Pure, so tests/nav.test.mjs can check that every page has
// exactly one tab.

export interface NavPage {
  href: string;
  label: string;
  /** One line shown as the link's title. */
  help: string;
}

export interface NavGroup {
  id: 'markets' | 'research' | 'results' | 'portfolio';
  label: string;
  pages: NavPage[];
}

export const NAV_GROUPS: NavGroup[] = [
  {
    id: 'markets',
    label: 'MARKETS',
    pages: [
      { href: '/', label: 'MARKETS', help: 'What needs attention now, then every market closing within 30 days' },
      { href: '/breaking', label: 'BREAKING', help: 'Biggest 24h movers in tech and culture, with why they moved' },
      { href: '/rankings', label: 'RANKINGS', help: "Markets ranked by Polymarket's own numbers (not a forecast)" },
    ],
  },
  {
    id: 'research',
    label: 'RESEARCH',
    pages: [
      { href: '/insights', label: 'INSIGHTS', help: "PolyWatch's analyst reads: probability, edge, evidence" },
      { href: '/news', label: 'NEWS', help: 'Every news, leak and data source, with their status' },
    ],
  },
  {
    id: 'results',
    label: 'RESULTS',
    pages: [
      { href: '/track', label: 'TRACK', help: 'How the reads scored once markets settled, and the report card' },
      { href: '/paper', label: 'PAPER', help: 'The paper books that follow the reads with pretend money' },
    ],
  },
  {
    id: 'portfolio',
    label: 'PORTFOLIO',
    pages: [{ href: '/portfolio', label: 'PORTFOLIO', help: 'Your positions, P&L and the Advisor' }],
  },
];

/** The page a path belongs to: exact match for "/", otherwise the longest matching prefix. */
export function pageFor(path: string): NavPage | null {
  const clean = path.split(/[?#]/)[0] || '/';
  let best: NavPage | null = null;
  for (const p of NAV_GROUPS.flatMap(g => g.pages)) {
    const hit = p.href === '/' ? clean === '/' : clean === p.href || clean.startsWith(`${p.href}/`);
    if (hit && (!best || p.href.length > best.href.length)) best = p;
  }
  return best;
}

export function groupFor(path: string): NavGroup | null {
  const page = pageFor(path);
  return page ? NAV_GROUPS.find(g => g.pages.includes(page)) ?? null : null;
}
