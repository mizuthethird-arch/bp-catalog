import type { DbPool } from '@barpraza/service-kit';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';

export type Db = DbPool | PoolConnection;

export interface Category {
  id: string;
  slug: string;
  name: string;
  sort: number;
  count: number;
}

export interface ProductRow {
  id: string;
  name: string;
  category: string;
  badge: string | null;
  channel: string;
  isAvailable: boolean;
  soldOutReason: string | null;
  allergensConfirmed: boolean;
}

export interface Availability {
  isAvailable: boolean;
  soldOutReason: string | null;
}

/** The active categories in order, each with how many dishes it has. */
export async function listCategories(db: Db, venueId: string): Promise<Category[]> {
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT c.id, c.slug, c.name, c.sort, COUNT(p.id) AS total FROM categories c
       LEFT JOIN products p ON p.category_id = c.id AND p.archived_at IS NULL
      WHERE c.venue_id = ? AND c.is_active = 1
      GROUP BY c.id, c.slug, c.name, c.sort ORDER BY c.sort, c.name`,
    [venueId],
  );
  return rows.map((row) => ({
    id: String(row['id']),
    slug: String(row['slug']),
    name: String(row['name']),
    sort: Number(row['sort']),
    count: Number(row['total']),
  }));
}

/** The dishes that are not archived, of one category when its slug is given. */
export async function listProducts(db: Db, venueId: string, category?: string): Promise<ProductRow[]> {
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT p.id, p.name, c.slug, p.badge, p.channel_visibility, p.is_available, p.sold_out_reason,
           p.allergens_confirmed_at IS NOT NULL AS allergens_confirmed
       FROM products p JOIN categories c ON c.id = p.category_id
      WHERE p.venue_id = ? AND p.archived_at IS NULL AND c.is_active = 1 AND (? IS NULL OR c.slug = ?)
      ORDER BY c.sort, p.sort, p.name LIMIT 200`,
    [venueId, category ?? null, category ?? null],
  );
  return rows.map((row) => ({
    id: String(row['id']),
    name: String(row['name']),
    category: String(row['slug']),
    badge: row['badge'],
    channel: String(row['channel_visibility']),
    isAvailable: row['is_available'] === 1,
    soldOutReason: row['sold_out_reason'],
    allergensConfirmed: row['allergens_confirmed'] === 1,
  }));
}

/** The prices of every dish of the venue, smallest size first, by product id. */
export async function listPrices(db: Db, venueId: string): Promise<Map<string, number[]>> {
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT v.product_id, v.price_cents FROM product_variants v JOIN products p ON p.id = v.product_id
      WHERE p.venue_id = ? ORDER BY v.sort, v.price_cents`,
    [venueId],
  );
  const prices = new Map<string, number[]>();
  for (const row of rows) {
    const id = String(row['product_id']);
    prices.set(id, [...(prices.get(id) ?? []), Number(row['price_cents'])]);
  }
  return prices;
}

/** The allergens of every dish of the venue, by product id. */
export async function listAllergens(
  db: Db,
  venueId: string,
): Promise<Map<string, { code: string; mayContain: boolean }[]>> {
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT a.product_id, a.allergen_code, a.may_contain FROM product_allergens a JOIN products p ON p.id = a.product_id
      WHERE p.venue_id = ? ORDER BY a.may_contain, a.allergen_code`,
    [venueId],
  );
  const allergens = new Map<string, { code: string; mayContain: boolean }[]>();
  for (const row of rows) {
    const id = String(row['product_id']);
    const entry = { code: String(row['allergen_code']), mayContain: row['may_contain'] === 1 };
    allergens.set(id, [...(allergens.get(id) ?? []), entry]);
  }
  return allergens;
}

/** The availability of one dish of the venue, locked until the transaction ends. */
export async function lockAvailability(db: Db, venueId: string, id: string): Promise<Availability | null> {
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT is_available, sold_out_reason FROM products
      WHERE id = ? AND venue_id = ? AND archived_at IS NULL FOR UPDATE`,
    [id, venueId],
  );
  const row = rows[0];
  return row ? { isAvailable: row['is_available'] === 1, soldOutReason: row['sold_out_reason'] } : null;
}

export async function saveAvailability(db: Db, id: string, next: Availability, at: Date): Promise<void> {
  await db.query('UPDATE products SET is_available = ?, sold_out_reason = ?, sold_out_at = ? WHERE id = ?', [
    next.isAvailable,
    next.soldOutReason,
    next.isAvailable ? null : at,
    id,
  ]);
}

export interface StockProduct extends Availability {
  id: string;
}

/** The live dishes of the venue that own any of the given variants, locked until the transaction ends. */
export async function lockProductsOfVariants(db: Db, venueId: string, variantIds: string[]): Promise<StockProduct[]> {
  if (variantIds.length === 0) return [];
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT DISTINCT p.id, p.is_available, p.sold_out_reason FROM products p
       JOIN product_variants v ON v.product_id = p.id
      WHERE p.venue_id = ? AND p.archived_at IS NULL AND v.id IN (?) ORDER BY p.id FOR UPDATE`,
    [venueId, variantIds],
  );
  return rows.map((row) => ({
    id: String(row['id']),
    isAvailable: row['is_available'] === 1,
    soldOutReason: row['sold_out_reason'],
  }));
}
