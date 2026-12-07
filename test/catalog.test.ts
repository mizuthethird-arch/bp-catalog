import { createAuth, createLogger, type Broker } from '@barpraza/service-kit';
import {
  BAR_PRAZA_VENUE_ID,
  checkPermissionMatrix,
  expectEventMatches,
  expectMatchesOpenApi,
  startMysql,
  startTestJwks,
  type MysqlHandle,
  type TestDatabase,
  type TestJwks,
} from '@barpraza/testing';
import type { RowDataPacket } from 'mysql2';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { buildApp } from '../src/app.js';
import { createSharpResizer } from '../src/adapters/images/sharp.js';
import { createCatalogServices } from '../src/application/services.js';
import { createMemoryLock, createMemoryStorage } from './support/memory-storage.js';
import { loadCatalogConfig } from '../src/config.js';
import { seedDemoMenu } from '../src/infrastructure/demo-menu.js';

const ORIGIN = 'https://bp.localhost';
const LIST = '/api/v1/admin/products';
const broker = { channel: () => Promise.resolve({ close: () => Promise.resolve() }) } as unknown as Broker;

/** The shape the dashboard Carta card reads, copied from its parser (contracts.ts of the panel). */
const menuCard = z.object({
  categories: z.array(z.object({ slug: z.string().max(40), name: z.string().max(40), count: z.int().min(0) })).max(200),
  items: z
    .array(
      z.object({
        id: z.string().max(64),
        name: z.string().max(120),
        prices_cents: z.array(z.int().min(0)),
        allergens: z.array(z.string()),
        is_available: z.boolean(),
        sold_out_reason: z.string().nullable(),
        badge: z.string().max(40).nullable(),
        channel_visibility: z.array(z.string()),
      }),
    )
    .max(200),
});

let mysql: MysqlHandle;
let db: TestDatabase;
let jwks: TestJwks;
let app: ReturnType<typeof buildApp>;

beforeAll(async () => {
  mysql = await startMysql();
  db = await mysql.createDatabase({ migrationsDir: 'migrations' });
  jwks = await startTestJwks();
  app = buildApp({
    serviceName: 'bp-catalog',
    pool: db.pool,
    logger: createLogger('silent'),
    broker,
    services: createCatalogServices({
      pool: db.pool,
      storage: createMemoryStorage(),
      resizer: createSharpResizer(),
      now: () => new Date(),
    }),
    jobLock: createMemoryLock(),
    venueId: BAR_PRAZA_VENUE_ID,
    auth: createAuth({ jwksUrl: `${jwks.url}/jwks`, issuer: jwks.issuer }),
    csrf: { allowedOrigins: [ORIGIN], cookieName: 'bp_csrf' },
  });
});

beforeEach(async () => {
  for (const table of ['translations', 'product_allergens', 'product_variants', 'products', 'categories', 'outbox']) {
    await db.pool.query(`DELETE FROM ${table}`);
  }
  await seedDemoMenu(db.pool, BAR_PRAZA_VENUE_ID);
  await seedDemoMenu(db.pool, BAR_PRAZA_VENUE_ID);
});

afterAll(async () => {
  await jwks.close();
  await db.drop();
  await mysql.stop();
});

const token = (perms: string[], role: 'owner' | 'floor' | 'kitchen' = 'owner') => jwks.signStaffToken({ role, perms });
const cookies = (access: string) => `bp_staff=${access}; bp_csrf=t`;

async function list(query = '') {
  return request(app)
    .get(`${LIST}${query}`)
    .set('Cookie', cookies(await token(['orders.view'])));
}

async function toggle(id: string, body: object, access?: string) {
  return request(app)
    .patch(`/api/v1/products/${id}/availability`)
    .set('Origin', ORIGIN)
    .set('X-CSRF-Token', 't')
    .set('Cookie', cookies(access ?? (await token(['products.soldout']))))
    .send(body);
}

async function events(type: string): Promise<{ data: Record<string, unknown> }[]> {
  const [rows] = await db.pool.query<RowDataPacket[]>('SELECT payload FROM outbox WHERE type = ?', [type]);
  return rows.map((row) => row['payload'] as { data: Record<string, unknown> });
}

const idOf = async (name: string) =>
  (await list()).body.items.find((item: { name: string }) => item.name === name).id as string;

describe('GET /api/v1/admin/products', () => {
  it('answers what the dashboard Carta card reads', async () => {
    const res = await list('?category=raciones');
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expectMatchesOpenApi(res, 'catalog', 'getAdminProducts');
    const card = menuCard.parse(res.body);
    expect(card.categories.map((c) => [c.slug, c.count])).toEqual([
      ['raciones', 11],
      ['bocadillos', 5],
      ['postres', 4],
      ['bebidas', 6],
    ]);
    expect(card.items[0]).toMatchObject({ name: 'Pulpo á feira', prices_cents: [1100, 1900], allergens: ['moluscos'] });
    expect(res.body.items[0]).toMatchObject({ stock_level: null, may_contain: [], channel_visibility: ['app', 'bar'] });
    expect(res.body.categories[0]).toMatchObject({ id: expect.any(String), sort: expect.any(Number) });
  });

  it('lists everything without a category, hidden and bar-only dishes too, and no archived one', async () => {
    await db.pool.query("UPDATE products SET channel_visibility = 'hidden' WHERE name = 'Pulpo á feira'");
    await db.pool.query("UPDATE products SET channel_visibility = 'bar' WHERE name = 'Tortilla de patatas'");
    await db.pool.query("UPDATE products SET archived_at = NOW(3) WHERE name = 'Empanada de bonito'");
    const res = await list();
    const seen = res.body.items.map((item: { channel_visibility: string[] }) => item.channel_visibility);
    expect(res.body.items).toHaveLength(25);
    expect(seen.slice(0, 2)).toEqual([[], ['bar']]);
  });

  it('seeds the template dishes and drinks, each with its Galician name', async () => {
    const [total] = await db.pool.query<RowDataPacket[]>('SELECT COUNT(*) AS total FROM products');
    expect(total[0]?.['total']).toBe(26);
    const [galician] = await db.pool.query<RowDataPacket[]>(
      "SELECT t.value AS name FROM translations t JOIN products p ON p.id = t.entity_id WHERE t.entity = 'product' AND t.field = 'name' AND t.locale = 'gl' AND p.name = 'Pulpo á feira'",
    );
    expect(galician[0]?.['name']).toBe('Polbo á feira');
  });

  it('restores the Galician name of a dish that already exists without one', async () => {
    const id = await idOf('Pulpo á feira');
    await db.pool.query("DELETE FROM translations WHERE entity = 'product' AND entity_id = ? AND locale = 'gl'", [id]);
    await seedDemoMenu(db.pool, BAR_PRAZA_VENUE_ID);
    const [galician] = await db.pool.query<RowDataPacket[]>(
      "SELECT value AS name FROM translations WHERE entity = 'product' AND entity_id = ? AND field = 'name' AND locale = 'gl'",
      [id],
    );
    expect(galician[0]?.['name']).toBe('Polbo á feira');
  });

  it('names an allergen the dish may contain in both lists, and a dish without prices has none', async () => {
    const id = await idOf('Pimientos de Padrón');
    await db.pool.query("INSERT INTO product_allergens VALUES (?, 'gluten', 1)", [id]);
    await db.pool.query('DELETE FROM product_variants WHERE product_id = ?', [id]);
    const item = (await list()).body.items.find((dish: { id: string }) => dish.id === id);
    expect(item).toMatchObject({ allergens: ['gluten'], may_contain: ['gluten'], prices_cents: [] });
  });

  it.each(['nope', "' OR 1=1 --", 'x'.repeat(41), 'a&category=b'])(
    'answers no dishes for category %s',
    async (name) => {
      const res = await list(`?category=${name}`);
      expect(res.status).toBe(200);
      expect(res.body.items).toEqual([]);
    },
  );

  it('keeps the 14 EU allergens', async () => {
    const [rows] = await db.pool.query<RowDataPacket[]>('SELECT COUNT(*) AS total FROM allergens');
    expect(Number(rows[0]?.['total'])).toBe(14);
  });
});

describe('PATCH /api/v1/products/{id}/availability', () => {
  it.each(['owner', 'floor', 'kitchen'] as const)('lets %s mark a dish sold out', async (role) => {
    const res = await toggle(
      await idOf('Pulpo á feira'),
      { is_available: false },
      await token(['products.soldout'], role),
    );
    expect(res.status).toBe(200);
    expectMatchesOpenApi(res, 'catalog', 'patchProductsByIdAvailability');
    expect(res.body).toMatchObject({ is_available: false, sold_out_reason: 'agotado' });
  });

  it('writes menu.availability and an audit entry, and nothing when nothing changes', async () => {
    const id = await idOf('Pulpo á feira');
    await toggle(id, { is_available: false, reason: 'fin' });
    await toggle(id, { is_available: false, reason: 'fin' });
    const [event, ...more] = await events('menu.availability');
    expect(more).toEqual([]);
    expectEventMatches(event, 'menu.availability');
    expect(event?.data).toEqual({ product_id: id, is_available: false, reason: 'fin' });
    const [entry] = await events('audit.entry');
    expectEventMatches(entry, 'audit.entry');
    expect(entry?.data).toMatchObject({ action: 'catalog.availability_changed', entity_id: id });

    const back = await toggle(id, { is_available: true });
    expect(back.body).toEqual({ id, is_available: true, sold_out_reason: null });
  });

  it('keeps the dish as it was when the event cannot be written, and leaks nothing', async () => {
    const id = await idOf('Pulpo á feira');
    await db.pool.query('RENAME TABLE outbox TO outbox_away');
    const res = await toggle(id, { is_available: false });
    await db.pool.query('RENAME TABLE outbox_away TO outbox');
    expect(res.status).toBe(500);
    expect(res.text).not.toContain('outbox');
    expect((await list()).body.items[0].is_available).toBe(true);
  });

  it('answers 404 for an unknown dish and for one of another venue', async () => {
    const res = await toggle('nope', { is_available: false });
    expect(res.status).toBe(404);
    expectMatchesOpenApi(res, 'catalog', 'patchProductsByIdAvailability');
    const id = await idOf('Pulpo á feira');
    await db.pool.query("UPDATE products SET venue_id = 'other' WHERE id = ?", [id]);
    expect((await toggle(id, { is_available: false })).status).toBe(404);
  });

  it.each([
    {},
    { is_available: 'no' },
    { is_available: false, reason: 'x'.repeat(13) },
    { is_available: false, price: 1 },
  ])('answers 422 for %o', async (body) => {
    const res = await toggle('x', body);
    expect(res.status).toBe(422);
    expectMatchesOpenApi(res, 'catalog', 'patchProductsByIdAvailability');
  });

  it.each([
    ['no CSRF token', ORIGIN, ''],
    ['another token', ORIGIN, 'u'],
    ['a longer token', ORIGIN, 'tt'],
    ['a foreign origin', 'https://evil.test', 't'],
  ])('answers 403 csrf with %s', async (_case, origin, csrf) => {
    const res = await request(app)
      .patch('/api/v1/products/x/availability')
      .set('Origin', origin)
      .set('X-CSRF-Token', csrf)
      .set('Cookie', cookies(await token(['products.soldout'])))
      .send({ is_available: false });
    expect(res.status).toBe(403);
  });

  it('answers 403 csrf without an Origin or a CSRF cookie', async () => {
    const res = await request(app)
      .patch('/api/v1/products/x/availability')
      .set('Cookie', `bp_staff=${await token(['products.soldout'])}`)
      .send({ is_available: false });
    expect(res.body.error.code).toBe('csrf');
  });
});

describe('who is refused', () => {
  it('refuses every caller the contract refuses', async () => {
    expect(await checkPermissionMatrix(app, 'catalog', jwks)).toEqual([]);
  });

  it('answers /healthz and /readyz', async () => {
    expect((await request(app).get('/healthz')).status).toBe(200);
    expect((await request(app).get('/readyz')).status).toBe(200);
  });
});

describe('settings', () => {
  const env = {
    SERVICE_NAME: 'bp-catalog',
    DB_HOST: 'mysql',
    DB_NAME: 'catalog',
    DB_USER: 'catalog',
    DB_PASSWORD: 'x',
    RABBITMQ_URL: 'amqp://catalog:catalog@rabbitmq:5672/bp',
    VENUE_ID: 'v',
    VALKEY_URL: 'redis://valkey:6379',
    S3_ENDPOINT: 'http://seaweedfs:8333',
    S3_PUBLIC_ENDPOINT: 'https://media.bp.localhost',
    S3_ACCESS_KEY_ID: 'bp-catalog',
    S3_SECRET_ACCESS_KEY: 'secret',
    JWKS_URL: 'http://identity:3000/.well-known/jwks.json',
    JWT_ISSUER: 'https://identity.barpraza.test',
    CSRF_ALLOWED_ORIGINS: 'https://bp.localhost, https://other.test',
  };

  it('defaults the cookies to the __Host- names and splits the origins', () => {
    const config = loadCatalogConfig(env);
    expect(config.STAFF_COOKIE).toBe('__Host-bp_s_at');
    expect(config.CSRF_ALLOWED_ORIGINS).toEqual(['https://bp.localhost', 'https://other.test']);
  });

  it('defaults the bucket to bp-media', () => {
    expect(loadCatalogConfig(env).S3_BUCKET).toBe('bp-media');
    expect(loadCatalogConfig({ ...env, S3_BUCKET: 'photos' }).S3_BUCKET).toBe('photos');
  });

  it.each(['S3_ENDPOINT', 'S3_PUBLIC_ENDPOINT', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY'])(
    'refuses to start without %s',
    (name) => {
      expect(() => loadCatalogConfig({ ...env, [name]: undefined })).toThrow(new RegExp(name));
    },
  );

  it('refuses to start without Valkey', () => {
    expect(() => loadCatalogConfig({ ...env, VALKEY_URL: undefined })).toThrow(/VALKEY_URL/);
  });
});
