import type { Express } from 'express';
import { actorOf } from './actor.js';
import { requireCsrf } from './csrf.js';
import type { RouteDeps } from './deps.js';
import { dailyFeaturesSchema, translationsParamsSchema, translationsSchema } from './catalog-schemas.js';
import { refuseInvalid, respond } from './respond.js';

/** Registers the writes of the names in gl, en and pt, and of Hoy en la barra. Only staff with catalog.manage may write. */
export function registerFeatureWriteRoutes(app: Express, { services, auth, csrf }: RouteDeps): void {
  const guard = [auth.requireStaff('catalog.manage'), requireCsrf(csrf)] as const;

  app.put('/api/v1/translations/:entity/:id', ...guard, async (req, res) => {
    const params = translationsParamsSchema.safeParse(req.params);
    const body = translationsSchema.safeParse(req.body);
    if (!params.success || !body.success) return refuseInvalid(res);
    respond(res, await services.translations.set(actorOf(res), String(req.params['id']), body.data.translations));
  });

  app.put('/api/v1/daily-features', ...guard, async (req, res) => {
    const parsed = dailyFeaturesSchema.safeParse(req.body);
    if (!parsed.success) return refuseInvalid(res);
    respond(res, await services.daily.set(actorOf(res), parsed.data));
  });
}
