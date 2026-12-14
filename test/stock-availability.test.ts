import { randomUUID } from 'node:crypto';
import { BAR_PRAZA_VENUE_ID, startMysql, type MysqlHandle, type TestDatabase } from '@barpraza/testing';
import { withTransaction } from '@barpraza/service-kit';
import type { RowDataPacket } from 'mysql2';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createStockAvailability } from '../src/application/stock-availability.service.js';

const VENUE = BAR_PRAZA_VENUE_ID;
const CATEGORY = randomUUID();
const PULPO = randomUUID();
const TORTILLA = randomUUID();
const PULPO_RACION = randomUUID();
const PULPO_MEDIA = randomUUID();
const TORTILLA_UNICA = randomUUID();
const NOW = new Date('2026-12-14T12:00:00Z');

let mysql: MysqlHandle;
let db: TestDatabase;
const availability = createStockAvailability({ now: () => NOW });

beforeAll(async () => {
  mysql = await startMysql();
  db = await mysql.createDatabase({ migrationsDir: 'migrations' });
});

afterAll(async () => {
  await db.drop();
  await mysql.stop();
});

beforeEach(async () => {
  for (const table of ['product_variants', 'products', 'categories', 'outbox'])
    await db.pool.query(`DELETE FROM ${table}`);
  await db.pool.query("INSERT INTO categories (id, venue_id, slug, name) VALUES (?, ?, 'raciones', 'Raciones')", [
    CATEGORY,
    VENUE,
  ]);
  for (const [id, name] of [
    [PULPO, 'Pulpo'],
    [TORTILLA, 'Tortilla'],
  ]) {
    await db.pool.query('INSERT INTO products (id, venue_id, category_id, name) VALUES (?, ?, ?, ?)', [
      id,
      VENUE,
      CATEGORY,
      name,
    ]);
  }
  for (const [id, product, name] of [
    [PULPO_RACION, PULPO, 'Ración'],
    [PULPO_MEDIA, PULPO, 'Media'],
    [TORTILLA_UNICA, TORTILLA, 'Única'],
  ]) {
    await db.pool.query('INSERT INTO product_variants (id, product_id, name, price_cents) VALUES (?, ?, ?, 1200)', [
      id,
      product,
      name,
    ]);
  }
});

const apply = (variantIds: string[], available: boolean) =>
  withTransaction(db.pool, (tx) => availability.apply(tx, VENUE, variantIds, available));

async function stateOf(id: string): Promise<{ available: boolean; reason: string | null }> {
  const [rows] = await db.pool.query<RowDataPacket[]>(
    'SELECT is_available, sold_out_reason FROM products WHERE id = ?',
    [id],
  );
  return { available: rows[0]?.['is_available'] === 1, reason: rows[0]?.['sold_out_reason'] as string | null };
}

async function published(): Promise<Record<string, unknown>[]> {
  const [rows] = await db.pool.query<RowDataPacket[]>(
    "SELECT payload FROM outbox WHERE type = 'menu.availability' ORDER BY occurred_at",
  );
  return rows.map((row) => {
    const payload = typeof row['payload'] === 'string' ? JSON.parse(row['payload']) : row['payload'];
    return (payload as { data: Record<string, unknown> }).data;
  });
}

describe('availability from the stock', () => {
  it('sells a dish out when one of its variants runs out, and says so once', async () => {
    await apply([PULPO_RACION, PULPO_MEDIA], false);
    expect(await stateOf(PULPO)).toEqual({ available: false, reason: 'stock' });
    expect(await stateOf(TORTILLA)).toEqual({ available: true, reason: null });
    expect(await published()).toEqual([{ product_id: PULPO, is_available: false, reason: 'stock' }]);
  });

  it('changes nothing for a dish that is already sold out, whoever sold it out', async () => {
    await db.pool.query("UPDATE products SET is_available = 0, sold_out_reason = 'agotado' WHERE id = ?", [PULPO]);
    await apply([PULPO_RACION], false);
    expect(await stateOf(PULPO)).toEqual({ available: false, reason: 'agotado' });
    expect(await published()).toEqual([]);
  });

  it('puts a dish back only when the stock sold it out', async () => {
    await apply([PULPO_RACION], false);
    await apply([PULPO_RACION], true);
    expect(await stateOf(PULPO)).toEqual({ available: true, reason: null });
    expect(await published()).toEqual([
      { product_id: PULPO, is_available: false, reason: 'stock' },
      { product_id: PULPO, is_available: true, reason: null },
    ]);
    await db.pool.query("UPDATE products SET is_available = 0, sold_out_reason = 'agotado' WHERE id = ?", [TORTILLA]);
    await apply([TORTILLA_UNICA], true);
    expect(await stateOf(TORTILLA)).toEqual({ available: false, reason: 'agotado' });
  });

  it('ignores variants it does not know and archived dishes', async () => {
    await db.pool.query('UPDATE products SET archived_at = NOW(3) WHERE id = ?', [TORTILLA]);
    await apply(['unknown', TORTILLA_UNICA], false);
    expect(await stateOf(TORTILLA)).toEqual({ available: true, reason: null });
    expect(await published()).toEqual([]);
    await apply([], false);
  });
});
