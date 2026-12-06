import express, { type Express } from 'express';
import { MAX_PHOTO_BYTES, isPhotoType, PHOTO_TYPES } from '../domain/photo.js';
import { actorOf } from './actor.js';
import { requireCsrf } from './csrf.js';
import type { RouteDeps } from './deps.js';
import { refuseInvalid, respond } from './respond.js';

const PHOTO_CACHE = 'public, max-age=3600';

/** Registers the dish photo: the staff upload of the raw image, and the public address the menu links to. */
export function registerMediaRoutes(app: Express, { services, auth, csrf, venueId }: RouteDeps): void {
  const guard = [auth.requireStaff('catalog.manage'), requireCsrf(csrf)] as const;
  const rawPhoto = express.raw({ type: [...PHOTO_TYPES], limit: MAX_PHOTO_BYTES });

  app.post('/api/v1/products/:id/media', ...guard, rawPhoto, async (req, res) => {
    const type = String(req.headers['content-type']).split(';')[0];
    if (!Buffer.isBuffer(req.body) || !isPhotoType(type)) return refuseInvalid(res);
    respond(res, await services.media.upload(actorOf(res), String(req.params['id']), type, req.body));
  });

  app.get('/api/v1/media/:id', async (req, res) => {
    const outcome = await services.media.read(venueId, String(req.params['id']));
    if (outcome.kind !== 'ok') return respond(res, outcome);
    res.setHeader('Cache-Control', PHOTO_CACHE);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.type(outcome.value.type).send(outcome.value.bytes);
  });
}
