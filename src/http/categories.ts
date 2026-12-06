import type { Express } from 'express';
import { requireCsrf } from './csrf.js';
import type { RouteDeps } from './deps.js';
import { categoryCreateSchema, categoryUpdateSchema } from './catalog-schemas.js';
import { actorOf } from './actor.js';
import { refuseInvalid, respond } from './respond.js';

/** Registers the category writes of the dashboard, behind catalog.manage and CSRF. */
export function registerCategoryRoutes(app: Express, { services, auth, csrf }: RouteDeps): void {
  app.post('/api/v1/categories', auth.requireStaff('catalog.manage'), requireCsrf(csrf), async (req, res) => {
    const parsed = categoryCreateSchema.safeParse(req.body);
    if (!parsed.success) return refuseInvalid(res);
    respond(res, await services.categories.create(actorOf(res), parsed.data));
  });

  app.patch('/api/v1/categories/:id', auth.requireStaff('catalog.manage'), requireCsrf(csrf), async (req, res) => {
    const parsed = categoryUpdateSchema.safeParse(req.body);
    if (!parsed.success) return refuseInvalid(res);
    respond(res, await services.categories.update(actorOf(res), String(req.params['id']), parsed.data));
  });
}
