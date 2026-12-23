import type { StaffIdentity } from '@barpraza/service-kit';
import type { Express } from 'express';
import { actorOf } from './actor.js';
import { priceRuleSchema } from './catalog-schemas.js';
import { requireCsrf } from './csrf.js';
import type { RouteDeps } from './deps.js';
import { refuseInvalid, respond } from './respond.js';

/** Registers the prices by time of the dashboard. */
export function registerPriceRuleRoutes(app: Express, { services, auth, csrf }: RouteDeps): void {
  const canManage = auth.requireStaff('catalog.manage');
  const guard = [canManage, requireCsrf(csrf)] as const;

  app.get('/api/v1/admin/price-rules', canManage, async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(await services.priceRules.list((res.locals.staff as StaffIdentity).venueId));
  });

  app.post('/api/v1/price-rules', ...guard, async (req, res) => {
    const parsed = priceRuleSchema.safeParse(req.body);
    if (!parsed.success) return refuseInvalid(res);
    respond(res, await services.priceRules.create(actorOf(res), parsed.data));
  });

  app.put('/api/v1/price-rules/:id', ...guard, async (req, res) => {
    const parsed = priceRuleSchema.safeParse(req.body);
    if (!parsed.success) return refuseInvalid(res);
    respond(res, await services.priceRules.replace(actorOf(res), String(req.params['id']), parsed.data));
  });
}
