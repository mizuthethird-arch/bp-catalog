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
    expect(res.headers['cache-control']).toBe('public, max-age=60');
    expect(res.headers['etag']).toMatch(/^W\//);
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
    const [croquetas] = itemsOf(res.body, 'raciones').filter((item) => item.name === 'Croquetas de xamón');
    expect(croquetas?.allergens.map((allergen) => allergen.name)).toEqual(['Cereais con glute', 'Ovos', 'Leite']);
  });

  it('answers 304 when the browser already holds the same menu', async () => {
    const first = await menu();
    const again = await send(h, 'get', '/api/v1/menu', {
      anonymous: true,
      headers: { 'If-None-Match': first.headers['etag'] as string },
    });
    expect(again.status).toBe(304);
  });

  it('changes the ETag as soon as a dish changes, with no cache to clear', async () => {
    const before = (await menu()).headers['etag'];
    await h.db.pool.query("UPDATE products SET is_available = 0 WHERE name = 'Pulpo á feira'");
    const after = (await menu()).headers['etag'];
    expect(after).not.toBe(before);
  });

  it('leaves out the dishes that contain or may contain the allergens asked', async () => {
    const res = await menu('?exclude_allergens=moluscos,gluten');
    expect(res.status).toBe(200);
    expectMatchesOpenApi(res, 'catalog', 'getMenu');
    const names = res.body.categories.flatMap((category: { items: MenuItem[] }) =>
      category.items.map((item) => item.name),
    );
    expect(names).toContain('Tortilla de patatas');
    expect(names).not.toContain('Pulpo á feira');
    expect(names).not.toContain('Croquetas de jamón');
  });

  it('leaves an excluded dish out of the pairings too', async () => {
    const pulpo = await idOf(h, 'Pulpo á feira');
    const croquetas = await idOf(h, 'Croquetas de jamón');
    await h.db.pool.query('INSERT INTO product_pairings (product_id, paired_product_id) VALUES (?, ?)', [
      pulpo,
      croquetas,
    ]);
    const [item] = itemsOf((await menu('?exclude_allergens=gluten')).body, 'raciones');
    expect(item?.pairs_with).not.toContain(croquetas);
  });

  it.each(['?locale=fr', '?locale=', '?locale=ES', '?locale=es&locale=gl', '?exclude_allergens=nueces'])(
    'refuses the query %s',
    async (query) => {
      const res = await menu(query);
      expect(res.status).toBe(422);
      expectMatchesOpenApi(res, 'catalog', 'getMenu');
    },
  );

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
      body: { category: 'postres', name: 'Flan', description: 'De huevo', badge: 'casero', channel: 'hidden' },
    });
    const id = created.body.id as string;
    await send(h, 'put', `/api/v1/products/${id}/allergens`, { body: { allergens: [] } });
    await send(h, 'patch', `/api/v1/products/${id}`, { body: { channel: 'all' } });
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

describe('GET /api/v1/products/{id}', () => {
  it('answers a public dish with its allergens, prices and pairings, without a session', async () => {
    const pulpo = await idOf(h, 'Pulpo á feira');
    const tortilla = await idOf(h, 'Tortilla de patatas');
    await h.db.pool.query('INSERT INTO product_pairings (product_id, paired_product_id) VALUES (?, ?)', [
      pulpo,
      tortilla,
    ]);
    const res = await send(h, 'get', `/api/v1/products/${pulpo}`, { anonymous: true });
    expect(res.status).toBe(200);
    expectMatchesOpenApi(res, 'catalog', 'getProductsById');
    expect(res.headers['cache-control']).toBe('public, max-age=60');
    expect(res.body).toMatchObject({
      id: pulpo,
      name: 'Pulpo á feira',
      prices_cents: [1100, 1900],
      allergens: [{ code: 'moluscos', name: 'Moluscos', may_contain: false }],
      pairs_with: [tortilla],
    });
  });

  it('names each variant by its id, so a cart line can point at it', async () => {
    const pulpo = await idOf(h, 'Pulpo á feira');
    const [rows] = await h.db.pool.query(
      'SELECT id, name FROM product_variants WHERE product_id = ? ORDER BY sort, price_cents',
      [pulpo],
    );
    const res = await send(h, 'get', `/api/v1/products/${pulpo}`, { anonymous: true });
    expect(res.body.variants.map((variant: { id: string; name: string }) => [variant.id, variant.name])).toEqual(
      (rows as { id: string; name: string }[]).map((row) => [row.id, row.name]),
    );
  });

  it('answers 404 for a dish the menu does not show', async () => {
    const hidden = await idOf(h, 'Pimientos de Padrón');
    const archived = await idOf(h, 'Empanada de bonito');
    await h.db.pool.query("UPDATE products SET channel_visibility = 'hidden' WHERE id = ?", [hidden]);
    await h.db.pool.query('UPDATE products SET archived_at = NOW(3) WHERE id = ?', [archived]);
    for (const id of [hidden, archived, 'nope']) {
      const res = await send(h, 'get', `/api/v1/products/${id}`, { anonymous: true });
      expect(res.status).toBe(404);
      expectMatchesOpenApi(res, 'catalog', 'getProductsById');
    }
  });
});
