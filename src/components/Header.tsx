'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import ModeToggle from './ModeToggle';
import TextSize from './TextSize';
import AlertBell from './AlertBell';

const NAV = [
  { href: '/', label: 'MARKETS' },
  { href: '/insights', label: 'INSIGHTS' },
  { href: '/rankings', label: 'RANKINGS' },
  { href: '/track', label: 'TRACK' },
  { href: '/news', label: 'NEWS' },
  { href: '/portfolio', label: 'PORTFOLIO' },
];

export default function Header() {
  const path = usePathname();
  return (
    <header className="sticky top-0 z-30 border-b border-(--border-color) bg-(--bg-secondary)/95 backdrop-blur">
      <div className="flex items-center justify-between gap-4 px-4 py-2">
        <Link href="/" className="flex items-center gap-3 shrink-0">
          <div className="relative w-8 h-8" aria-hidden="true">
            <div className="absolute inset-0 rounded-full border border-(--accent) opacity-40" />
            <div className="absolute inset-2 rounded-full border border-(--accent) opacity-25" />
            <div className="absolute bottom-1/2 left-1/2 -ml-px w-0.5 h-4 bg-(--accent) origin-bottom radar-sweep" />
            <div className="absolute top-1/2 left-1/2 w-1.5 h-1.5 bg-(--green) rounded-full -translate-x-1/2 -translate-y-1/2" />
          </div>
          <div>
            <div className="text-base font-bold tracking-[3px] text-(--accent)">POLYWATCH</div>
            <div className="text-[11px] text-(--text-secondary) tracking-[2px] hidden sm:block">
              TECH &amp; AI PREDICTION DESK // ADVISORY ONLY
            </div>
          </div>
        </Link>
        <nav className="flex items-center gap-1 text-[13px] font-bold tracking-[1.5px]">
          {NAV.map(n => {
            const on = n.href === '/' ? path === '/' : path.startsWith(n.href);
            return (
              <Link
                key={n.href}
                href={n.href}
                aria-current={on ? 'page' : undefined}
                className={`px-3 py-1.5 rounded-md transition-colors ${
                  on ? 'bg-(--accent) text-(--on-accent)' : 'text-(--text-secondary) hover:text-(--accent)'
                }`}
              >
                {n.label}
              </Link>
            );
          })}
          <AlertBell />
          <TextSize />
          <ModeToggle />
        </nav>
      </div>
    </header>
  );
}
