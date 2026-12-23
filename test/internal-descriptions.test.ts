import { randomUUID } from 'node:crypto';
import { expectMatchesOpenApi } from '@barpraza/testing';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type Harness, idOf, outboxPayloads, send, startHarness } from './support/harness.js';

const STAFF_ID = '22222222-2222-4222-8222-222222222222';
const accepted = { locale: 'gl', description: 'Polbo cocido con pemento.', staff_id: STAFF_ID, staff_name: 'Uxía' };

let h: Harness;
let pulpo: string;

beforeAll(async () => {
  h = await startHarness();
});
beforeEach(async () => {
  await h.reset();
  pulpo = await idOf(h, 'Pulpo á feira');
});
afterAll(async () => {
  await h.stop();
});

async function write(body: object, id = pulpo, scope = 'texts.write') {
  const token = await h.jwks.signServiceToken({ sub: 'intel', scope });
  return request(h.app).put(`/internal/products/${id}/description`).set('Authorization', `Bearer ${token}`).send(body);
}

async function shown(locale: string): Promise<string | null | undefined> {
  const res = await send(h, 'get', `/api/v1/menu?locale=${locale}`, { anonymous: true });
  const categories = res.body.categories as { items: { id: string; description: string | null }[] }[];
  return categories.flatMap((category) => category.items).find((item) => item.id === pulpo)?.description;
}

describe('PUT /internal/products/{id}/description', () => {
  it.each(['gl', 'en', 'pt'])('writes the %s translation and leaves the dish as it was', async (locale) => {
    const before = await shown('es');
    const res = await write({ ...accepted, locale });
    expect(res.status).toBe(204);
    expectMatchesOpenApi(res, 'catalog', 'putInternalProductDescription');
    expect(await shown(locale)).toBe(accepted.description);
    expect(await shown('es')).toBe(before);
  });

  it('writes the text of the dish itself in Spanish', async () => {
    expect((await write({ ...accepted, locale: 'es', description: 'Pulpo con pimentón.' })).status).toBe(204);
    expect(await shown('es')).toBe('Pulpo con pimentón.');
  });

  it('audits the change as the staff member who accepted it and tells the other services', async () => {
    await write(accepted);
    const [entry] = await outboxPayloads(h, 'audit.entry');
    expect(entry?.data).toMatchObject({ actor_id: STAFF_ID, entity: 'product', entity_id: pulpo });
    expect(await outboxPayloads(h, 'product.updated')).toHaveLength(1);
  });

  it.each(['es', 'gl'])('answers 404 for a dish that does not exist, in %s', async (locale) => {
    const res = await write({ ...accepted, locale }, randomUUID());
    expect(res.status).toBe(404);
    expectMatchesOpenApi(res, 'catalog', 'putInternalProductDescription');
  });

  it.each([
    {},
    { ...accepted, locale: 'fr' },
    { ...accepted, description: '  ' },
    { ...accepted, description: 'x'.repeat(501) },
    { ...accepted, staff_id: '' },
    { ...accepted, price_cents: 1 },
  ])('refuses a body that does not match: %j', async (body) => {
    expect((await write(body)).status).toBe(422);
  });

  it('refuses another scope, a browser and no token', async () => {
    const path = `/internal/products/${pulpo}/description`;
    expect((await write(accepted, pulpo, 'jobs.run')).status).toBe(403);
    expect((await request(h.app).put(path).set('Cookie', 'a=1').send(accepted)).status).toBe(403);
    expect((await request(h.app).put(path).send(accepted)).status).toBe(401);
  });
});
