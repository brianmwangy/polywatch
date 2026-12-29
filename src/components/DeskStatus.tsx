'use client';

import Link from 'next/link';
import { deskStatus, type DeskTone } from '@/lib/desk';
import { usd } from '@/lib/format';
import type { InsightsResponse } from '@/lib/types';
import { nairobi } from './FreshnessNote';

const TONE: Record<DeskTone, string> = { ok: 'var(--green)', warn: 'var(--amber)', bad: 'var(--red)' };

function Chip({ label, value, href, onClick, tone }: { label: string; value: string; href?: string; onClick?: () => void; tone?: string }) {
  const body = (
    <>
      <span className="text-(--text-secondary)">{label}</span> <b style={tone ? { color: tone } : undefined}>{value}</b>
    </>
  );
  const cls = 'shrink-0 px-2 py-1 rounded-md border border-(--border-color) hover:border-(--accent)';
  if (href) return <Link href={href} className={cls}>{body}</Link>;
  if (onClick) return <button type="button" onClick={onClick} className={cls}>{body}</button>;
  return <span className="shrink-0 px-2 py-1">{body}</span>;
}

/** The homepage's first line: is PolyWatch's read fresh and are the feeds whole, then the few numbers that matter today. */
export default function DeskStatus({
  insights,
  insightsError,
  marketsOk,
  marketsError,
  now,
  positions,
  focus,
  closingWeek,
  volume24,
  loading,
  onClosing,
}: {
  insights: InsightsResponse | null;
  insightsError: string | null;
  marketsOk: boolean | null;
  marketsError: string | null;
  now: number;
  positions: number;
  focus: number;
  closingWeek: number;
  volume24: number;
  loading: boolean;
  onClosing: () => void;
}) {
  const s = deskStatus({ insights, insightsError, marketsOk, marketsError, now, fmt: iso => `${nairobi(iso)} Nairobi` });
  return (
    <section className="panel px-3 py-2 flex flex-col gap-1.5" aria-label="Status today">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]">
        <span className="flex items-center gap-2 min-w-0" role={s.tone === 'ok' ? undefined : 'status'}>
          <span className="status-dot shrink-0" style={{ background: TONE[s.tone] }} />
          <span style={s.tone === 'ok' ? undefined : { color: TONE[s.tone] }}>{s.read}</span>
        </span>
        <span className="flex flex-wrap items-center gap-1 sm:ml-auto text-[12px]">
          <Chip label="YOUR POSITIONS" value={String(positions)} href="/portfolio" tone="var(--accent)" />
          <Chip label="FOCUS" value={String(focus)} />
          <Chip label="CLOSING ≤7D" value={loading ? '…' : String(closingWeek)} onClick={onClosing} tone="var(--amber)" />
          <Chip label="24H VOLUME" value={loading ? '…' : usd(volume24)} />
        </span>
      </div>
      {s.problems.map(p => (
        <div key={p} role="alert" className="text-[12px]" style={{ color: 'var(--red)' }}>
          FEED PROBLEM: {p}.
        </div>
      ))}
    </section>
  );
}
