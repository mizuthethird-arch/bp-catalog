import { expectMatchesOpenApi } from '@barpraza/testing';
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

interface MenuDish {
  id: string;
  name: string;
  description: string | null;
  variants: { name: string; price_cents: number }[];
}

const menu = async (locale: string) => {
  const res = await send(h, 'get', `/api/v1/menu?locale=${locale}`, { anonymous: true });
  expect(res.status).toBe(200);
  return res.body.categories as { slug: string; name: string; items: MenuDish[] }[];
};
const dish = async (locale: string, name: string) =>
  (await menu(locale)).flatMap((category) => category.items).find((item) => item.id === name);

const put = (entity: string, id: string, body: unknown, options = {}) =>
  send(h, 'put', `/api/v1/translations/${entity}/${id}`, { body, ...options });

const categoryId = async (slug: string) => {
  const [rows] = await h.db.pool.query<RowDataPacket[]>('SELECT id FROM categories WHERE slug = ?', [slug]);
  return String(rows[0]?.['id']);
};
const variantId = async (productId: string, name: string) => {
  const [rows] = await h.db.pool.query<RowDataPacket[]>(
    'SELECT id FROM product_variants WHERE product_id = ? AND name = ?',
    [productId, name],
  );
  return String(rows[0]?.['id']);
};

describe('PUT /api/v1/translations/product/{id}', () => {
  it('stores the name and the description of a dish in one locale and answers every translation of it', async () => {
    const id = await idOf(h, 'Pulpo á feira');
    const res = await put('product', id, { locale: 'en', fields: { name: 'Galician octopus', description: 'Boiled' } });
    expect(res.status).toBe(200);
    expectMatchesOpenApi(res, 'catalog', 'putTranslationsByEntityById');
    expect(res.body).toEqual({
      id,
      entity: 'product',
      translations: {
        gl: { name: 'Polbo á feira', description: null },
        en: { name: 'Galician octopus', description: 'Boiled' },
        pt: { name: expect.any(String), description: null },
      },
    });
  });

  it('shows each field in the locale asked for and falls back to Spanish field by field', async () => {
    const id = await idOf(h, 'Pulpo á feira');
    await send(h, 'patch', `/api/v1/products/${id}`, { body: { description: 'Cocido' } });
    await put('product', id, { locale: 'gl', fields: { description: 'Cocido en cobre' } });
    await put('product', id, { locale: 'en', fields: { name: '' } });
    const gl = await dish('gl', id);
    expect(gl).toMatchObject({ name: 'Polbo á feira', description: 'Cocido en cobre' });
    const en = await dish('en', id);
    expect(en).toMatchObject({ name: 'Pulpo á feira', description: 'Cocido' });
    expect(await dish('es', id)).toMatchObject({ name: 'Pulpo á feira', description: 'Cocido' });
  });

  it('changes a text and deletes it when the value is empty, so the Spanish text shows again', async () => {
    const id = await idOf(h, 'Pulpo á feira');
    await put('product', id, { locale: 'en', fields: { name: 'Octopus' } });
    const changed = await put('product', id, { locale: 'en', fields: { name: 'Galician octopus' } });
    expect(changed.body.translations.en.name).toBe('Galician octopus');
    const deleted = await put('product', id, { locale: 'en', fields: { name: '' } });
    expect(deleted.body.translations.en.name).toBeNull();
    expect((await dish('en', id))?.name).toBe('Pulpo á feira');
  });

  it('keeps a hostile text as plain text', async () => {
    const id = await idOf(h, 'Pulpo á feira');
    const name = `<img src=x onerror=alert(1)> ' OR 1=1 --`;
    const res = await put('product', id, { locale: 'en', fields: { name } });
    expect(res.body.translations.en.name).toBe(name);
  });

  it('announces product.updated and audits the change', async () => {
    const id = await idOf(h, 'Pulpo á feira');
    await put('product', id, { locale: 'pt', fields: { name: 'Polvo' } });
    const updated = await outboxPayloads(h, 'product.updated');
    expect(updated.at(-1)?.data).toMatchObject({ product_id: id, fields: ['pt.name'] });
    expect((await outboxPayloads(h, 'audit.entry')).at(-1)?.data).toMatchObject({
      action: 'catalog.translations_changed',
    });
  });
});

describe('PUT /api/v1/translations for the other entities', () => {
  it('translates the name of a category on the public menu and the admin list', async () => {
    const id = await categoryId('raciones');
    const res = await put('category', id, { locale: 'gl', fields: { name: 'Racións' } });
    expect(res.status).toBe(200);
    expect(res.body.translations.gl).toEqual({ name: 'Racións' });
    expect((await menu('gl')).find((category) => category.slug === 'raciones')?.name).toBe('Racións');
    expect((await menu('es')).find((category) => category.slug === 'raciones')?.name).toBe('Raciones');
    const list = await send(h, 'get', '/api/v1/admin/products', { perms: ['orders.view'] });
    expect(list.body.categories.find((category: { id: string }) => category.id === id).translations.gl.name).toBe(
      'Racións',
    );
    expectMatchesOpenApi(list, 'catalog', 'getAdminProducts');
  });

  it('translates the name of a variant, and keeps it when the prices are saved again', async () => {
    const id = await idOf(h, 'Pulpo á feira');
    const media = await variantId(id, 'Media');
    await put('variant', media, { locale: 'gl', fields: { name: 'Media ración' } });
    expect((await dish('gl', id))?.variants[0]).toEqual({
      id: media,
      name: 'Media ración',
      price_cents: 1100,
      vat_rate_bp: 1000,
      offers: [],
    });
    await send(h, 'put', `/api/v1/products/${id}/variants`, {
      body: {
        variants: [
          { name: 'Media', price_cents: 1200 },
          { name: 'Entera', price_cents: 1900 },
        ],
      },
    });
    expect(await variantId(id, 'Media')).toBe(media);
    expect((await dish('gl', id))?.variants[0]).toEqual({
      id: media,
      name: 'Media ración',
      price_cents: 1200,
      vat_rate_bp: 1000,
      offers: [],
    });
    const detail = await send(h, 'get', `/api/v1/admin/products/${id}`);
    expectMatchesOpenApi(detail, 'catalog', 'getAdminProductsById');
    expect(detail.body.variants[0].translations.gl.name).toBe('Media ración');
  });

  it('deletes the translations of a variant that is removed', async () => {
    const id = await idOf(h, 'Pulpo á feira');
    const entera = await variantId(id, 'Entera');
    await put('variant', entera, { locale: 'gl', fields: { name: 'Enteira' } });
    await send(h, 'put', `/api/v1/products/${id}/variants`, {
      body: { variants: [{ name: 'Media', price_cents: 1100 }] },
    });
    const [rows] = await h.db.pool.query<RowDataPacket[]>(
      "SELECT 1 FROM translations WHERE entity = 'variant' AND entity_id = ?",
      [entera],
    );
    expect(rows).toHaveLength(0);
  });
});

describe('PUT /api/v1/translations refusals', () => {
  it.each([
    ['product', { locale: 'fr', fields: { name: 'Poulpe' } }],
    ['product', { locale: 'es', fields: { name: 'Pulpo' } }],
    ['product', { locale: 'en', fields: {} }],
    ['product', { locale: 'en' }],
    ['product', { locale: 'en', fields: { name: 'x'.repeat(81) } }],
    ['product', { locale: 'en', fields: { description: 'x'.repeat(501) } }],
    ['product', { locale: 'en', fields: { price: 'x' } }],
    ['product', { locale: 'en', fields: { note: 'Hoy' } }],
    ['category', { locale: 'en', fields: { description: 'x' } }],
    ['category', { locale: 'en', fields: { name: 'x'.repeat(41) } }],
    ['variant', { locale: 'en', fields: { description: 'x' } }],
    ['daily_feature', { locale: 'en', fields: { name: 'x' } }],
    ['products', { locale: 'en', fields: { name: 'x' } }],
    ['product', { locale: 'en', fields: { name: 'x' }, extra: 1 }],
    ['product', { locale: 'en', fields: 'Galician octopus' }],
    ['product', {}],
  ])('refuses %s with %j', async (entity, body) => {
    const id = await idOf(h, 'Pulpo á feira');
    const res = await put(entity, id, body);
    expect(res.status).toBe(422);
    expectMatchesOpenApi(res, 'catalog', 'putTranslationsByEntityById');
  });

  it('answers 404 for an entity that does not exist, for each kind of entity', async () => {
    for (const entity of ['category', 'product', 'variant', 'daily_feature']) {
      const res = await put(entity, 'nope', {
        locale: 'en',
        fields: { [entity === 'daily_feature' ? 'note' : 'name']: 'X' },
      });
      expect(res.status).toBe(404);
      expectMatchesOpenApi(res, 'catalog', 'putTranslationsByEntityById');
    }
  });

  it('refuses an anonymous write and a write without catalog.manage', async () => {
    const id = await idOf(h, 'Pulpo á feira');
    const body = { locale: 'en', fields: { name: 'Octopus' } };
    expect((await put('product', id, body, { anonymous: true })).status).toBe(401);
    expect((await put('product', id, body, { perms: ['orders.view'] })).status).toBe(403);
    expect((await put('product', id, body, { csrf: false })).status).toBe(403);
  });
});

describe('GET /api/v1/menu with the locales en and pt', () => {
  it('accepts en and pt as locales of the public menu', async () => {
    expect((await send(h, 'get', '/api/v1/menu?locale=en', { anonymous: true })).status).toBe(200);
    expect((await send(h, 'get', '/api/v1/menu?locale=pt', { anonymous: true })).status).toBe(200);
  });
});
