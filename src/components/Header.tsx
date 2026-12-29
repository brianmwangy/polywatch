'use client';

import { Fragment, useEffect, useRef } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import ModeToggle from './ModeToggle';
import AlertBell from './AlertBell';
import Logo from './Logo';
import { NAV_GROUPS, pageFor } from '@/lib/nav';

/** One row of tabs, as before 0.23.0, ordered by section (nav.ts) with a thin divider between sections. */
export default function Header() {
  const path = usePathname();
  const page = pageFor(path);
  const navRef = useRef<HTMLElement>(null);
  // On a narrow screen the row scrolls: keep the current tab in view.
  useEffect(() => {
    navRef.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: 'nearest', inline: 'center' });
  }, [path]);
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
        <nav
          ref={navRef}
          className="order-last sm:order-none w-full sm:w-auto sm:ml-auto flex items-center gap-1 overflow-x-auto text-[13px] font-bold tracking-[1.5px]"
          aria-label="Main"
        >
          {NAV_GROUPS.map((g, gi) => (
            <Fragment key={g.id}>
              {gi > 0 && <span aria-hidden className="shrink-0 mx-1 h-4 w-px bg-(--border-color)" />}
              {g.pages.map(p => {
                const on = page?.href === p.href;
                return (
                  <Link
                    key={p.href}
                    href={p.href}
                    title={`${g.label.toLowerCase()} · ${p.help}`}
                    aria-current={on ? 'page' : undefined}
                    className={`shrink-0 px-3 py-1.5 rounded-md transition-colors ${
                      on ? 'bg-(--accent) text-(--on-accent)' : 'text-(--text-secondary) hover:text-(--accent)'
                    }`}
                  >
                    {p.label}
                  </Link>
                );
              })}
            </Fragment>
          ))}
        </nav>
      </div>
    </header>
  );
}
