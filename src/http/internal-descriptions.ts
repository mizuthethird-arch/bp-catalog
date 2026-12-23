import type { Express } from 'express';
import { z } from 'zod';
import type { RouteDeps } from './deps.js';
import { refuseCookies } from './refuse-cookies.js';
import { refuseInvalid, respond } from './respond.js';

const bodySchema = z.strictObject({
  locale: z.enum(['es', 'gl', 'en', 'pt']),
  description: z.string().trim().min(1).max(500),
  staff_id: z.string().min(1).max(36),
  staff_name: z.string().min(1).max(120),
});

/** PUT /internal/products/{id}/description: a service writes the text that a staff member accepted (texts.write). */
export function registerInternalDescriptionRoutes(app: Express, { services, auth, venueId }: RouteDeps): void {
  app.put('/internal/products/:id/description', refuseCookies, auth.requireService('texts.write'), async (req, res) => {
    const body = bodySchema.safeParse(req.body);
    if (!body.success) return refuseInvalid(res);
    const { locale, description, staff_id: userId } = body.data;
    const actor = { venueId, userId, requestId: String(res.locals['requestId']) };
    const id = String(req.params['id']);
    const outcome =
      locale === 'es'
        ? await services.products.update(actor, id, { description })
        : await services.translations.set(actor, 'product', id, locale, { description });
    if (outcome.kind !== 'ok') return respond(res, outcome);
    res.status(204).end();
  });
}
