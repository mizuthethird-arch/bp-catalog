import { expectEventMatches, expectMatchesOpenApi } from '@barpraza/testing';
import type { RowDataPacket } from 'mysql2';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type Harness, idOf, outboxPayloads, send, type SendOptions, startHarness } from './support/harness.js';
import { menuDelDia, variantOf } from './support/menu-fixtures.js';

type Body = Awaited<ReturnType<typeof menuDelDia>>;
type Bundle = Omit<Body, 'courses'> & {
  id: string;
  courses: { name: string; options: { id: string; variant_id: string; name: string; price_delta_cents: number }[] }[];
};

let h: Harness;
let menu: Body;

beforeAll(async () => {
  h = await startHarness();
});
beforeEach(async () => {
  await h.reset();
  menu = await menuDelDia(h);
});
afterAll(async () => {
  await h.stop();
});

const post = (body: unknown, options: SendOptions = {}) => send(h, 'post', '/api/v1/bundles', { body, ...options });
const put = (id: string, body: unknown, options: SendOptions = {}) =>
  send(h, 'put', `/api/v1/bundles/${id}`, { body, ...options });
const list = (options: SendOptions = {}) => send(h, 'get', '/api/v1/admin/bundles', options);

async function create(body: unknown = menu): Promise<Bundle> {
  const res = await post(body);
  expect(res.status).toBe(200);
  return res.body as Bundle;
}

async function count(table: string): Promise<number> {
  const [rows] = await h.db.pool.query<RowDataPacket[]>(`SELECT COUNT(*) AS n FROM ${table}`);
  return Number(rows[0]?.['n']);
}

const clearOutbox = () => h.db.pool.query('DELETE FROM outbox');
const actions = async () => (await outboxPayloads(h, 'audit.entry')).map((entry) => entry.data['action']);
const updatedIds = async () => (await outboxPayloads(h, 'product.updated')).map((event) => event.data['product_id']);

async function expectNothingWritten(): Promise<void> {
  for (const table of ['bundles', 'bundle_items', 'outbox']) expect(await count(table), table).toBe(0);
}

describe('POST /api/v1/bundles', () => {
  it('creates a menú del día and names each option after its dish', async () => {
    const res = await post(menu);
    expect(res.status).toBe(200);
    expectMatchesOpenApi(res, 'catalog', 'postBundles');
    const [pulpo, padron] = menu.courses[0]?.options ?? [];
    const [flan] = menu.courses[1]?.options ?? [];
    const noTexts = { name: null, description: null, courses: [null, null] };
    expect(res.body).toEqual({
      ...menu,
      id: expect.any(String),
      starts_on: null,
      ends_on: null,
      translations: { gl: noTexts, en: noTexts, pt: noTexts },
      courses: [
        {
          name: 'Primero',
          options: [
            { ...pulpo, id: expect.any(String), name: 'Pulpo á feira · Entera' },
            { ...padron, id: expect.any(String), name: 'Pimientos de Padrón' },
          ],
        },
        { name: 'Postre', options: [{ ...flan, id: expect.any(String), name: 'Flan casero' }] },
      ],
    });
  });

  it('is active and has no description unless told otherwise', async () => {
    const short: Partial<Body> = { ...menu };
    delete short.description;
    delete short.is_active;
    expect(await create(short)).toMatchObject({ description: null, is_active: true });
  });

  it('audits the change and announces the bundle by its id', async () => {
    const { id } = await create();
    expect(await actions()).toEqual(['catalog.bundle_created']);
    const events = await outboxPayloads(h, 'product.updated');
    expect(events.map((event) => event.data['product_id'])).toEqual([id]);
    expectEventMatches(events[0], 'product.updated');
  });

  it('can offer the same dish in two courses', async () => {
    const options = menu.courses[1]?.options;
    const bundle = await create({
      ...menu,
      courses: [
        { name: 'Primero', options },
        { name: 'Postre', options },
      ],
    });
    expect(bundle.courses.map((course) => course.options.length)).toEqual([1, 1]);
  });

  it('stores text that looks like SQL as plain text', async () => {
    const name = "'); DROP TABLE bundles; --";
    expect(await create({ ...menu, name, description: name })).toMatchObject({ name, description: name });
    expect(await count('bundles')).toBe(1);
  });
});

describe('PUT /api/v1/bundles/{id}', () => {
  it('replaces the bundle and keeps the id of an option with the same course and variant', async () => {
    const before = await create();
    const [pulpo, padron] = before.courses[0]?.options ?? [];
    const tortilla = await variantOf(h, 'Tortilla de patatas', 'Media');
    await clearOutbox();
    const res = await put(before.id, {
      ...menu,
      name: 'Menú de fin de semana',
      description: null,
      price_cents: 1800,
      is_active: false,
      days: [6, 7],
      starts_at: '12:30',
      ends_at: '16:30',
      courses: [
        {
          name: 'Primero',
          options: [
            { variant_id: tortilla, price_delta_cents: 0 },
            { variant_id: pulpo?.variant_id, price_delta_cents: 500 },
          ],
        },
        { name: 'Segundo', options: [{ variant_id: padron?.variant_id, price_delta_cents: 0 }] },
      ],
    });
    expect(res.status).toBe(200);
    expectMatchesOpenApi(res, 'catalog', 'putBundlesById');
    expect(res.body).toMatchObject({
      id: before.id,
      name: 'Menú de fin de semana',
      description: null,
      price_cents: 1800,
      is_active: false,
      days: [6, 7],
      starts_at: '12:30',
      ends_at: '16:30',
      courses: [
        { name: 'Primero', options: [{ variant_id: tortilla }, { id: pulpo?.id, price_delta_cents: 500 }] },
        { name: 'Segundo', options: [{ variant_id: padron?.variant_id }] },
      ],
    });
    expect(res.body.courses[1].options[0].id).not.toBe(padron?.id);
    expect(await count('bundle_items')).toBe(3);
    expect(await actions()).toEqual(['catalog.bundle_updated']);
    expect(await updatedIds()).toEqual([before.id]);
  });

  it('writes nothing when nothing changes', async () => {
    const before = await create();
    await clearOutbox();
    const res = await put(before.id, menu);
    expect(res.status).toBe(200);
    expect(res.body).toEqual(before);
    expect(await count('outbox')).toBe(0);
  });

  it('answers 404 for an unknown bundle and for one of another venue, which stays as it was', async () => {
    const { id } = await create();
    await h.db.pool.query("UPDATE bundles SET venue_id = 'other'");
    for (const target of ['nope', id]) {
      const res = await put(target, { ...menu, name: 'Robado' });
      expect(res.status).toBe(404);
      expectMatchesOpenApi(res, 'catalog', 'putBundlesById');
    }
    const [rows] = await h.db.pool.query<RowDataPacket[]>('SELECT name FROM bundles');
    expect(rows).toEqual([{ name: 'Menú del día' }]);
  });
});

describe('bundle refusals', () => {
  const option = (change: object) => ({
    courses: [{ name: 'Primero', options: [{ ...menu.courses[0]?.options[0], ...change }] }],
  });

  const invalid: [string, () => object][] = [
    ['an end before the start', () => ({ starts_at: '16:00', ends_at: '13:00' })],
    ['an end equal to the start', () => ({ starts_at: '13:00', ends_at: '13:00' })],
    ['an hour that does not exist', () => ({ ends_at: '24:00' })],
    ['a minute that does not exist', () => ({ ends_at: '15:60' })],
    ['a time without the leading zero', () => ({ starts_at: '9:00' })],
    ['no days', () => ({ days: [] })],
    ['a day twice', () => ({ days: [1, 1] })],
    ['day 0', () => ({ days: [0] })],
    ['day 8', () => ({ days: [8] })],
    ['a fractional day', () => ({ days: [1.5] })],
    ['an empty name', () => ({ name: '' })],
    ['a name over 80 characters', () => ({ name: 'x'.repeat(81) })],
    ['a description over 500 characters', () => ({ description: 'x'.repeat(501) })],
    ['a price of zero', () => ({ price_cents: 0 })],
    ['a negative price', () => ({ price_cents: -1 })],
    ['a fractional price', () => ({ price_cents: 14.5 })],
    ['a price that is too large', () => ({ price_cents: 1_000_001 })],
    ['no courses', () => ({ courses: [] })],
    ['more than 8 courses', () => ({ courses: coursesNamed(9) })],
    ['two courses with the same name', () => ({ courses: [menu.courses[0], menu.courses[0]] })],
    ['a course without options', () => ({ courses: [{ name: 'Primero', options: [] }] })],
    ['an empty course name', () => ({ courses: [{ ...menu.courses[0], name: '' }] })],
    ['a course name over 40 characters', () => ({ courses: [{ ...menu.courses[0], name: 'x'.repeat(41) }] })],
    [
      'a variant twice in a course',
      () => ({ courses: [{ name: 'Postre', options: [menu.courses[1]?.options[0], menu.courses[1]?.options[0]] }] }),
    ],
    ['an unknown variant', () => option({ variant_id: 'nope' })],
    ['a negative supplement', () => option({ price_delta_cents: -1 })],
    ['a fractional supplement', () => option({ price_delta_cents: 0.5 })],
    ['a supplement that is too large', () => option({ price_delta_cents: 100_001 })],
    ['an unknown field', () => ({ venue_id: 'other' })],
    ['an unknown field in a course', () => ({ courses: [{ ...menu.courses[0], sort: 1 }] })],
    ['an unknown field in an option', () => option({ name: 'Gratis' })],
  ];

  const coursesNamed = (total: number) =>
    Array.from({ length: total }, (_, index) => ({ ...menu.courses[1], name: `Plato ${String(index)}` }));

  it.each(invalid)('POST refuses %s with 422 and writes nothing', async (_name, change) => {
    const res = await post({ ...menu, ...change() });
    expect(res.status).toBe(422);
    expectMatchesOpenApi(res, 'catalog', 'postBundles');
    await expectNothingWritten();
  });

  it('PUT refuses a wrong body with 422 and keeps the bundle', async () => {
    const before = await create();
    for (const change of [{ days: [] }, option({ variant_id: 'nope' })]) {
      const res = await put(before.id, { ...menu, ...change });
      expect(res.status).toBe(422);
      expectMatchesOpenApi(res, 'catalog', 'putBundlesById');
    }
    expect((await list()).body.bundles).toEqual([before]);
  });

  it.each([
    ['is archived', 'archived_at = NOW(3)'],
    ['belongs to another venue', "venue_id = 'other'"],
  ])('refuses a variant whose dish %s', async (_name, change) => {
    await h.db.pool.query(`UPDATE products SET ${change} WHERE name = 'Flan casero'`);
    expect((await post(menu)).status).toBe(422);
    await expectNothingWritten();
  });

  it.each([
    ['no session', { anonymous: true }, 401],
    ['no permission', { perms: ['orders.view'] }, 403],
    ['no CSRF pair', { csrf: false }, 403],
  ])('refuses every write with %s and changes nothing', async (_name, options, status) => {
    const before = await create();
    await clearOutbox();
    const created = await post(menu, options);
    expect(created.status).toBe(status);
    expectMatchesOpenApi(created, 'catalog', 'postBundles');
    const changed = await put(before.id, { ...menu, name: 'Otro' }, options);
    expect(changed.status).toBe(status);
    expectMatchesOpenApi(changed, 'catalog', 'putBundlesById');
    expect((await list()).body.bundles).toEqual([before]);
    expect(await count('outbox')).toBe(0);
  });
});

describe('GET /api/v1/admin/bundles', () => {
  it('lists the active and the inactive bundles of the venue', async () => {
    const active = await create();
    const inactive = await create({ ...menu, name: 'Menú de verano', is_active: false });
    const res = await list();
    expect(res.status).toBe(200);
    expectMatchesOpenApi(res, 'catalog', 'getAdminBundles');
    expect(res.body.bundles).toHaveLength(2);
    expect(res.body.bundles).toEqual(expect.arrayContaining([active, inactive]));
  });

  it('never lists a bundle of another venue', async () => {
    await create();
    await h.db.pool.query("UPDATE bundles SET venue_id = 'other'");
    expect((await list()).body).toEqual({ bundles: [] });
  });

  it('takes an option out when its variant is removed from the dish', async () => {
    const before = await create();
    const res = await send(h, 'put', `/api/v1/products/${await idOf(h, 'Pulpo á feira')}/variants`, {
      body: { variants: [{ name: 'Media', price_cents: 1100 }] },
    });
    expect(res.status).toBe(200);
    const [bundle] = (await list()).body.bundles as Bundle[];
    expect(bundle?.courses[0]?.options).toEqual([before.courses[0]?.options[1]]);
  });

  it.each([
    ['no session', { anonymous: true }, 401],
    ['no permission', { perms: ['orders.view'] }, 403],
  ])('refuses a call with %s', async (_name, options, status) => {
    const res = await list(options);
    expect(res.status).toBe(status);
    expectMatchesOpenApi(res, 'catalog', 'getAdminBundles');
  });
});
