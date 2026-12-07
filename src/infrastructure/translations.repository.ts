import type { RowDataPacket } from 'mysql2/promise';
import {
  TRANSLATABLE_FIELDS,
  type Locale,
  type TranslatedLocale,
  type TranslationEntity,
  type TranslationField,
} from '../domain/catalog-values.js';
import type { Db } from './catalog.repository.js';

export type TranslationFields = Partial<Record<TranslationField, string | null>>;

export type TranslationsByLocale = Record<TranslatedLocale, TranslationFields>;

/** Every locale with every field of the entity set to null, so a text that was never translated reads as null. */
export function emptyTranslations(entity: TranslationEntity): TranslationsByLocale {
  const fields = (): TranslationFields => Object.fromEntries(TRANSLATABLE_FIELDS[entity].map((field) => [field, null]));
  return { gl: fields(), en: fields(), pt: fields() };
}

const LOCK_ROW: Record<TranslationEntity, string> = {
  category: 'SELECT id FROM categories WHERE id = ? AND venue_id = ? FOR UPDATE',
  product: 'SELECT id FROM products WHERE id = ? AND venue_id = ? AND archived_at IS NULL FOR UPDATE',
  variant: `SELECT v.id FROM product_variants v JOIN products p ON p.id = v.product_id
             WHERE v.id = ? AND p.venue_id = ? AND p.archived_at IS NULL FOR UPDATE`,
  daily_feature: 'SELECT id FROM daily_features WHERE id = ? AND venue_id = ? FOR UPDATE',
};

/** True when the venue has this category, dish, variant or daily feature. The row stays locked until the transaction ends. */
export async function lockTranslatable(
  db: Db,
  venueId: string,
  entity: TranslationEntity,
  id: string,
): Promise<boolean> {
  const [rows] = await db.query<RowDataPacket[]>(LOCK_ROW[entity], [id, venueId]);
  return rows.length > 0;
}

const DISH_OF: Partial<Record<TranslationEntity, string>> = {
  product: 'SELECT id AS product_id FROM products WHERE id = ?',
  variant: 'SELECT product_id FROM product_variants WHERE id = ?',
  daily_feature: 'SELECT product_id FROM daily_features WHERE id = ?',
};

/** The dish an entity belongs to, or undefined for a category, which belongs to no single dish. */
export async function findDishOf(db: Db, entity: TranslationEntity, id: string): Promise<string | undefined> {
  const sql = DISH_OF[entity];
  if (sql === undefined) return undefined;
  const [rows] = await db.query<RowDataPacket[]>(sql, [id]);
  return String(rows[0]?.['product_id']);
}

/** The gl, en and pt texts of each entity id. An id without texts reads as all null. */
export async function listTranslations(
  db: Db,
  entity: TranslationEntity,
  ids: string[],
): Promise<Map<string, TranslationsByLocale>> {
  const found = new Map<string, TranslationsByLocale>(ids.map((id) => [id, emptyTranslations(entity)]));
  if (ids.length === 0) return found;
  const [rows] = await db.query<RowDataPacket[]>(
    'SELECT entity_id, locale, field, value FROM translations WHERE entity = ? AND entity_id IN (?)',
    [entity, ids],
  );
  for (const row of rows) {
    const texts = found.get(String(row['entity_id']));
    if (texts)
      texts[String(row['locale']) as TranslatedLocale][String(row['field']) as TranslationField] = String(row['value']);
  }
  return found;
}

export async function saveTranslation(
  db: Db,
  entity: TranslationEntity,
  id: string,
  locale: TranslatedLocale,
  field: TranslationField,
  value: string,
): Promise<void> {
  await db.query(
    `INSERT INTO translations (entity, entity_id, locale, field, value) VALUES (?, ?, ?, ?, ?) AS new
     ON DUPLICATE KEY UPDATE value = new.value`,
    [entity, id, locale, field, value],
  );
}

export async function deleteTranslation(
  db: Db,
  entity: TranslationEntity,
  id: string,
  locale: TranslatedLocale,
  field: TranslationField,
): Promise<void> {
  await db.query('DELETE FROM translations WHERE entity = ? AND entity_id = ? AND locale = ? AND field = ?', [
    entity,
    id,
    locale,
    field,
  ]);
}

/** Removes every text of entities that no longer exist, for example variants dropped by a price edit. */
export async function deleteTranslationsOf(db: Db, entity: TranslationEntity, ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  await db.query('DELETE FROM translations WHERE entity = ? AND entity_id IN (?)', [entity, ids]);
}

/** The texts of the ids in one locale, by id then field. Spanish has no rows: the Spanish text is the entity itself. */
export async function listTexts(
  db: Db,
  entity: TranslationEntity,
  locale: Locale,
  ids: string[],
): Promise<Map<string, TranslationFields>> {
  const texts = new Map<string, TranslationFields>();
  if (locale === 'es' || ids.length === 0) return texts;
  const [rows] = await db.query<RowDataPacket[]>(
    'SELECT entity_id, field, value FROM translations WHERE entity = ? AND locale = ? AND entity_id IN (?)',
    [entity, locale, ids],
  );
  for (const row of rows) {
    const id = String(row['entity_id']);
    texts.set(id, { ...texts.get(id), [String(row['field'])]: String(row['value']) });
  }
  return texts;
}
