import type { RowDataPacket } from 'mysql2/promise';
import { PUBLIC_CHANNELS } from '../domain/catalog-values.js';
import type { PhotoType } from '../domain/photo.js';
import type { Db } from './catalog.repository.js';

export interface PhotoRow {
  id: string;
  productId: string;
  type: PhotoType;
  bytes: Buffer;
}

/** Keeps one photo per dish: the old one is removed, the new one takes its place on the same transaction. */
export async function replacePhoto(db: Db, photo: PhotoRow): Promise<void> {
  await db.query('DELETE FROM product_media WHERE product_id = ?', [photo.productId]);
  await db.query('INSERT INTO product_media (id, product_id, content_type, bytes) VALUES (?, ?, ?, ?)', [
    photo.id,
    photo.productId,
    photo.type,
    photo.bytes,
  ]);
}

/** The photo of a dish the public menu shows. A photo of a hidden or archived dish is not found. */
export async function findPublicPhoto(
  db: Db,
  venueId: string,
  mediaId: string,
): Promise<{ type: PhotoType; bytes: Buffer } | null> {
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT m.content_type, m.bytes
       FROM product_media m JOIN products p ON p.id = m.product_id
      WHERE m.id = ? AND p.venue_id = ? AND p.archived_at IS NULL AND p.channel_visibility IN (?)`,
    [mediaId, venueId, [...PUBLIC_CHANNELS]],
  );
  const row = rows[0];
  if (row === undefined) return null;
  return { type: String(row['content_type']) as PhotoType, bytes: Buffer.from(row['bytes'] as Buffer) };
}
