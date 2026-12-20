'use client';

import { useSyncExternalStore } from 'react';

const KEY = 'polywatch-mode';

function subscribe(fn: () => void) {
  const obs = new MutationObserver(fn);
  obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-mode'] });
  return () => obs.disconnect();
}

const isLight = () => document.documentElement.getAttribute('data-mode') === 'light';

const Sun = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
    <circle cx="12" cy="12" r="4.5" />
    <path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8" />
  </svg>
);

const Moon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true">
    <path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11z" />
  </svg>
);

/** Sun in dark mode (switch to light), moon in light mode (switch to dark). */
export default function ModeToggle() {
  const light = useSyncExternalStore(subscribe, isLight, () => false);
  const flip = () => {
    const next = !light;
    if (next) document.documentElement.setAttribute('data-mode', 'light');
    else document.documentElement.removeAttribute('data-mode');
    try {
      localStorage.setItem(KEY, next ? 'light' : 'dark');
    } catch {
      /* private mode: the choice lasts for this page only */
    }
  };
  const label = `Switch to ${light ? 'dark' : 'light'} mode`;
  return (
    <button
      type="button"
      onClick={flip}
      className="ml-1 w-9 h-9 grid place-items-center rounded-md border border-(--border-color) text-(--text-secondary) hover:text-(--accent)"
      aria-label={label}
      title={label}
    >
      {light ? <Moon /> : <Sun />}
    </button>
  );
}
