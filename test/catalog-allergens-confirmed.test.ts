import { expectMatchesOpenApi } from '@barpraza/testing';
import type { RowDataPacket } from 'mysql2';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type Harness, send, startHarness } from './support/harness.js';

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

const createHidden = async (name = 'Flan') => {
  const res = await send(h, 'post', '/api/v1/products', { body: { category: 'postres', name, channel: 'hidden' } });
  expect(res.status).toBe(200);
  return res.body.id as string;
};

describe('dish allergens must be saved before a dish is public (T102)', () => {
  it('refuses to create a public dish whose allergens were never saved', async () => {
    const res = await send(h, 'post', '/api/v1/products', {
      body: { category: 'postres', name: 'Flan', channel: 'all' },
    });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('allergens_unconfirmed');
    expectMatchesOpenApi(res, 'catalog', 'postProducts');
  });

  it('creates a hidden dish without allergens, marked as not confirmed', async () => {
    const res = await send(h, 'post', '/api/v1/products', {
      body: { category: 'postres', name: 'Flan', channel: 'hidden' },
    });
    expect(res.status).toBe(200);
    expect(res.body.allergens_confirmed).toBe(false);
    expectMatchesOpenApi(res, 'catalog', 'postProducts');
  });

  it('refuses to publish a dish whose allergens were never saved, and keeps it hidden', async () => {
    const id = await createHidden();
    const res = await send(h, 'patch', `/api/v1/products/${id}`, { body: { channel: 'app' } });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('allergens_unconfirmed');
    expectMatchesOpenApi(res, 'catalog', 'patchProductsById');
    const [rows] = await h.db.pool.query<RowDataPacket[]>('SELECT channel_visibility FROM products WHERE id = ?', [id]);
    expect(rows[0]?.['channel_visibility']).toBe('hidden');
  });

  it('publishes the dish once its allergens are saved, even when there are none', async () => {
    const id = await createHidden();
    const saved = await send(h, 'put', `/api/v1/products/${id}/allergens`, { body: { allergens: [] } });
    expect(saved.status).toBe(200);
    const published = await send(h, 'patch', `/api/v1/products/${id}`, { body: { channel: 'all' } });
    expect(published.status).toBe(200);
    expect(published.body.allergens_confirmed).toBe(true);
  });

  it('keeps a hidden dish editable without allergens', async () => {
    const id = await createHidden();
    const res = await send(h, 'patch', `/api/v1/products/${id}`, { body: { name: 'Flan de huevo' } });
    expect(res.status).toBe(200);
    expect(res.body.allergens_confirmed).toBe(false);
  });
});
