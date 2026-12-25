import { migrateDown, runMigrations } from '@barpraza/service-kit';
import { startMysql, type MysqlHandle, type TestDatabase } from '@barpraza/testing';
import type { RowDataPacket } from 'mysql2';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

let mysql: MysqlHandle;
let db: TestDatabase;

beforeAll(async () => {
  mysql = await startMysql();
  db = await mysql.createDatabase();
});
afterAll(async () => {
  await db.drop();
  await mysql.stop();
});

async function schema(): Promise<string[]> {
  const [tables] = await db.pool.query<RowDataPacket[]>('SHOW TABLES');
  const names = tables.map((row) => String(Object.values(row)[0])).filter((name) => name !== 'schema_migrations');
  const shows: string[] = [];
  for (const name of names.sort()) {
    const [rows] = await db.pool.query<RowDataPacket[]>(`SHOW CREATE TABLE \`${name}\``);
    shows.push(String(rows[0]?.['Create Table']));
  }
  return shows;
}

describe('migrations', () => {
  it('creates the outbox, inbox and idempotency_keys tables', async () => {
    await runMigrations(db.pool, 'migrations');
    const [tables] = await db.pool.query<RowDataPacket[]>('SHOW TABLES');
    const names = tables.map((row) => String(Object.values(row)[0]));
    expect(names).toEqual(expect.arrayContaining(['outbox', 'inbox', 'idempotency_keys']));
  });

  it('gives outbox and inbox the columns that service-kit reads and writes', async () => {
    const columns = async (table: string): Promise<string[]> => {
      const [rows] = await db.pool.query<RowDataPacket[]>(`SHOW COLUMNS FROM \`${table}\``);
      return rows.map((row) => String(row['Field']));
    };
    expect(await columns('outbox')).toEqual(['id', 'type', 'payload', 'occurred_at', 'published_at', 'attempts']);
    expect(await columns('inbox')).toEqual(['message_id', 'received_at']);
  });

  it('gives idempotency_keys the columns that idempotent() reads and writes', async () => {
    const [rows] = await db.pool.query<RowDataPacket[]>('SHOW COLUMNS FROM idempotency_keys');
    expect(rows.map((row) => String(row['Field']))).toEqual(['key', 'scope', 'request_hash', 'response', 'expires_at']);
  });

  it('creates the catalog tables with prices in whole cents, and down drops them', async () => {
    const [columns] = await db.pool.query<RowDataPacket[]>('SHOW COLUMNS FROM product_variants');
    expect(columns.find((row) => row['Field'] === 'price_cents')?.['Type']).toBe('int');
    const names = async () =>
      (await db.pool.query<RowDataPacket[]>('SHOW TABLES'))[0].map((row) => String(Object.values(row)[0]));
    const catalog = ['categories', 'products', 'product_variants', 'allergens', 'product_allergens'];
    expect(await names()).toEqual(expect.arrayContaining(catalog));
    await migrateDown(db.pool, 11, 'migrations');
    for (const table of catalog) expect(await names()).not.toContain(table);
    await runMigrations(db.pool, 'migrations');
  });

  it('creates the price history, the pairings and one variant name per dish', async () => {
    await runMigrations(db.pool, 'migrations');
    const names = (await db.pool.query<RowDataPacket[]>('SHOW TABLES'))[0].map((row) => String(Object.values(row)[0]));
    expect(names).toEqual(
      expect.arrayContaining(['price_history', 'product_pairings', 'product_media', 'translations', 'daily_features']),
    );
    const [indexes] = await db.pool.query<RowDataPacket[]>('SHOW INDEX FROM product_variants WHERE Key_name = ?', [
      'uq_variants_name',
    ]);
    expect(indexes.length).toBe(2);
  });

  it('creates the modifier and bundle tables, and four steps down drop them', async () => {
    const names = async () =>
      (await db.pool.query<RowDataPacket[]>('SHOW TABLES'))[0].map((row) => String(Object.values(row)[0]));
    const tables = ['modifier_groups', 'modifiers', 'product_modifier_groups', 'bundles', 'bundle_items'];
    expect(await names()).toEqual(expect.arrayContaining(tables));
    await migrateDown(db.pool, 4, 'migrations');
    for (const table of tables) expect(await names()).not.toContain(table);
    await runMigrations(db.pool, 'migrations');
    expect(await names()).toEqual(expect.arrayContaining(tables));
  });

  it('creates the price rules table, and three steps down drop it', async () => {
    const count = async () => (await db.pool.query<RowDataPacket[]>("SHOW TABLES LIKE 'price_rules'"))[0].length;
    expect(await count()).toBe(1);
    await migrateDown(db.pool, 3, 'migrations');
    expect(await count()).toBe(0);
    await runMigrations(db.pool, 'migrations');
    expect(await count()).toBe(1);
  });

  it('adds the allergens of an option as null, and two steps down drop them', async () => {
    const column = async () =>
      (await db.pool.query<RowDataPacket[]>("SHOW COLUMNS FROM modifiers LIKE 'allergens'"))[0][0];
    expect(await column()).toMatchObject({ Type: 'json', Null: 'YES', Default: null });
    await migrateDown(db.pool, 2, 'migrations');
    expect(await column()).toBeUndefined();
    await db.pool.query(
      "INSERT INTO modifier_groups (id, venue_id, name, min_choices, max_choices) VALUES ('g', 'v', 'G', 0, 1)",
    );
    await db.pool.query("INSERT INTO modifiers (id, group_id, name) VALUES ('m', 'g', 'M')");
    await runMigrations(db.pool, 'migrations');
    const [rows] = await db.pool.query<RowDataPacket[]>('SELECT id, name, allergens FROM modifiers');
    expect(rows).toEqual([{ id: 'm', name: 'M', allergens: null }]);
    await db.pool.query('DELETE FROM modifier_groups');
  });

  it('adds the dates and the translations of a bundle as null, and one step down drops only them', async () => {
    const columns = async () =>
      (await db.pool.query<RowDataPacket[]>('SHOW COLUMNS FROM bundles'))[0].filter((row) =>
        ['starts_on', 'ends_on', 'translations'].includes(String(row['Field'])),
      );
    const added = await columns();
    expect(added.map((row) => [row['Field'], row['Type'], row['Null'], row['Default']]).sort()).toEqual([
      ['ends_on', 'date', 'YES', null],
      ['starts_on', 'date', 'YES', null],
      ['translations', 'json', 'YES', null],
    ]);
    await migrateDown(db.pool, 1, 'migrations');
    expect(await columns()).toEqual([]);
    await db.pool.query(
      `INSERT INTO bundles (id, venue_id, name, price_cents, days, starts_at, ends_at, course_names)
       VALUES ('b', 'v', 'B', 1400, '[1]', '13:00', '16:00', '["Primero"]')`,
    );
    await runMigrations(db.pool, 'migrations');
    const [rows] = await db.pool.query<RowDataPacket[]>(
      'SELECT id, name, starts_on, ends_on, translations FROM bundles',
    );
    expect(rows).toEqual([{ id: 'b', name: 'B', starts_on: null, ends_on: null, translations: null }]);
    await db.pool.query('DELETE FROM bundles');
  });

  it('gives the same schema after up, down and up', async () => {
    const first = await schema();
    await migrateDown(db.pool, 13, 'migrations');
    expect(await schema()).toEqual([]);
    await runMigrations(db.pool, 'migrations');
    expect(await schema()).toEqual(first);
  });

  it('moves the dish names to the translations table and back', async () => {
    await runMigrations(db.pool, 'migrations');
    await migrateDown(db.pool, 7, 'migrations');
    await db.pool.query("INSERT INTO categories (id, venue_id, name, slug) VALUES ('c', 'v', 'C', 'c')");
    await db.pool.query("INSERT INTO products (id, venue_id, category_id, name) VALUES ('p', 'v', 'c', 'P')");
    await db.pool.query("INSERT INTO product_translations (product_id, locale, name) VALUES ('p', 'gl', 'Polbo')");
    await db.pool.query(
      "INSERT INTO daily_features (venue_id, product_id, kind, position) VALUES ('v', 'p', 'special', 0)",
    );
    await runMigrations(db.pool, 'migrations');
    const [moved] = await db.pool.query<RowDataPacket[]>(
      'SELECT entity, entity_id, locale, field, value FROM translations',
    );
    expect(moved).toEqual([{ entity: 'product', entity_id: 'p', locale: 'gl', field: 'name', value: 'Polbo' }]);
    const [daily] = await db.pool.query<RowDataPacket[]>('SELECT kind, business_date, id FROM daily_features');
    expect(daily[0]).toMatchObject({ kind: 'temporada' });
    expect(String(daily[0]?.['id'])).toHaveLength(36);
    await migrateDown(db.pool, 7, 'migrations');
    const [back] = await db.pool.query<RowDataPacket[]>('SELECT product_id, locale, name FROM product_translations');
    expect(back).toEqual([{ product_id: 'p', locale: 'gl', name: 'Polbo' }]);
    const [kept] = await db.pool.query<RowDataPacket[]>('SELECT kind FROM daily_features');
    expect(kept).toEqual([{ kind: 'special' }]);
    await db.pool.query('DELETE FROM daily_features');
    await db.pool.query('DELETE FROM product_translations');
    await db.pool.query('DELETE FROM products');
    await db.pool.query('DELETE FROM categories');
    await runMigrations(db.pool, 'migrations');
  });
});
