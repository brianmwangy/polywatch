import { NextResponse } from 'next/server';
import { credentialsProblem, hosted, HOSTED_NOTE, insightsStatus, isRunning, runInsights } from '@/lib/insightsRun';

export const dynamic = 'force-dynamic';

// GET  /api/insights   latest saved run, whether one is running, the schedule
// POST /api/insights   start a run now (returns at once; poll GET for the result)
export async function GET() {
  try {
    return NextResponse.json(await insightsStatus());
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'failed' }, { status: 500 });
  }
}

export async function POST(req: Request) {
  // Only this app's own pages may start a run (it may be paid).
  const origin = req.headers.get('origin');
  if (origin && origin !== new URL(req.url).origin) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  if (hosted()) return NextResponse.json({ error: HOSTED_NOTE }, { status: 409 });
  const problem = await credentialsProblem();
  if (problem) return NextResponse.json({ error: problem }, { status: 409 });
  if (!isRunning()) runInsights('manual').catch(() => undefined);
  return NextResponse.json({ started: true }, { status: 202 });
}
