import { expectEventMatches, expectMatchesOpenApi } from '@barpraza/testing';
import type { RowDataPacket } from 'mysql2';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type Harness, idOf, outboxPayloads, send, type SendOptions, startHarness } from './support/harness.js';
import { EXTRAS, PUNTO } from './support/menu-fixtures.js';

let h: Harness;
let pulpo: string;
let tortilla: string;

beforeAll(async () => {
  h = await startHarness();
});
beforeEach(async () => {
  await h.reset();
  pulpo = await idOf(h, 'Pulpo á feira');
  tortilla = await idOf(h, 'Tortilla de patatas');
});
afterAll(async () => {
  await h.stop();
});

type Group = { id: string; name: string; modifiers: { id: string; name: string; price_delta_cents: number }[] };

const put = (id: string, groups: unknown, options: SendOptions = {}) =>
  send(h, 'put', `/api/v1/products/${id}/modifiers`, { body: { groups }, ...options });
const list = (options: SendOptions = {}) => send(h, 'get', '/api/v1/admin/modifier-groups', options);

async function saveGroups(id: string, groups: unknown): Promise<Group[]> {
  const res = await put(id, groups);
  expect(res.status).toBe(200);
  return res.body.groups as Group[];
}

/** Saves one group and answers it. */
async function saveGroup(id: string, group: unknown): Promise<Group> {
  const [saved] = await saveGroups(id, [group]);
  if (saved === undefined) throw new Error('no group saved');
  return saved;
}

async function count(table: string): Promise<number> {
  const [rows] = await h.db.pool.query<RowDataPacket[]>(`SELECT COUNT(*) AS n FROM ${table}`);
  return Number(rows[0]?.['n']);
}

const clearOutbox = () => h.db.pool.query('DELETE FROM outbox');
const updatedDishes = async () => (await outboxPayloads(h, 'product.updated')).map((event) => event.data['product_id']);

async function expectNothingWritten(): Promise<void> {
  for (const table of ['modifier_groups', 'modifiers', 'product_modifier_groups', 'outbox']) {
    expect(await count(table), table).toBe(0);
  }
}

describe('PUT /api/v1/products/{id}/modifiers', () => {
  it('creates the groups of a dish in the order sent', async () => {
    const res = await put(pulpo, [PUNTO, EXTRAS]);
    expect(res.status).toBe(200);
    expectMatchesOpenApi(res, 'catalog', 'putProductsByIdModifiers');
    const withId = (group: typeof PUNTO) => ({
      ...group,
      id: expect.any(String),
      modifiers: group.modifiers.map((modifier) => ({ ...modifier, id: expect.any(String), allergens: null })),
    });
    expect(res.body).toEqual({ id: pulpo, groups: [withId(PUNTO), withId(EXTRAS)] });
  });

  it('audits the change and announces the dish', async () => {
    await saveGroups(pulpo, [PUNTO]);
    const audits = await outboxPayloads(h, 'audit.entry');
    expect(audits.map((entry) => entry.data['action'])).toEqual(['catalog.modifiers_changed']);
    const events = await outboxPayloads(h, 'product.updated');
    expect(events.map((event) => event.data)).toEqual([{ product_id: pulpo, fields: ['modifiers'] }]);
    expectEventMatches(events[0], 'product.updated');
  });

  it('changes the order of the groups', async () => {
    const [punto, extras] = await saveGroups(pulpo, [PUNTO, EXTRAS]);
    const groups = await saveGroups(pulpo, [asBody(extras), asBody(punto)]);
    expect(groups.map((group) => group.id)).toEqual([extras?.id, punto?.id]);
  });

  it('keeps the id of a modifier with the same name, adds the new one and deletes the missing one', async () => {
    const before = await saveGroup(pulpo, EXTRAS);
    const after = await saveGroup(pulpo, {
      ...EXTRAS,
      id: before.id,
      modifiers: [
        { name: 'Aguacate', price_delta_cents: 200 },
        { name: 'Queso', price_delta_cents: 120 },
      ],
    });
    expect(after.id).toBe(before.id);
    expect(after.modifiers).toEqual([
      { id: expect.any(String), name: 'Aguacate', price_delta_cents: 200, allergens: null },
      { id: before.modifiers[0]?.id, name: 'Queso', price_delta_cents: 120, allergens: null },
    ]);
    expect(await count('modifiers')).toBe(2);
  });

  it('changes a shared group for every dish that uses it, and announces each one', async () => {
    const group = await saveGroup(pulpo, EXTRAS);
    await saveGroup(tortilla, asBody(group));
    await clearOutbox();
    await saveGroup(pulpo, { ...asBody(group), name: 'Añadidos' });
    expect([...(await updatedDishes())].sort()).toEqual([pulpo, tortilla].sort());
    const { body } = await list();
    expect(body.groups).toHaveLength(1);
    expect(body.groups[0].name).toBe('Añadidos');
  });

  it('announces only the dish that takes a shared group without changing it', async () => {
    const group = await saveGroup(pulpo, EXTRAS);
    await clearOutbox();
    await saveGroup(tortilla, asBody(group));
    expect(await updatedDishes()).toEqual([tortilla]);
  });

  it('deletes a group once no dish uses it, and keeps it while one does', async () => {
    const group = await saveGroup(pulpo, EXTRAS);
    await saveGroup(tortilla, asBody(group));
    expect(await saveGroups(pulpo, [])).toEqual([]);
    expect(await count('modifier_groups')).toBe(1);
    await saveGroups(tortilla, []);
    expect(await count('modifier_groups')).toBe(0);
    expect(await count('modifiers')).toBe(0);
  });

  it('writes nothing when nothing changes', async () => {
    const group = await saveGroup(pulpo, EXTRAS);
    await clearOutbox();
    expect(await saveGroup(pulpo, asBody(group))).toEqual(group);
    expect(await count('outbox')).toBe(0);
  });

  it('writes nothing when a dish without groups gets none', async () => {
    expect(await saveGroups(pulpo, [])).toEqual([]);
    await expectNothingWritten();
  });

  it('takes the largest values allowed', async () => {
    const modifiers = Array.from({ length: 20 }, (_, index) => ({
      name: `${String(index).padStart(2, '0')}${'x'.repeat(38)}`,
      price_delta_cents: 100_000,
    }));
    const groups = Array.from({ length: 10 }, (_, index) => ({
      name: `${String(index)}${'x'.repeat(39)}`,
      min_choices: 10,
      max_choices: 10,
      modifiers,
    }));
    expect(await saveGroups(pulpo, groups)).toHaveLength(10);
  });

  it('stores text that looks like SQL as plain text', async () => {
    const name = "'); DROP TABLE modifiers; --";
    const group = await saveGroup(pulpo, {
      ...EXTRAS,
      name,
      modifiers: [{ name, price_delta_cents: 0 }],
      max_choices: 1,
    });
    expect(group).toMatchObject({ name, modifiers: [{ name }] });
    expect(await count('modifiers')).toBe(1);
  });
});

/** A saved group as a write body: it names the group by id and its modifiers by name. */
function asBody(group: Group | undefined) {
  if (group === undefined) throw new Error('no group');
  return { ...group, modifiers: group.modifiers.map(({ name, price_delta_cents }) => ({ name, price_delta_cents })) };
}

describe('PUT /api/v1/products/{id}/modifiers refusals', () => {
  const queso = { name: 'Queso', price_delta_cents: 100 };
  const one = (change: object) => [{ ...EXTRAS, ...change }];
  const oneModifier = (change: object) => one({ max_choices: 1, modifiers: [{ ...queso, ...change }] });

  it.each([
    ['more choices needed than allowed', one({ min_choices: 2, max_choices: 1 })],
    ['more choices than modifiers', one({ max_choices: 3 })],
    ['no choice allowed', one({ max_choices: 0 })],
    ['a negative minimum', one({ min_choices: -1 })],
    ['a fractional minimum', one({ min_choices: 0.5 })],
    ['a maximum over 10', one({ max_choices: 11 })],
    ['two modifiers with the same name', one({ modifiers: [queso, queso] })],
    ['two modifiers whose names differ only in case', one({ modifiers: [queso, { ...queso, name: 'QUESO' }] })],
    ['no modifiers', one({ modifiers: [] })],
    [
      'more than 20 modifiers',
      one({ modifiers: Array.from({ length: 21 }, (_, index) => ({ ...queso, name: `Extra ${String(index)}` })) }),
    ],
    ['more than 10 groups', Array(11).fill(EXTRAS)],
    ['an empty group name', one({ name: '' })],
    ['a group name over 40 characters', one({ name: 'x'.repeat(41) })],
    ['an empty modifier name', oneModifier({ name: '' })],
    ['a modifier name over 40 characters', oneModifier({ name: 'x'.repeat(41) })],
    ['a negative price', oneModifier({ price_delta_cents: -1 })],
    ['a fractional price', oneModifier({ price_delta_cents: 0.5 })],
    ['a price as text', oneModifier({ price_delta_cents: '100' })],
    ['a price that is too large', oneModifier({ price_delta_cents: 100_001 })],
    ['an unknown field in a group', one({ venue_id: 'other' })],
    ['an unknown field in a modifier', oneModifier({ is_free: true })],
    ['an unknown group id', one({ id: 'nope' })],
    ['a body without a list', 'all'],
  ])('refuses %s with 422 and writes nothing', async (_name, groups) => {
    const res = await put(pulpo, groups);
    expect(res.status).toBe(422);
    expectMatchesOpenApi(res, 'catalog', 'putProductsByIdModifiers');
    await expectNothingWritten();
  });

  it('refuses an unknown field in the body', async () => {
    const res = await put(pulpo, [], { body: { groups: [], price_cents: 1 } });
    expect(res.status).toBe(422);
  });

  it('refuses the same group twice', async () => {
    const group = asBody(await saveGroup(pulpo, EXTRAS));
    expect((await put(pulpo, [group, group])).status).toBe(422);
  });

  it('refuses a group of another venue and leaves it as it was', async () => {
    const group = await saveGroup(tortilla, EXTRAS);
    await h.db.pool.query("UPDATE modifier_groups SET venue_id = 'other'");
    const res = await put(pulpo, [{ ...asBody(group), name: 'Robado' }]);
    expect(res.status).toBe(422);
    const [rows] = await h.db.pool.query<RowDataPacket[]>('SELECT name FROM modifier_groups');
    expect(rows).toEqual([{ name: 'Extras' }]);
  });

  it('answers 404 for a dish that is unknown, archived or of another venue', async () => {
    await h.db.pool.query('UPDATE products SET archived_at = NOW(3) WHERE id = ?', [pulpo]);
    await h.db.pool.query("UPDATE products SET venue_id = 'other' WHERE id = ?", [tortilla]);
    for (const id of ['nope', pulpo, tortilla]) {
      const res = await put(id, [EXTRAS]);
      expect(res.status).toBe(404);
      expectMatchesOpenApi(res, 'catalog', 'putProductsByIdModifiers');
    }
    await expectNothingWritten();
  });

  it.each([
    ['no session', { anonymous: true }, 401],
    ['no permission', { perms: ['orders.view'] }, 403],
    ['no CSRF pair', { csrf: false }, 403],
  ])('refuses a call with %s and writes nothing', async (_name, options, status) => {
    const res = await put(pulpo, [EXTRAS], options);
    expect(res.status).toBe(status);
    expectMatchesOpenApi(res, 'catalog', 'putProductsByIdModifiers');
    await expectNothingWritten();
  });
});

describe('GET /api/v1/admin/modifier-groups', () => {
  it('lists each group with the dishes that use it', async () => {
    const group = await saveGroup(pulpo, EXTRAS);
    await saveGroup(tortilla, asBody(group));
    const res = await list();
    expect(res.status).toBe(200);
    expectMatchesOpenApi(res, 'catalog', 'getAdminModifierGroups');
    expect(res.body.groups).toEqual([{ ...group, products: expect.any(Array) }]);
    expect(res.body.groups[0].products).toHaveLength(2);
    expect(res.body.groups[0].products).toEqual(
      expect.arrayContaining([
        { id: pulpo, name: 'Pulpo á feira' },
        { id: tortilla, name: 'Tortilla de patatas' },
      ]),
    );
  });

  it('answers an empty list without groups, and never a group of another venue', async () => {
    expect((await list()).body).toEqual({ groups: [] });
    await saveGroup(pulpo, EXTRAS);
    await h.db.pool.query("UPDATE modifier_groups SET venue_id = 'other'");
    expect((await list()).body).toEqual({ groups: [] });
  });

  it.each([
    ['no session', { anonymous: true }, 401],
    ['no permission', { perms: ['orders.view'] }, 403],
  ])('refuses a call with %s', async (_name, options, status) => {
    const res = await list(options);
    expect(res.status).toBe(status);
    expectMatchesOpenApi(res, 'catalog', 'getAdminModifierGroups');
  });
});
