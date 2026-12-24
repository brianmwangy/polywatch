'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import ModeToggle from './ModeToggle';
import AlertBell from './AlertBell';
import Logo from './Logo';

const NAV = [
  { href: '/', label: 'MARKETS' },
  { href: '/breaking', label: 'BREAKING' },
  { href: '/insights', label: 'INSIGHTS' },
  { href: '/rankings', label: 'RANKINGS' },
  { href: '/track', label: 'TRACK' },
  { href: '/paper', label: 'PAPER' },
  { href: '/news', label: 'NEWS' },
  { href: '/portfolio', label: 'PORTFOLIO' },
];

export default function Header() {
  const path = usePathname();
  return (
    <header className="sticky top-0 z-30 border-b border-(--border-color) bg-(--bg-secondary)/95 backdrop-blur">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-2">
        <Link href="/" className="shrink-0" aria-label="PolyWatch home">
          <Logo />
        </Link>
        <div className="flex items-center gap-1 sm:order-last">
          <AlertBell />
          <ModeToggle />
        </div>
        <nav className="order-last sm:order-none w-full sm:w-auto sm:ml-auto flex items-center gap-1 overflow-x-auto text-[13px] font-bold tracking-[1.5px]" aria-label="Main">
          {NAV.map(n => {
            const on = n.href === '/' ? path === '/' : path.startsWith(n.href);
            return (
              <Link
                key={n.href}
                href={n.href}
                aria-current={on ? 'page' : undefined}
                className={`shrink-0 px-3 py-1.5 rounded-md transition-colors ${
                  on ? 'bg-(--accent) text-(--on-accent)' : 'text-(--text-secondary) hover:text-(--accent)'
                }`}
              >
                {n.label}
              </Link>
            );
          })}
        </nav>
      </div>
    </header>
  );
}
