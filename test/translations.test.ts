import { expectMatchesOpenApi } from '@barpraza/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type Harness, idOf, send, startHarness } from './support/harness.js';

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

const names = async (locale: string) => {
  const menu = await send(h, 'get', `/api/v1/menu?locale=${locale}`, { anonymous: true });
  return menu.body.categories.flatMap((category: { items: { name: string }[] }) =>
    category.items.map((item) => item.name),
  );
};

describe('PUT /api/v1/translations/products/{id}', () => {
  it('stores the gl and en names of a dish and answers them, with pt empty', async () => {
    const id = await idOf(h, 'Pulpo á feira');
    const res = await send(h, 'put', `/api/v1/translations/products/${id}`, {
      body: { translations: { gl: 'Polbo á feira', en: 'Galician octopus' } },
    });
    expect(res.status).toBe(200);
    expectMatchesOpenApi(res, 'catalog', 'putTranslationsByEntityById');
    expect(res.body).toEqual({
      id,
      translations: { gl: 'Polbo á feira', en: 'Galician octopus', pt: null },
    });
  });

  it('shows the name of the locale asked for, and the Spanish name where a translation is missing', async () => {
    const id = await idOf(h, 'Pulpo á feira');
    await send(h, 'put', `/api/v1/translations/products/${id}`, {
      body: { translations: { gl: 'Polbo á feira', en: 'Galician octopus' } },
    });
    expect(await names('gl')).toContain('Polbo á feira');
    expect(await names('en')).toContain('Galician octopus');
    expect(await names('pt')).toContain('Pulpo á feira');
    expect(await names('es')).toContain('Pulpo á feira');
  });

  it('changes a name that was already translated', async () => {
    const id = await idOf(h, 'Pulpo á feira');
    await send(h, 'put', `/api/v1/translations/products/${id}`, { body: { translations: { en: 'Octopus' } } });
    const res = await send(h, 'put', `/api/v1/translations/products/${id}`, {
      body: { translations: { en: 'Galician octopus' } },
    });
    expect(res.body.translations.en).toBe('Galician octopus');
  });

  it('keeps a hostile name as plain text', async () => {
    const id = await idOf(h, 'Pulpo á feira');
    const name = `<img src=x onerror=alert(1)> ' OR 1=1 --`;
    const res = await send(h, 'put', `/api/v1/translations/products/${id}`, { body: { translations: { en: name } } });
    expect(res.body.translations.en).toBe(name);
  });

  it.each([
    { translations: {} },
    { translations: { fr: 'Poulpe' } },
    { translations: { en: '' } },
    { translations: { en: 'x'.repeat(81) } },
    { translations: 'Galician octopus' },
    {},
  ])('refuses the body %j', async (body) => {
    const id = await idOf(h, 'Pulpo á feira');
    const res = await send(h, 'put', `/api/v1/translations/products/${id}`, { body });
    expect(res.status).toBe(422);
    expectMatchesOpenApi(res, 'catalog', 'putTranslationsByEntityById');
  });

  it('refuses any entity other than products', async () => {
    const id = await idOf(h, 'Pulpo á feira');
    const res = await send(h, 'put', `/api/v1/translations/categories/${id}`, {
      body: { translations: { en: 'Seafood' } },
    });
    expect(res.status).toBe(422);
  });

  it('answers 404 for a dish that does not exist', async () => {
    const res = await send(h, 'put', '/api/v1/translations/products/nope', { body: { translations: { en: 'X' } } });
    expect(res.status).toBe(404);
    expectMatchesOpenApi(res, 'catalog', 'putTranslationsByEntityById');
  });

  it('refuses an anonymous write', async () => {
    const id = await idOf(h, 'Pulpo á feira');
    const res = await send(h, 'put', `/api/v1/translations/products/${id}`, {
      body: { translations: { en: 'Octopus' } },
      anonymous: true,
    });
    expect(res.status).toBe(401);
  });
});

describe('GET /api/v1/menu with the locales en and pt', () => {
  it('accepts en and pt as locales of the public menu', async () => {
    expect((await send(h, 'get', '/api/v1/menu?locale=en', { anonymous: true })).status).toBe(200);
    expect((await send(h, 'get', '/api/v1/menu?locale=pt', { anonymous: true })).status).toBe(200);
  });
});
