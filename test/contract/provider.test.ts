import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { idOf, send, startHarness, type Harness } from '../support/harness.js';
import { loadPacts, mismatches } from '../support/pacts.js';

const pacts = loadPacts();
let harness: Harness;
let dish: string;

beforeAll(async () => {
  harness = await startHarness();
});
afterAll(async () => {
  await harness.stop();
});
beforeEach(async () => {
  await harness.reset();
  dish = await idOf(harness, 'Pulpo á feira');
  const saved = await send(harness, 'put', '/api/v1/daily-features', {
    body: { items: [{ kind: 'plato_del_dia', product_id: dish }] },
  });
  expect(saved.status).toBe(200);
});

it('has a pact for each consumer of the catalog', () => {
  expect(pacts.map((pact) => pact.consumer).sort()).toEqual(['bp-ordering', 'bp-public-pwa', 'dashboard-frontend']);
});

describe.each(pacts)('$consumer', ({ interactions }) => {
  it.each(interactions)('$description', async ({ request, response }) => {
    const answer = await send(harness, request.method, request.path.replace('{dish}', dish), {
      anonymous: request.perms === undefined,
      perms: request.perms ?? [],
      body: request.body,
    });
    expect(answer.status).toBe(response.status);
    expect(mismatches(response.body, answer.body)).toEqual([]);
  });
});
