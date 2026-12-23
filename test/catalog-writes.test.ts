import { expectEventMatches, expectMatchesOpenApi } from '@barpraza/testing';
import type { RowDataPacket } from 'mysql2';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type Harness, idOf, outboxPayloads, send, startHarness } from './support/harness.js';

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

const rows = async (sql: string, params: unknown[] = []) => (await h.db.pool.query<RowDataPacket[]>(sql, params))[0];
const categoryId = async (slug: string) =>
  String((await rows('SELECT id FROM categories WHERE slug = ?', [slug]))[0]?.['id']);
const actions = async () => (await outboxPayloads(h, 'audit.entry')).map((entry) => entry.data['action']);
const changedFields = async () => (await outboxPayloads(h, 'product.updated')).map((event) => event.data['fields']);

describe('POST /api/v1/categories', () => {
  it('creates a category, answers it and audits the change', async () => {
    const res = await send(h, 'post', '/api/v1/categories', { body: { slug: 'cocteles', name: 'Cócteles', sort: 4 } });
    expect(res.status).toBe(200);
    expectMatchesOpenApi(res, 'catalog', 'postCategories');
    expect(res.body).toMatchObject({ slug: 'cocteles', name: 'Cócteles', sort: 4, is_active: true });
    expect(await actions()).toContain('catalog.category_created');
  });

  it('keeps the order at zero when none is sent', async () => {
    const res = await send(h, 'post', '/api/v1/categories', { body: { slug: 'vinos', name: 'Vinos' } });
    expect(res.body.sort).toBe(0);
  });

  it('refuses a slug that is already in use', async () => {
    const res = await send(h, 'post', '/api/v1/categories', { body: { slug: 'raciones', name: 'Otra' } });
    expect(res.status).toBe(422);
    expectMatchesOpenApi(res, 'catalog', 'postCategories');
    expect(res.body.error.code).toBe('validation_error');
  });

  it.each(['Raciones', 'con espacios', "' OR 1=1 --", '../etc', 'x'.repeat(41), ''])(
    'refuses the slug %j',
    async (slug) => {
      const res = await send(h, 'post', '/api/v1/categories', { body: { slug, name: 'Nueva' } });
      expect(res.status).toBe(422);
    },
  );

  it.each([
    { slug: 'nueva', name: '' },
    { slug: 'nueva', name: 'x'.repeat(41) },
    { slug: 'nueva', name: 'Nueva', sort: 1000 },
    { slug: 'nueva', name: 'Nueva', hidden: true },
    { name: 'Sin slug' },
  ])('refuses the body %j', async (body) => {
    const res = await send(h, 'post', '/api/v1/categories', { body });
    expect(res.status).toBe(422);
  });

  it('answers 403 csrf without the CSRF pair and writes nothing', async () => {
    const res = await send(h, 'post', '/api/v1/categories', { csrf: false, body: { slug: 'nueva', name: 'Nueva' } });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('csrf');
    expect(await rows("SELECT id FROM categories WHERE slug = 'nueva'")).toEqual([]);
  });
});

describe('PATCH /api/v1/categories/{id}', () => {
  it('changes only the order and keeps the other fields', async () => {
    const id = await categoryId('bebidas');
    const res = await send(h, 'patch', `/api/v1/categories/${id}`, { body: { sort: 7 } });
    expect(res.body).toMatchObject({ name: 'Bebidas', sort: 7, is_active: true });
  });

  it('renames, reorders and hides a category', async () => {
    const id = await categoryId('bebidas');
    const res = await send(h, 'patch', `/api/v1/categories/${id}`, {
      body: { name: 'Bebidas frías', sort: 9, is_active: false },
    });
    expect(res.status).toBe(200);
    expectMatchesOpenApi(res, 'catalog', 'patchCategoriesById');
    expect(res.body).toMatchObject({ id, name: 'Bebidas frías', sort: 9, is_active: false });
    expect(await actions()).toContain('catalog.category_updated');
  });

  it('writes nothing when the values do not change', async () => {
    const id = await categoryId('bebidas');
    const before = (await actions()).length;
    const res = await send(h, 'patch', `/api/v1/categories/${id}`, { body: { name: 'Bebidas', sort: 3 } });
    expect(res.status).toBe(200);
    expect((await actions()).length).toBe(before);
  });

  it.each([{}, { slug: 'otro' }, { sort: -1 }, { is_active: 'no' }])('refuses the body %j', async (body) => {
    const id = await categoryId('bebidas');
    const res = await send(h, 'patch', `/api/v1/categories/${id}`, { body });
    expect(res.status).toBe(422);
    expectMatchesOpenApi(res, 'catalog', 'patchCategoriesById');
  });

  it('refuses every write without a staff session, before it reads the body', async () => {
    const id = await idOf(h, 'Pulpo á feira');
    const writes = [
      ['post', '/api/v1/categories', { name: 'Nueva' }],
      ['post', '/api/v1/products', { category: 'postres', name: 'Flan' }],
      ['patch', `/api/v1/products/${id}`, { name: 'Pulpo' }],
      ['put', `/api/v1/products/${id}/variants`, { variants: [{ name: 'Ración', price_cents: 900 }] }],
      ['put', `/api/v1/products/${id}/allergens`, { allergens: [] }],
      ['put', `/api/v1/products/${id}/pairings`, { product_ids: [] }],
      ['post', `/api/v1/products/${id}/archive`, {}],
    ] as const;
    for (const [method, url, body] of writes) {
      const res = await send(h, method, url, { anonymous: true, body, csrf: false });
      expect(res.status).toBe(401);
    }
  });

  it('answers 404 for an unknown category', async () => {
    const res = await send(h, 'patch', '/api/v1/categories/nope', { body: { name: 'X' } });
    expect(res.status).toBe(404);
    expectMatchesOpenApi(res, 'catalog', 'patchCategoriesById');
  });
});

describe('POST /api/v1/products', () => {
  it('creates a hidden dish in a category by its slug', async () => {
    const res = await send(h, 'post', '/api/v1/products', {
      body: { category: 'bocadillos', name: 'Bocadillo de lomo', channel: 'hidden' },
    });
    expect(res.status).toBe(200);
    expectMatchesOpenApi(res, 'catalog', 'postProducts');
    expect(res.body).toMatchObject({
      category: 'bocadillos',
      name: 'Bocadillo de lomo',
      channel: 'hidden',
      description: null,
    });
    const [event] = await outboxPayloads(h, 'product.updated');
    expectEventMatches(event, 'product.updated');
    expect(await actions()).toContain('catalog.product_created');
  });

  it('refuses a dish shown to all channels by default while its allergens are not saved', async () => {
    const res = await send(h, 'post', '/api/v1/products', {
      body: { category: 'bocadillos', name: 'Bocadillo de lomo' },
    });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('allergens_unconfirmed');
    expect(await actions()).not.toContain('catalog.product_created');
  });

  it('refuses a category that does not exist or is hidden', async () => {
    const hidden = await send(h, 'patch', `/api/v1/categories/${await categoryId('bebidas')}`, {
      body: { is_active: false },
    });
    expect(hidden.status).toBe(200);
    for (const category of ['nope', 'bebidas']) {
      const res = await send(h, 'post', '/api/v1/products', { body: { category, name: 'Plato' } });
      expect(res.status).toBe(422);
      expectMatchesOpenApi(res, 'catalog', 'postProducts');
    }
  });

  it.each([
    { name: '' },
    { name: 'x'.repeat(81) },
    { name: 'Plato', description: 'x'.repeat(501) },
    { name: 'Plato', badge: 'x'.repeat(21) },
    { name: 'Plato', channel: 'public' },
    { name: 'Plato', price_cents: 500 },
  ])('refuses the body %j', async (fields) => {
    const res = await send(h, 'post', '/api/v1/products', { body: { category: 'raciones', ...fields } });
    expect(res.status).toBe(422);
  });

  it('keeps the description and badge of a dish, and changes them when asked', async () => {
    const created = await send(h, 'post', '/api/v1/products', {
      body: { category: 'postres', name: 'Tarta de queso', description: 'Casera', badge: 'nuevo', channel: 'hidden' },
    });
    const id = created.body.id as string;
    const kept = await send(h, 'patch', `/api/v1/products/${id}`, { body: { name: 'Tarta de queso vasca' } });
    expect(kept.body).toMatchObject({ description: 'Casera', badge: 'nuevo' });
    const changed = await send(h, 'patch', `/api/v1/products/${id}`, { body: { description: null, badge: null } });
    expect(changed.body).toMatchObject({ description: null, badge: null });
  });

  it('keeps a hostile name as plain text', async () => {
    const name = `<img src=x onerror=alert(1)> ' OR 1=1 --`;
    const res = await send(h, 'post', '/api/v1/products', { body: { category: 'raciones', name, channel: 'hidden' } });
    expect(res.status).toBe(200);
    expect(res.body.name).toBe(name);
  });
});

describe('PATCH /api/v1/products/{id}', () => {
  it('changes the name and channel and reports only those fields', async () => {
    const id = await idOf(h, 'Pulpo á feira');
    const res = await send(h, 'patch', `/api/v1/products/${id}`, { body: { name: 'Pulpo a feira', channel: 'bar' } });
    expect(res.status).toBe(200);
    expectMatchesOpenApi(res, 'catalog', 'patchProductsById');
    expect(res.body).toMatchObject({ id, name: 'Pulpo a feira', channel: 'bar', category: 'raciones' });
    expect(await changedFields()).toEqual([['name', 'channel']]);
  });

  it('moves the dish to another category by its slug', async () => {
    const id = await idOf(h, 'Pimientos de Padrón');
    const res = await send(h, 'patch', `/api/v1/products/${id}`, { body: { category: 'postres' } });
    expect(res.body.category).toBe('postres');
    expect(await changedFields()).toEqual([['category']]);
  });

  it('writes nothing when the values do not change', async () => {
    const id = await idOf(h, 'Pulpo á feira');
    const res = await send(h, 'patch', `/api/v1/products/${id}`, { body: { name: 'Pulpo á feira' } });
    expect(res.status).toBe(200);
    expect(await changedFields()).toEqual([]);
  });

  it.each([{}, { price_cents: 1 }, { name: '' }])('refuses the body %j', async (body) => {
    const id = await idOf(h, 'Pulpo á feira');
    const res = await send(h, 'patch', `/api/v1/products/${id}`, { body });
    expect(res.status).toBe(422);
    expectMatchesOpenApi(res, 'catalog', 'patchProductsById');
  });

  it('refuses an unknown category slug', async () => {
    const id = await idOf(h, 'Pulpo á feira');
    const res = await send(h, 'patch', `/api/v1/products/${id}`, { body: { category: 'nope' } });
    expect(res.status).toBe(422);
  });

  it('answers 404 for an unknown dish and for a dish of another venue', async () => {
    const missing = await send(h, 'patch', '/api/v1/products/nope', { body: { name: 'X' } });
    expect(missing.status).toBe(404);
    expectMatchesOpenApi(missing, 'catalog', 'patchProductsById');

    const id = await idOf(h, 'Pulpo á feira');
    await h.db.pool.query("UPDATE products SET venue_id = 'other' WHERE id = ?", [id]);
    expect((await send(h, 'patch', `/api/v1/products/${id}`, { body: { name: 'X' } })).status).toBe(404);
  });
});

describe('PUT /api/v1/products/{id}/variants', () => {
  it('replaces the prices and keeps each price change in price_history', async () => {
    const id = await idOf(h, 'Pulpo á feira');
    const res = await send(h, 'put', `/api/v1/products/${id}/variants`, {
      body: {
        variants: [
          { name: 'Media', price_cents: 1200 },
          { name: 'Entera', price_cents: 1900 },
        ],
      },
    });
    expect(res.status).toBe(200);
    expectMatchesOpenApi(res, 'catalog', 'putProductsByIdVariants');
    expect(res.body.variants).toEqual([
      { name: 'Media', price_cents: 1200, vat_rate_bp: 1000 },
      { name: 'Entera', price_cents: 1900, vat_rate_bp: 1000 },
    ]);
    const history = await rows(
      'SELECT variant_name, old_price_cents, new_price_cents, changed_by FROM price_history WHERE product_id = ?',
      [id],
    );
    expect(history).toEqual([
      { variant_name: 'Media', old_price_cents: 1100, new_price_cents: 1200, changed_by: expect.any(String) },
    ]);
    expect(await changedFields()).toEqual([['variants']]);
  });

  it('sets the VAT rate, shows it on the menu and keeps it when a later change leaves it out', async () => {
    const id = await idOf(h, 'Pulpo á feira');
    const put = (variants: object[]) => send(h, 'put', `/api/v1/products/${id}/variants`, { body: { variants } });
    const rates = async () => {
      const menu = await send(h, 'get', '/api/v1/menu', { anonymous: true });
      expectMatchesOpenApi(menu, 'catalog', 'getMenu');
      const dishes = menu.body.categories.flatMap((category: { items: object[] }) => category.items) as {
        id: string;
        variants: { vat_rate_bp: number }[];
      }[];
      return dishes.find((dish) => dish.id === id)?.variants.map((variant) => variant.vat_rate_bp);
    };
    const res = await put([
      { name: 'Media', price_cents: 1100, vat_rate_bp: 2100 },
      { name: 'Entera', price_cents: 1900 },
    ]);
    expectMatchesOpenApi(res, 'catalog', 'putProductsByIdVariants');
    expect(await rates()).toEqual([2100, 1000]);
    expect(await rows('SELECT id FROM price_history')).toEqual([]);
    expect(await changedFields()).toEqual([['variants']]);
    await put([
      { name: 'Media', price_cents: 1200 },
      { name: 'Entera', price_cents: 1900 },
    ]);
    expect(await rates()).toEqual([2100, 1000]);
  });

  it('records a new variant with no old price', async () => {
    const id = await idOf(h, 'Pulpo á feira');
    await send(h, 'put', `/api/v1/products/${id}/variants`, {
      body: {
        variants: [
          { name: 'Media', price_cents: 1100 },
          { name: 'Entera', price_cents: 1900 },
          { name: 'Tapa', price_cents: 600 },
        ],
      },
    });
    const history = await rows(
      "SELECT old_price_cents, new_price_cents FROM price_history WHERE variant_name = 'Tapa'",
    );
    expect(history).toEqual([{ old_price_cents: null, new_price_cents: 600 }]);
  });

  it('writes nothing when the list is the same', async () => {
    const id = await idOf(h, 'Pulpo á feira');
    const res = await send(h, 'put', `/api/v1/products/${id}/variants`, {
      body: {
        variants: [
          { name: 'Media', price_cents: 1100 },
          { name: 'Entera', price_cents: 1900 },
        ],
      },
    });
    expect(res.status).toBe(200);
    expect(await rows('SELECT id FROM price_history')).toEqual([]);
    expect(await changedFields()).toEqual([]);
  });

  it.each([
    { variants: [] },
    {
      variants: [
        { name: 'Media', price_cents: 1 },
        { name: 'Media', price_cents: 2 },
      ],
    },
    { variants: [{ name: 'Media', price_cents: -1 }] },
    { variants: [{ name: 'Media', price_cents: 1.5 }] },
    { variants: [{ name: 'Media', price_cents: 1000001 }] },
    { variants: Array.from({ length: 11 }, (_, index) => ({ name: `V${index}`, price_cents: 100 })) },
    { variants: [{ name: 'Media', price_cents: '100' }] },
    { variants: [{ name: 'Media', price_cents: 100, vat_rate_bp: 400 }] },
    { variants: [{ name: 'Media', price_cents: 100, vat_rate_bp: '1000' }] },
  ])('refuses the variants %j', async (body) => {
    const id = await idOf(h, 'Pulpo á feira');
    const res = await send(h, 'put', `/api/v1/products/${id}/variants`, { body });
    expect(res.status).toBe(422);
    expectMatchesOpenApi(res, 'catalog', 'putProductsByIdVariants');
    expect(await rows('SELECT id FROM price_history')).toEqual([]);
  });

  it('answers 404 for an unknown dish', async () => {
    const res = await send(h, 'put', '/api/v1/products/nope/variants', {
      body: { variants: [{ name: 'Media', price_cents: 1 }] },
    });
    expect(res.status).toBe(404);
    expectMatchesOpenApi(res, 'catalog', 'putProductsByIdVariants');
  });
});

describe('PUT /api/v1/products/{id}/allergens', () => {
  it('sets the allergens with traces and audits the before and after', async () => {
    const id = await idOf(h, 'Pulpo á feira');
    const res = await send(h, 'put', `/api/v1/products/${id}/allergens`, {
      body: { allergens: [{ code: 'moluscos' }, { code: 'gluten', may_contain: true }] },
    });
    expect(res.status).toBe(200);
    expectMatchesOpenApi(res, 'catalog', 'putProductsByIdAllergens');
    expect(res.body.allergens).toEqual([
      { code: 'moluscos', may_contain: false },
      { code: 'gluten', may_contain: true },
    ]);
    expect(await changedFields()).toEqual([['allergens']]);
    const audit = (await outboxPayloads(h, 'audit.entry')).find(
      (entry) => entry.data['action'] === 'catalog.allergens_changed',
    );
    const detail = audit?.data['data'] as Record<string, string>;
    expect(detail['before']).toContain('moluscos');
    expect(detail['after']).toContain('gluten');
  });

  it('writes nothing when the same allergens come in another order', async () => {
    const id = await idOf(h, 'Croquetas de jamón');
    const before = await outboxPayloads(h, 'product.updated');
    await send(h, 'put', `/api/v1/products/${id}/allergens`, {
      body: { allergens: [{ code: 'huevo' }, { code: 'gluten' }, { code: 'soja' }] },
    });
    const same = await send(h, 'put', `/api/v1/products/${id}/allergens`, {
      body: { allergens: [{ code: 'soja' }, { code: 'gluten' }, { code: 'huevo' }] },
    });
    expect(same.status).toBe(200);
    expect((await outboxPayloads(h, 'product.updated')).length).toBe(before.length + 1);
  });

  it('clears the allergens when the list is empty', async () => {
    const id = await idOf(h, 'Pulpo á feira');
    const res = await send(h, 'put', `/api/v1/products/${id}/allergens`, { body: { allergens: [] } });
    expect(res.body.allergens).toEqual([]);
    expect(await rows('SELECT allergen_code FROM product_allergens WHERE product_id = ?', [id])).toEqual([]);
  });

  it.each([
    { allergens: [{ code: 'cafeina' }] },
    { allergens: [{ code: 'gluten' }, { code: 'gluten' }] },
    { allergens: [{ code: 'gluten', may_contain: 'yes' }] },
    { allergens: Array.from({ length: 15 }, () => ({ code: 'soja' })) },
  ])('refuses the allergens %j', async (body) => {
    const id = await idOf(h, 'Pulpo á feira');
    const res = await send(h, 'put', `/api/v1/products/${id}/allergens`, { body });
    expect(res.status).toBe(422);
    expectMatchesOpenApi(res, 'catalog', 'putProductsByIdAllergens');
  });

  it('answers 404 for an unknown dish', async () => {
    const res = await send(h, 'put', '/api/v1/products/nope/allergens', { body: { allergens: [] } });
    expect(res.status).toBe(404);
    expectMatchesOpenApi(res, 'catalog', 'putProductsByIdAllergens');
  });
});

describe('PUT /api/v1/products/{id}/pairings', () => {
  it('sets the dishes that go well with this one', async () => {
    const id = await idOf(h, 'Pulpo á feira');
    const other = await idOf(h, 'Tortilla de patatas');
    const res = await send(h, 'put', `/api/v1/products/${id}/pairings`, { body: { product_ids: [other] } });
    expect(res.status).toBe(200);
    expectMatchesOpenApi(res, 'catalog', 'putProductsByIdPairings');
    expect(res.body).toEqual({ id, pairs_with: [other] });
    expect(await changedFields()).toEqual([['pairings']]);
  });

  it('writes nothing when the same pairings are sent again', async () => {
    const id = await idOf(h, 'Pulpo á feira');
    const other = await idOf(h, 'Tortilla de patatas');
    await send(h, 'put', `/api/v1/products/${id}/pairings`, { body: { product_ids: [other] } });
    const again = await send(h, 'put', `/api/v1/products/${id}/pairings`, { body: { product_ids: [other] } });
    expect(again.body).toEqual({ id, pairs_with: [other] });
    expect(await changedFields()).toEqual([['pairings']]);
  });

  it('clears the pairings with an empty list', async () => {
    const id = await idOf(h, 'Pulpo á feira');
    const res = await send(h, 'put', `/api/v1/products/${id}/pairings`, { body: { product_ids: [] } });
    expect(res.body.pairs_with).toEqual([]);
  });

  it('refuses a dish paired with itself', async () => {
    const id = await idOf(h, 'Pulpo á feira');
    const res = await send(h, 'put', `/api/v1/products/${id}/pairings`, { body: { product_ids: [id] } });
    expect(res.status).toBe(422);
    expectMatchesOpenApi(res, 'catalog', 'putProductsByIdPairings');
  });

  it('refuses a dish that does not exist, belongs to another venue or is archived', async () => {
    const id = await idOf(h, 'Pulpo á feira');
    const foreign = await idOf(h, 'Tortilla de patatas');
    const archived = await idOf(h, 'Empanada de bonito');
    await h.db.pool.query("UPDATE products SET venue_id = 'other' WHERE id = ?", [foreign]);
    await h.db.pool.query('UPDATE products SET archived_at = NOW(3) WHERE id = ?', [archived]);
    for (const product_ids of [['nope'], [foreign], [archived], ['nope', await idOf(h, 'Croquetas de jamón')]]) {
      const res = await send(h, 'put', `/api/v1/products/${id}/pairings`, { body: { product_ids } });
      expect(res.status).toBe(422);
    }
  });

  it.each([{ product_ids: ['a', 'a'] }, { product_ids: [''] }])('refuses the pairings %j', async (body) => {
    const id = await idOf(h, 'Pulpo á feira');
    const res = await send(h, 'put', `/api/v1/products/${id}/pairings`, { body });
    expect(res.status).toBe(422);
  });

  it('refuses more than three pairings', async () => {
    const id = await idOf(h, 'Pulpo á feira');
    const paired = await Promise.all(
      ['Tortilla de patatas', 'Pimientos de Padrón', 'Croquetas de jamón', 'Empanada de bonito'].map((name) =>
        idOf(h, name),
      ),
    );
    const res = await send(h, 'put', `/api/v1/products/${id}/pairings`, { body: { product_ids: paired } });
    expect(res.status).toBe(422);
  });

  it('accepts up to three pairings', async () => {
    const id = await idOf(h, 'Pulpo á feira');
    const paired = await Promise.all(
      ['Tortilla de patatas', 'Pimientos de Padrón', 'Croquetas de jamón'].map((name) => idOf(h, name)),
    );
    const res = await send(h, 'put', `/api/v1/products/${id}/pairings`, { body: { product_ids: paired } });
    expect(res.status).toBe(200);
    expectMatchesOpenApi(res, 'catalog', 'putProductsByIdPairings');
  });

  it('answers 404 for an unknown dish', async () => {
    const res = await send(h, 'put', '/api/v1/products/nope/pairings', { body: { product_ids: [] } });
    expect(res.status).toBe(404);
    expectMatchesOpenApi(res, 'catalog', 'putProductsByIdPairings');
  });
});

describe('POST /api/v1/products/{id}/archive', () => {
  it('archives the dish, hides it from the admin list and reports it', async () => {
    const id = await idOf(h, 'Empanada de bonito');
    const res = await send(h, 'post', `/api/v1/products/${id}/archive`);
    expect(res.status).toBe(200);
    expectMatchesOpenApi(res, 'catalog', 'postProductsByIdArchive');
    expect(res.body).toEqual({ id, archived: true });
    const list = await send(h, 'get', '/api/v1/admin/products', { perms: ['orders.view'] });
    expect(list.body.items.map((item: { id: string }) => item.id)).not.toContain(id);
    expect(await changedFields()).toEqual([['archived']]);
  });

  it('answers 404 when the dish is already archived or unknown', async () => {
    const id = await idOf(h, 'Empanada de bonito');
    await send(h, 'post', `/api/v1/products/${id}/archive`);
    const again = await send(h, 'post', `/api/v1/products/${id}/archive`);
    expect(again.status).toBe(404);
    expectMatchesOpenApi(again, 'catalog', 'postProductsByIdArchive');
    expect((await send(h, 'post', '/api/v1/products/nope/archive')).status).toBe(404);
  });
});

describe('catalog writes need the catalog.manage permission', () => {
  it.each([
    ['post', '/api/v1/categories', { slug: 'nueva', name: 'Nueva' }],
    ['patch', '/api/v1/categories/x', { name: 'Nueva' }],
    ['post', '/api/v1/products', { category: 'raciones', name: 'Plato' }],
    ['put', '/api/v1/products/x/allergens', { allergens: [] }],
  ] as const)('refuses %s %s with another permission', async (method, url, body) => {
    const res = await send(h, method, url, { perms: ['orders.view'], body });
    expect(res.status).toBe(403);
  });
});
