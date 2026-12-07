import type { RowDataPacket } from 'mysql2/promise';
import type { PhotoType } from '../domain/photo.js';
import type { Db } from './catalog.repository.js';

export interface MediaRow {
  id: string;
  productId: string;
  folder: string;
  mime: PhotoType;
  status: 'pending' | 'ready';
}

const toMedia = (row: RowDataPacket): MediaRow => ({
  id: String(row['id']),
  productId: String(row['product_id']),
  folder: String(row['storage_key']),
  mime: String(row['mime']) as PhotoType,
  status: String(row['status']) as MediaRow['status'],
});

export async function insertPendingMedia(
  db: Db,
  media: { id: string; productId: string; folder: string; mime: PhotoType; bytes: number },
): Promise<void> {
  await db.query(
    "INSERT INTO product_media (id, product_id, storage_key, mime, bytes, status) VALUES (?, ?, ?, ?, ?, 'pending')",
    [media.id, media.productId, media.folder, media.mime, media.bytes],
  );
}

/** The media of a dish of the venue, locked until the transaction ends, or null. */
export async function lockMedia(db: Db, venueId: string, productId: string, mediaId: string): Promise<MediaRow | null> {
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT m.id, m.product_id, m.storage_key, m.mime, m.status
       FROM product_media m JOIN products p ON p.id = m.product_id
      WHERE m.id = ? AND m.product_id = ? AND p.venue_id = ? AND p.archived_at IS NULL FOR UPDATE`,
    [mediaId, productId, venueId],
  );
  return rows[0] ? toMedia(rows[0]) : null;
}

/** The ready photos of a dish other than the one given: they are replaced when a new photo is confirmed. */
export async function listOtherReadyMedia(db: Db, productId: string, keepId: string): Promise<MediaRow[]> {
  const [rows] = await db.query<RowDataPacket[]>(
    "SELECT id, product_id, storage_key, mime, status FROM product_media WHERE product_id = ? AND status = 'ready' AND id <> ?",
    [productId, keepId],
  );
  return rows.map(toMedia);
}

export async function markMediaReady(
  db: Db,
  id: string,
  photo: { width: number; height: number; bytes: number },
): Promise<void> {
  await db.query(
    "UPDATE product_media SET status = 'ready', width = ?, height = ?, bytes = ?, position = 0 WHERE id = ?",
    [photo.width, photo.height, photo.bytes, id],
  );
}

export async function deleteMedia(db: Db, ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  await db.query('DELETE FROM product_media WHERE id IN (?)', [ids]);
}

/** Uploads that were asked for before the moment and never confirmed. */
export async function listStaleUploads(db: Db, before: Date): Promise<MediaRow[]> {
  const [rows] = await db.query<RowDataPacket[]>(
    "SELECT id, product_id, storage_key, mime, status FROM product_media WHERE status = 'pending' AND created_at < ?",
    [before],
  );
  return rows.map(toMedia);
}

/** The folder of the ready photo of each dish of the list, by product id. */
export async function listPhotoFolders(db: Db, productIds: string[]): Promise<Map<string, string>> {
  if (productIds.length === 0) return new Map();
  const [rows] = await db.query<RowDataPacket[]>(
    "SELECT product_id, storage_key FROM product_media WHERE status = 'ready' AND product_id IN (?)",
    [productIds],
  );
  return new Map(rows.map((row) => [String(row['product_id']), String(row['storage_key'])]));
}
