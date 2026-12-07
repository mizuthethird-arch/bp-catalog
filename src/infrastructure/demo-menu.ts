import { randomUUID } from 'node:crypto';
import type { DbPool } from '@barpraza/service-kit';
import type { RowDataPacket } from 'mysql2/promise';

const CATEGORIES = [
  ['raciones', 'Raciones'],
  ['bocadillos', 'Bocadillos'],
  ['postres', 'Postres'],
  ['bebidas', 'Bebidas'],
] as const;

type TemplateDish = {
  category: string;
  name: string;
  gl: string;
  prices: number[];
  allergens: string[];
};

/** The template dishes and drinks of the demo bar. Prices and allergens are examples, not the bar's real sheet. */
const DISHES: TemplateDish[] = [
  { category: 'raciones', name: 'Pulpo á feira', gl: 'Polbo á feira', prices: [1100, 1900], allergens: ['moluscos'] },
  {
    category: 'raciones',
    name: 'Tortilla de patatas',
    gl: 'Tortilla de patacas',
    prices: [300, 1400],
    allergens: ['huevo'],
  },
  { category: 'raciones', name: 'Pimientos de Padrón', gl: 'Pementos de Padrón', prices: [700], allergens: [] },
  {
    category: 'raciones',
    name: 'Croquetas de jamón',
    gl: 'Croquetas de xamón',
    prices: [500, 900],
    allergens: ['gluten', 'leche', 'huevo'],
  },
  {
    category: 'raciones',
    name: 'Empanada de bonito',
    gl: 'Empanada de bonito',
    prices: [450],
    allergens: ['gluten', 'pescado', 'huevo'],
  },
  {
    category: 'raciones',
    name: 'Calamares a la romana',
    gl: 'Calamares á romana',
    prices: [1200],
    allergens: ['gluten', 'moluscos', 'huevo'],
  },
  { category: 'raciones', name: 'Gambas al ajillo', gl: 'Camaróns ao allo', prices: [1000], allergens: ['crustaceos'] },
  { category: 'raciones', name: 'Chorizo a la sidra', gl: 'Chourizo á sidra', prices: [800], allergens: ['sulfitos'] },
  { category: 'raciones', name: 'Lacón con grelos', gl: 'Lacón con grelos', prices: [1200], allergens: ['sulfitos'] },
  {
    category: 'raciones',
    name: 'Berberechos a la plancha',
    gl: 'Berberechos á prancha',
    prices: [900],
    allergens: ['moluscos'],
  },
  {
    category: 'raciones',
    name: 'Ensaladilla rusa',
    gl: 'Ensaladilla rusa',
    prices: [650],
    allergens: ['huevo', 'pescado'],
  },
  { category: 'bocadillos', name: 'Bocadillo de lomo', gl: 'Bocadillo de lombo', prices: [650], allergens: ['gluten'] },
  {
    category: 'bocadillos',
    name: 'Bocadillo de tortilla',
    gl: 'Bocadillo de tortilla',
    prices: [550],
    allergens: ['gluten', 'huevo'],
  },
  {
    category: 'bocadillos',
    name: 'Bocadillo de jamón',
    gl: 'Bocadillo de xamón',
    prices: [600],
    allergens: ['gluten'],
  },
  {
    category: 'bocadillos',
    name: 'Bocadillo de calamares',
    gl: 'Bocadillo de calamares',
    prices: [900],
    allergens: ['gluten', 'moluscos', 'huevo'],
  },
  { category: 'bocadillos', name: 'Bocadillo vegetal', gl: 'Bocadillo vexetal', prices: [550], allergens: ['gluten'] },
  { category: 'postres', name: 'Flan casero', gl: 'Flan caseiro', prices: [350], allergens: ['huevo', 'leche'] },
  {
    category: 'postres',
    name: 'Tarta de queso',
    gl: 'Tarta de queixo',
    prices: [450],
    allergens: ['gluten', 'leche', 'huevo'],
  },
  { category: 'postres', name: 'Torrija', gl: 'Torrixa', prices: [400], allergens: ['gluten', 'leche', 'huevo'] },
  { category: 'postres', name: 'Arroz con leche', gl: 'Arroz con leite', prices: [380], allergens: ['leche'] },
  { category: 'bebidas', name: 'Agua mineral', gl: 'Auga mineral', prices: [200], allergens: [] },
  { category: 'bebidas', name: 'Refresco de cola', gl: 'Refresco de cola', prices: [250], allergens: [] },
  { category: 'bebidas', name: 'Cerveza de barril', gl: 'Cervexa de barril', prices: [280], allergens: ['gluten'] },
  { category: 'bebidas', name: 'Vino de la casa', gl: 'Viño da casa', prices: [230], allergens: ['sulfitos'] },
  { category: 'bebidas', name: 'Café', gl: 'Café', prices: [150], allergens: [] },
  { category: 'bebidas', name: 'Zumo de naranja', gl: 'Zume de laranxa', prices: [300], allergens: [] },
];

/** Sets the Galician name of a dish, also for dishes seeded before it had one. */
async function upsertGalician(pool: DbPool, productId: string, name: string): Promise<void> {
  await pool.query(
    `INSERT INTO translations (entity, entity_id, locale, field, value) VALUES ('product', ?, 'gl', 'name', ?) AS new
     ON DUPLICATE KEY UPDATE value = new.value`,
    [productId, name],
  );
}

async function seedDish(pool: DbPool, venueId: string, categoryId: string, sort: number): Promise<void> {
  const dish = DISHES[sort] as TemplateDish;
  const [found] = await pool.query<RowDataPacket[]>('SELECT id FROM products WHERE venue_id = ? AND name = ?', [
    venueId,
    dish.name,
  ]);
  if (found.length > 0) {
    await upsertGalician(pool, String(found[0]?.['id']), dish.gl);
    return;
  }
  const id = randomUUID();
  await pool.query(
    'INSERT INTO products (id, venue_id, category_id, name, sort, allergens_confirmed_at) VALUES (?, ?, ?, ?, ?, NOW(3))',
    [id, venueId, categoryId, dish.name, sort],
  );
  await upsertGalician(pool, id, dish.gl);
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

/** Creates the demo categories and the template dishes and drinks. Rows that exist are left as they are. */
export async function seedDemoMenu(pool: DbPool, venueId: string): Promise<void> {
  for (const [sort, [slug, name]] of CATEGORIES.entries()) {
    await pool.query('INSERT IGNORE INTO categories (id, venue_id, name, slug, sort) VALUES (UUID(), ?, ?, ?, ?)', [
      venueId,
      name,
      slug,
      sort,
    ]);
  }
  const [rows] = await pool.query<RowDataPacket[]>('SELECT id, slug FROM categories WHERE venue_id = ?', [venueId]);
  const categoryIds = new Map(rows.map((row) => [String(row['slug']), String(row['id'])]));
  for (const [sort, dish] of DISHES.entries()) {
    await seedDish(pool, venueId, categoryIds.get(dish.category) as string, sort);
  }
}
