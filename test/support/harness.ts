import { createAuth, createLogger, type Broker } from '@barpraza/service-kit';
import {
  BAR_PRAZA_VENUE_ID,
  startMysql,
  startTestJwks,
  type MysqlHandle,
  type TestDatabase,
  type TestJwks,
} from '@barpraza/testing';
import type { Express } from 'express';
import type { RowDataPacket } from 'mysql2';
import request from 'supertest';
import { buildApp } from '../../src/app.js';
import { createSharpResizer } from '../../src/adapters/images/sharp.js';
import { createCatalogServices } from '../../src/application/services.js';
import { seedDemoMenu } from '../../src/infrastructure/demo-menu.js';
import { createMemoryLock, createMemoryStorage, type MemoryStorage } from './memory-storage.js';

export const ORIGIN = 'https://bp.localhost';
export const CSRF_TOKEN = 't';
const START = '2026-12-07T12:00:00Z';
export const WRITE_PERMISSION = 'catalog.manage';

const broker = { channel: () => Promise.resolve({ close: () => Promise.resolve() }) } as unknown as Broker;

export interface Harness {
  app: Express;
  db: TestDatabase;
  storage: MemoryStorage;
  clock: { now: Date };
  jwks: TestJwks;
  reset(): Promise<void>;
  stop(): Promise<void>;
}

export interface SendOptions {
  perms?: string[];
  body?: unknown;
  csrf?: boolean;
  anonymous?: boolean;
  headers?: Record<string, string>;
}

export async function startHarness(): Promise<Harness> {
  const mysql: MysqlHandle = await startMysql();
  const db = await mysql.createDatabase({ migrationsDir: 'migrations' });
  const jwks = await startTestJwks();
  const storage = createMemoryStorage();
  const jobLock = createMemoryLock();
  const clock = { now: new Date(START) };
  const app = buildApp({
    serviceName: 'bp-catalog',
    pool: db.pool,
    logger: createLogger('silent'),
    broker,
    services: createCatalogServices({
      pool: db.pool,
      storage,
      resizer: createSharpResizer(),
      now: () => clock.now,
    }),
    jobLock,
    venueId: BAR_PRAZA_VENUE_ID,
    auth: createAuth({ jwksUrl: `${jwks.url}/jwks`, issuer: jwks.issuer }),
    csrf: { allowedOrigins: [ORIGIN], cookieName: 'bp_csrf' },
  });

  return {
    app,
    db,
    storage,
    clock,
    jwks,
    async reset() {
      clock.now = new Date(START);
      jobLock.clear();
      storage.files.clear();
      storage.signed.length = 0;
      for (const table of [
        'price_rules',
        'bundle_items',
        'bundles',
        'product_modifier_groups',
        'modifiers',
        'modifier_groups',
        'daily_features',
        'product_media',
        'translations',
        'price_history',
        'product_pairings',
        'product_allergens',
        'product_variants',
        'products',
        'categories',
        'outbox',
      ]) {
        await db.pool.query(`DELETE FROM ${table}`);
      }
      await seedDemoMenu(db.pool, BAR_PRAZA_VENUE_ID);
    },
    async stop() {
      await jwks.close();
      await db.drop();
      await mysql.stop();
    },
  };
}

/** Calls the app as a signed-in staff member with the given permissions, with the CSRF pair unless told otherwise. */
export async function send(
  harness: Harness,
  method: 'get' | 'post' | 'put' | 'patch',
  url: string,
  options: SendOptions = {},
) {
  const req = request(harness.app)[method](url).set('content-type', 'application/json');
  if (!options.anonymous) {
    const access = await harness.jwks.signStaffToken({ role: 'owner', perms: options.perms ?? [WRITE_PERMISSION] });
    req.set('Cookie', `bp_staff=${access}; bp_csrf=${CSRF_TOKEN}`);
  }
  if (options.headers) req.set(options.headers);
  if (method !== 'get' && options.csrf !== false) {
    req.set('Origin', ORIGIN).set('X-CSRF-Token', CSRF_TOKEN);
  }
  if (method === 'get') return req;
  return req.send(options.body === undefined ? {} : (options.body as object));
}

export async function idOf(harness: Harness, name: string): Promise<string> {
  const [rows] = await harness.db.pool.query<RowDataPacket[]>('SELECT id FROM products WHERE name = ?', [name]);
  const id = rows[0]?.['id'];
  if (typeof id !== 'string') throw new Error(`no dish named ${name}`);
  return id;
}

export async function outboxPayloads(harness: Harness, type: string): Promise<{ data: Record<string, unknown> }[]> {
  const [rows] = await harness.db.pool.query<RowDataPacket[]>(
    'SELECT payload FROM outbox WHERE type = ? ORDER BY occurred_at',
    [type],
  );
  return rows.map((row) => row['payload'] as { data: Record<string, unknown> });
}
