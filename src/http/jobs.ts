import { AppError } from '@barpraza/service-kit';
import type { Express, NextFunction, Request, Response } from 'express';
import type { RouteDeps } from './deps.js';

const LOCK_SECONDS = 3600;

/** /internal/* is for services on the compose network only: a request that carries a browser cookie is refused. */
function refuseCookies(req: Request, _res: Response, next: NextFunction): void {
  if (req.headers.cookie) throw new AppError('forbidden', 'Forbidden');
  next();
}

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
