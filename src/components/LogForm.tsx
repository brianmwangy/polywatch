'use client';

import { useState } from 'react';
import type { PwEvent, PwMarket } from '@/lib/types';
import { usePortfolio } from '@/lib/hooks';
import { sharesFor } from '@/lib/portfolio';
import { cents, usd } from '@/lib/format';

const today = () => new Date().toISOString().slice(0, 10);

/**
 * Log a position you placed on Polymarket: side, amount placed ($) and the
 * price you paid. PolyWatch only records it; it never places anything.
 */
export default function LogForm({ event, market, onDone }: { event: PwEvent; market: PwMarket; onDone: (label: string) => void }) {
  const { add } = usePortfolio();
  const [outcome, setOutcome] = useState(market.outcomes[0]?.label ?? 'Yes');
  const priceOf = (o: string) => market.outcomes.find(x => x.label === o)?.price ?? 0;
  const [price, setPrice] = useState(() => (priceOf(outcome) * 100).toFixed(1));
  const [amount, setAmount] = useState('10');
  const [date, setDate] = useState(today);
  const [note, setNote] = useState('');

  const p = parseFloat(price) / 100;
  const a = parseFloat(amount);
  const shares = sharesFor(a, p);
  const valid = shares > 0 && Boolean(date);
  const label = event.markets.length > 1 ? `${event.title} · ${market.label}` : market.question;

  return (
    <form
      className="mt-2 p-3 rounded-md bg-(--bg-raised) flex flex-col gap-2 text-[13px]"
      onSubmit={e => {
        e.preventDefault();
        if (!valid) return;
        add({
          marketId: market.id,
          eventSlug: event.slug,
          title: label,
          outcome,
          entryPrice: p,
          shares,
          ...(date !== today() ? { openedAt: new Date(`${date}T12:00:00`).toISOString() } : {}),
          ...(note.trim() ? { note: note.trim() } : {}),
        });
        onDone(label);
      }}
    >
      <div className="font-bold text-(--accent) tracking-[1px]">LOG A POSITION YOU PLACED</div>
      <div className="flex gap-2">
        {market.outcomes.map(o => (
          <button
            key={o.label}
            type="button"
            onClick={() => {
              setOutcome(o.label);
              setPrice((o.price * 100).toFixed(1));
            }}
            className={`flex-1 rounded-md py-1.5 font-bold ${o.label.toLowerCase() === 'no' ? 'chip-no' : 'chip-yes'} ${
              outcome === o.label ? 'ring-1 ring-current' : 'opacity-70'
            }`}
            aria-pressed={outcome === o.label}
          >
            {o.label} {cents(o.price)}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-3 gap-2">
        <label className="flex flex-col gap-1">
          <span className="text-(--text-secondary)">Amount placed ($)</span>
          <input inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} className="bg-(--bg-panel) border border-(--border-color) rounded px-2 py-1" />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-(--text-secondary)">Price paid (¢)</span>
          <input inputMode="decimal" value={price} onChange={e => setPrice(e.target.value)} className="bg-(--bg-panel) border border-(--border-color) rounded px-2 py-1" />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-(--text-secondary)">Date</span>
          <input type="date" value={date} max={today()} onChange={e => setDate(e.target.value)} className="bg-(--bg-panel) border border-(--border-color) rounded px-2 py-1" />
        </label>
      </div>
      <input
        placeholder="Why? (optional: the news or signal behind it)"
        value={note}
        onChange={e => setNote(e.target.value)}
        className="bg-(--bg-panel) border border-(--border-color) rounded px-2 py-1"
      />
      <div className="flex items-center justify-between gap-2 text-(--text-secondary)">
        <span>
          {valid
            ? `${shares.toFixed(1)} shares · pays ${usd(shares, false)} if ${outcome} (+${usd(shares - a, false)})`
            : 'Enter an amount and a price between 0 and 100¢'}
        </span>
        <button type="submit" disabled={!valid} className="shrink-0 px-3 py-1.5 rounded-md bg-(--accent) text-(--on-accent) font-bold disabled:opacity-40">
          Add to portfolio
        </button>
      </div>
    </form>
  );
}
