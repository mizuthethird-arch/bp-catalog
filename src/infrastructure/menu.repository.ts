import type { RowDataPacket } from 'mysql2/promise';
import {
  ALLERGEN_CODES,
  PUBLIC_CHANNELS,
  type AllergenCode,
  type Channel,
  type Locale,
} from '../domain/catalog-values.js';
import { ALLERGEN_NAMES } from '../i18n/allergens.js';
import type { Db } from './catalog.repository.js';

export interface MenuCategoryRow {
  id: string;
  slug: string;
  name: string;
}

export interface MenuDishRow {
  id: string;
  categoryId: string;
  name: string;
  description: string | null;
  badge: string | null;
  isAvailable: boolean;
  soldOutReason: string | null;
  photoFolder: string | null;
  allergensConfirmed: boolean;
}

export interface MenuAllergenRow {
  productId: string;
  code: AllergenCode;
  may_contain: boolean;
}

export interface PairingRow {
  productId: string;
  pairedId: string;
}

export async function listMenuCategories(db: Db, venueId: string): Promise<MenuCategoryRow[]> {
  const [rows] = await db.query<RowDataPacket[]>(
    'SELECT id, slug, name FROM categories WHERE venue_id = ? AND is_active = 1 ORDER BY sort, name',
    [venueId],
  );
  return rows.map((row) => ({ id: String(row['id']), slug: String(row['slug']), name: String(row['name']) }));
}

/** The dishes a guest can see: not archived, in an active category and in a public channel. */
export async function listMenuDishes(
  db: Db,
  venueId: string,
  channels: readonly Channel[] = PUBLIC_CHANNELS,
): Promise<MenuDishRow[]> {
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT p.id, p.category_id, p.name, p.description, p.badge, p.is_available, p.sold_out_reason,
            p.allergens_confirmed_at IS NOT NULL AS allergens_confirmed, m.storage_key AS photo_folder
       FROM products p
       JOIN categories c ON c.id = p.category_id
       LEFT JOIN product_media m ON m.product_id = p.id AND m.status = 'ready'
      WHERE p.venue_id = ? AND p.archived_at IS NULL AND c.is_active = 1 AND p.channel_visibility IN (?)
      ORDER BY c.sort, p.sort, p.name`,
    [venueId, [...channels]],
  );
  return rows.map((row) => ({
    id: String(row['id']),
    categoryId: String(row['category_id']),
    name: String(row['name']),
    description: row['description'] === null ? null : String(row['description']),
    badge: row['badge'] === null ? null : String(row['badge']),
    isAvailable: row['is_available'] === 1,
    soldOutReason: row['sold_out_reason'] === null ? null : String(row['sold_out_reason']),
    photoFolder: row['photo_folder'] === null ? null : String(row['photo_folder']),
    allergensConfirmed: row['allergens_confirmed'] === 1,
  }));
}

/** The allergens of every dish of the venue. */
export async function listMenuAllergens(db: Db, venueId: string): Promise<MenuAllergenRow[]> {
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT a.product_id, a.allergen_code, a.may_contain
       FROM product_allergens a
       JOIN products p ON p.id = a.product_id
      WHERE p.venue_id = ?
      ORDER BY a.allergen_code`,
    [venueId],
  );
  return rows.map((row) => ({
    productId: String(row['product_id']),
    code: String(row['allergen_code']) as AllergenCode,
    may_contain: row['may_contain'] === 1,
  }));
}

/** The name of each allergen in a locale, by its code. */
export async function readAllergenNames(db: Db, locale: Locale): Promise<Record<AllergenCode, string>> {
  if (locale === 'en' || locale === 'pt') return ALLERGEN_NAMES[locale];
  const names = await listAllergenNames(db);
  return Object.fromEntries(names.map((row) => [row.code, row[`name_${locale}`]])) as Record<AllergenCode, string>;
}

export interface MenuVariantRow {
  id: string;
  productId: string;
  name: string;
  priceCents: number;
  vatRateBp: number;
}

/** The sizes and prices of every dish of the venue, smallest first. */
export async function listMenuVariants(db: Db, venueId: string): Promise<MenuVariantRow[]> {
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT v.id, v.product_id, v.name, v.price_cents, v.vat_rate * 100 AS vat_rate_bp FROM product_variants v
       JOIN products p ON p.id = v.product_id
      WHERE p.venue_id = ? ORDER BY v.sort, v.price_cents`,
    [venueId],
  );
  return rows.map((row) => ({
    id: String(row['id']),
    productId: String(row['product_id']),
    name: String(row['name']),
    priceCents: Number(row['price_cents']),
    vatRateBp: Number(row['vat_rate_bp']),
  }));
}

/** The 14 allergens with their Spanish and Galician names, in the order of the regulation. */
export async function listAllergenNames(db: Db): Promise<{ code: AllergenCode; name_es: string; name_gl: string }[]> {
  const [rows] = await db.query<RowDataPacket[]>('SELECT code, name_es, name_gl FROM allergens');
  return ALLERGEN_CODES.map((code) => {
    const row = rows.find((item) => item['code'] === code) as RowDataPacket;
    return { code, name_es: String(row['name_es']), name_gl: String(row['name_gl']) };
  });
}

export async function listMenuPairings(db: Db, venueId: string): Promise<PairingRow[]> {
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT pp.product_id, pp.paired_product_id
       FROM product_pairings pp JOIN products p ON p.id = pp.product_id
      WHERE p.venue_id = ?
      ORDER BY pp.paired_product_id`,
    [venueId],
  );
  return rows.map((row) => ({ productId: String(row['product_id']), pairedId: String(row['paired_product_id']) }));
}
