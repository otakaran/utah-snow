// Playwright globalTeardown: fails the run when a real cron tick ran during it. e2e/seed.sql writes cron:last with
// no jobs and every real tick lists its jobs, so jobs here mean live rows replaced the seed mid-run and failures
// read as flakes (2026-12-08: a /api/health call armed the Scheduler alarm in the preview). A local Worker never
// arms it now (scheduler.ts); src/worker/scheduler.test.ts is the regression test, this is the backstop.
import type { FullConfig } from '@playwright/test';

export default async function seedGuard(config: FullConfig): Promise<void> {
  const base = config.projects[0]?.use.baseURL;
  const res = await fetch(`${base}/api/health`);
  const { cron } = (await res.json()) as { cron: { lastTickAt: string | null; jobs: string[] } };
  if (cron.jobs.length > 0) {
    throw new Error(
      `a real cron tick ran during e2e (${cron.lastTickAt}: ${cron.jobs.join(', ')}); rerun pnpm db:local`,
    );
  }
}
