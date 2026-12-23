import { BAR_PRAZA_VENUE_ID, expectMatchesOpenApi } from '@barpraza/testing';
import type { RowDataPacket } from 'mysql2';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { seedDemoMenu } from '../src/infrastructure/demo-menu.js';
import { type Harness, idOf, send, startHarness } from './support/harness.js';
import { menuDelDia } from './support/menu-fixtures.js';

const CODES = [
  'gluten',
  'crustaceos',
  'huevo',
  'pescado',
  'cacahuetes',
  'soja',
  'leche',
  'frutos_secos',
  'apio',
  'mostaza',
  'sesamo',
  'sulfitos',
  'altramuces',
  'moluscos',
];

type Allergen = { code: string; name: string };
type Dish = {
  id: string;
  name: string;
  description: string | null;
  variants: { name: string }[];
  allergens: Allergen[];
  allergens_confirmed: boolean;
};
type Option = { name: string; allergens: Allergen[]; allergens_confirmed: boolean };
type Menu = {
  categories: { slug: string; name: string; items: Dish[] }[];
  bundles: { name: string; courses: { name: string; options: Option[] }[] }[];
};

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

const read = (path: string) => send(h, 'get', `/api/v1${path}`, { anonymous: true });

async function menu(query = ''): Promise<Menu> {
  const res = await read(`/menu${query}`);
  expect(res.status).toBe(200);
  expectMatchesOpenApi(res, 'catalog', 'getMenu');
  return res.body as Menu;
}

const dishesOf = (body: Menu) => body.categories.flatMap((category) => category.items);

async function dishIn(locale: string, id: string): Promise<Dish> {
  const dish = dishesOf(await menu(`?locale=${locale}`)).find((item) => item.id === id);
  if (dish === undefined) throw new Error(`the menu in ${locale} has no dish ${id}`);
  return dish;
}

const unconfirm = (name: string) =>
  h.db.pool.query('UPDATE products SET allergens_confirmed_at = NULL WHERE name = ?', [name]);

async function translate(id: string, locale: string, fields: object): Promise<void> {
  const res = await send(h, 'put', `/api/v1/translations/product/${id}`, { body: { locale, fields } });
  expect(res.status).toBe(200);
}

async function saveBundle(): Promise<void> {
  const res = await send(h, 'post', '/api/v1/bundles', { body: await menuDelDia(h) });
  expect(res.status).toBe(200);
}

describe('allergens_confirmed on the public menu', () => {
  it('is true for every dish of the seed, and false for a dish whose allergens nobody confirmed', async () => {
    for (const dish of dishesOf(await menu())) expect(dish.allergens_confirmed, dish.name).toBe(true);
    await unconfirm('Pimientos de Padrón');
    const unconfirmed = dishesOf(await menu()).filter((dish) => !dish.allergens_confirmed);
    expect(unconfirmed.map((dish) => dish.name)).toEqual(['Pimientos de Padrón']);
  });

  it('keeps an unconfirmed dish on the filtered menu, marked as not confirmed', async () => {
    await unconfirm('Pimientos de Padrón');
    const dishes = dishesOf(await menu('?exclude_allergens=gluten'));
    expect(dishes.find((dish) => dish.name === 'Pimientos de Padrón')?.allergens_confirmed).toBe(false);
  });

  it('still leaves out an unconfirmed dish that is known to contain the allergen', async () => {
    await unconfirm('Croquetas de jamón');
    const names = dishesOf(await menu('?exclude_allergens=gluten')).map((dish) => dish.name);
    expect(names).not.toContain('Croquetas de jamón');
  });

  it('is on the page of the dish and in Hoy en la barra', async () => {
    const pulpo = await idOf(h, 'Pulpo á feira');
    const body = { items: [{ kind: 'plato_del_dia', product_id: pulpo }] };
    expect((await send(h, 'put', '/api/v1/daily-features', { body })).status).toBe(200);
    const flags = async () => {
      const dish = await read(`/products/${pulpo}`);
      expectMatchesOpenApi(dish, 'catalog', 'getProductsById');
      const today = await read('/menu/today');
      expectMatchesOpenApi(today, 'catalog', 'getMenuToday');
      return [dish.body.allergens_confirmed, today.body.plato_del_dia.dish.allergens_confirmed];
    };
    expect(await flags()).toEqual([true, true]);
    await unconfirm('Pulpo á feira');
    expect(await flags()).toEqual([false, false]);
  });

  it('is on each option of a combo', async () => {
    await saveBundle();
    await unconfirm('Pulpo á feira');
    const [bundle] = (await menu()).bundles;
    const flags = bundle?.courses.map((course) => course.options.map((option) => option.allergens_confirmed));
    expect(flags).toEqual([[false, true], [true]]);
  });
});

describe('the menu in English and Portuguese', () => {
  it.each([
    ['en', { gluten: 'Cereals containing gluten', leche: 'Milk' }],
    ['pt', { leche: 'Leite', huevo: 'Ovos' }],
  ])('names the 14 allergens in %s', async (locale, expected) => {
    const id = await idOf(h, 'Pimientos de Padrón');
    const allergens = CODES.map((code) => ({ code, may_contain: false }));
    const saved = await send(h, 'put', `/api/v1/products/${id}/allergens`, { body: { allergens } });
    expect(saved.status).toBe(200);
    const spanish = Object.fromEntries((await dishIn('es', id)).allergens.map(({ code, name }) => [code, name]));
    const names = Object.fromEntries((await dishIn(locale, id)).allergens.map(({ code, name }) => [code, name]));
    expect(Object.keys(names).sort()).toEqual([...CODES].sort());
    expect(new Set(Object.values(names)).size).toBe(14);
    for (const [code, name] of Object.entries(names)) {
      expect(name.trim(), code).not.toBe('');
      expect(name, code).not.toBe(code);
    }
    expect(names).toMatchObject(expected);
    expect(names).not.toEqual(spanish);
  });

  it.each([
    ['en', 'Spanish potato omelette', ['Half', 'Full']],
    ['pt', 'Tortilha de batata', ['Meia', 'Inteira']],
  ])('names the tortilla and its sizes in %s', async (locale, name, sizes) => {
    const dish = await dishIn(locale, await idOf(h, 'Tortilla de patatas'));
    expect(dish.name).toBe(name);
    expect(dish.variants.map((variant) => variant.name)).toEqual(sizes);
  });

  it('names the raciones as Sharing plates in English', async () => {
    const { categories } = await menu('?locale=en');
    expect(categories.find((category) => category.slug === 'raciones')?.name).toBe('Sharing plates');
  });

  it.each(['en', 'pt'])('has a %s name for every category, dish and size of the seed', async (locale) => {
    const [translated] = await h.db.pool.query<RowDataPacket[]>(
      "SELECT entity_id FROM translations WHERE locale = ? AND field = 'name' AND value <> ''",
      [locale],
    );
    const ids = new Set(translated.map((row) => row['entity_id']));
    for (const table of ['categories', 'products', 'product_variants']) {
      const [rows] = await h.db.pool.query<RowDataPacket[]>(`SELECT id, name FROM ${table}`);
      const missing = rows.filter((row) => !ids.has(row['id'])).map((row) => row['name']);
      expect(missing, table).toEqual([]);
    }
  });

  it.each(['gl', 'en', 'pt'])('keeps the %s name the owner wrote when the seed runs again', async (locale) => {
    const id = await idOf(h, 'Tortilla de patatas');
    await translate(id, locale, { name: 'Tortilla da casa' });
    await seedDemoMenu(h.db.pool, BAR_PRAZA_VENUE_ID);
    expect((await dishIn(locale, id)).name).toBe('Tortilla da casa');
  });

  it('falls back to Spanish field by field', async () => {
    const id = await idOf(h, 'Tortilla de patatas');
    await send(h, 'patch', `/api/v1/products/${id}`, { body: { description: 'Con cebolla' } });
    expect(await dishIn('en', id)).toMatchObject({ name: 'Spanish potato omelette', description: 'Con cebolla' });
    await translate(id, 'en', { name: '', description: 'With onion' });
    expect(await dishIn('en', id)).toMatchObject({ name: 'Tortilla de patatas', description: 'With onion' });
  });

  it('keeps the Spanish name of a combo and names its options after the translated dishes', async () => {
    await saveBundle();
    await translate(await idOf(h, 'Pulpo á feira'), 'en', { name: 'Galician octopus' });
    const [bundle] = (await menu('?locale=en')).bundles;
    expect(bundle?.name).toBe('Menú del día');
    expect(bundle?.courses[0]?.name).toBe('Primero');
    expect(bundle?.courses[0]?.options[0]?.name).toBe('Galician octopus · Full');
    expect(bundle?.courses[0]?.options[0]?.allergens[0]?.name).toMatch(/^Mollus[ck]s$/);
  });

  it.each(['/menu?locale=fr', '/menu/today?locale=fr', "/menu?locale=en'--"])('refuses %s', async (path) => {
    expect((await read(path)).status).toBe(422);
  });
});
