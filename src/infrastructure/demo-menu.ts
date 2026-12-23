import { randomUUID } from 'node:crypto';
import type { DbPool } from '@barpraza/service-kit';
import type { RowDataPacket } from 'mysql2/promise';

const CATEGORIES = [
  { slug: 'raciones', name: 'Raciones', en: 'Sharing plates', pt: 'Doses' },
  { slug: 'bocadillos', name: 'Bocadillos', en: 'Baguettes', pt: 'Sandes' },
  { slug: 'postres', name: 'Postres', en: 'Desserts', pt: 'Sobremesas' },
  { slug: 'bebidas', name: 'Bebidas', en: 'Drinks', pt: 'Bebidas' },
];

const ONE_SIZE = { name: 'Única', en: 'One size', pt: 'Única' };
const TWO_SIZES = [
  { name: 'Media', en: 'Half', pt: 'Meia' },
  { name: 'Entera', en: 'Full', pt: 'Inteira' },
];

type TemplateDish = {
  category: string;
  name: string;
  gl: string;
  en: string;
  pt: string;
  prices: number[];
  allergens: string[];
};

/** The template dishes and drinks of the demo bar. Prices and allergens are examples, not the bar's real sheet. */
const DISHES: TemplateDish[] = [
  {
    category: 'raciones',
    name: 'Pulpo á feira',
    gl: 'Polbo á feira',
    en: 'Galician-style octopus',
    pt: 'Polvo à galega',
    prices: [1100, 1900],
    allergens: ['moluscos'],
  },
  {
    category: 'raciones',
    name: 'Tortilla de patatas',
    gl: 'Tortilla de patacas',
    en: 'Spanish potato omelette',
    pt: 'Tortilha de batata',
    prices: [300, 1400],
    allergens: ['huevo'],
  },
  {
    category: 'raciones',
    name: 'Pimientos de Padrón',
    gl: 'Pementos de Padrón',
    en: 'Padrón peppers',
    pt: 'Pimentos de Padrón',
    prices: [700],
    allergens: [],
  },
  {
    category: 'raciones',
    name: 'Croquetas de jamón',
    gl: 'Croquetas de xamón',
    en: 'Ham croquettes',
    pt: 'Croquetes de presunto',
    prices: [500, 900],
    allergens: ['gluten', 'leche', 'huevo'],
  },
  {
    category: 'raciones',
    name: 'Empanada de bonito',
    gl: 'Empanada de bonito',
    en: 'Tuna pie',
    pt: 'Empada de atum',
    prices: [450],
    allergens: ['gluten', 'pescado', 'huevo'],
  },
  {
    category: 'raciones',
    name: 'Calamares a la romana',
    gl: 'Calamares á romana',
    en: 'Fried squid rings',
    pt: 'Lulas fritas',
    prices: [1200],
    allergens: ['gluten', 'moluscos', 'huevo'],
  },
  {
    category: 'raciones',
    name: 'Gambas al ajillo',
    gl: 'Camaróns ao allo',
    en: 'Garlic prawns',
    pt: 'Gambas ao alho',
    prices: [1000],
    allergens: ['crustaceos'],
  },
  {
    category: 'raciones',
    name: 'Chorizo a la sidra',
    gl: 'Chourizo á sidra',
    en: 'Chorizo in cider',
    pt: 'Chouriço em sidra',
    prices: [800],
    allergens: ['sulfitos'],
  },
  {
    category: 'raciones',
    name: 'Lacón con grelos',
    gl: 'Lacón con grelos',
    en: 'Pork shoulder with turnip greens',
    pt: 'Lacão com grelos',
    prices: [1200],
    allergens: ['sulfitos'],
  },
  {
    category: 'raciones',
    name: 'Berberechos a la plancha',
    gl: 'Berberechos á prancha',
    en: 'Grilled cockles',
    pt: 'Berbigão grelhado',
    prices: [900],
    allergens: ['moluscos'],
  },
  {
    category: 'raciones',
    name: 'Ensaladilla rusa',
    gl: 'Ensaladilla rusa',
    en: 'Potato and mayonnaise salad',
    pt: 'Salada russa',
    prices: [650],
    allergens: ['huevo', 'pescado'],
  },
  {
    category: 'bocadillos',
    name: 'Bocadillo de lomo',
    gl: 'Bocadillo de lombo',
    en: 'Pork loin baguette',
    pt: 'Sandes de lombo',
    prices: [650],
    allergens: ['gluten'],
  },
  {
    category: 'bocadillos',
    name: 'Bocadillo de tortilla',
    gl: 'Bocadillo de tortilla',
    en: 'Potato omelette baguette',
    pt: 'Sandes de tortilha',
    prices: [550],
    allergens: ['gluten', 'huevo'],
  },
  {
    category: 'bocadillos',
    name: 'Bocadillo de jamón',
    gl: 'Bocadillo de xamón',
    en: 'Cured ham baguette',
    pt: 'Sandes de presunto',
    prices: [600],
    allergens: ['gluten'],
  },
  {
    category: 'bocadillos',
    name: 'Bocadillo de calamares',
    gl: 'Bocadillo de calamares',
    en: 'Fried squid baguette',
    pt: 'Sandes de lulas',
    prices: [900],
    allergens: ['gluten', 'moluscos', 'huevo'],
  },
  {
    category: 'bocadillos',
    name: 'Bocadillo vegetal',
    gl: 'Bocadillo vexetal',
    en: 'Salad baguette',
    pt: 'Sandes vegetal',
    prices: [550],
    allergens: ['gluten'],
  },
  {
    category: 'postres',
    name: 'Flan casero',
    gl: 'Flan caseiro',
    en: 'Homemade crème caramel',
    pt: 'Pudim flan caseiro',
    prices: [350],
    allergens: ['huevo', 'leche'],
  },
  {
    category: 'postres',
    name: 'Tarta de queso',
    gl: 'Tarta de queixo',
    en: 'Cheesecake',
    pt: 'Tarte de queijo',
    prices: [450],
    allergens: ['gluten', 'leche', 'huevo'],
  },
  {
    category: 'postres',
    name: 'Torrija',
    gl: 'Torrixa',
    en: 'Spanish-style French toast',
    pt: 'Rabanada',
    prices: [400],
    allergens: ['gluten', 'leche', 'huevo'],
  },
  {
    category: 'postres',
    name: 'Arroz con leche',
    gl: 'Arroz con leite',
    en: 'Rice pudding',
    pt: 'Arroz doce',
    prices: [380],
    allergens: ['leche'],
  },
  {
    category: 'bebidas',
    name: 'Agua mineral',
    gl: 'Auga mineral',
    en: 'Mineral water',
    pt: 'Água mineral',
    prices: [200],
    allergens: [],
  },
  {
    category: 'bebidas',
    name: 'Refresco de cola',
    gl: 'Refresco de cola',
    en: 'Cola',
    pt: 'Refrigerante de cola',
    prices: [250],
    allergens: [],
  },
  {
    category: 'bebidas',
    name: 'Cerveza de barril',
    gl: 'Cervexa de barril',
    en: 'Draught beer',
    pt: 'Cerveja de pressão',
    prices: [280],
    allergens: ['gluten'],
  },
  {
    category: 'bebidas',
    name: 'Vino de la casa',
    gl: 'Viño da casa',
    en: 'House wine',
    pt: 'Vinho da casa',
    prices: [230],
    allergens: ['sulfitos'],
  },
  { category: 'bebidas', name: 'Café', gl: 'Café', en: 'Coffee', pt: 'Café', prices: [150], allergens: [] },
  {
    category: 'bebidas',
    name: 'Zumo de naranja',
    gl: 'Zume de laranxa',
    en: 'Orange juice',
    pt: 'Sumo de laranja',
    prices: [300],
    allergens: [],
  },
];

type Translatable = 'categories' | 'products' | 'product_variants';

const ENTITY = { categories: 'category', products: 'product', product_variants: 'variant' } as const;

/** Names every row that has this Spanish name in another language. A name that is already there stays. */
async function translate(pool: DbPool, table: Translatable, spanish: string, texts: Record<string, string>) {
  for (const [locale, text] of Object.entries(texts)) {
    await pool.query(
      `INSERT IGNORE INTO translations (entity, entity_id, locale, field, value)
       SELECT ?, id, ?, 'name', ? FROM ${table} WHERE name = ?`,
      [ENTITY[table], locale, text, spanish],
    );
  }
}

async function seedDish(pool: DbPool, venueId: string, categoryId: string, sort: number): Promise<void> {
  const dish = DISHES[sort] as TemplateDish;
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
  const sizes = dish.prices.length === 1 ? [ONE_SIZE] : TWO_SIZES;
  for (const [index, size] of sizes.entries()) {
    await pool.query(
      `INSERT INTO product_variants (id, product_id, name, price_cents, is_default, sort) VALUES (UUID(), ?, ?, ?, ?, ?)`,
      [id, size.name, dish.prices[index], index === 0, index],
    );
  }
  for (const allergen of dish.allergens) {
    await pool.query('INSERT INTO product_allergens (product_id, allergen_code) VALUES (?, ?)', [id, allergen]);
  }
}

/** Creates the demo categories and the template dishes and drinks. Rows and translations that exist are left as they are. */
export async function seedDemoMenu(pool: DbPool, venueId: string): Promise<void> {
  for (const [sort, { slug, name }] of CATEGORIES.entries()) {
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
  for (const { name, en, pt } of CATEGORIES) await translate(pool, 'categories', name, { en, pt });
  for (const { name, gl, en, pt } of DISHES) await translate(pool, 'products', name, { gl, en, pt });
  for (const { name, en, pt } of [ONE_SIZE, ...TWO_SIZES]) await translate(pool, 'product_variants', name, { en, pt });
}
