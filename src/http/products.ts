import { AppError, type createAuth, type StaffIdentity } from '@barpraza/service-kit';
import type { Express, Response } from 'express';
import { z } from 'zod';
import type { CatalogService } from '../application/catalog.service.js';
import { requireCsrf, type CsrfOptions } from './csrf.js';

const availability = z.strictObject({
  is_available: z.boolean(),
  reason: z.string().min(1).max(12).default('agotado'),
});

export interface ProductRouteDeps {
  service: CatalogService;
  auth: Pick<ReturnType<typeof createAuth>, 'requireStaff'>;
  csrf: CsrfOptions;
}

const staffOf = (res: Response) => res.locals.staff as StaffIdentity;

/** Registers the dashboard list (orders.view) and the sold-out switch (products.soldout and CSRF). */
export function registerProductRoutes(app: Express, { service, auth, csrf }: ProductRouteDeps): void {
  app.get('/api/v1/admin/products', auth.requireStaff('orders.view'), async (req, res) => {
    const category = z.string().max(40).optional().safeParse(req.query['category']);
    res.setHeader('Cache-Control', 'no-store');
    res.json(await service.products(staffOf(res).venueId, category.success ? category.data : ''));
  });

  app.patch(
    '/api/v1/products/:id/availability',
    auth.requireStaff('products.soldout'),
    requireCsrf(csrf),
    async (req, res) => {
      const parsed = availability.safeParse(req.body);
      if (!parsed.success) {
        const message = 'is_available is true or false; reason at most 12 characters';
        res.status(422).json({ error: { code: 'validation_error', message } });
        return;
      }
      const actor = {
        venueId: staffOf(res).venueId,
        userId: staffOf(res).userId,
        requestId: String(res.locals.requestId),
      };
      const body = await service.setAvailability(actor, String(req.params['id']), {
        isAvailable: parsed.data.is_available,
        reason: parsed.data.reason,
      });
      if (body === null) throw new AppError('not_found', 'No such dish');
      res.json(body);
    },
  );
}
