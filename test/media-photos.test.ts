import { expectMatchesOpenApi } from '@barpraza/testing';
import type { RowDataPacket } from 'mysql2';
import sharp from 'sharp';
import request from 'supertest';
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

const picture = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: '#c33' } });
const jpeg = (width = 3000, height = 2000) => picture(width, height).jpeg().toBuffer();
const sizeOf = async (key: string) => sharp(h.storage.files.get(key) as Buffer).metadata();

const ask = (id: string, body: unknown = { content_type: 'image/jpeg', bytes: 1000 }) =>
  send(h, 'post', `/api/v1/products/${id}/media`, { body });

/** Asks for the upload URL and puts the bytes where the URL points, like the browser does. */
async function uploaded(id: string, bytes: Buffer, type = 'image/jpeg') {
  const ticket = await ask(id, { content_type: type, bytes: bytes.length });
  expect(ticket.status).toBe(200);
  const signed = h.storage.signed.at(-1) as (typeof h.storage.signed)[number];
  h.storage.files.set(signed.key, bytes);
  return { mediaId: ticket.body.media_id as string, key: signed.key };
}

const confirm = (id: string, mediaId: string) => send(h, 'post', `/api/v1/products/${id}/media/${mediaId}/confirm`);

describe('POST /api/v1/products/{id}/media', () => {
  it('answers a signed upload URL valid for 10 minutes', async () => {
    const id = await idOf(h, 'Pulpo á feira');
    const res = await ask(id, { content_type: 'image/png', bytes: 2048 });
    expect(res.status).toBe(200);
    expectMatchesOpenApi(res, 'catalog', 'postProductsByIdMedia');
    expect(res.body.expires_at).toBe('2026-12-07T12:10:00.000Z');
    expect(res.body.upload_url).toContain(`products/${id}/${res.body.media_id}/original`);
    expect(h.storage.signed).toEqual([
      { key: `products/${id}/${res.body.media_id}/original`, type: 'image/png', bytes: 2048, seconds: 600 },
    ]);
  });

  it('answers 404 for a dish that does not exist', async () => {
    const res = await ask('nope');
    expect(res.status).toBe(404);
    expectMatchesOpenApi(res, 'catalog', 'postProductsByIdMedia');
  });

  it.each([
    { content_type: 'image/gif', bytes: 10 },
    { content_type: 'image/jpeg', bytes: 0 },
    { content_type: 'image/jpeg', bytes: 5 * 1024 * 1024 + 1 },
    { content_type: 'image/jpeg', bytes: 1.5 },
    { content_type: 'image/jpeg' },
    { content_type: 'image/jpeg', bytes: 10, extra: true },
  ])('refuses the body %j', async (body) => {
    const id = await idOf(h, 'Pulpo á feira');
    const res = await ask(id, body);
    expect(res.status).toBe(422);
    expectMatchesOpenApi(res, 'catalog', 'postProductsByIdMedia');
  });

  it('refuses an anonymous request, a request without catalog.manage and one without CSRF', async () => {
    const id = await idOf(h, 'Pulpo á feira');
    const body = { content_type: 'image/jpeg', bytes: 10 };
    const url = `/api/v1/products/${id}/media`;
    expect((await send(h, 'post', url, { body, anonymous: true })).status).toBe(401);
    expect((await send(h, 'post', url, { body, perms: ['orders.view'] })).status).toBe(403);
    expect((await send(h, 'post', url, { body, csrf: false })).status).toBe(403);
  });
});

describe('POST /api/v1/products/{id}/media/{mediaId}/confirm', () => {
  it('makes 1200 px and 400 px WebP copies, removes the original and shows the photo everywhere', async () => {
    const id = await idOf(h, 'Pulpo á feira');
    const { mediaId, key } = await uploaded(id, await jpeg());
    const res = await confirm(id, mediaId);
    expect(res.status).toBe(200);
    expectMatchesOpenApi(res, 'catalog', 'postProductsByIdMediaByMediaIdConfirm');
    const folder = `products/${id}/${mediaId}`;
    expect(res.body).toEqual({
      id: mediaId,
      url: `/media/${folder}/1200.webp`,
      thumb_url: `/media/${folder}/400.webp`,
      content_type: 'image/webp',
    });
    expect(h.storage.files.has(key)).toBe(false);
    expect(await sizeOf(`${folder}/1200.webp`)).toMatchObject({ width: 1200, height: 800, format: 'webp' });
    expect(await sizeOf(`${folder}/400.webp`)).toMatchObject({ width: 400, height: 267, format: 'webp' });

    const menu = await send(h, 'get', '/api/v1/menu', { anonymous: true });
    const dish = menu.body.categories
      .flatMap((category: { items: { id: string }[] }) => category.items)
      .find((item: { id: string }) => item.id === id);
    expect(dish).toMatchObject({ photo_url: res.body.url, photo_thumb_url: res.body.thumb_url });
    const detail = await send(h, 'get', `/api/v1/admin/products/${id}`);
    expect(detail.body.photo).toEqual({ url: res.body.url, thumb_url: res.body.thumb_url });
    const list = await send(h, 'get', '/api/v1/admin/products', { perms: ['orders.view'] });
    expect(list.body.items.find((item: { id: string }) => item.id === id).photo).toEqual(detail.body.photo);
    const row = await h.db.pool.query<RowDataPacket[]>('SELECT status, width, height FROM product_media');
    expect(row[0][0]).toMatchObject({ status: 'ready', width: 1200, height: 800 });
  });

  it('does not make a small photo bigger', async () => {
    const id = await idOf(h, 'Pulpo á feira');
    const { mediaId } = await uploaded(id, await picture(800, 600).png().toBuffer(), 'image/png');
    await confirm(id, mediaId);
    expect(await sizeOf(`products/${id}/${mediaId}/1200.webp`)).toMatchObject({ width: 800, height: 600 });
    expect(await sizeOf(`products/${id}/${mediaId}/400.webp`)).toMatchObject({ width: 400 });
  });

  it('strips the EXIF data of the original', async () => {
    const id = await idOf(h, 'Pulpo á feira');
    const withExif = await picture(900, 600)
      .withExif({ IFD0: { Copyright: 'private owner' } })
      .jpeg()
      .toBuffer();
    expect((await sharp(withExif).metadata()).exif).toBeDefined();
    const { mediaId } = await uploaded(id, withExif);
    await confirm(id, mediaId);
    expect((await sizeOf(`products/${id}/${mediaId}/1200.webp`)).exif).toBeUndefined();
  });

  it('replaces the previous photo: its files and its row are removed', async () => {
    const id = await idOf(h, 'Pulpo á feira');
    const first = await uploaded(id, await jpeg(1300, 900));
    await confirm(id, first.mediaId);
    const second = await uploaded(id, await jpeg(1500, 900));
    await confirm(id, second.mediaId);
    expect([...h.storage.files.keys()].sort()).toEqual([
      `products/${id}/${second.mediaId}/1200.webp`,
      `products/${id}/${second.mediaId}/400.webp`,
    ]);
    const [rows] = await h.db.pool.query<RowDataPacket[]>('SELECT id FROM product_media');
    expect(rows.map((row) => row['id'])).toEqual([second.mediaId]);
  });

  it('answers the same photo when it is confirmed twice', async () => {
    const id = await idOf(h, 'Pulpo á feira');
    const { mediaId } = await uploaded(id, await jpeg(1300, 900));
    const first = await confirm(id, mediaId);
    const again = await confirm(id, mediaId);
    expect(again.status).toBe(200);
    expect(again.body).toEqual(first.body);
  });

  it('announces product.updated for the dish', async () => {
    const id = await idOf(h, 'Pulpo á feira');
    const { mediaId } = await uploaded(id, await jpeg(1300, 900));
    await confirm(id, mediaId);
    const [rows] = await h.db.pool.query<RowDataPacket[]>("SELECT payload FROM outbox WHERE type = 'product.updated'");
    expect(JSON.stringify(rows.map((row) => row['payload']))).toContain('photo');
  });

  it('answers 404 for an unknown media, a media of another dish and an anonymous caller is refused', async () => {
    const id = await idOf(h, 'Pulpo á feira');
    const other = await idOf(h, 'Flan casero');
    const { mediaId } = await uploaded(id, await jpeg(1300, 900));
    const unknown = await confirm(id, 'nope');
    expect(unknown.status).toBe(404);
    expectMatchesOpenApi(unknown, 'catalog', 'postProductsByIdMediaByMediaIdConfirm');
    expect((await confirm(other, mediaId)).status).toBe(404);
    const anonymous = await send(h, 'post', `/api/v1/products/${id}/media/${mediaId}/confirm`, { anonymous: true });
    expect(anonymous.status).toBe(401);
  });

  it('refuses a confirm when nothing was uploaded', async () => {
    const id = await idOf(h, 'Pulpo á feira');
    const ticket = await ask(id);
    const res = await confirm(id, ticket.body.media_id);
    expect(res.status).toBe(422);
    expectMatchesOpenApi(res, 'catalog', 'postProductsByIdMediaByMediaIdConfirm');
  });

  it('refuses bytes that are not the image type they claim, and bytes that are not an image at all', async () => {
    const id = await idOf(h, 'Pulpo á feira');
    const png = await picture(100, 100).png().toBuffer();
    const wrongType = await uploaded(id, png, 'image/jpeg');
    expect((await confirm(id, wrongType.mediaId)).status).toBe(422);
    const broken = await uploaded(id, Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.from('not a picture')]));
    expect((await confirm(id, broken.mediaId)).status).toBe(422);
    const [rows] = await h.db.pool.query<RowDataPacket[]>("SELECT id FROM product_media WHERE status = 'ready'");
    expect(rows).toHaveLength(0);
  });

  it('refuses an upload that is bigger than 5 MB even if it was asked for as a small one', async () => {
    const id = await idOf(h, 'Pulpo á feira');
    const ticket = await ask(id, { content_type: 'image/jpeg', bytes: 100 });
    const signed = h.storage.signed.at(-1) as (typeof h.storage.signed)[number];
    h.storage.files.set(signed.key, Buffer.concat([await jpeg(100, 100), Buffer.alloc(5 * 1024 * 1024)]));
    expect((await confirm(id, ticket.body.media_id)).status).toBe(422);
  });
});

describe('POST /internal/jobs/cleanup-unconfirmed-photos', () => {
  const run = async (scope = 'jobs.run') => {
    const token = await h.jwks.signServiceToken({ sub: 'scheduler', scope });
    return request(h.app).post('/internal/jobs/cleanup-unconfirmed-photos').set('Authorization', `Bearer ${token}`);
  };

  it('removes the uploads never confirmed after 24 hours and keeps the rest', async () => {
    const id = await idOf(h, 'Pulpo á feira');
    const stale = await uploaded(id, await jpeg(300, 200));
    const confirmed = await uploaded(id, await jpeg(1300, 900));
    await confirm(id, confirmed.mediaId);
    h.clock.now = new Date('2026-12-07T20:00:00Z');
    const recent = await uploaded(id, await jpeg(300, 200));
    h.clock.now = new Date('2026-12-08T13:00:00Z');
    await h.db.pool.query("UPDATE product_media SET created_at = '2026-12-07 12:00:00' WHERE id = ?", [stale.mediaId]);
    await h.db.pool.query("UPDATE product_media SET created_at = '2026-12-07 20:00:00' WHERE id = ?", [recent.mediaId]);

    const res = await run();
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ job: 'cleanup-unconfirmed-photos', removed: 1 });
    expect(h.storage.files.has(stale.key)).toBe(false);
    expect(h.storage.files.has(recent.key)).toBe(true);
    const [rows] = await h.db.pool.query<RowDataPacket[]>('SELECT id FROM product_media ORDER BY status');
    expect(rows.map((row) => row['id']).sort()).toEqual([confirmed.mediaId, recent.mediaId].sort());
  });

  it('does not run twice at once', async () => {
    expect((await run()).status).toBe(200);
    const again = await run();
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('job_running');
  });

  it('answers 401 without a token, 403 without the jobs.run scope and 403 to a cookie', async () => {
    expect((await request(h.app).post('/internal/jobs/cleanup-unconfirmed-photos')).status).toBe(401);
    expect((await run('exports.write')).status).toBe(403);
    const cookie = `bp_staff=${await h.jwks.signStaffToken({ role: 'owner', perms: ['*'] })}`;
    const res = await request(h.app).post('/internal/jobs/cleanup-unconfirmed-photos').set('Cookie', cookie);
    expect(res.status).toBe(403);
  });
});
