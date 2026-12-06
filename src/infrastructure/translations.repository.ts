import type { RowDataPacket } from 'mysql2/promise';
import type { Locale, TranslatedLocale } from '../domain/catalog-values.js';
import type { Db } from './catalog.repository.js';

export type Translations = Record<TranslatedLocale, string | null>;

/** The gl, en and pt names of one dish. A locale without a name is null. */
export async function listTranslations(db: Db, productId: string): Promise<Translations> {
  const [rows] = await db.query<RowDataPacket[]>('SELECT locale, name FROM product_translations WHERE product_id = ?', [
    productId,
  ]);
  const translations: Translations = { gl: null, en: null, pt: null };
  for (const row of rows) translations[String(row['locale']) as TranslatedLocale] = String(row['name']);
  return translations;
}

export async function upsertTranslation(
  db: Db,
  productId: string,
  locale: TranslatedLocale,
  name: string,
): Promise<void> {
  await db.query(
    `INSERT INTO product_translations (product_id, locale, name) VALUES (?, ?, ?) AS new
     ON DUPLICATE KEY UPDATE name = new.name`,
    [productId, locale, name],
  );
}

/** The names of the dishes of the venue in one locale. Spanish has no rows: the dish name is the Spanish name. */
export async function listTranslatedNames(db: Db, venueId: string, locale: Locale): Promise<Map<string, string>> {
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT t.product_id, t.name
       FROM product_translations t JOIN products p ON p.id = t.product_id
      WHERE p.venue_id = ? AND t.locale = ?`,
    [venueId, locale],
  );
  return new Map(rows.map((row) => [String(row['product_id']), String(row['name'])]));
}
