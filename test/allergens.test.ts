import { expectMatchesOpenApi } from '@barpraza/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ALLERGEN_CODES } from '../src/domain/catalog-values.js';
import { type Harness, idOf, send, startHarness } from './support/harness.js';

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

describe('GET /api/v1/allergens', () => {
  it('lists the 14 EU allergens with Spanish and Galician names, without a session', async () => {
    const res = await send(h, 'get', '/api/v1/allergens', { anonymous: true });
    expect(res.status).toBe(200);
    expectMatchesOpenApi(res, 'catalog', 'getAllergens');
    expect(res.body.allergens.map((item: { code: string }) => item.code)).toEqual([...ALLERGEN_CODES]);
    expect(res.body.allergens).toHaveLength(14);
    expect(res.body.allergens[0]).toEqual({
      code: 'gluten',
      name_es: 'Cereales con gluten',
      name_gl: 'Cereais con glute',
    });
    expect(res.body.allergens.at(-1)).toEqual({ code: 'moluscos', name_es: 'Moluscos', name_gl: 'Moluscos' });
    expect(res.headers['cache-control']).toBe('public, max-age=3600');
  });
});

describe('GET /api/v1/admin/products allergens_confirmed', () => {
  const list = () => send(h, 'get', '/api/v1/admin/products', { perms: ['orders.view'] });

  it('marks a dish whose allergens were never saved, so the dashboard shows Alérgenos sin confirmar', async () => {
    const created = await send(h, 'post', '/api/v1/products', {
      body: { category: 'postres', name: 'Flan nuevo', channel: 'hidden' },
    });
    const before = await list();
    expectMatchesOpenApi(before, 'catalog', 'getAdminProducts');
    const item = (id: string) => before.body.items.find((dish: { id: string }) => dish.id === id);
    expect(item(created.body.id).allergens_confirmed).toBe(false);
    expect(item(await idOf(h, 'Pulpo á feira')).allergens_confirmed).toBe(true);

    await send(h, 'put', `/api/v1/products/${created.body.id}/allergens`, { body: { allergens: [] } });
    const after = await list();
    expect(after.body.items.find((dish: { id: string }) => dish.id === created.body.id).allergens_confirmed).toBe(true);
  });

  it('answers 409 allergens_unconfirmed when such a dish is made visible', async () => {
    const created = await send(h, 'post', '/api/v1/products', {
      body: { category: 'postres', name: 'Flan nuevo', channel: 'hidden' },
    });
    const res = await send(h, 'patch', `/api/v1/products/${created.body.id}`, { body: { channel: 'all' } });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('allergens_unconfirmed');
  });
});
