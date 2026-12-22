import type { RowDataPacket } from 'mysql2/promise';
import type { Db } from './catalog.repository.js';

export interface BundleOption {
  id: string;
  variant_id: string;
  name: string;
  price_delta_cents: number;
}

export interface Bundle {
  id: string;
  name: string;
  description: string | null;
  price_cents: number;
  is_active: boolean;
  days: number[];
  starts_at: string;
  ends_at: string;
  courses: { name: string; options: BundleOption[] }[];
}

export interface VariantLabel {
  /** The dish, with its size when it has several. */
  label: string;
  isArchived: boolean;
}

/** How each variant of the venue is named in a bundle, by variant id. */
export async function listVariantLabels(db: Db, venueId: string): Promise<Map<string, VariantLabel>> {
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT v.id, v.name, p.name AS dish, p.archived_at IS NOT NULL AS archived,
            COUNT(*) OVER (PARTITION BY v.product_id) AS sizes
       FROM product_variants v JOIN products p ON p.id = v.product_id WHERE p.venue_id = ?`,
    [venueId],
  );
  return new Map(
    rows.map((row) => [
      String(row['id']),
      {
        label: row['sizes'] > 1 ? `${String(row['dish'])} · ${String(row['name'])}` : String(row['dish']),
        isArchived: row['archived'] === 1,
      },
    ]),
  );
}

/** The bundles of the venue, oldest first. A course stays in the list when it has no option left. */
export async function listBundles(db: Db, venueId: string, labels: Map<string, VariantLabel>): Promise<Bundle[]> {
  const [bundles] = await db.query<RowDataPacket[]>(
    `SELECT id, name, description, price_cents, is_active, days, starts_at, ends_at, course_names
       FROM bundles WHERE venue_id = ? ORDER BY created_at, id`,
    [venueId],
  );
  const [items] = await db.query<RowDataPacket[]>(
    `SELECT i.id, i.bundle_id, i.course, i.variant_id, i.price_delta_cents
       FROM bundle_items i JOIN bundles b ON b.id = i.bundle_id WHERE b.venue_id = ? ORDER BY i.sort`,
    [venueId],
  );
  const optionsOf = (bundleId: unknown, course: number): BundleOption[] =>
    items
      .filter((item) => item['bundle_id'] === bundleId && item['course'] === course)
      .map((item) => ({
        id: String(item['id']),
        variant_id: String(item['variant_id']),
        name: (labels.get(String(item['variant_id'])) as VariantLabel).label,
        price_delta_cents: Number(item['price_delta_cents']),
      }));
  return bundles.map((row) => ({
    id: String(row['id']),
    name: String(row['name']),
    description: row['description'] === null ? null : String(row['description']),
    price_cents: Number(row['price_cents']),
    is_active: row['is_active'] === 1,
    days: row['days'] as number[],
    starts_at: String(row['starts_at']),
    ends_at: String(row['ends_at']),
    courses: (row['course_names'] as string[]).map((name, course) => ({ name, options: optionsOf(row['id'], course) })),
  }));
}

/** Locks one bundle of the venue until the transaction ends. False when there is none. */
export async function lockBundle(db: Db, venueId: string, id: string): Promise<boolean> {
  const [rows] = await db.query<RowDataPacket[]>('SELECT id FROM bundles WHERE id = ? AND venue_id = ? FOR UPDATE', [
    id,
    venueId,
  ]);
  return rows.length > 0;
}

/** Creates or replaces a bundle with all its options. */
export async function saveBundle(db: Db, venueId: string, bundle: Bundle): Promise<void> {
  await db.query(
    `INSERT INTO bundles (id, venue_id, name, description, price_cents, is_active, days, starts_at, ends_at, course_names)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) AS new
     ON DUPLICATE KEY UPDATE name = new.name, description = new.description, price_cents = new.price_cents,
       is_active = new.is_active, days = new.days, starts_at = new.starts_at, ends_at = new.ends_at,
       course_names = new.course_names`,
    [
      bundle.id,
      venueId,
      bundle.name,
      bundle.description,
      bundle.price_cents,
      bundle.is_active,
      JSON.stringify(bundle.days),
      bundle.starts_at,
      bundle.ends_at,
      JSON.stringify(bundle.courses.map((course) => course.name)),
    ],
  );
  const items = bundle.courses.flatMap(({ options }, course) =>
    options.map((option, sort) => [option.id, bundle.id, course, option.variant_id, option.price_delta_cents, sort]),
  );
  await db.query('DELETE FROM bundle_items WHERE bundle_id = ?', [bundle.id]);
  await db.query('INSERT INTO bundle_items (id, bundle_id, course, variant_id, price_delta_cents, sort) VALUES ?', [
    items,
  ]);
}
