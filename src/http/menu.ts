import type { Express } from 'express';
import { menuQuerySchema, todayQuerySchema } from './catalog-schemas.js';
import type { RouteDeps } from './deps.js';
import { refuseInvalid, respond } from './respond.js';

const PUBLIC_CACHE = 'public, max-age=60';
const ALLERGENS_CACHE = 'public, max-age=3600';

/**
 * Registers the public carta and the dish detail. No session is needed. Express sets the ETag from the body,
 * so a browser that holds the same answer gets a 304 with no body after the cache expires.
 */
export function registerMenuRoutes(app: Express, { services, venueId }: Pick<RouteDeps, 'services' | 'venueId'>): void {
  app.get('/api/v1/menu', async (req, res) => {
    const parsed = menuQuerySchema.safeParse(req.query);
    if (!parsed.success) return refuseInvalid(res);
    res.setHeader('Cache-Control', PUBLIC_CACHE);
    res.json(await services.menu.read(venueId, parsed.data.locale, parsed.data.exclude_allergens));
  });

  app.get('/api/v1/menu/today', async (req, res) => {
    const parsed = todayQuerySchema.safeParse(req.query);
    if (!parsed.success) return refuseInvalid(res);
    res.setHeader('Cache-Control', PUBLIC_CACHE);
    res.json(await services.menu.readToday(venueId, parsed.data.locale, parsed.data.date));
  });

  app.get('/api/v1/allergens', async (_req, res) => {
    res.setHeader('Cache-Control', ALLERGENS_CACHE);
    res.json(await services.menu.allergens());
  });

  app.get('/api/v1/products/:id', async (req, res) => {
    res.setHeader('Cache-Control', PUBLIC_CACHE);
    respond(res, await services.menu.readDish(venueId, String(req.params['id']), 'es'));
  });
}
