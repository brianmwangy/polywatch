// The PolyWatch database client: Supabase's REST API (PostgREST) over fetch,
// no driver. Server-only: it needs SUPABASE_URL and SUPABASE_SECRET_KEY (the
// project's secret key, sb_secret_..., or the legacy service_role key), which
// live in GitHub Actions secrets or .env.local and are never committed or sent
// to a browser. Without them the database is "off", which is not a failure.
import { batches } from './dbRows.ts';

export interface DbConfig {
  url: string;
  key: string;
}

export function dbConfig(env: Record<string, string | undefined> = process.env): DbConfig | null {
  const url = env.SUPABASE_URL?.trim().replace(/\/+$/, '');
  const key = env.SUPABASE_SECRET_KEY?.trim() || env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !key) return null;
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.(co|in)$/i.test(url) && !/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(url)) {
    throw new Error('SUPABASE_URL must look like https://<project>.supabase.co');
  }
  return { url, key };
}

/** Headers for the REST API. A new secret key goes in apikey only (the gateway turns it into the service role); a legacy JWT key goes in both. */
export function dbHeaders(cfg: DbConfig): Record<string, string> {
  const h: Record<string, string> = { apikey: cfg.key, 'Content-Type': 'application/json' };
  if (cfg.key.startsWith('eyJ')) h.Authorization = `Bearer ${cfg.key}`;
  return h;
}

/**
 * Writes rows to a table in batches. `merge` updates a row that already exists
 * (runs, paper books); `ignore` keeps the stored row (the insert-only forecast
 * log, equity points). `size` = rows per request (keep it small for big rows).
 * Returns how many rows were sent.
 */
export async function upsert<T>(
  cfg: DbConfig,
  table: string,
  rows: T[],
  opts: { onConflict: string; mode: 'merge' | 'ignore'; size?: number; fetcher?: typeof fetch },
): Promise<number> {
  const f = opts.fetcher ?? fetch;
  let sent = 0;
  for (const chunk of batches(rows, opts.size)) {
    const res = await f(`${cfg.url}/rest/v1/${table}?on_conflict=${encodeURIComponent(opts.onConflict)}`, {
      method: 'POST',
      headers: { ...dbHeaders(cfg), Prefer: `resolution=${opts.mode === 'merge' ? 'merge' : 'ignore'}-duplicates,return=minimal` },
      body: JSON.stringify(chunk),
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) throw new Error(`${table}: HTTP ${res.status} ${(await res.text()).slice(0, 300)}`);
    sent += chunk.length;
  }
  return sent;
}

/** Row count of a table (exact), to report what the database holds. */
export async function count(cfg: DbConfig, table: string, fetcher: typeof fetch = fetch): Promise<number> {
  const res = await fetcher(`${cfg.url}/rest/v1/${table}?select=*&limit=0`, {
    headers: { ...dbHeaders(cfg), Prefer: 'count=exact' },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`${table}: HTTP ${res.status} ${(await res.text()).slice(0, 300)}`);
  const total = Number(res.headers.get('content-range')?.split('/')[1]);
  if (!Number.isFinite(total)) throw new Error(`${table}: no row count in the reply`);
  return total;
}
