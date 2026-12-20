'use client';

import { useFocus } from '@/lib/hooks';
import type { PwEvent, PwMarket } from '@/lib/types';

/** Star a market into your focus list (top of Markets, drives news alerts). */
export default function StarButton({ event, market, className = '' }: { event: PwEvent; market: PwMarket; className?: string }) {
  const focus = useFocus();
  const on = focus.has(market.id);
  const name = market.label === event.title ? event.title : `${market.label} · ${event.title}`;
  return (
    <button
      type="button"
      onClick={e => {
        e.stopPropagation();
        focus.toggle({ marketId: market.id, eventId: event.id, label: market.label, eventTitle: event.title });
      }}
      className={`shrink-0 text-[16px] leading-none px-1 ${on ? 'text-(--amber)' : 'text-(--text-secondary) hover:text-(--amber)'} ${className}`}
      aria-pressed={on}
      aria-label={on ? `Remove ${name} from focus` : `Add ${name} to focus`}
      title={on ? 'In your focus list (click to remove)' : 'Add to your focus list: shown first, and news alerts watch it'}
    >
      {on ? '★' : '☆'}
    </button>
  );
}
