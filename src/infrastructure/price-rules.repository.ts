import type { RowDataPacket } from 'mysql2/promise';
import type { PriceRuleValues } from '../domain/price-rules.js';
import type { Db } from './catalog.repository.js';

export interface StoredPriceRule extends PriceRuleValues {
  id: string;
}

/** The price rules of the venue, oldest first. With lock, they stay locked until the transaction ends. */
export async function listPriceRules(db: Db, venueId: string, lock = false): Promise<StoredPriceRule[]> {
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT id, name, kind, value, scope, target_id, days, starts_at, ends_at, channels, is_active
       FROM price_rules WHERE venue_id = ? ORDER BY created_at, id ${lock ? 'FOR UPDATE' : ''}`,
    [venueId],
  );
  return rows.map((row) => ({ ...row, is_active: row['is_active'] === 1 }) as StoredPriceRule);
}

export async function savePriceRule(db: Db, venueId: string, rule: StoredPriceRule): Promise<void> {
  await db.query(
    `INSERT INTO price_rules
       (id, venue_id, name, kind, value, scope, target_id, days, starts_at, ends_at, channels, is_active)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) AS new
     ON DUPLICATE KEY UPDATE name = new.name, kind = new.kind, value = new.value, scope = new.scope,
       target_id = new.target_id, days = new.days, starts_at = new.starts_at, ends_at = new.ends_at,
       channels = new.channels, is_active = new.is_active`,
    [
      rule.id,
      venueId,
      rule.name,
      rule.kind,
      rule.value,
      rule.scope,
      rule.target_id,
      JSON.stringify(rule.days),
      rule.starts_at,
      rule.ends_at,
      JSON.stringify(rule.channels),
      rule.is_active,
    ],
  );
}

/** How the categories, dishes and sizes a rule can point at are called, by id. Archived dishes are left out. */
export async function listTargetNames(db: Db, venueId: string): Promise<Map<string, string>> {
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT CONCAT('category:', id) AS target, name FROM categories WHERE venue_id = ?
     UNION ALL
     SELECT CONCAT('product:', id), name FROM products WHERE venue_id = ? AND archived_at IS NULL
     UNION ALL
     SELECT CONCAT('variant:', v.id), CONCAT(p.name, ' · ', v.name)
       FROM product_variants v JOIN products p ON p.id = v.product_id WHERE p.venue_id = ? AND p.archived_at IS NULL`,
    [venueId, venueId, venueId],
  );
  return new Map(rows.map((row) => [String(row['target']), String(row['name'])]));
}
