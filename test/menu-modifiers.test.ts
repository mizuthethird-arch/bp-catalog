import { expectMatchesOpenApi } from '@barpraza/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type Harness, idOf, send, startHarness } from './support/harness.js';
import { EXTRAS, menuDelDia, PUNTO, variantOf } from './support/menu-fixtures.js';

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

type Option = { name: string; is_available: boolean; allergens: { code: string; name: string }[] };
type MenuBundle = { id: string; courses: { name: string; options: Option[] }[] };
type Group = { modifiers: object[] };
type MenuDish = { id: string; modifier_groups: unknown[] };

const read = (path: string) => send(h, 'get', `/api/v1${path}`, { anonymous: true });

async function menu(query = '') {
  const res = await read(`/menu${query}`);
  expect(res.status).toBe(200);
  expectMatchesOpenApi(res, 'catalog', 'getMenu');
  return res.body as { categories: { items: MenuDish[] }[]; bundles: MenuBundle[] };
}

async function saveGroups(dishId: string, groups: unknown[]) {
  const res = await send(h, 'put', `/api/v1/products/${dishId}/modifiers`, { body: { groups } });
  expect(res.status).toBe(200);
  return res.body.groups as Group[];
}

/** The saved groups as a guest reads them while nobody has given the allergens of their options. */
const asMenu = (groups: Group[]) =>
  groups.map((group) => ({
    ...group,
    modifiers: group.modifiers.map((modifier) => ({ ...modifier, allergens: [], allergens_confirmed: false })),
  }));

async function saveBundle(change: object = {}): Promise<string> {
  const res = await send(h, 'post', '/api/v1/bundles', { body: { ...(await menuDelDia(h)), ...change } });
  expect(res.status).toBe(200);
  return res.body.id as string;
}

const optionNames = (bundle?: MenuBundle) =>
  bundle?.courses.map((course) => course.options.map((option) => option.name));
const changeDish = (name: string, change: string) =>
  h.db.pool.query(`UPDATE products SET ${change} WHERE name = ?`, [name]);

describe('modifier groups on the public carta', () => {
  it('gives each dish its groups in order, and an empty list to a dish without any', async () => {
    const pulpo = await idOf(h, 'Pulpo á feira');
    const groups = await saveGroups(pulpo, [PUNTO, EXTRAS]);
    const dishes = (await menu()).categories.flatMap((category) => category.items);
    expect(dishes.find((dish) => dish.id === pulpo)?.modifier_groups).toEqual(asMenu(groups));
    for (const dish of dishes.filter((item) => item.id !== pulpo)) expect(dish.modifier_groups).toEqual([]);
  });

  it('gives them on the page of the dish', async () => {
    const pulpo = await idOf(h, 'Pulpo á feira');
    const groups = await saveGroups(pulpo, [EXTRAS]);
    const res = await read(`/products/${pulpo}`);
    expectMatchesOpenApi(res, 'catalog', 'getProductsById');
    expect(res.body.modifier_groups).toEqual(asMenu(groups));
    const tortilla = await read(`/products/${await idOf(h, 'Tortilla de patatas')}`);
    expect(tortilla.body.modifier_groups).toEqual([]);
  });

  it('gives them in Hoy en la barra', async () => {
    const pulpo = await idOf(h, 'Pulpo á feira');
    const groups = await saveGroups(pulpo, [EXTRAS]);
    await send(h, 'put', '/api/v1/daily-features', { body: { items: [{ kind: 'plato_del_dia', product_id: pulpo }] } });
    const res = await read('/menu/today');
    expectMatchesOpenApi(res, 'catalog', 'getMenuToday');
    expect(res.body.plato_del_dia.dish.modifier_groups).toEqual(asMenu(groups));
  });
});

describe('bundles on the public carta', () => {
  it('answers no bundles when there are none', async () => {
    expect((await menu()).bundles).toEqual([]);
  });

  it('shows a bundle with its price, hours and options', async () => {
    const id = await saveBundle();
    expect((await menu()).bundles).toEqual([
      {
        id,
        name: 'Menú del día',
        description: 'Con pan y agua',
        price_cents: 1400,
        days: [1, 2, 3, 4, 5],
        starts_at: '13:00',
        ends_at: '16:00',
        starts_on: null,
        ends_on: null,
        courses: [
          {
            name: 'Primero',
            options: [
              {
                id: expect.any(String),
                variant_id: await variantOf(h, 'Pulpo á feira', 'Entera'),
                name: 'Pulpo á feira · Entera',
                price_delta_cents: 300,
                is_available: true,
                allergens: [{ code: 'moluscos', name: 'Moluscos', may_contain: false }],
                allergens_confirmed: true,
              },
              {
                id: expect.any(String),
                variant_id: await variantOf(h, 'Pimientos de Padrón'),
                name: 'Pimientos de Padrón',
                price_delta_cents: 0,
                is_available: true,
                allergens: [],
                allergens_confirmed: true,
              },
            ],
          },
          { name: 'Postre', options: [expect.objectContaining({ name: 'Flan casero' })] },
        ],
      },
    ]);
  });

  it('names the options and their allergens in Galician when asked', async () => {
    await saveBundle();
    const [bundle] = (await menu('?locale=gl')).bundles;
    expect(optionNames(bundle)).toEqual([['Polbo á feira · Entera', 'Pementos de Padrón'], ['Flan caseiro']]);
    const flan = bundle?.courses[1]?.options[0];
    expect(flan?.allergens.map((allergen) => allergen.name).sort()).toEqual(['Leite', 'Ovos']);
  });

  it('leaves out an inactive bundle and one of another venue', async () => {
    await saveBundle({ is_active: false });
    const foreign = await saveBundle();
    await h.db.pool.query("UPDATE bundles SET venue_id = 'other' WHERE id = ?", [foreign]);
    expect((await menu()).bundles).toEqual([]);
  });

  it('marks an option as unavailable while its dish is sold out', async () => {
    await saveBundle();
    await send(h, 'patch', `/api/v1/products/${await idOf(h, 'Pulpo á feira')}/availability`, {
      perms: ['products.soldout'],
      body: { is_available: false, reason: 'agotado' },
    });
    const [bundle] = (await menu()).bundles;
    expect(bundle?.courses[0]?.options.map((option) => option.is_available)).toEqual([false, true]);
  });

  it.each([
    ['hidden', "channel_visibility = 'hidden'"],
    ['only for the bar', "channel_visibility = 'bar'"],
    ['archived', 'archived_at = NOW(3)'],
  ])('leaves out the option of a dish that is %s', async (_name, change) => {
    await saveBundle();
    await changeDish('Pulpo á feira', change);
    expect(optionNames((await menu()).bundles[0])).toEqual([['Pimientos de Padrón'], ['Flan casero']]);
  });

  it('leaves out the options with an excluded allergen', async () => {
    await saveBundle();
    const [bundle] = (await menu('?exclude_allergens=moluscos')).bundles;
    expect(optionNames(bundle)).toEqual([['Pimientos de Padrón'], ['Flan casero']]);
  });

  it('hides the whole bundle when a course has no option left', async () => {
    await saveBundle();
    expect((await menu('?exclude_allergens=leche')).bundles).toEqual([]);
    expect((await menu()).bundles).toHaveLength(1);
    await changeDish('Flan casero', "channel_visibility = 'hidden'");
    expect((await menu()).bundles).toEqual([]);
  });
});
