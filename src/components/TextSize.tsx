'use client';

import { useSyncExternalStore } from 'react';

// Text size on top of the default: 100%, 112% or 125% (CSS zoom on <html>, set before paint by layout.tsx).
const KEY = 'polywatch-text';
const SIZES = ['', 'lg', 'xl'] as const;
const LABEL: Record<(typeof SIZES)[number], string> = { '': 'A', lg: 'A+', xl: 'A++' };

function subscribe(fn: () => void) {
  const obs = new MutationObserver(fn);
  obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-text'] });
  return () => obs.disconnect();
}
const current = () => (document.documentElement.getAttribute('data-text') ?? '') as (typeof SIZES)[number];

export default function TextSize() {
  const size = useSyncExternalStore(subscribe, current, () => '' as const);
  const next = SIZES[(SIZES.indexOf(size) + 1) % SIZES.length];
  const step = () => {
    if (next) document.documentElement.setAttribute('data-text', next);
    else document.documentElement.removeAttribute('data-text');
    try {
      localStorage.setItem(KEY, next);
    } catch {
      /* private mode: lasts for this page only */
    }
  };
  return (
    <button
      type="button"
      onClick={step}
      className="ml-2 px-2 py-1.5 rounded-md border border-(--border-color) text-[12px] text-(--text-secondary) hover:text-(--accent) min-w-[44px]"
      aria-label={`Text size: ${LABEL[size]}. Click for ${LABEL[next]}`}
      title="Text size"
    >
      {LABEL[size]}
    </button>
  );
}
