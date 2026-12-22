import type { StaffIdentity } from '@barpraza/service-kit';
import type { Express, Response } from 'express';
import { actorOf } from './actor.js';
import { bundleSchema, modifierGroupsSchema } from './catalog-schemas.js';
import { requireCsrf } from './csrf.js';
import type { RouteDeps } from './deps.js';
import { refuseInvalid, respond } from './respond.js';

const venueOf = (res: Response) => (res.locals.staff as StaffIdentity).venueId;

/** Registers the modifier groups of the dishes and the combos of the dashboard. */
export function registerModifierRoutes(app: Express, { services, auth, csrf }: RouteDeps): void {
  const canManage = auth.requireStaff('catalog.manage');
  const guard = [canManage, requireCsrf(csrf)] as const;

  app.get('/api/v1/admin/modifier-groups', canManage, async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(await services.modifiers.list(venueOf(res)));
  });

  app.put('/api/v1/products/:id/modifiers', ...guard, async (req, res) => {
    const parsed = modifierGroupsSchema.safeParse(req.body);
    if (!parsed.success) return refuseInvalid(res);
    respond(res, await services.modifiers.setGroups(actorOf(res), String(req.params['id']), parsed.data.groups));
  });

  app.get('/api/v1/admin/bundles', canManage, async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(await services.bundles.list(venueOf(res)));
  });

  app.post('/api/v1/bundles', ...guard, async (req, res) => {
    const parsed = bundleSchema.safeParse(req.body);
    if (!parsed.success) return refuseInvalid(res);
    respond(res, await services.bundles.create(actorOf(res), parsed.data));
  });

  app.put('/api/v1/bundles/:id', ...guard, async (req, res) => {
    const parsed = bundleSchema.safeParse(req.body);
    if (!parsed.success) return refuseInvalid(res);
    respond(res, await services.bundles.replace(actorOf(res), String(req.params['id']), parsed.data));
  });
}
