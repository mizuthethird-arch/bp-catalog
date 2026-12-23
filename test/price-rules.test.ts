import { BAR_PRAZA_VENUE_ID, expectEventMatches, expectMatchesOpenApi } from '@barpraza/testing';
import type { RowDataPacket } from 'mysql2';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { offersOf, type PriceRuleValues } from '../src/domain/price-rules.js';
import { listPriceRules } from '../src/infrastructure/price-rules.repository.js';
import { type Harness, idOf, outboxPayloads, send, type SendOptions, startHarness } from './support/harness.js';
import { menuDelDia, variantOf } from './support/menu-fixtures.js';

const rule = (change: Partial<PriceRuleValues> = {}): PriceRuleValues => ({
  name: 'Hora feliz',
  kind: 'percent',
  value: 20,
  scope: 'all',
  target_id: null,
  days: [1, 2, 3, 4, 5],
  starts_at: '17:00',
  ends_at: '19:00',
  channels: ['bar', 'table'],
  is_active: true,
  ...change,
});

describe('offersOf', () => {
  const variant = { id: 'v1', productId: 'p1', categoryId: 'c1', priceCents: 1150 };
  const pricesOf = (...rules: PriceRuleValues[]) => offersOf(rules, variant).map((offer) => offer.price_cents);

  it.each([
    ['a percentage', rule(), [920]],
    ['a percentage rounded to the nearest cent', rule({ value: 33 }), [771]],
    ['the whole price', rule({ value: 100 }), [0]],
    ['an amount', rule({ kind: 'amount', value: 300 }), [850]],
    ['an amount over the price', rule({ kind: 'amount', value: 5000 }), [0]],
    ['a fixed price', rule({ kind: 'fixed', value: 1000 }), [1000]],
    ['a fixed price equal to the normal one', rule({ kind: 'fixed', value: 1150 }), []],
    ['a fixed price over the normal one', rule({ kind: 'fixed', value: 2000 }), []],
    ['a paused rule', rule({ is_active: false }), []],
    ['its category', rule({ scope: 'category', target_id: 'c1' }), [920]],
    ['another category', rule({ scope: 'category', target_id: 'p1' }), []],
    ['its dish', rule({ scope: 'product', target_id: 'p1' }), [920]],
    ['another dish', rule({ scope: 'product', target_id: 'p2' }), []],
    ['its size', rule({ scope: 'variant', target_id: 'v1' }), [920]],
    ['another size', rule({ scope: 'variant', target_id: 'v2' }), []],
  ])('of %s', (_name, input, expected) => {
    expect(pricesOf(input)).toEqual(expected);
  });

  it('gives one offer for each rule that reaches the size, with its times and channels', () => {
    expect(offersOf([rule(), rule({ kind: 'fixed', value: 500, ends_at: '24:00' })], variant)).toEqual([
      { price_cents: 920, days: [1, 2, 3, 4, 5], starts_at: '17:00', ends_at: '19:00', channels: ['bar', 'table'] },
      { price_cents: 500, days: [1, 2, 3, 4, 5], starts_at: '17:00', ends_at: '24:00', channels: ['bar', 'table'] },
    ]);
  });
});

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

const post = (body: unknown, options: SendOptions = {}) => send(h, 'post', '/api/v1/price-rules', { body, ...options });
const put = (id: string, body: unknown, options: SendOptions = {}) =>
  send(h, 'put', `/api/v1/price-rules/${id}`, { body, ...options });
const list = (options: SendOptions = {}) => send(h, 'get', '/api/v1/admin/price-rules', options);
const clearOutbox = () => h.db.pool.query('DELETE FROM outbox');
const announced = async () =>
  (await outboxPayloads(h, 'product.updated')).map((event) => event.data['product_id']).sort();

async function create(change: Partial<PriceRuleValues> = {}): Promise<string> {
  const res = await post(rule(change));
  expect(res.status).toBe(200);
  return (res.body as { id: string }).id;
}

async function categoryOf(dish: string): Promise<string> {
  const [rows] = await h.db.pool.query<RowDataPacket[]>('SELECT category_id FROM products WHERE name = ?', [dish]);
  return String(rows[0]?.['category_id']);
}

async function menuDish(name: string) {
  const res = await send(h, 'get', '/api/v1/menu', { anonymous: true });
  expectMatchesOpenApi(res, 'catalog', 'getMenu');
  type Dish = { id: string; name: string; variants: { name: string; price_cents: number; offers: object[] }[] };
  const dishes = (res.body.categories as { items: Dish[] }[]).flatMap((category) => category.items);
  return dishes.find((dish) => dish.name === name) as Dish;
}

describe('POST /api/v1/price-rules', () => {
  it('creates a rule, names its target and shows the offer on the menu beside the normal price', async () => {
    const pulpo = await idOf(h, 'Pulpo á feira');
    const res = await post(rule({ scope: 'product', target_id: pulpo, days: [5, 1] }));
    expect(res.status).toBe(200);
    expectMatchesOpenApi(res, 'catalog', 'postPriceRules');
    expect(res.body).toEqual({
      ...rule({ scope: 'product', target_id: pulpo, days: [1, 5] }),
      id: expect.any(String),
      target_name: 'Pulpo á feira',
    });
    const times = { days: [1, 5], starts_at: '17:00', ends_at: '19:00', channels: ['bar', 'table'] };
    expect((await menuDish('Pulpo á feira')).variants).toMatchObject([
      { price_cents: 1100, offers: [{ price_cents: 880, ...times }] },
      { price_cents: 1900, offers: [{ price_cents: 1520, ...times }] },
    ]);
    expect((await menuDish('Flan casero')).variants).toMatchObject([{ offers: [] }]);
  });

  it('names a category and a size', async () => {
    const category = await categoryOf('Pulpo á feira');
    const size = await variantOf(h, 'Pulpo á feira', 'Media');
    const inCategory = await post(rule({ scope: 'category', target_id: category }));
    expect(inCategory.body.target_name).toBe('Raciones');
    const inSize = await post(rule({ scope: 'variant', target_id: size }));
    expect(inSize.body.target_name).toBe('Pulpo á feira · Media');
    const [media, entera] = (await menuDish('Pulpo á feira')).variants;
    expect([media?.offers.length, entera?.offers.length]).toEqual([2, 1]);
  });

  it('is active unless told otherwise', async () => {
    const short: Partial<PriceRuleValues> = rule();
    delete short.is_active;
    expect((await post(short)).body.is_active).toBe(true);
  });

  it('audits the rule and announces only the dishes whose price changes', async () => {
    const pulpo = await idOf(h, 'Pulpo á feira');
    await create({ scope: 'product', target_id: pulpo });
    const audits = await outboxPayloads(h, 'audit.entry');
    expect(audits.map((entry) => entry.data['action'])).toEqual(['catalog.price_rule_created']);
    expectEventMatches(audits[0], 'audit.entry');
    expect(await announced()).toEqual([pulpo]);
    expectEventMatches((await outboxPayloads(h, 'product.updated'))[0], 'product.updated');
  });

  it('announces nothing for a paused rule', async () => {
    await create({ is_active: false });
    expect(await announced()).toEqual([]);
  });

  it('does not touch the price of a combo', async () => {
    await send(h, 'post', '/api/v1/bundles', { body: await menuDelDia(h) });
    await create();
    const res = await send(h, 'get', '/api/v1/menu', { anonymous: true });
    expect(res.body.bundles[0].price_cents).toBe(1400);
    expect(res.body.bundles[0]).not.toHaveProperty('offers');
  });

  it('stores text that looks like SQL as plain text', async () => {
    const name = "'); DROP TABLE price_rules; --";
    expect((await post(rule({ name }))).body.name).toBe(name);
    expect((await list()).body.price_rules).toHaveLength(1);
  });

  it.each([
    ['no name', { name: ' ' }],
    ['a name over 80 characters', { name: 'x'.repeat(81) }],
    ['an unknown kind', { kind: 'gift' }],
    ['a value of zero', { value: 0 }],
    ['a value with decimals', { value: 1.5 }],
    ['a percentage over 100', { value: 101 }],
    ['an amount over the limit', { kind: 'amount', value: 1_000_001 }],
    ['an unknown scope', { scope: 'venue' }],
    ['the whole carta with a target', { target_id: 'x' }],
    ['a dish without a target', { scope: 'product' }],
    ['no day', { days: [] }],
    ['a day twice', { days: [1, 1] }],
    ['day 8', { days: [8] }],
    ['an end before the start', { starts_at: '19:00', ends_at: '17:00' }],
    ['an end equal to the start', { ends_at: '17:00' }],
    ['a start at 24:00', { starts_at: '24:00', ends_at: '24:00' }],
    ['a time that does not exist', { ends_at: '25:00' }],
    ['no channel', { channels: [] }],
    ['a channel twice', { channels: ['bar', 'bar'] }],
    ['an unknown channel', { channels: ['web'] }],
    ['an unknown field', { venue_id: 'other' }],
  ])('answers 422 to %s and writes nothing', async (_name, change) => {
    const res = await post({ ...rule(), ...change });
    expect(res.status).toBe(422);
    expectMatchesOpenApi(res, 'catalog', 'postPriceRules');
    expect((await list()).body.price_rules).toEqual([]);
    expect(await outboxPayloads(h, 'audit.entry')).toEqual([]);
  });

  it.each(['category', 'product', 'variant'] as const)('answers 422 to an unknown %s', async (scope) => {
    expect((await post(rule({ scope, target_id: 'nope' }))).status).toBe(422);
  });

  it('answers 422 to an archived dish', async () => {
    const id = await idOf(h, 'Flan casero');
    await send(h, 'post', `/api/v1/products/${id}/archive`);
    expect((await post(rule({ scope: 'product', target_id: id }))).status).toBe(422);
  });

  it('accepts a rule until the end of the day', async () => {
    await create({ starts_at: '00:00', ends_at: '24:00' });
  });
});

describe('PUT /api/v1/price-rules/{id}', () => {
  it('replaces the rule and announces the dishes that lose or get an offer', async () => {
    const pulpo = await idOf(h, 'Pulpo á feira');
    const flan = await idOf(h, 'Flan casero');
    const id = await create({ scope: 'product', target_id: pulpo });
    await clearOutbox();
    const res = await put(id, rule({ scope: 'product', target_id: flan, kind: 'fixed', value: 100 }));
    expect(res.status).toBe(200);
    expectMatchesOpenApi(res, 'catalog', 'putPriceRulesById');
    expect(res.body).toMatchObject({ id, target_name: 'Flan casero', kind: 'fixed', value: 100 });
    expect(await announced()).toEqual([pulpo, flan].sort());
    expect((await list()).body.price_rules).toHaveLength(1);
  });

  it('pauses the rule, and the menu shows no offer', async () => {
    const id = await create();
    expect((await put(id, rule({ is_active: false }))).status).toBe(200);
    expect((await menuDish('Pulpo á feira')).variants).toMatchObject([{ offers: [] }, { offers: [] }]);
  });

  it('writes no event when only the name changes, except the audit, and nothing when nothing changes', async () => {
    const id = await create();
    await clearOutbox();
    await put(id, rule({ name: 'Vermú' }));
    expect(await announced()).toEqual([]);
    expect(await outboxPayloads(h, 'audit.entry')).toHaveLength(1);
    await clearOutbox();
    await put(id, rule({ name: 'Vermú' }));
    expect(await outboxPayloads(h, 'audit.entry')).toEqual([]);
  });

  it('keeps the other rules of the carta', async () => {
    const first = await create();
    await create({ name: 'Otra', value: 50 });
    await put(first, rule({ value: 10 }));
    expect((await menuDish('Pulpo á feira')).variants[0]?.offers).toMatchObject([
      { price_cents: 990 },
      { price_cents: 550 },
    ]);
  });

  it('answers 404 to an unknown rule and 422 to a body out of the contract', async () => {
    const res = await put('nope', rule());
    expect(res.status).toBe(404);
    expectMatchesOpenApi(res, 'catalog', 'putPriceRulesById');
    expect((await put(await create(), { name: 'x' })).status).toBe(422);
  });

  it('cannot reach a rule of another venue', async () => {
    const id = await create();
    await h.db.pool.query("UPDATE price_rules SET venue_id = 'other'");
    expect((await put(id, rule())).status).toBe(404);
    expect(await listPriceRules(h.db.pool, BAR_PRAZA_VENUE_ID)).toEqual([]);
  });
});

describe('GET /api/v1/admin/price-rules', () => {
  it('lists the rules, oldest first, and a rule whose dish was archived has no target name', async () => {
    const flan = await idOf(h, 'Flan casero');
    await create({ name: 'Flan', scope: 'product', target_id: flan });
    await h.db.pool.query("UPDATE price_rules SET created_at = '2026-01-01'");
    await create({ name: 'Todo', is_active: false });
    await send(h, 'post', `/api/v1/products/${flan}/archive`);
    const res = await list();
    expectMatchesOpenApi(res, 'catalog', 'getAdminPriceRules');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body.price_rules).toMatchObject([
      { name: 'Flan', target_name: null, is_active: true },
      { name: 'Todo', target_name: null, is_active: false },
    ]);
  });
});

describe('who can manage the price rules', () => {
  it('needs a session, catalog.manage and, to write, the CSRF pair', async () => {
    const id = await create();
    for (const call of [
      list,
      (options: SendOptions) => post(rule(), options),
      (o: SendOptions) => put(id, rule(), o),
    ]) {
      expect((await call({ anonymous: true })).status).toBe(401);
      expect((await call({ perms: ['products.soldout'] })).status).toBe(403);
    }
    expect((await post(rule(), { csrf: false })).status).toBe(403);
    expect((await put(id, rule(), { csrf: false })).status).toBe(403);
    expect((await list()).body.price_rules).toHaveLength(1);
  });
});
