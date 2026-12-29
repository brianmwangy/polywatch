// Rate limits on the public API (src/lib/rateLimit.ts). The cron route is left
// out: it is called by Vercel Cron and guarded by its own Bearer secret.

import { NextResponse, type NextRequest } from 'next/server';
import { clientKey, LIMITS, RateLimiter } from './lib/rateLimit';

const api = new RateLimiter(LIMITS.api);
const search = new RateLimiter(LIMITS.search);

export function proxy(req: NextRequest) {
  if (req.nextUrl.pathname.startsWith('/api/cron/')) return NextResponse.next();
  const key = clientKey(req.headers);
  const now = Date.now();
  const isSearch = req.nextUrl.pathname === '/api/news' && req.nextUrl.searchParams.has('q');
  const v = isSearch ? search.check(key, now) : api.check(key, now);
  if (!v.ok) {
    return NextResponse.json(
      { error: `Too many requests: try again in ${v.retryAfter}s`, sourceOk: false },
      { status: 429, headers: { 'Retry-After': String(v.retryAfter) } },
    );
  }
  return NextResponse.next();
}

export const config = {
  matcher: '/api/:path*',
};
