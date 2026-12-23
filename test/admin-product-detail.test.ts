import { expectMatchesOpenApi } from '@barpraza/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type Harness, idOf, send, startHarness } from './support/harness.js';
import { EXTRAS, PUNTO } from './support/menu-fixtures.js';

let h: Harness;

beforeAll(async () => {
  h = await startHarness();
});
beforeEach(async () => {
  await h.reset();
});
afterAll(async () => {
  await h.stop();
});

const names = (en: string, pt: string) => ({ gl: { name: null }, en: { name: en }, pt: { name: pt } });

const detail = (id: string, options = {}) => send(h, 'get', `/api/v1/admin/products/${id}`, options);

describe('GET /api/v1/admin/products/{id}', () => {
  it('gives every field of a dish for the carta form', async () => {
    const id = await idOf(h, 'Pulpo á feira');
    const res = await detail(id);
    expect(res.status).toBe(200);
    expectMatchesOpenApi(res, 'catalog', 'getAdminProductsById');
    expect(res.body).toEqual({
      id,
      category: 'raciones',
      name: 'Pulpo á feira',
      description: null,
      badge: null,
      channel: 'all',
      allergens_confirmed: true,
      photo: null,
      variants: [
        {
          id: expect.any(String),
          name: 'Media',
          price_cents: 1100,
          vat_rate_bp: 1000,
          translations: names('Half', 'Meia'),
        },
        {
          id: expect.any(String),
          name: 'Entera',
          price_cents: 1900,
          vat_rate_bp: 1000,
          translations: names('Full', 'Inteira'),
        },
      ],
      allergens: [{ code: 'moluscos', may_contain: false }],
      modifier_groups: [],
      translations: {
        gl: { name: 'Polbo á feira', description: null },
        en: { name: expect.any(String), description: null },
        pt: { name: expect.any(String), description: null },
      },
    });
  });

  it('shows the translations and the description that were saved', async () => {
    const id = await idOf(h, 'Pulpo á feira');
    await send(h, 'put', `/api/v1/translations/product/${id}`, {
      body: { locale: 'gl', fields: { name: 'Polbo', description: 'Con pementón' } },
    });
    await send(h, 'put', `/api/v1/translations/product/${id}`, { body: { locale: 'en', fields: { name: 'Octopus' } } });
    await send(h, 'patch', `/api/v1/products/${id}`, { body: { description: 'Con pimentón' } });
    const res = await detail(id);
    expect(res.body.translations).toEqual({
      gl: { name: 'Polbo', description: 'Con pementón' },
      en: { name: 'Octopus', description: null },
      pt: { name: expect.any(String), description: null },
    });
    expect(res.body.description).toBe('Con pimentón');
  });

  it('shows a hidden dish too, which the public menu does not', async () => {
    const created = await send(h, 'post', '/api/v1/products', {
      body: { category: 'postres', name: 'Flan', channel: 'hidden' },
    });
    const res = await detail(created.body.id as string);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ channel: 'hidden', allergens_confirmed: false, variants: [] });
  });

  it('gives the modifier groups in the order of the dish, also while it is hidden', async () => {
    const id = await idOf(h, 'Pulpo á feira');
    const saved = await send(h, 'put', `/api/v1/products/${id}/modifiers`, { body: { groups: [PUNTO, EXTRAS] } });
    expect(saved.status).toBe(200);
    await h.db.pool.query("UPDATE products SET channel_visibility = 'hidden' WHERE id = ?", [id]);
    const res = await detail(id);
    expectMatchesOpenApi(res, 'catalog', 'getAdminProductsById');
    expect(res.body.modifier_groups).toEqual(saved.body.groups);
    expect(res.body.modifier_groups.map((group: { name: string }) => group.name)).toEqual(['Punto', 'Extras']);
  });

  it('answers 404 for a dish that does not exist or belongs to another venue', async () => {
    expect((await detail('nope')).status).toBe(404);
    const id = await idOf(h, 'Pulpo á feira');
    await h.db.pool.query("UPDATE products SET venue_id = 'other' WHERE id = ?", [id]);
    expect((await detail(id)).status).toBe(404);
  });

  it('refuses an anonymous read and a read without the catalog permission', async () => {
    const id = await idOf(h, 'Pulpo á feira');
    expect((await detail(id, { anonymous: true })).status).toBe(401);
    expect((await detail(id, { perms: ['orders.view'] })).status).toBe(403);
  });
});
