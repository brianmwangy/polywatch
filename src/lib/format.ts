// Display formatting, shared by every panel.

export function pct(p: number): string {
  const v = p * 100;
  if (v > 0 && v < 1) return '<1%';
  if (v < 100 && v > 99) return '>99%';
  return `${Math.round(v)}%`;
}

/** Polymarket quotes share prices in cents. */
export function cents(p: number): string {
  const c = p * 100;
  return `${c < 1 && c > 0 ? c.toFixed(1) : c.toFixed(c % 1 === 0 ? 0 : 1)}¢`;
}

export function usd(v: number, compact = true): string {
  const sign = v < 0 ? '-' : '';
  const a = Math.abs(v);
  if (compact && a >= 1_000_000) return `${sign}$${(a / 1_000_000).toFixed(1)}M`;
  if (compact && a >= 10_000) return `${sign}$${(a / 1_000).toFixed(0)}K`;
  if (compact && a >= 1_000) return `${sign}$${(a / 1_000).toFixed(1)}K`;
  return `${sign}$${a.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** A 0..1 price change in percentage points: +4.2pts. */
export function pts(change: number): string {
  const v = change * 100;
  return `${v >= 0 ? '+' : ''}${v.toFixed(1)}pts`;
}

export function closesIn(iso: string | null, now = Date.now()): string {
  if (!iso) return '';
  const ms = Date.parse(iso) - now;
  if (!Number.isFinite(ms)) return '';
  if (ms <= 0) return 'closed';
  const h = ms / 3_600_000;
  if (h < 1) return `${Math.max(1, Math.round(ms / 60_000))}m`;
  if (h < 48) return `${Math.round(h)}h`;
  return `${Math.round(h / 24)}d`;
}

export function polymarketUrl(eventSlug: string): string {
  return `https://polymarket.com/event/${encodeURIComponent(eventSlug)}`;
}

export function ago(iso: string | null, now = Date.now()): string {
  if (!iso) return '';
  const s = (now - Date.parse(iso)) / 1000;
  if (!Number.isFinite(s)) return '';
  if (s < 60) return 'now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86_400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86_400)}d ago`;
}
