import { expectMatchesOpenApi } from '@barpraza/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { download, type Harness, idOf, send, sendImage, startHarness } from './support/harness.js';

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.from([0x24, 0x00, 0x00, 0x00]), Buffer.from('WEBPVP8 ')]);
const ONE_MEGABYTE = 1024 * 1024;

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

describe('POST /api/v1/products/{id}/media', () => {
  it('stores a JPEG photo of a dish and serves the same bytes at its address', async () => {
    const id = await idOf(h, 'Pulpo á feira');
    const res = await sendImage(h, `/api/v1/products/${id}/media`, JPEG, 'image/jpeg');
    expect(res.status).toBe(200);
    expectMatchesOpenApi(res, 'catalog', 'postProductsByIdMedia');
    expect(res.body).toMatchObject({ content_type: 'image/jpeg' });

    const photo = await download(h, res.body.url as string);
    expect(photo.status).toBe(200);
    expect(photo.type).toContain('image/jpeg');
    expect(photo.bytes.equals(JPEG)).toBe(true);
  });

  it('accepts PNG and WebP photos', async () => {
    const id = await idOf(h, 'Pulpo á feira');
    expect((await sendImage(h, `/api/v1/products/${id}/media`, PNG, 'image/png')).status).toBe(200);
    expect((await sendImage(h, `/api/v1/products/${id}/media`, WEBP, 'image/webp')).status).toBe(200);
  });

  it('replaces the photo of a dish, so the old address stops answering', async () => {
    const id = await idOf(h, 'Pulpo á feira');
    const first = await sendImage(h, `/api/v1/products/${id}/media`, PNG, 'image/png');
    const second = await sendImage(h, `/api/v1/products/${id}/media`, JPEG, 'image/jpeg');
    expect((await download(h, first.body.url as string)).status).toBe(404);
    const photo = await download(h, second.body.url as string);
    expect(photo.bytes.equals(JPEG)).toBe(true);
  });

  it('refuses bytes that are not the image type they claim', async () => {
    const id = await idOf(h, 'Pulpo á feira');
    const res = await sendImage(h, `/api/v1/products/${id}/media`, JPEG, 'image/png');
    expect(res.status).toBe(422);
    expectMatchesOpenApi(res, 'catalog', 'postProductsByIdMedia');
  });

  it('refuses an empty body', async () => {
    const id = await idOf(h, 'Pulpo á feira');
    const res = await sendImage(h, `/api/v1/products/${id}/media`, Buffer.alloc(0), 'image/jpeg');
    expect(res.status).toBe(422);
  });

  it('refuses a photo bigger than 1 MB', async () => {
    const id = await idOf(h, 'Pulpo á feira');
    const big = Buffer.concat([JPEG, Buffer.alloc(ONE_MEGABYTE)]);
    const res = await sendImage(h, `/api/v1/products/${id}/media`, big, 'image/jpeg');
    expect(res.status).toBe(413);
    expectMatchesOpenApi(res, 'catalog', 'postProductsByIdMedia');
  });

  it('answers 404 for a dish that does not exist', async () => {
    const res = await sendImage(h, '/api/v1/products/nope/media', JPEG, 'image/jpeg');
    expect(res.status).toBe(404);
  });

  it('refuses an anonymous upload and an upload without the catalog permission', async () => {
    const id = await idOf(h, 'Pulpo á feira');
    expect((await sendImage(h, `/api/v1/products/${id}/media`, JPEG, 'image/jpeg', { anonymous: true })).status).toBe(
      401,
    );
    expect(
      (await sendImage(h, `/api/v1/products/${id}/media`, JPEG, 'image/jpeg', { perms: ['orders.view'] })).status,
    ).toBe(403);
  });

  it('does not show the photo of a dish the public menu hides', async () => {
    const created = await send(h, 'post', '/api/v1/products', {
      body: { category: 'postres', name: 'Flan', channel: 'hidden' },
    });
    const res = await sendImage(h, `/api/v1/products/${created.body.id as string}/media`, JPEG, 'image/jpeg');
    expect((await download(h, res.body.url as string)).status).toBe(404);
  });
});

describe('GET /api/v1/media/{id}', () => {
  it('answers 404 for a photo that does not exist', async () => {
    expect((await download(h, '/api/v1/media/nope')).status).toBe(404);
  });

  it('is public, so a guest needs no session to see a photo', async () => {
    const id = await idOf(h, 'Pulpo á feira');
    const res = await sendImage(h, `/api/v1/products/${id}/media`, JPEG, 'image/jpeg');
    const photo = await download(h, res.body.url as string);
    expect(photo.status).toBe(200);
  });

  it('shows the photo address on the menu, or null when the dish has no photo', async () => {
    const id = await idOf(h, 'Pulpo á feira');
    const res = await sendImage(h, `/api/v1/products/${id}/media`, JPEG, 'image/jpeg');
    const menu = await send(h, 'get', '/api/v1/menu', { anonymous: true });
    const items = menu.body.categories.flatMap(
      (category: { items: { id: string; photo_url: string | null }[] }) => category.items,
    );
    expect(items.find((item: { id: string }) => item.id === id)).toMatchObject({ photo_url: res.body.url });
    const other = items.find((item: { id: string }) => item.id !== id);
    expect(other.photo_url).toBeNull();
  });
});
