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

const today = (query = '') => send(h, 'get', `/api/v1/menu/today${query}`, { anonymous: true });
const set = (body: unknown, options = {}) => send(h, 'put', '/api/v1/daily-features', { body, ...options });
const idsOf = (features: { dish: { id: string } }[]) => features.map((feature) => feature.dish.id);

describe('PUT /api/v1/daily-features', () => {
  it('sets the three kinds for the business date of now and Hoy en la barra shows them in order', async () => {
    const pulpo = await idOf(h, 'Pulpo á feira');
    const tortilla = await idOf(h, 'Tortilla de patatas');
    const padron = await idOf(h, 'Pimientos de Padrón');
    const flan = await idOf(h, 'Flan casero');
    const res = await set({
      items: [
        { kind: 'plato_del_dia', product_id: pulpo, note: 'Con cachelos' },
        { kind: 'temporada', product_id: padron },
        { kind: 'temporada', product_id: tortilla },
        { kind: 'de_la_casa', product_id: flan, note: null },
      ],
    });
    expect(res.status).toBe(200);
    expectMatchesOpenApi(res, 'catalog', 'putDailyFeatures');
    expect(res.body.date).toBe('2026-12-07');

    const menu = await today();
    expect(menu.status).toBe(200);
    expectMatchesOpenApi(menu, 'catalog', 'getMenuToday');
    expect(menu.body.date).toBe('2026-12-07');
    expect(menu.body.plato_del_dia).toMatchObject({ note: 'Con cachelos', dish: { id: pulpo } });
    expect(idsOf(menu.body.temporada)).toEqual([padron, tortilla]);
    expect(idsOf(menu.body.de_la_casa)).toEqual([flan]);
    expect(menu.body.de_la_casa[0].note).toBeNull();
  });

  it('replaces the picks of that day only, so an empty list clears it and other days stay', async () => {
    const pulpo = await idOf(h, 'Pulpo á feira');
    await set({ date: '2026-12-08', items: [{ kind: 'plato_del_dia', product_id: pulpo }] });
    await set({ items: [{ kind: 'plato_del_dia', product_id: pulpo }] });
    await set({ items: [] });
    expect((await today()).body.plato_del_dia).toBeNull();
    expect((await today('?date=2026-12-08')).body.plato_del_dia.dish.id).toBe(pulpo);
  });

  it('flags a sold-out dish in Hoy en la barra', async () => {
    const pulpo = await idOf(h, 'Pulpo á feira');
    await set({ items: [{ kind: 'plato_del_dia', product_id: pulpo }] });
    await send(h, 'patch', `/api/v1/products/${pulpo}/availability`, {
      body: { is_available: false, reason: 'agotado' },
      perms: ['products.soldout'],
    });
    expect((await today()).body.plato_del_dia.dish).toMatchObject({ is_available: false, sold_out_reason: 'agotado' });
  });

  it('does not show a chosen dish that the public menu hides', async () => {
    const pulpo = await idOf(h, 'Pulpo á feira');
    await set({
      items: [
        { kind: 'plato_del_dia', product_id: pulpo },
        { kind: 'temporada', product_id: await idOf(h, 'Flan casero') },
      ],
    });
    await send(h, 'patch', `/api/v1/products/${pulpo}`, { body: { channel: 'hidden' } });
    const menu = await today();
    expect(menu.body.plato_del_dia).toBeNull();
    expect(menu.body.temporada).toHaveLength(1);
  });

  it('keeps the translated note of a dish that stays and drops the one of a dish that leaves', async () => {
    const pulpo = await idOf(h, 'Pulpo á feira');
    const flan = await idOf(h, 'Flan casero');
    await set({
      items: [
        { kind: 'plato_del_dia', product_id: pulpo, note: 'Hoy' },
        { kind: 'temporada', product_id: flan },
      ],
    });
    const admin = await send(h, 'get', '/api/v1/admin/daily-features');
    const featureId = admin.body.items.find((item: { product_id: string }) => item.product_id === pulpo).id;
    const flanFeature = admin.body.items.find((item: { product_id: string }) => item.product_id === flan).id;
    await send(h, 'put', `/api/v1/translations/daily_feature/${featureId}`, {
      body: { locale: 'gl', fields: { note: 'Hoxe' } },
    });
    await send(h, 'put', `/api/v1/translations/daily_feature/${flanFeature}`, {
      body: { locale: 'gl', fields: { note: 'Sobremesa' } },
    });
    await set({ items: [{ kind: 'de_la_casa', product_id: pulpo, note: 'Hoy' }] });

    expect((await today('?locale=gl')).body.de_la_casa[0].note).toBe('Hoxe');
    expect((await today('?locale=es')).body.de_la_casa[0].note).toBe('Hoy');
    const [rows] = await h.db.pool.query<RowDataPacket[]>(
      "SELECT entity_id FROM translations WHERE entity = 'daily_feature'",
    );
    expect(rows.map((row) => row['entity_id'])).toEqual([featureId]);
  });

  it('announces product.updated for every dish that enters or leaves the day', async () => {
    const pulpo = await idOf(h, 'Pulpo á feira');
    const flan = await idOf(h, 'Flan casero');
    await set({ items: [{ kind: 'plato_del_dia', product_id: pulpo }] });
    await set({ items: [{ kind: 'plato_del_dia', product_id: flan }] });
    const ids = (await outboxPayloads(h, 'product.updated')).map((row) => row.data['product_id']);
    expect([...ids].sort()).toEqual([pulpo, pulpo, flan].sort());
  });

  it.each([
    { items: [{ kind: 'plato_del_dia', product_id: 'nope' }] },
    { items: [{ kind: 'special', product_id: 'x' }] },
    { items: [], extra: true },
    { items: [], date: '2026-02-30' },
    { items: [], date: 'tomorrow' },
    { items: [{ kind: 'temporada', product_id: 'x', note: 'n'.repeat(121) }] },
    { items: Array.from({ length: 14 }, (_, index) => ({ kind: 'temporada', product_id: `dish-${index}` })) },
    {},
  ])('refuses the body %j', async (body) => {
    const res = await set(body);
    expect(res.status).toBe(422);
    expectMatchesOpenApi(res, 'catalog', 'putDailyFeatures');
  });

  it('refuses the same dish twice in a day, two plato del día and seven of one kind', async () => {
    const dishes = await Promise.all(
      ['Pulpo á feira', 'Flan casero', 'Torrija', 'Café', 'Agua mineral', 'Vino de la casa', 'Zumo de naranja'].map(
        (name) => idOf(h, name),
      ),
    );
    const [pulpo, flan] = dishes as [string, string];
    expect(
      (
        await set({
          items: [
            { kind: 'temporada', product_id: pulpo },
            { kind: 'de_la_casa', product_id: pulpo },
          ],
        })
      ).status,
    ).toBe(422);
    expect(
      (
        await set({
          items: [
            { kind: 'plato_del_dia', product_id: pulpo },
            { kind: 'plato_del_dia', product_id: flan },
          ],
        })
      ).status,
    ).toBe(422);
    const seven = dishes.map((product_id) => ({ kind: 'temporada', product_id }));
    expect((await set({ items: seven })).status).toBe(422);
    expect((await set({ items: seven.slice(0, 6) })).status).toBe(200);
  });

  it('refuses an anonymous write and a write without catalog.manage', async () => {
    expect((await set({ items: [] }, { anonymous: true })).status).toBe(401);
    expect((await set({ items: [] }, { perms: ['orders.view'] })).status).toBe(403);
  });
});

describe('GET /api/v1/menu/today', () => {
  it('keeps Friday as the business date at 01:30 on Saturday, and moves to Saturday at 06:00', async () => {
    h.clock.now = new Date('2026-12-12T00:30:00Z');
    expect((await today()).body.date).toBe('2026-12-11');
    h.clock.now = new Date('2026-12-12T04:59:00Z');
    expect((await today()).body.date).toBe('2026-12-11');
    h.clock.now = new Date('2026-12-12T05:00:00Z');
    expect((await today()).body.date).toBe('2026-12-12');
  });

  it('writes the features of a day set at 01:30 on Saturday on Friday', async () => {
    h.clock.now = new Date('2026-12-12T00:30:00Z');
    const pulpo = await idOf(h, 'Pulpo á feira');
    expect((await set({ items: [{ kind: 'plato_del_dia', product_id: pulpo }] })).body.date).toBe('2026-12-11');
    expect((await today()).body.plato_del_dia.dish.id).toBe(pulpo);
  });

  it.each(['?locale=fr', '?date=2026-13-01', '?date=x', '?other=1'])('refuses the query %s', async (query) => {
    const res = await today(query);
    expect(res.status).toBe(422);
    expectMatchesOpenApi(res, 'catalog', 'getMenuToday');
  });

  it('is public and cached like the menu', async () => {
    const res = await today();
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('public, max-age=60');
  });
});

describe('GET /api/v1/admin/daily-features', () => {
  it('gives the saved features with ids, notes and translations, hidden dishes included', async () => {
    const pulpo = await idOf(h, 'Pulpo á feira');
    await set({ items: [{ kind: 'plato_del_dia', product_id: pulpo, note: 'Hoy' }] });
    await send(h, 'patch', `/api/v1/products/${pulpo}`, { body: { channel: 'hidden' } });
    const res = await send(h, 'get', '/api/v1/admin/daily-features?date=2026-12-07');
    expect(res.status).toBe(200);
    expectMatchesOpenApi(res, 'catalog', 'getAdminDailyFeatures');
    expect(res.body.items[0]).toMatchObject({
      kind: 'plato_del_dia',
      product_id: pulpo,
      product_name: 'Pulpo á feira',
      note: 'Hoy',
    });
    expect(res.body.items[0].translations.gl).toEqual({ note: null });
  });

  it('defaults to the business date of now, and refuses a bad date and a caller without catalog.manage', async () => {
    expect((await send(h, 'get', '/api/v1/admin/daily-features')).body.date).toBe('2026-12-07');
    expect((await send(h, 'get', '/api/v1/admin/daily-features?date=x')).status).toBe(422);
    expect((await send(h, 'get', '/api/v1/admin/daily-features', { anonymous: true })).status).toBe(401);
    expect((await send(h, 'get', '/api/v1/admin/daily-features', { perms: ['orders.view'] })).status).toBe(403);
  });
});
