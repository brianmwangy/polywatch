'use client';

import { useSyncExternalStore } from 'react';

const KEY = 'polywatch-mode';

function subscribe(fn: () => void) {
  const obs = new MutationObserver(fn);
  obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-mode'] });
  return () => obs.disconnect();
}

const isLight = () => document.documentElement.getAttribute('data-mode') === 'light';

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
  return (
    <button
      type="button"
      onClick={flip}
      className="ml-2 px-2 py-1.5 rounded-md border border-(--border-color) text-[10px] text-(--text-secondary) hover:text-(--accent)"
      aria-label={`Switch to ${light ? 'dark' : 'light'} mode`}
    >
      {light ? 'DARK' : 'LIGHT'}
    </button>
  );
}
