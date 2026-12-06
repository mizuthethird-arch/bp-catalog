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

const today = () => send(h, 'get', '/api/v1/menu/today', { anonymous: true });

describe('PUT /api/v1/daily-features', () => {
  it('sets the plato del día and the specials, and Hoy en la barra shows them in that order', async () => {
    const pulpo = await idOf(h, 'Pulpo á feira');
    const tortilla = await idOf(h, 'Tortilla de patatas');
    const padron = await idOf(h, 'Pimientos de Padrón');
    const set = await send(h, 'put', '/api/v1/daily-features', {
      body: { plato_del_dia: pulpo, specials: [padron, tortilla] },
    });
    expect(set.status).toBe(200);
    expectMatchesOpenApi(set, 'catalog', 'putDailyFeatures');
    expect(set.body).toEqual({ plato_del_dia: pulpo, specials: [padron, tortilla] });

    const menu = await today();
    expect(menu.status).toBe(200);
    expectMatchesOpenApi(menu, 'catalog', 'getMenuToday');
    expect(menu.body.plato_del_dia.id).toBe(pulpo);
    expect(menu.body.specials.map((item: { id: string }) => item.id)).toEqual([padron, tortilla]);
  });

  it('replaces the picks of the day, so an empty choice clears them', async () => {
    const pulpo = await idOf(h, 'Pulpo á feira');
    await send(h, 'put', '/api/v1/daily-features', { body: { plato_del_dia: pulpo, specials: [] } });
    await send(h, 'put', '/api/v1/daily-features', { body: { plato_del_dia: null, specials: [] } });
    const menu = await today();
    expect(menu.body).toEqual({ plato_del_dia: null, specials: [] });
  });

  it('does not show a chosen dish that the public menu hides', async () => {
    const pulpo = await idOf(h, 'Pulpo á feira');
    await send(h, 'put', '/api/v1/daily-features', { body: { plato_del_dia: pulpo, specials: [] } });
    await send(h, 'patch', `/api/v1/products/${pulpo}`, { body: { channel: 'hidden' } });
    expect((await today()).body.plato_del_dia).toBeNull();
  });

  it.each([
    { plato_del_dia: 'nope', specials: [] },
    { plato_del_dia: null, specials: ['nope'] },
    { plato_del_dia: null, specials: [], extra: true },
    { plato_del_dia: null, specials: Array.from({ length: 7 }, (_, index) => `dish-${index}`) },
  ])('refuses the body %j', async (body) => {
    const res = await send(h, 'put', '/api/v1/daily-features', { body });
    expect(res.status).toBe(422);
    expectMatchesOpenApi(res, 'catalog', 'putDailyFeatures');
  });

  it('refuses the same dish twice in the specials', async () => {
    const padron = await idOf(h, 'Pimientos de Padrón');
    const res = await send(h, 'put', '/api/v1/daily-features', {
      body: { plato_del_dia: null, specials: [padron, padron] },
    });
    expect(res.status).toBe(422);
  });

  it('refuses an anonymous write', async () => {
    const res = await send(h, 'put', '/api/v1/daily-features', {
      body: { plato_del_dia: null, specials: [] },
      anonymous: true,
    });
    expect(res.status).toBe(401);
  });
});

describe('GET /api/v1/menu/today', () => {
  it('refuses an unknown locale', async () => {
    const res = await send(h, 'get', '/api/v1/menu/today?locale=fr', { anonymous: true });
    expect(res.status).toBe(422);
  });

  it('is public and cached like the menu', async () => {
    const res = await today();
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('public, max-age=60');
  });
});
