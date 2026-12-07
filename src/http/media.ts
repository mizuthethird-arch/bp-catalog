import type { Express } from 'express';
import { mediaRequestSchema } from './catalog-schemas.js';
import { actorOf } from './actor.js';
import { requireCsrf } from './csrf.js';
import type { RouteDeps } from './deps.js';
import { refuseInvalid, respond } from './respond.js';

/** Registers the dish photo in two steps: a signed upload URL, then the confirmation that makes it the photo. */
export function registerMediaRoutes(app: Express, { services, auth, csrf }: RouteDeps): void {
  const guard = [auth.requireStaff('catalog.manage'), requireCsrf(csrf)] as const;

  app.post('/api/v1/products/:id/media', ...guard, async (req, res) => {
    const parsed = mediaRequestSchema.safeParse(req.body);
    if (!parsed.success) return refuseInvalid(res);
    const { content_type: type, bytes } = parsed.data;
    respond(res, await services.media.requestUpload(actorOf(res), String(req.params['id']), type, bytes));
  });

  app.post('/api/v1/products/:id/media/:mediaId/confirm', ...guard, async (req, res) => {
    const { id, mediaId } = req.params;
    respond(res, await services.media.confirm(actorOf(res), String(id), String(mediaId)));
  });
}
