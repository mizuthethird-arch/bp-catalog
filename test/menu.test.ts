import { expectMatchesOpenApi } from '@barpraza/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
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

type MenuItem = {
  id: string;
  name: string;
  is_available: boolean;
  allergens: { code: string; name: string }[];
  pairs_with: string[];
};
const menu = async (query = '') => send(h, 'get', `/api/v1/menu${query}`, { anonymous: true });
const itemsOf = (body: { categories: { slug: string; items: MenuItem[] }[] }, slug: string) =>
  body.categories.find((category) => category.slug === slug)?.items ?? [];

describe('GET /api/v1/menu', () => {
  it('answers the active categories with their dishes, in Spanish by default, without a session', async () => {
    const res = await menu();
    expect(res.status).toBe(200);
    expectMatchesOpenApi(res, 'catalog', 'getMenu');
    expect(res.headers['cache-control']).toBe('no-cache');
    expect(res.body.categories.map((category: { slug: string }) => category.slug)).toEqual([
      'raciones',
      'bocadillos',
      'postres',
      'bebidas',
    ]);
    const [pulpo] = itemsOf(res.body, 'raciones');
    expect(pulpo).toMatchObject({
      name: 'Pulpo á feira',
      prices_cents: [1100, 1900],
      is_available: true,
      sold_out_reason: null,
    });
    expect(pulpo?.allergens).toEqual([{ code: 'moluscos', name: 'Moluscos', may_contain: false }]);
  });

  it('names the allergens in Galician when asked', async () => {
    const res = await menu('?locale=gl');
    expect(res.status).toBe(200);
    expectMatchesOpenApi(res, 'catalog', 'getMenu');
    const [croquetas] = itemsOf(res.body, 'raciones').filter((item) => item.name === 'Croquetas de jamón');
    expect(croquetas?.allergens.map((allergen) => allergen.name)).toEqual(['Cereais con glute', 'Ovos', 'Leite']);
  });

  it.each(['?locale=en', '?locale=', '?locale=ES', '?locale=es&locale=gl'])('refuses the query %s', async (query) => {
    const res = await menu(query);
    expect(res.status).toBe(422);
    expectMatchesOpenApi(res, 'catalog', 'getMenu');
  });

  it('shows the dishes of the app and of all channels only, and not the archived ones', async () => {
    await h.db.pool.query("UPDATE products SET channel_visibility = 'bar' WHERE name = 'Tortilla de patatas'");
    await h.db.pool.query("UPDATE products SET channel_visibility = 'hidden' WHERE name = 'Pimientos de Padrón'");
    await h.db.pool.query("UPDATE products SET archived_at = NOW(3) WHERE name = 'Empanada de bonito'");
    const names = (await menu()).body.categories.flatMap((category: { items: MenuItem[] }) =>
      category.items.map((item) => item.name),
    );
    expect(names).toContain('Pulpo á feira');
    expect(names).not.toContain('Tortilla de patatas');
    expect(names).not.toContain('Pimientos de Padrón');
    expect(names).not.toContain('Empanada de bonito');
  });

  it('keeps a sold-out dish on the menu, marked unavailable', async () => {
    const id = await idOf(h, 'Pulpo á feira');
    await send(h, 'patch', `/api/v1/products/${id}/availability`, {
      perms: ['products.soldout'],
      body: { is_available: false, reason: 'agotado' },
    });
    const [pulpo] = itemsOf((await menu()).body, 'raciones');
    expect(pulpo).toMatchObject({ is_available: false, sold_out_reason: 'agotado' });
  });

  it('leaves out a category that is hidden', async () => {
    await h.db.pool.query("UPDATE categories SET is_active = 0 WHERE slug = 'raciones'");
    const slugs = (await menu()).body.categories.map((category: { slug: string }) => category.slug);
    expect(slugs).not.toContain('raciones');
  });

  it('shows the description and badge of a dish, and an empty price list when it has no variants', async () => {
    const created = await send(h, 'post', '/api/v1/products', {
      body: { category: 'postres', name: 'Flan', description: 'De huevo', badge: 'casero' },
    });
    const [flan] = itemsOf((await menu()).body, 'postres');
    expect(flan).toMatchObject({ id: created.body.id, description: 'De huevo', badge: 'casero', prices_cents: [] });
  });

  it('lists only the pairings that are on the menu', async () => {
    const pulpo = await idOf(h, 'Pulpo á feira');
    const tortilla = await idOf(h, 'Tortilla de patatas');
    const padron = await idOf(h, 'Pimientos de Padrón');
    await h.db.pool.query("UPDATE products SET channel_visibility = 'hidden' WHERE id = ?", [padron]);
    await h.db.pool.query('INSERT INTO product_pairings (product_id, paired_product_id) VALUES (?, ?), (?, ?)', [
      pulpo,
      tortilla,
      pulpo,
      padron,
    ]);
    const [item] = itemsOf((await menu()).body, 'raciones');
    expect(item?.pairs_with).toEqual([tortilla]);
  });
});
