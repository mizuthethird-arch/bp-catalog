import type { Express } from 'express';
import { actorOf } from './actor.js';
import { requireCsrf } from './csrf.js';
import type { RouteDeps } from './deps.js';
import {
  dailyDateQuerySchema,
  dailyFeaturesSchema,
  translationsParamsSchema,
  translationsSchema,
} from './catalog-schemas.js';
import { refuseInvalid, respond } from './respond.js';

/** Registers the writes of translated texts and of Hoy en la barra. Only staff with catalog.manage may write. */
export function registerFeatureWriteRoutes(app: Express, { services, auth, csrf }: RouteDeps): void {
  const guard = [auth.requireStaff('catalog.manage'), requireCsrf(csrf)] as const;

  app.put('/api/v1/translations/:entity/:id', ...guard, async (req, res) => {
    const params = translationsParamsSchema.safeParse(req.params);
    const body = translationsSchema.safeParse(req.body);
    if (!params.success || !body.success) return refuseInvalid(res);
    respond(
      res,
      await services.translations.set(
        actorOf(res),
        params.data.entity,
        String(req.params['id']),
        body.data.locale,
        body.data.fields,
      ),
    );
  });

  app.put('/api/v1/daily-features', ...guard, async (req, res) => {
    const parsed = dailyFeaturesSchema.safeParse(req.body);
    if (!parsed.success) return refuseInvalid(res);
    respond(res, await services.daily.set(actorOf(res), parsed.data));
  });

  app.get('/api/v1/admin/daily-features', auth.requireStaff('catalog.manage'), async (req, res) => {
    const parsed = dailyDateQuerySchema.safeParse(req.query);
    if (!parsed.success) return refuseInvalid(res);
    res.setHeader('Cache-Control', 'no-store');
    res.json(await services.dailyAdmin.read(actorOf(res).venueId, parsed.data.date));
  });
}
