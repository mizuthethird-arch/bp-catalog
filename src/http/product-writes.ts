import type { Express } from 'express';
import { actorOf } from './actor.js';
import {
  allergensSchema,
  pairingsSchema,
  productCreateSchema,
  productUpdateSchema,
  variantsSchema,
} from './catalog-schemas.js';
import { requireCsrf } from './csrf.js';
import type { RouteDeps } from './deps.js';
import { refuseInvalid, respond } from './respond.js';

/** Registers the dish writes of the dashboard: the dish itself, its prices, allergens, pairings and archive. */
export function registerProductWriteRoutes(app: Express, { services, auth, csrf }: RouteDeps): void {
  const guard = [auth.requireStaff('catalog.manage'), requireCsrf(csrf)] as const;

  app.post('/api/v1/products', ...guard, async (req, res) => {
    const parsed = productCreateSchema.safeParse(req.body);
    if (!parsed.success) return refuseInvalid(res);
    respond(res, await services.products.create(actorOf(res), parsed.data));
  });

  app.patch('/api/v1/products/:id', ...guard, async (req, res) => {
    const parsed = productUpdateSchema.safeParse(req.body);
    if (!parsed.success) return refuseInvalid(res);
    respond(res, await services.products.update(actorOf(res), String(req.params['id']), parsed.data));
  });

  app.put('/api/v1/products/:id/variants', ...guard, async (req, res) => {
    const parsed = variantsSchema.safeParse(req.body);
    if (!parsed.success) return refuseInvalid(res);
    respond(res, await services.details.setVariants(actorOf(res), String(req.params['id']), parsed.data.variants));
  });

  app.put('/api/v1/products/:id/allergens', ...guard, async (req, res) => {
    const parsed = allergensSchema.safeParse(req.body);
    if (!parsed.success) return refuseInvalid(res);
    respond(res, await services.details.setAllergens(actorOf(res), String(req.params['id']), parsed.data.allergens));
  });

  app.put('/api/v1/products/:id/pairings', ...guard, async (req, res) => {
    const parsed = pairingsSchema.safeParse(req.body);
    if (!parsed.success) return refuseInvalid(res);
    respond(res, await services.details.setPairings(actorOf(res), String(req.params['id']), parsed.data.product_ids));
  });

  app.post('/api/v1/products/:id/archive', ...guard, async (req, res) => {
    respond(res, await services.products.archive(actorOf(res), String(req.params['id'])));
  });
}
