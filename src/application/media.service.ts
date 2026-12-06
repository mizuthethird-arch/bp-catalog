import { randomUUID } from 'node:crypto';
import { withTransaction, type DbPool } from '@barpraza/service-kit';
import { MAX_PHOTO_BYTES, matchesPhotoType, type PhotoType } from '../domain/photo.js';
import { findPublicPhoto, replacePhoto } from '../infrastructure/media.repository.js';
import { lockProduct } from '../infrastructure/catalog-writes.repository.js';
import type { Actor } from './catalog.service.js';
import { recordChange } from './journal.js';
import { invalid, notFound, ok, type Outcome } from './outcome.js';

export interface PhotoView {
  id: string;
  url: string;
  content_type: PhotoType;
}

export interface MediaService {
  upload(actor: Actor, productId: string, type: PhotoType, bytes: Buffer): Promise<Outcome<PhotoView>>;
  read(venueId: string, mediaId: string): Promise<Outcome<{ type: PhotoType; bytes: Buffer }>>;
}

const NOT_AN_IMAGE = 'The photo is not an image of the type it claims';
const EMPTY = 'The photo is empty';

/** Stores one photo per dish, checked against its image type, and serves the photos of the dishes the menu shows. */
export function createMediaService(deps: { pool: DbPool }): MediaService {
  const { pool } = deps;

  return {
    async upload(actor, productId, type, bytes) {
      if (bytes.length === 0) return invalid(EMPTY);
      if (bytes.length > MAX_PHOTO_BYTES || !matchesPhotoType(type, bytes)) return invalid(NOT_AN_IMAGE);
      return withTransaction(pool, async (tx) => {
        if ((await lockProduct(tx, actor.venueId, productId)) === null) return notFound();
        const id = randomUUID();
        await replacePhoto(tx, { id, productId, type, bytes });
        await recordChange(tx, actor, {
          action: 'catalog.photo_changed',
          entity: 'product',
          entityId: productId,
          before: {},
          after: { photo: id, content_type: type },
        });
        return ok({ id, url: `/api/v1/media/${id}`, content_type: type });
      });
    },

    async read(venueId, mediaId) {
      const photo = await findPublicPhoto(pool, venueId, mediaId);
      return photo === null ? notFound() : ok(photo);
    },
  };
}
