import type { Db } from './catalog.repository.js';
import type { RowDataPacket } from 'mysql2/promise';
import type { AllergenCode, Channel } from '../domain/catalog-values.js';
import { deleteTranslationsOf } from './translations.repository.js';

export interface CategoryRow {
  id: string;
  slug: string;
  name: string;
  sort: number;
  isActive: boolean;
}

export interface CategoryRef {
  id: string;
  isActive: boolean;
}

export interface ProductRow {
  id: string;
  categoryId: string;
  category: string;
  name: string;
  description: string | null;
  badge: string | null;
  channel: Channel;
  sort: number;
  allergensConfirmed: boolean;
}

export interface VariantRow {
  name: string;
  price_cents: number;
  /** VAT included in the price, in basis points: 1000 is 10%. */
  vat_rate_bp: number;
}

export interface AllergenRow {
  code: AllergenCode;
  may_contain: boolean;
}

const toCategory = (row: RowDataPacket): CategoryRow => ({
  id: String(row['id']),
  slug: String(row['slug']),
  name: String(row['name']),
  sort: Number(row['sort']),
  isActive: row['is_active'] === 1,
});

const toProduct = (row: RowDataPacket): ProductRow => ({
  id: String(row['id']),
  categoryId: String(row['category_id']),
  category: String(row['slug']),
  name: String(row['name']),
  description: row['description'] === null ? null : String(row['description']),
  badge: row['badge'] === null ? null : String(row['badge']),
  channel: String(row['channel_visibility']) as Channel,
  sort: Number(row['sort']),
  allergensConfirmed: row['allergens_confirmed'] === 1,
});

/** The category with this slug in the venue, hidden ones included, or null. */
export async function findCategoryBySlug(db: Db, venueId: string, slug: string): Promise<CategoryRef | null> {
  const [rows] = await db.query<RowDataPacket[]>(
    'SELECT id, is_active FROM categories WHERE venue_id = ? AND slug = ?',
    [venueId, slug],
  );
  const row = rows[0];
  return row ? { id: String(row['id']), isActive: row['is_active'] === 1 } : null;
}

export async function insertCategory(db: Db, venueId: string, category: CategoryRow): Promise<void> {
  await db.query('INSERT INTO categories (id, venue_id, name, slug, sort, is_active) VALUES (?, ?, ?, ?, ?, ?)', [
    category.id,
    venueId,
    category.name,
    category.slug,
    category.sort,
    category.isActive,
  ]);
}

/** The category of the venue, locked until the transaction ends, or null. */
export async function lockCategory(db: Db, venueId: string, id: string): Promise<CategoryRow | null> {
  const [rows] = await db.query<RowDataPacket[]>(
    'SELECT id, slug, name, sort, is_active FROM categories WHERE id = ? AND venue_id = ? FOR UPDATE',
    [id, venueId],
  );
  return rows[0] ? toCategory(rows[0]) : null;
}

export async function saveCategory(db: Db, venueId: string, category: CategoryRow): Promise<void> {
  await db.query('UPDATE categories SET name = ?, sort = ?, is_active = ? WHERE id = ? AND venue_id = ?', [
    category.name,
    category.sort,
    category.isActive,
    category.id,
    venueId,
  ]);
}

const PRODUCT_COLUMNS = `p.id, p.category_id, c.slug, p.name, p.description, p.badge, p.channel_visibility, p.sort,
  (p.allergens_confirmed_at IS NOT NULL) AS allergens_confirmed`;

/** The dish of the venue that is not archived, read without a lock. */
export async function findProduct(db: Db, venueId: string, id: string): Promise<ProductRow | null> {
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT ${PRODUCT_COLUMNS} FROM products p JOIN categories c ON c.id = p.category_id
      WHERE p.id = ? AND p.venue_id = ? AND p.archived_at IS NULL`,
    [id, venueId],
  );
  return rows[0] ? toProduct(rows[0]) : null;
}

/** The dish of the venue that is not archived, locked until the transaction ends, or null. */
export async function lockProduct(db: Db, venueId: string, id: string): Promise<ProductRow | null> {
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT ${PRODUCT_COLUMNS} FROM products p JOIN categories c ON c.id = p.category_id
      WHERE p.id = ? AND p.venue_id = ? AND p.archived_at IS NULL FOR UPDATE`,
    [id, venueId],
  );
  return rows[0] ? toProduct(rows[0]) : null;
}

export async function insertProduct(db: Db, venueId: string, product: ProductRow): Promise<void> {
  await db.query(
    `INSERT INTO products (id, venue_id, category_id, name, description, badge, channel_visibility, sort)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      product.id,
      venueId,
      product.categoryId,
      product.name,
      product.description,
      product.badge,
      product.channel,
      product.sort,
    ],
  );
}

export async function saveProduct(db: Db, venueId: string, product: ProductRow): Promise<void> {
  await db.query(
    `UPDATE products SET category_id = ?, name = ?, description = ?, badge = ?, channel_visibility = ?, sort = ?
      WHERE id = ? AND venue_id = ?`,
    [
      product.categoryId,
      product.name,
      product.description,
      product.badge,
      product.channel,
      product.sort,
      product.id,
      venueId,
    ],
  );
}

export async function archiveProductRow(db: Db, id: string, at: Date): Promise<void> {
  await db.query('UPDATE products SET archived_at = ? WHERE id = ?', [at, id]);
}

export async function listVariants(db: Db, productId: string): Promise<VariantRow[]> {
  const [rows] = await db.query<RowDataPacket[]>(
    'SELECT name, price_cents, vat_rate * 100 AS vat_rate_bp FROM product_variants WHERE product_id = ? ORDER BY sort',
    [productId],
  );
  return rows.map((row) => ({
    name: String(row['name']),
    price_cents: Number(row['price_cents']),
    vat_rate_bp: Number(row['vat_rate_bp']),
  }));
}

/** The variants with their ids, in order. */
export async function listVariantsWithId(db: Db, productId: string): Promise<(VariantRow & { id: string })[]> {
  const [rows] = await db.query<RowDataPacket[]>(
    'SELECT id, name, price_cents, vat_rate * 100 AS vat_rate_bp FROM product_variants WHERE product_id = ? ORDER BY sort',
    [productId],
  );
  return rows.map((row) => ({
    id: String(row['id']),
    name: String(row['name']),
    price_cents: Number(row['price_cents']),
    vat_rate_bp: Number(row['vat_rate_bp']),
  }));
}

/**
 * Makes the variants of the dish the given list. A variant with the same name keeps its id, so its translated name
 * stays. A variant that is not in the list is deleted with its translations.
 */
export async function replaceVariants(db: Db, productId: string, variants: VariantRow[]): Promise<void> {
  const current = await listVariantsWithId(db, productId);
  const names = new Set(variants.map((variant) => variant.name));
  const removed = current.filter((row) => !names.has(row.name)).map((row) => row.id);
  if (removed.length > 0) {
    await db.query('DELETE FROM product_variants WHERE id IN (?)', [removed]);
    await deleteTranslationsOf(db, 'variant', removed);
  }
  for (const [sort, variant] of variants.entries()) {
    const existing = current.find((row) => row.name === variant.name);
    if (existing) {
      await db.query(
        'UPDATE product_variants SET price_cents = ?, vat_rate = ?, is_default = ?, sort = ? WHERE id = ?',
        [variant.price_cents, variant.vat_rate_bp / 100, sort === 0, sort, existing.id],
      );
      continue;
    }
    await db.query(
      'INSERT INTO product_variants (id, product_id, name, price_cents, vat_rate, is_default, sort) VALUES (UUID(), ?, ?, ?, ?, ?, ?)',
      [productId, variant.name, variant.price_cents, variant.vat_rate_bp / 100, sort === 0, sort],
    );
  }
}

export interface PriceChange {
  productId: string;
  variantName: string;
  oldPriceCents: number | null;
  newPriceCents: number;
  changedBy: string;
}

export async function insertPriceChange(db: Db, change: PriceChange): Promise<void> {
  await db.query(
    `INSERT INTO price_history (id, product_id, variant_name, old_price_cents, new_price_cents, changed_by)
     VALUES (UUID(), ?, ?, ?, ?, ?)`,
    [change.productId, change.variantName, change.oldPriceCents, change.newPriceCents, change.changedBy],
  );
}

export async function listAllergens(db: Db, productId: string): Promise<AllergenRow[]> {
  const [rows] = await db.query<RowDataPacket[]>(
    'SELECT allergen_code, may_contain FROM product_allergens WHERE product_id = ? ORDER BY allergen_code',
    [productId],
  );
  return rows.map((row) => ({
    code: String(row['allergen_code']) as AllergenCode,
    may_contain: row['may_contain'] === 1,
  }));
}

export async function replaceAllergens(db: Db, productId: string, allergens: AllergenRow[]): Promise<void> {
  await db.query('DELETE FROM product_allergens WHERE product_id = ?', [productId]);
  for (const allergen of allergens) {
    await db.query('INSERT INTO product_allergens (product_id, allergen_code, may_contain) VALUES (?, ?, ?)', [
      productId,
      allergen.code,
      allergen.may_contain,
    ]);
  }
}

export async function listPairings(db: Db, productId: string): Promise<string[]> {
  const [rows] = await db.query<RowDataPacket[]>(
    'SELECT paired_product_id FROM product_pairings WHERE product_id = ? ORDER BY paired_product_id',
    [productId],
  );
  return rows.map((row) => String(row['paired_product_id']));
}

export async function replacePairings(db: Db, productId: string, pairedIds: string[]): Promise<void> {
  await db.query('DELETE FROM product_pairings WHERE product_id = ?', [productId]);
  for (const pairedId of pairedIds) {
    await db.query('INSERT INTO product_pairings (product_id, paired_product_id) VALUES (?, ?)', [productId, pairedId]);
  }
}

/** How many of the ids are dishes of the venue that are not archived. */
export async function countActiveDishes(db: Db, venueId: string, ids: string[]): Promise<number> {
  const [rows] = await db.query<RowDataPacket[]>(
    'SELECT COUNT(*) AS total FROM products WHERE venue_id = ? AND archived_at IS NULL AND id IN (?)',
    [venueId, ids],
  );
  return Number(rows[0]?.['total']);
}

/** Marks the allergens of a dish as saved by the owner, so it may be shown publicly. */
export async function confirmAllergens(db: Db, productId: string, at: Date): Promise<void> {
  await db.query('UPDATE products SET allergens_confirmed_at = ? WHERE id = ?', [at, productId]);
}

/** The Spanish names of the dishes of the list, by product id. */
export async function listProductNames(db: Db, venueId: string, ids: string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const [rows] = await db.query<RowDataPacket[]>('SELECT id, name FROM products WHERE venue_id = ? AND id IN (?)', [
    venueId,
    ids,
  ]);
  return new Map(rows.map((row) => [String(row['id']), String(row['name'])]));
}
