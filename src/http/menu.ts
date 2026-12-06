import type { Express } from 'express';
import { menuQuerySchema } from './catalog-schemas.js';
import type { RouteDeps } from './deps.js';
import { refuseInvalid } from './respond.js';

/** Registers the public carta. No session is needed, and the answer is never cached by a browser. */
export function registerMenuRoutes(app: Express, { services, venueId }: Pick<RouteDeps, 'services' | 'venueId'>): void {
  app.get('/api/v1/menu', async (req, res) => {
    const parsed = menuQuerySchema.safeParse(req.query);
    if (!parsed.success) return refuseInvalid(res);
    res.setHeader('Cache-Control', 'no-cache');
    res.json(await services.menu.read(venueId, parsed.data.locale));
  });
}
