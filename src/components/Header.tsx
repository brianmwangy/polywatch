'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import ModeToggle from './ModeToggle';
import AlertBell from './AlertBell';
import Logo from './Logo';
import { NAV_GROUPS, groupFor, pageFor } from '@/lib/nav';

/** Four sections (nav.ts); the current section's pages show as a second row when it has more than one. */
export default function Header() {
  const path = usePathname();
  const group = groupFor(path);
  const page = pageFor(path);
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
          {NAV_GROUPS.map(g => {
            const on = group?.id === g.id;
            return (
              <Link
                key={g.id}
                href={g.pages[0].href}
                aria-current={on ? 'true' : undefined}
                title={g.pages.map(p => p.label.toLowerCase()).join(', ')}
                className={`shrink-0 px-3 py-1.5 rounded-md transition-colors ${
                  on ? 'bg-(--accent) text-(--on-accent)' : 'text-(--text-secondary) hover:text-(--accent)'
                }`}
              >
                {g.label}
              </Link>
            );
          })}
        </nav>
      </div>
      {group && group.pages.length > 1 && (
        <nav className="flex items-center gap-1 overflow-x-auto px-4 pb-1.5 text-[12px] font-bold tracking-[1.5px]" aria-label={`${group.label.toLowerCase()} pages`}>
          {group.pages.map(p => {
            const on = page?.href === p.href;
            return (
              <Link
                key={p.href}
                href={p.href}
                title={p.help}
                aria-current={on ? 'page' : undefined}
                className={`shrink-0 px-2.5 py-1 rounded-md border transition-colors ${
                  on ? 'border-(--accent) text-(--accent)' : 'border-transparent text-(--text-secondary) hover:text-(--accent)'
                }`}
              >
                {p.label}
              </Link>
            );
          })}
        </nav>
      )}
    </header>
  );
}
