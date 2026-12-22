import type { RowDataPacket } from 'mysql2';
import { type Harness, idOf } from './harness.js';

export const PUNTO = {
  name: 'Punto',
  min_choices: 1,
  max_choices: 1,
  modifiers: [
    { name: 'Poco hecho', price_delta_cents: 0 },
    { name: 'Muy hecho', price_delta_cents: 0 },
  ],
};

export const EXTRAS = {
  name: 'Extras',
  min_choices: 0,
  max_choices: 2,
  modifiers: [
    { name: 'Queso', price_delta_cents: 100 },
    { name: 'Bacon', price_delta_cents: 150 },
  ],
};

/** The id of a variant of a seeded dish: "Única" when the dish has one price, "Media" and "Entera" when it has two. */
export async function variantOf(harness: Harness, dish: string, variant = 'Única'): Promise<string> {
  const [rows] = await harness.db.pool.query<RowDataPacket[]>(
    'SELECT id FROM product_variants WHERE product_id = ? AND name = ?',
    [await idOf(harness, dish), variant],
  );
  const id = rows[0]?.['id'];
  if (typeof id !== 'string') throw new Error(`no variant ${variant} of ${dish}`);
  return id;
}

/** The body of a menú del día with two first courses and one dessert, from Monday to Friday. */
export async function menuDelDia(harness: Harness) {
  return {
    name: 'Menú del día',
    description: 'Con pan y agua',
    price_cents: 1400,
    is_active: true,
    days: [1, 2, 3, 4, 5],
    starts_at: '13:00',
    ends_at: '16:00',
    courses: [
      {
        name: 'Primero',
        options: [
          { variant_id: await variantOf(harness, 'Pulpo á feira', 'Entera'), price_delta_cents: 300 },
          { variant_id: await variantOf(harness, 'Pimientos de Padrón'), price_delta_cents: 0 },
        ],
      },
      {
        name: 'Postre',
        options: [{ variant_id: await variantOf(harness, 'Flan casero'), price_delta_cents: 0 }],
      },
    ],
  };
}
