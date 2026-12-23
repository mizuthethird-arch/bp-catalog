import type { Express } from 'express';
import type { RouteDeps } from './deps.js';
import { refuseCookies } from './refuse-cookies.js';

const LOCK_SECONDS = 3600;

/**
 * POST /internal/jobs/cleanup-unconfirmed-photos for a service with the jobs.run scope, run nightly by the scheduler.
 * A lock in Valkey keeps two runs from overlapping. Not routed by the gateway.
 */
export function registerJobRoutes(app: Express, { services, auth, jobLock }: RouteDeps): void {
  app.post(
    '/internal/jobs/cleanup-unconfirmed-photos',
    refuseCookies,
    auth.requireService('jobs.run'),
    async (_req, res) => {
      if (!(await jobLock.acquire('catalog:job:cleanup-unconfirmed-photos', LOCK_SECONDS))) {
        res.status(409).json({ error: { code: 'job_running', message: 'The job is already running' } });
        return;
      }
      res.json({ job: 'cleanup-unconfirmed-photos', removed: await services.media.removeUnconfirmed() });
    },
  );
}
