import { randomUUID } from 'node:crypto';
import type { DbPool } from '@barpraza/service-kit';
import type { RowDataPacket } from 'mysql2/promise';

const CATEGORIES = [
  ['raciones', 'Raciones'],
  ['bocadillos', 'Bocadillos'],
  ['postres', 'Postres'],
  ['bebidas', 'Bebidas'],
] as const;

/** The dishes of the design's demo day. Prices and allergens are examples, not the bar's real sheet. */
const DISHES: { name: string; prices: number[]; allergens: string[] }[] = [
  { name: 'Pulpo á feira', prices: [1100, 1900], allergens: ['moluscos'] },
  { name: 'Tortilla de patatas', prices: [300, 1400], allergens: ['huevo'] },
  { name: 'Pimientos de Padrón', prices: [700], allergens: [] },
  { name: 'Croquetas de jamón', prices: [500, 900], allergens: ['gluten', 'leche', 'huevo'] },
  { name: 'Empanada de bonito', prices: [450], allergens: ['gluten', 'pescado', 'huevo'] },
];

async function seedDish(pool: DbPool, venueId: string, categoryId: string, sort: number): Promise<void> {
  const dish = DISHES[sort] as (typeof DISHES)[number];
  const [found] = await pool.query<RowDataPacket[]>('SELECT id FROM products WHERE venue_id = ? AND name = ?', [
    venueId,
    dish.name,
  ]);
  if (found.length > 0) return;
  const id = randomUUID();
  await pool.query(
    'INSERT INTO products (id, venue_id, category_id, name, sort, allergens_confirmed_at) VALUES (?, ?, ?, ?, ?, NOW(3))',
    [id, venueId, categoryId, dish.name, sort],
  );
  for (const [index, price] of dish.prices.entries()) {
    await pool.query(
      `INSERT INTO product_variants (id, product_id, name, price_cents, is_default, sort) VALUES (UUID(), ?, ?, ?, ?, ?)`,
      [id, dish.prices.length === 1 ? 'Única' : (['Media', 'Entera'][index] as string), price, index === 0, index],
    );
  }
  for (const allergen of dish.allergens) {
    await pool.query('INSERT INTO product_allergens (product_id, allergen_code) VALUES (?, ?)', [id, allergen]);
  }
}

/** Creates the demo categories and raciones. Rows that exist are left as they are. */
export async function seedDemoMenu(pool: DbPool, venueId: string): Promise<void> {
  for (const [sort, [slug, name]] of CATEGORIES.entries()) {
    await pool.query('INSERT IGNORE INTO categories (id, venue_id, name, slug, sort) VALUES (UUID(), ?, ?, ?, ?)', [
      venueId,
      name,
      slug,
      sort,
    ]);
  }
  const [rows] = await pool.query<RowDataPacket[]>('SELECT id FROM categories WHERE venue_id = ? AND slug = ?', [
    venueId,
    'raciones',
  ]);
  for (const sort of DISHES.keys()) await seedDish(pool, venueId, String(rows[0]?.['id']), sort);
}
