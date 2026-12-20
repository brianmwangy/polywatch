// Next.js calls register() once when the server starts. On the Node runtime it
// starts the insights scheduler: a check every minute that runs the analysts
// at INSIGHTS_TIMES (default 08:00 and 20:00, INSIGHTS_TZ Africa/Nairobi),
// unless INSIGHTS_SCHEDULE=off, there are no credentials, or it runs on Vercel.
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  // Serverless (Vercel): no long-lived process; GitHub Actions runs the analysts instead.
  if (process.env.VERCEL) return;
  const g = globalThis as unknown as { __pwScheduler?: ReturnType<typeof setInterval> };
  if (g.__pwScheduler) return;
  const { tickSchedule } = await import('./lib/insightsRun');
  g.__pwScheduler = setInterval(() => {
    tickSchedule().catch(() => undefined);
  }, 60_000);
}
