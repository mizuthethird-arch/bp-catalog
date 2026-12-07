import { randomUUID } from 'node:crypto';
import { withTransaction, type DbPool } from '@barpraza/service-kit';
import {
  MAX_PHOTO_BYTES,
  UNCONFIRMED_PHOTO_HOURS,
  UPLOAD_URL_SECONDS,
  largeKey,
  matchesPhotoType,
  mediaUrl,
  originalKey,
  photoFolder,
  thumbKey,
  type PhotoType,
} from '../domain/photo.js';
import { lockProduct } from '../infrastructure/catalog-writes.repository.js';
import {
  deleteMedia,
  insertPendingMedia,
  listOtherReadyMedia,
  listStaleUploads,
  lockMedia,
  markMediaReady,
} from '../infrastructure/media.repository.js';
import type { Actor } from './catalog.service.js';
import { recordChange } from './journal.js';
import { invalid, notFound, ok, type Outcome } from './outcome.js';
import type { PhotoResizer, PhotoStorage } from './ports.js';

export interface UploadTicket {
  media_id: string;
  upload_url: string;
  expires_at: string;
}

export interface PhotoView {
  id: string;
  url: string;
  thumb_url: string;
  content_type: 'image/webp';
}

export interface MediaService {
  requestUpload(actor: Actor, productId: string, type: PhotoType, bytes: number): Promise<Outcome<UploadTicket>>;
  confirm(actor: Actor, productId: string, mediaId: string): Promise<Outcome<PhotoView>>;
  /** Deletes the uploads that were never confirmed within 24 hours. Answers how many it removed. */
  removeUnconfirmed(): Promise<number>;
}

const NOT_UPLOADED = 'The photo was not uploaded';
const NOT_AN_IMAGE = 'The photo is not an image of the type it claims';
const TOO_BIG = 'The photo is bigger than 5 MB';

const viewOf = (id: string, folder: string): PhotoView => ({
  id,
  url: mediaUrl(largeKey(folder)),
  thumb_url: mediaUrl(thumbKey(folder)),
  content_type: 'image/webp',
});

/**
 * Dish photos go straight from the browser to the bucket with a signed URL. Confirming checks the file, makes the
 * 1200 px and 400 px WebP copies and replaces the previous photo of the dish.
 */
export function createMediaService(deps: {
  pool: DbPool;
  storage: PhotoStorage;
  resizer: PhotoResizer;
  now: () => Date;
}): MediaService {
  const { pool, storage, resizer } = deps;
  const { now } = deps;

  return {
    async requestUpload(actor, productId, type, bytes) {
      const mediaId = randomUUID();
      const folder = photoFolder(productId, mediaId);
      const found = await withTransaction(pool, async (tx) => {
        if ((await lockProduct(tx, actor.venueId, productId)) === null) return false;
        await insertPendingMedia(tx, { id: mediaId, productId, folder, mime: type, bytes });
        return true;
      });
      if (!found) return notFound();
      const uploadUrl = await storage.signUpload(originalKey(folder), type, bytes, UPLOAD_URL_SECONDS);
      const expiresAt = new Date(now().getTime() + UPLOAD_URL_SECONDS * 1000).toISOString();
      return ok({ media_id: mediaId, upload_url: uploadUrl, expires_at: expiresAt });
    },

    async confirm(actor, productId, mediaId) {
      const media = await withTransaction(pool, (tx) => lockMedia(tx, actor.venueId, productId, mediaId));
      if (media === null) return notFound();
      if (media.status === 'ready') return ok(viewOf(media.id, media.folder));
      const original = await storage.read(originalKey(media.folder));
      if (original === null) return invalid(NOT_UPLOADED);
      if (original.length > MAX_PHOTO_BYTES) return invalid(TOO_BIG);
      if (!matchesPhotoType(media.mime, original)) return invalid(NOT_AN_IMAGE);
      const photo = await resizer.resize(original);
      if (photo === null) return invalid(NOT_AN_IMAGE);
      await storage.write(largeKey(media.folder), photo.large, 'image/webp');
      await storage.write(thumbKey(media.folder), photo.thumb, 'image/webp');

      const replaced = await withTransaction(pool, async (tx) => {
        const previous = await listOtherReadyMedia(tx, productId, media.id);
        await deleteMedia(
          tx,
          previous.map((row) => row.id),
        );
        await markMediaReady(tx, media.id, { width: photo.width, height: photo.height, bytes: photo.large.length });
        await recordChange(tx, actor, {
          action: 'catalog.photo_changed',
          entity: 'product',
          entityId: productId,
          before: { photo: previous[0]?.id ?? '' },
          after: { photo: media.id },
        });
        return previous;
      });
      await storage.remove([
        originalKey(media.folder),
        ...replaced.flatMap((row) => [largeKey(row.folder), thumbKey(row.folder)]),
      ]);
      return ok(viewOf(media.id, media.folder));
    },

    async removeUnconfirmed() {
      const before = new Date(now().getTime() - UNCONFIRMED_PHOTO_HOURS * 3600 * 1000);
      const stale = await listStaleUploads(pool, before);
      await storage.remove(stale.map((row) => originalKey(row.folder)));
      await deleteMedia(
        pool,
        stale.map((row) => row.id),
      );
      return stale.length;
    },
  };
}
