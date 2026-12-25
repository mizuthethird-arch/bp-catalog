import { expectEventMatches, expectMatchesOpenApi } from '@barpraza/testing';
import type { RowDataPacket } from 'mysql2';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type Harness, outboxPayloads, send, startHarness } from './support/harness.js';
import { menuDelDia } from './support/menu-fixtures.js';

type Texts = { name: string | null; description: string | null; courses: (string | null)[] };
type Bundle = {
  id: string;
  name: string;
  description: string | null;
  starts_on: string | null;
  ends_on: string | null;
  translations: { gl: Texts; en: Texts; pt: Texts };
  courses: { name: string }[];
};

const NO_TEXTS: Texts = { name: null, description: null, courses: [null, null] };
const NO_TRANSLATIONS = { gl: NO_TEXTS, en: NO_TEXTS, pt: NO_TEXTS };
const GALICIAN: Texts = { name: 'Menú do día', description: 'Con pan e auga', courses: ['Primeiro', 'Sobremesa'] };

let h: Harness;
let body: Awaited<ReturnType<typeof menuDelDia>>;

beforeAll(async () => {
  h = await startHarness();
});
beforeEach(async () => {
  await h.reset();
  body = await menuDelDia(h);
});
afterAll(async () => {
  await h.stop();
});

const post = (change: object) => send(h, 'post', '/api/v1/bundles', { body: { ...body, ...change } });
const put = (id: string, change: object) => send(h, 'put', `/api/v1/bundles/${id}`, { body: { ...body, ...change } });

async function create(change: object = {}): Promise<Bundle> {
  const res = await post(change);
  expect(res.status).toBe(200);
  expectMatchesOpenApi(res, 'catalog', 'postBundles');
  return res.body as Bundle;
}

async function replace(id: string, change: object = {}): Promise<Bundle> {
  const res = await put(id, change);
  expect(res.status).toBe(200);
  expectMatchesOpenApi(res, 'catalog', 'putBundlesById');
  return res.body as Bundle;
}

async function stored(): Promise<Bundle[]> {
  const res = await send(h, 'get', '/api/v1/admin/bundles');
  expect(res.status).toBe(200);
  expectMatchesOpenApi(res, 'catalog', 'getAdminBundles');
  return res.body.bundles as Bundle[];
}

async function menuBundles(query = ''): Promise<Bundle[]> {
  const res = await send(h, 'get', `/api/v1/menu${query}`, { anonymous: true });
  expect(res.status).toBe(200);
  expectMatchesOpenApi(res, 'catalog', 'getMenu');
  return res.body.bundles as Bundle[];
}

const textsOf = (bundle?: Bundle) => ({
  name: bundle?.name,
  description: bundle?.description,
  courses: bundle?.courses.map((course) => course.name),
});

async function count(table: string): Promise<number> {
  const [rows] = await h.db.pool.query<RowDataPacket[]>(`SELECT COUNT(*) AS n FROM ${table}`);
  return Number(rows[0]?.['n']);
}

const clearOutbox = () => h.db.pool.query('DELETE FROM outbox');

describe('the dates of a bundle', () => {
  it.each([
    ['both days', '2026-12-24', '2026-12-31'],
    ['one single day', '2026-12-24', '2026-12-24'],
    ['only the first day', '2026-12-24', null],
    ['only the last day', null, '2026-12-31'],
    ['no days', null, null],
    ['a leap day', '2028-02-29', '2028-03-01'],
    ['days that are already over', '2025-01-01', '2025-01-31'],
  ])('stores %s', async (_name, starts_on, ends_on) => {
    const bundle = await create({ starts_on, ends_on });
    expect(bundle).toMatchObject({ starts_on, ends_on });
    expect(await stored()).toEqual([bundle]);
  });

  it('are null when they are left out, also when a bundle that had them is replaced', async () => {
    expect(await create()).toMatchObject({ starts_on: null, ends_on: null });
    const { id } = await create({ starts_on: '2026-12-24', ends_on: '2026-12-31' });
    expect(await replace(id)).toMatchObject({ starts_on: null, ends_on: null });
  });
});

describe('the translations of a bundle', () => {
  it('stores the texts of each language', async () => {
    const translations = {
      gl: GALICIAN,
      en: { name: 'Set menu', description: 'With bread and water', courses: ['Starter', 'Dessert'] },
      pt: { name: 'Menu do dia', description: 'Com pão e água', courses: ['Entrada', 'Sobremesa'] },
    };
    const bundle = await create({ translations });
    expect(bundle.translations).toEqual(translations);
    expect(await stored()).toEqual([bundle]);
  });

  it.each([
    ['no translations', undefined],
    ['no languages', {}],
    ['an empty language', { gl: {} }],
    ['only nulls', { gl: { name: null, description: null, courses: [null, null] } }],
    ['only blank texts', { gl: { name: '', description: '  ', courses: ['', ' '] } }],
    ['an empty list of courses', { gl: { courses: [] } }],
  ])('answers the three languages with null texts for %s', async (_name, translations) => {
    const bundle = await create({ translations });
    expect(bundle.translations).toEqual(NO_TRANSLATIONS);
    expect((await stored())[0]?.translations).toEqual(NO_TRANSLATIONS);
  });

  it('trims the texts and fills the courses that are missing with null', async () => {
    const bundle = await create({
      translations: {
        gl: { name: '  Menú do día ', description: ' Con pan ', courses: [' Primeiro '] },
        en: { courses: [null, 'Dessert'] },
      },
    });
    expect(bundle.translations).toEqual({
      gl: { name: 'Menú do día', description: 'Con pan', courses: ['Primeiro', null] },
      en: { name: null, description: null, courses: [null, 'Dessert'] },
      pt: NO_TEXTS,
    });
  });

  it('takes texts of exactly the longest size', async () => {
    const longest = { name: 'x'.repeat(80), description: 'x'.repeat(500), courses: ['x'.repeat(40), null] };
    expect((await create({ translations: { pt: longest } })).translations.pt).toEqual(longest);
  });

  it('stores text that looks like SQL as plain text', async () => {
    const name = "'); DROP TABLE bundles; --";
    expect((await create({ translations: { gl: { name } } })).translations.gl.name).toBe(name);
    expect(await count('bundles')).toBe(1);
  });

  it('are gone when the bundle is replaced without them', async () => {
    const { id } = await create({ translations: { gl: GALICIAN } });
    expect((await replace(id)).translations).toEqual(NO_TRANSLATIONS);
    expect((await stored())[0]?.translations).toEqual(NO_TRANSLATIONS);
  });

  it('are as long as the courses after a course is removed', async () => {
    const { id } = await create({ translations: { gl: GALICIAN } });
    const translations = { gl: { ...GALICIAN, courses: ['Primeiro'] } };
    const after = await replace(id, { courses: body.courses.slice(0, 1), translations });
    expect(after.translations.gl.courses).toEqual(['Primeiro']);
    expect(after.translations.en.courses).toEqual([null]);
  });
});

describe('writing the dates and the translations', () => {
  it.each([
    ['the first day', { starts_on: '2026-12-25' }],
    ['the last day', { ends_on: '2027-01-06' }],
    ['a translated text', { translations: { gl: { ...GALICIAN, name: 'Xantar' } } }],
  ])('audits and announces a change of %s', async (_name, change) => {
    const before = { starts_on: '2026-12-24', ends_on: '2026-12-31', translations: { gl: GALICIAN } };
    const { id } = await create(before);
    await clearOutbox();
    await replace(id, { ...before, ...change });
    const audits = await outboxPayloads(h, 'audit.entry');
    expect(audits.map((entry) => entry.data['action'])).toEqual(['catalog.bundle_updated']);
    const events = await outboxPayloads(h, 'product.updated');
    expect(events.map((event) => event.data['product_id'])).toEqual([id]);
    expectEventMatches(events[0], 'product.updated');
  });

  it.each([
    ['the same body', { gl: GALICIAN, en: { name: 'Set menu' } }],
    [
      'the languages in another order and with null texts',
      { pt: {}, en: { courses: [null], name: 'Set menu', description: '' }, gl: GALICIAN },
    ],
  ])('writes nothing for %s', async (_name, translations) => {
    const dates = { starts_on: '2026-12-24', ends_on: '2026-12-31' };
    const before = await create({ ...dates, translations: { gl: GALICIAN, en: { name: 'Set menu' } } });
    await clearOutbox();
    expect(await replace(before.id, { ...dates, translations })).toEqual(before);
    expect(await count('outbox')).toBe(0);
  });

  it('answers 404 for a bundle of another venue, which keeps its dates and translations', async () => {
    const { id } = await create({ ends_on: '2026-12-31', translations: { gl: GALICIAN } });
    await h.db.pool.query("UPDATE bundles SET venue_id = 'other'");
    const res = await put(id, { ends_on: '2027-12-31', translations: { gl: { name: 'Roubado' } } });
    expect(res.status).toBe(404);
    expectMatchesOpenApi(res, 'catalog', 'putBundlesById');
    const [rows] = await h.db.pool.query<RowDataPacket[]>(
      "SELECT DATE_FORMAT(ends_on, '%Y-%m-%d') AS last_day, translations FROM bundles",
    );
    expect(rows[0]?.['last_day']).toBe('2026-12-31');
    expect(JSON.stringify(rows[0]?.['translations'])).toContain('Menú do día');
    expect(JSON.stringify(rows[0]?.['translations'])).not.toContain('Roubado');
  });
});

describe('dates and translations that are refused', () => {
  const invalid: [string, object][] = [
    ['the 31 of February', { starts_on: '2026-02-31' }],
    ['the 29 of February of a common year', { ends_on: '2026-02-29' }],
    ['month 13', { ends_on: '2026-13-01' }],
    ['a date in another order', { starts_on: '24-12-2026' }],
    ['a date without zeros', { starts_on: '2026-1-5' }],
    ['a date with a time', { ends_on: '2026-12-24T00:00:00Z' }],
    ['an empty date', { ends_on: '' }],
    ['a date that is a number', { starts_on: 20261224 }],
    ['a last day before the first', { starts_on: '2026-12-24', ends_on: '2026-12-23' }],
    ['a language that is not translated', { translations: { fr: { name: 'Menu du jour' } } }],
    ['Spanish as a translation', { translations: { es: { name: 'Menú' } } }],
    ['an unknown field in a language', { translations: { gl: { price_cents: 1 } } }],
    ['translations that are a list', { translations: [] }],
    ['a name that is a number', { translations: { gl: { name: 1 } } }],
    ['a name over 80 characters', { translations: { gl: { name: 'x'.repeat(81) } } }],
    ['a description over 500 characters', { translations: { en: { description: 'x'.repeat(501) } } }],
    ['a course name over 40 characters', { translations: { pt: { courses: ['x'.repeat(41)] } } }],
    ['a course name that is a number', { translations: { gl: { courses: [1] } } }],
    ['more course names than courses', { translations: { gl: { courses: ['Primeiro', 'Sobremesa', 'Café'] } } }],
    ['more course names than courses, all null', { translations: { gl: { courses: [null, null, null] } } }],
  ];

  it.each(invalid)('POST refuses %s with 422 and writes nothing', async (_name, change) => {
    const res = await post(change);
    expect(res.status).toBe(422);
    expectMatchesOpenApi(res, 'catalog', 'postBundles');
    for (const table of ['bundles', 'bundle_items', 'outbox']) expect(await count(table), table).toBe(0);
  });

  it('PUT refuses them with 422 and keeps the bundle', async () => {
    const before = await create({ starts_on: '2026-12-24', translations: { gl: GALICIAN } });
    await clearOutbox();
    for (const [name, change] of invalid) {
      const res = await put(before.id, change);
      expect(res.status, name).toBe(422);
      expectMatchesOpenApi(res, 'catalog', 'putBundlesById');
    }
    expect(await stored()).toEqual([before]);
    expect(await count('outbox')).toBe(0);
  });
});

describe('the dates on the public carta', () => {
  it.each([
    ['yesterday', '2026-12-06', 0],
    ['today', '2026-12-07', 1],
    ['tomorrow', '2026-12-08', 1],
  ])('with a last day of %s', async (_name, ends_on, shown) => {
    await create({ ends_on });
    expect(await menuBundles()).toHaveLength(shown);
    expect(await stored()).toHaveLength(1);
  });

  it.each([
    ['is still there one minute before the business day ends', '2026-12-08T04:59:00Z', 1],
    ['is gone when the next business day starts', '2026-12-08T05:00:00Z', 0],
  ])('after midnight of its last day it %s', async (_name, now, shown) => {
    await create({ ends_on: '2026-12-07' });
    h.clock.now = new Date(now);
    expect(await menuBundles()).toHaveLength(shown);
  });

  it('shows a bundle that has not started yet, with its dates and without the translations', async () => {
    await create({ starts_on: '2026-12-24', ends_on: '2026-12-31', translations: { gl: GALICIAN } });
    const [bundle] = await menuBundles();
    expect(bundle).toMatchObject({ starts_on: '2026-12-24', ends_on: '2026-12-31' });
    expect(bundle).not.toHaveProperty('translations');
  });

  it('gives null dates to a bundle without them', async () => {
    await create();
    expect((await menuBundles())[0]).toMatchObject({ starts_on: null, ends_on: null });
  });
});

describe('the language of a bundle on the public carta', () => {
  const SPANISH = { name: 'Menú del día', description: 'Con pan y agua', courses: ['Primero', 'Postre'] };

  it.each([
    ['', SPANISH],
    ['?locale=es', SPANISH],
    ['?locale=gl', GALICIAN],
    ['?locale=en', { ...SPANISH, name: 'Set menu', courses: ['Primero', 'Dessert'] }],
    ['?locale=pt', { ...SPANISH, description: 'Com pão e água' }],
  ])('GET /menu%s writes each text in its language, in Spanish where it is missing', async (query, texts) => {
    await create({
      translations: {
        gl: GALICIAN,
        en: { name: 'Set menu', courses: [null, 'Dessert'] },
        pt: { description: 'Com pão e água' },
      },
    });
    expect((await menuBundles(query)).map(textsOf)).toEqual([texts]);
  });

  it('shows a translated description when there is no Spanish one, and null in the other languages', async () => {
    await create({ description: null, translations: { gl: GALICIAN } });
    expect((await menuBundles('?locale=gl'))[0]?.description).toBe('Con pan e auga');
    expect((await menuBundles('?locale=en'))[0]?.description).toBeNull();
  });
});

describe('a bundle from before the migration', () => {
  it('reads with null dates and texts, and saving it again changes nothing', async () => {
    const { id } = await create();
    await h.db.pool.query('UPDATE bundles SET starts_on = NULL, ends_on = NULL, translations = NULL');
    await clearOutbox();
    const [bundle] = await stored();
    expect(bundle).toMatchObject({ id, starts_on: null, ends_on: null, translations: NO_TRANSLATIONS });
    expect((await menuBundles('?locale=gl')).map(textsOf)).toEqual([
      { name: 'Menú del día', description: 'Con pan y agua', courses: ['Primero', 'Postre'] },
    ]);
    expect(await replace(id)).toEqual(bundle);
    expect(await count('outbox')).toBe(0);
  });
});
