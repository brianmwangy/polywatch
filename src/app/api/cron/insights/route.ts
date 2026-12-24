import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

// GET /api/cron/insights: called by Vercel Cron (vercel.json) twice a day. It
// asks GitHub to start the insights workflow now, because GitHub's own
// schedule often starts it hours late. Needs two Vercel environment variables:
// CRON_SECRET (Vercel sends it as a Bearer token; anyone else is refused) and
// GH_DISPATCH_TOKEN (a fine-grained GitHub token for this repository only,
// with Actions: read and write). See docs/DEPLOY.md.
const REPO = process.env.GH_DISPATCH_REPO || 'brianmwangy/polywatch';
const WORKFLOW = 'insights.yml';

export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ ok: false, error: 'CRON_SECRET is not set' }, { status: 503 });
  if (req.headers.get('authorization') !== `Bearer ${secret}`) return NextResponse.json({ ok: false, error: 'unauthorized' }, { status: 401 });
  const token = process.env.GH_DISPATCH_TOKEN;
  if (!token) return NextResponse.json({ ok: false, error: 'GH_DISPATCH_TOKEN is not set: GitHub schedule only' }, { status: 503 });
  const res = await fetch(`https://api.github.com/repos/${REPO}/actions/workflows/${WORKFLOW}/dispatches`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'polywatch-cron' },
    body: JSON.stringify({ ref: 'main' }),
    cache: 'no-store',
  });
  if (!res.ok) return NextResponse.json({ ok: false, error: `GitHub refused the dispatch: HTTP ${res.status} ${(await res.text()).slice(0, 200)}` }, { status: 502 });
  return NextResponse.json({ ok: true, dispatched: WORKFLOW, at: new Date().toISOString() });
}
