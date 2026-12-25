import { expectMatchesOpenApi } from '@barpraza/testing';
import type { RowDataPacket } from 'mysql2';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ALLERGEN_CODES } from '../src/domain/catalog-values.js';
import { type Harness, idOf, outboxPayloads, send, startHarness } from './support/harness.js';
import { EXTRAS, menuDelDia } from './support/menu-fixtures.js';

let h: Harness;
let padron: string;
let tortilla: string;

beforeAll(async () => {
  h = await startHarness();
});
beforeEach(async () => {
  await h.reset();
  padron = await idOf(h, 'Pimientos de Padrón');
  tortilla = await idOf(h, 'Tortilla de patatas');
});
afterAll(async () => {
  await h.stop();
});

type ModifierAllergen = { code: string; may_contain: boolean };
type Modifier = { id: string; name: string; price_delta_cents: number; allergens: ModifierAllergen[] | null };
type Group = { id: string; name: string; min_choices: number; max_choices: number; modifiers: Modifier[] };
type MenuDish = {
  id: string;
  pairs_with: string[];
  modifier_groups: {
    name: string;
    modifiers: { name: string; allergens: unknown[]; allergens_confirmed: boolean }[];
  }[];
};
type Menu = { categories: { items: MenuDish[] }[]; bundles: { courses: { options: { name: string }[] }[] }[] };

const contains = (code: string) => ({ code, may_contain: false });
const traces = (code: string) => ({ code, may_contain: true });
const option = (name: string, allergens?: unknown) => ({
  name,
  price_delta_cents: 0,
  ...(allergens !== undefined && { allergens }),
});
const groupWith = (modifiers: object[], min = 0) => ({
  name: 'Salsa',
  min_choices: min,
  max_choices: modifiers.length,
  modifiers,
});

const put = (id: string, groups: unknown) => send(h, 'put', `/api/v1/products/${id}/modifiers`, { body: { groups } });

async function save(id: string, group: object): Promise<Group> {
  const res = await put(id, [group]);
  expect(res.status).toBe(200);
  expectMatchesOpenApi(res, 'catalog', 'putProductsByIdModifiers');
  return res.body.groups[0] as Group;
}

const allergensOf = (group: Group) => group.modifiers.map((modifier) => modifier.allergens);

/** The group as a write body. Its options leave their allergens out unless they are given. */
const bodyOf = (group: Group, allergens?: unknown) => ({
  ...group,
  modifiers: group.modifiers.map(({ name, price_delta_cents }) => ({
    ...option(name, allergens),
    price_delta_cents,
  })),
});

async function storedGroups(): Promise<Group[]> {
  const res = await send(h, 'get', '/api/v1/admin/modifier-groups');
  expect(res.status).toBe(200);
  expectMatchesOpenApi(res, 'catalog', 'getAdminModifierGroups');
  return res.body.groups as Group[];
}

async function count(table: string): Promise<number> {
  const [rows] = await h.db.pool.query<RowDataPacket[]>(`SELECT COUNT(*) AS n FROM ${table}`);
  return Number(rows[0]?.['n']);
}

const clearOutbox = () => h.db.pool.query('DELETE FROM outbox');
const updatedDishes = async () => (await outboxPayloads(h, 'product.updated')).map((event) => event.data['product_id']);

async function readMenu(query = ''): Promise<Menu> {
  const res = await send(h, 'get', `/api/v1/menu${query}`, { anonymous: true });
  expect(res.status).toBe(200);
  expectMatchesOpenApi(res, 'catalog', 'getMenu');
  return res.body as Menu;
}

const auditedGroups = (values: string) =>
  JSON.parse((JSON.parse(values) as { modifiers: string }).modifiers) as Group[];

const dishIn = (menu: Menu, id: string) =>
  menu.categories.flatMap((category) => category.items).find((dish) => dish.id === id);
const readDish = async (id: string, query = '') => dishIn(await readMenu(query), id);
const optionNames = (dish?: MenuDish) =>
  dish?.modifier_groups.map((group) => group.modifiers.map((modifier) => modifier.name));

describe('saving the allergens of an option', () => {
  it('stores what it contains and its traces, and "contains" is the default', async () => {
    const group = await save(padron, groupWith([option('Alioli', [{ code: 'huevo' }, traces('leche')])]));
    expect(allergensOf(group)).toEqual([[contains('huevo'), traces('leche')]]);
    expect(allergensOf((await storedGroups())[0] as Group)).toEqual([[contains('huevo'), traces('leche')]]);
  });

  it('answers the codes in the order of the regulation', async () => {
    const reversed = [...ALLERGEN_CODES].reverse().map(contains);
    const group = await save(padron, groupWith([option('Todo', reversed)]));
    expect(allergensOf(group)).toEqual([ALLERGEN_CODES.map(contains)]);
  });

  it('gives null to a new option without them, and tells it apart from confirmed none', async () => {
    const group = await save(padron, groupWith([option('Dulce'), option('Picante', null), option('Sal', [])]));
    expect(allergensOf(group)).toEqual([null, null, []]);
    expect(allergensOf((await storedGroups())[0] as Group)).toEqual([null, null, []]);
  });

  it.each([
    ['a list', [contains('huevo')]],
    ['confirmed none', []],
  ])('keeps %s when they are left out and the option keeps its name', async (_name, allergens) => {
    const group = await save(padron, groupWith([option('Alioli', allergens)]));
    const after = await save(padron, {
      ...bodyOf(group),
      modifiers: [{ name: 'ALIOLI', price_delta_cents: 50 }, option('Brava')],
    });
    expect(allergensOf(after)).toEqual([allergens, null]);
    expect(allergensOf((await storedGroups())[0] as Group)).toEqual([allergens, null]);
  });

  it('does not give the allergens of an option to one with another name', async () => {
    const group = await save(padron, groupWith([option('Alioli', [contains('huevo')])]));
    expect(allergensOf(await save(padron, { ...bodyOf(group), modifiers: [option('Brava')] }))).toEqual([null]);
  });

  it('keeps the allergens with their option when the order changes', async () => {
    const group = await save(padron, groupWith([option('Alioli', [contains('huevo')]), option('Brava', [])]));
    const after = await save(padron, { ...bodyOf(group), modifiers: [option('Brava'), option('Alioli')] });
    expect(allergensOf(after)).toEqual([[], [contains('huevo')]]);
  });

  it.each([
    ['null clears them', null],
    ['an empty list confirms that there are none', []],
    ['a list replaces them', [traces('soja')]],
  ])('%s', async (_name, allergens) => {
    const group = await save(padron, groupWith([option('Alioli', [contains('huevo')])]));
    expect(allergensOf(await save(padron, bodyOf(group, allergens)))).toEqual([allergens]);
    expect(allergensOf((await storedGroups())[0] as Group)).toEqual([allergens]);
  });

  it.each([
    ['an unknown code', [{ code: 'nueces' }]],
    ['a repeated code', [contains('huevo'), traces('huevo')]],
    ['an unknown field', [{ ...contains('huevo'), name: 'Huevo' }]],
    ['no code', [{ may_contain: true }]],
    ['traces as text', [{ code: 'huevo', may_contain: 'yes' }]],
    ['a text', 'huevo'],
    ['more than 14', [...ALLERGEN_CODES, 'gluten'].map(contains)],
  ])('refuses %s with 422 and writes nothing', async (_name, allergens) => {
    const res = await put(padron, [groupWith([option('Alioli', allergens)])]);
    expect(res.status).toBe(422);
    expectMatchesOpenApi(res, 'catalog', 'putProductsByIdModifiers');
    for (const table of ['modifier_groups', 'modifiers', 'outbox']) expect(await count(table), table).toBe(0);
  });

  it.each([
    ['left out', undefined],
    ['sent again in another order', [traces('leche'), contains('huevo')]],
  ])('writes no event and no audit when they are %s', async (_name, allergens) => {
    const group = await save(padron, groupWith([option('Alioli', [contains('huevo'), traces('leche')])]));
    await clearOutbox();
    expect(await save(padron, bodyOf(group, allergens))).toEqual(group);
    expect(await count('outbox')).toBe(0);
  });

  it('audits the allergens before and after, and announces the dish', async () => {
    const before = await save(padron, groupWith([option('Alioli')]));
    await clearOutbox();
    const after = await save(padron, bodyOf(before, [contains('huevo')]));
    const entries = await outboxPayloads(h, 'audit.entry');
    expect(entries.map((entry) => entry.data['action'])).toEqual(['catalog.modifiers_changed']);
    const data = entries[0]?.data['data'] as { before: string; after: string };
    expect(auditedGroups(data.before)).toEqual([before]);
    expect(auditedGroups(data.after)).toEqual([after]);
    expect(allergensOf(after)).toEqual([[contains('huevo')]]);
    expect(await updatedDishes()).toEqual([padron]);
  });

  it('changes a shared group in every dish that uses it, and announces each one', async () => {
    const group = await save(padron, groupWith([option('Alioli')]));
    await save(tortilla, bodyOf(group));
    await clearOutbox();
    await save(padron, bodyOf(group, [contains('leche')]));
    expect([...(await updatedDishes())].sort()).toEqual([padron, tortilla].sort());
    expect((await readDish(tortilla))?.modifier_groups[0]?.modifiers[0]).toMatchObject({ allergens_confirmed: true });
  });

  it('keeps the allergens of a shared group when another dish takes it without them', async () => {
    const group = await save(padron, groupWith([option('Alioli', [contains('huevo')])]));
    expect(await save(tortilla, bodyOf(group))).toEqual(group);
  });

  it('refuses a group of another venue and leaves its allergens as they were', async () => {
    const group = await save(padron, groupWith([option('Alioli', [contains('huevo')])]));
    await h.db.pool.query("UPDATE modifier_groups SET venue_id = 'other'");
    expect((await put(padron, [bodyOf(group, [])])).status).toBe(422);
    const [rows] = await h.db.pool.query<RowDataPacket[]>('SELECT allergens FROM modifiers');
    expect(rows).toEqual([{ allergens: [contains('huevo')] }]);
  });
});

describe('reading the allergens of an option', () => {
  const MODIFIERS = [option('Alioli', [traces('leche'), contains('gluten')]), option('Sal', []), option('Dulce')];

  it('gives them to the staff as they were saved, null included', async () => {
    const group = await save(padron, groupWith(MODIFIERS));
    expect(allergensOf(group)).toEqual([[contains('gluten'), traces('leche')], [], null]);
    expect(await storedGroups()).toEqual([{ ...group, products: [{ id: padron, name: 'Pimientos de Padrón' }] }]);
    const detail = await send(h, 'get', `/api/v1/admin/products/${padron}`);
    expectMatchesOpenApi(detail, 'catalog', 'getAdminProductsById');
    expect(detail.body.modifier_groups).toEqual([group]);
  });

  it.each([
    ['es', 'Cereales con gluten', 'Leche'],
    ['gl', 'Cereais con glute', 'Leite'],
    ['en', 'Cereals containing gluten', 'Milk'],
    ['pt', 'Cereais que contêm glúten', 'Leite'],
  ])('names them in %s on the carta and on Hoy en la barra', async (locale, gluten, milk) => {
    const { modifiers, ...group } = await save(padron, groupWith(MODIFIERS));
    await send(h, 'put', '/api/v1/daily-features', {
      body: { items: [{ kind: 'plato_del_dia', product_id: padron }] },
    });
    const lists = [
      [
        { ...contains('gluten'), name: gluten },
        { ...traces('leche'), name: milk },
      ],
      [],
      [],
    ];
    const expected = [
      {
        ...group,
        modifiers: modifiers.map(({ id, name, price_delta_cents }, index) => ({
          id,
          name,
          price_delta_cents,
          allergens: lists[index],
          allergens_confirmed: index < 2,
        })),
      },
    ];
    expect((await readDish(padron, `?locale=${locale}`))?.modifier_groups).toEqual(expected);
    const today = await send(h, 'get', `/api/v1/menu/today?locale=${locale}`, { anonymous: true });
    expectMatchesOpenApi(today, 'catalog', 'getMenuToday');
    expect(today.body.plato_del_dia.dish.modifier_groups).toEqual(expected);
  });

  it('gives them in Spanish on the page of the dish', async () => {
    await save(padron, groupWith(MODIFIERS));
    const page = await send(h, 'get', `/api/v1/products/${padron}`, { anonymous: true });
    expectMatchesOpenApi(page, 'catalog', 'getProductsById');
    expect(page.body.modifier_groups).toEqual((await readDish(padron))?.modifier_groups);
  });
});

describe('exclude_allergens and the options of a dish', () => {
  const query = '?exclude_allergens=apio';

  it.each([
    ['contains', contains('apio')],
    ['may contain', traces('apio')],
  ])('leaves out an option that %s the allergen', async (_name, allergen) => {
    await save(padron, groupWith([option('Caldo', [allergen]), option('Sal', [contains('soja')])], 1));
    expect(optionNames(await readDish(padron, query))).toEqual([['Sal']]);
    expect(optionNames(await readDish(padron))).toEqual([['Caldo', 'Sal']]);
  });

  it('keeps an unconfirmed option, marked as unconfirmed', async () => {
    await save(padron, groupWith([option('Dulce')], 1));
    expect((await readDish(padron, query))?.modifier_groups[0]?.modifiers).toEqual([
      expect.objectContaining({ name: 'Dulce', allergens: [], allergens_confirmed: false }),
    ]);
  });

  it('leaves out an optional group without options, and keeps the dish and its other groups', async () => {
    const res = await put(padron, [groupWith([option('Caldo', [contains('apio')])]), EXTRAS]);
    expect(res.status).toBe(200);
    expect(optionNames(await readDish(padron, query))).toEqual([['Queso', 'Bacon']]);
  });

  it.each([
    [0, 0, true],
    [1, 0, false],
    [1, 1, true],
    [2, 1, false],
    [2, 2, true],
  ])('with a minimum of %i and %i safe options, the dish is on the carta: %s', async (min, safe, isShown) => {
    const modifiers = [
      option('Caldo', [contains('apio')]),
      option('Puerro', [traces('apio')]),
      ...Array.from({ length: safe }, (_, index) => option(`Sal ${String(index)}`, [])),
    ];
    await save(padron, groupWith(modifiers, min));
    expect((await readDish(padron, query)) !== undefined).toBe(isShown);
  });

  it('leaves the dish out when any of its groups falls short', async () => {
    const res = await put(padron, [EXTRAS, groupWith([option('Caldo', [contains('apio')])], 1)]);
    expect(res.status).toBe(200);
    expect(await readDish(padron, query)).toBeUndefined();
    expect(await readDish(padron, '?exclude_allergens=soja')).toBeDefined();
  });

  it('leaves such a dish out of the pairings', async () => {
    await save(padron, groupWith([option('Caldo', [contains('apio')])], 1));
    await h.db.pool.query('INSERT INTO product_pairings (product_id, paired_product_id) VALUES (?, ?)', [
      tortilla,
      padron,
    ]);
    expect((await readDish(tortilla))?.pairs_with).toContain(padron);
    expect((await readDish(tortilla, query))?.pairs_with).not.toContain(padron);
  });

  it('leaves such a dish out of the combos, and the combo out when a course has none left', async () => {
    const res = await send(h, 'post', '/api/v1/bundles', { body: await menuDelDia(h) });
    expect(res.status).toBe(200);
    await save(padron, groupWith([option('Caldo', [contains('apio')])], 1));
    const [bundle] = (await readMenu(query)).bundles;
    expect(bundle?.courses.map((course) => course.options.map((item) => item.name))).toEqual([
      ['Pulpo á feira · Entera'],
      ['Flan casero'],
    ]);
    await save(await idOf(h, 'Flan casero'), groupWith([option('Caldo', [contains('apio')])], 1));
    expect((await readMenu(query)).bundles).toEqual([]);
    expect((await readMenu()).bundles).toHaveLength(1);
  });
});
