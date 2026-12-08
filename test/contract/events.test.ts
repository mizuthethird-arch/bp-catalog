import { expectEventMatches } from '@barpraza/testing';
import type { RowDataPacket } from 'mysql2';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { idOf, send, startHarness, type Harness } from '../support/harness.js';

let harness: Harness;

beforeAll(async () => {
  harness = await startHarness();
  await harness.reset();
});
afterAll(async () => {
  await harness.stop();
});

async function write(method: 'post' | 'put' | 'patch', url: string, body: unknown, perms = ['catalog.manage']) {
  const answer = await send(harness, method, url, { body, perms });
  expect(answer.status, `${method} ${url}`).toBeLessThan(300);
  return answer.body as { id: string };
}

it('every event the catalog writes to its outbox fits the published contract', async () => {
  const pulpo = await idOf(harness, 'Pulpo á feira');
  const category = await write('post', '/api/v1/categories', { slug: 'contrato', name: 'Contrato' });
  await write('patch', `/api/v1/categories/${category.id}`, { name: 'Dulces' });
  const dish = await write('post', '/api/v1/products', { category: 'contrato', name: 'Tarta', channel: 'hidden' });
  await write('patch', `/api/v1/products/${dish.id}`, { badge: 'nuevo' });
  await write('put', `/api/v1/products/${dish.id}/variants`, { variants: [{ name: 'ración', price_cents: 500 }] });
  await write('put', `/api/v1/products/${dish.id}/allergens`, { allergens: [{ code: 'leche' }] });
  await write('put', `/api/v1/products/${dish.id}/pairings`, { product_ids: [pulpo] });
  await write('put', `/api/v1/translations/product/${dish.id}`, { locale: 'gl', fields: { name: 'Torta' } });
  await write('put', '/api/v1/daily-features', { items: [{ kind: 'temporada', product_id: pulpo }] });
  await write('patch', `/api/v1/products/${pulpo}/availability`, { is_available: false }, ['products.soldout']);
  await write('post', `/api/v1/products/${dish.id}/archive`, {});

  const [rows] = await harness.db.pool.query<RowDataPacket[]>('SELECT type, payload FROM outbox');
  for (const row of rows) expectEventMatches(row['payload'], String(row['type']));
  expect([...new Set(rows.map((row) => String(row['type'])))].sort()).toEqual([
    'audit.entry',
    'menu.availability',
    'product.updated',
  ]);
});
