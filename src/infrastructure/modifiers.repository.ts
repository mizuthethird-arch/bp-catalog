import type { RowDataPacket } from 'mysql2/promise';
import type { AllergenCode } from '../domain/catalog-values.js';
import type { Db } from './catalog.repository.js';

export interface ModifierAllergen {
  code: AllergenCode;
  may_contain: boolean;
}

export interface Modifier {
  id: string;
  name: string;
  price_delta_cents: number;
  /** Null while nobody has said them. */
  allergens: ModifierAllergen[] | null;
}

export interface ModifierGroup {
  id: string;
  name: string;
  min_choices: number;
  max_choices: number;
  modifiers: Modifier[];
}

/** One dish that uses a group. */
export interface GroupLink {
  productId: string;
  productName: string;
  groupId: string;
}

/** The groups of the venue with their modifiers in order, by group id. */
export async function listModifierGroups(db: Db, venueId: string): Promise<Map<string, ModifierGroup>> {
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT g.id AS group_id, g.name AS group_name, g.min_choices, g.max_choices, m.id, m.name, m.price_delta_cents,
            m.allergens
       FROM modifier_groups g JOIN modifiers m ON m.group_id = g.id
      WHERE g.venue_id = ? ORDER BY g.name, g.id, m.sort`,
    [venueId],
  );
  const groups = new Map<string, ModifierGroup>();
  for (const row of rows) {
    const id = String(row['group_id']);
    const group = groups.get(id) ?? {
      id,
      name: String(row['group_name']),
      min_choices: Number(row['min_choices']),
      max_choices: Number(row['max_choices']),
      modifiers: [],
    };
    group.modifiers.push({
      id: String(row['id']),
      name: String(row['name']),
      price_delta_cents: Number(row['price_delta_cents']),
      allergens: row['allergens'] as ModifierAllergen[] | null,
    });
    groups.set(id, group);
  }
  return groups;
}

/** Which dishes that are not archived use each group, in the order of the groups of the dish. */
export async function listGroupLinks(db: Db, venueId: string): Promise<GroupLink[]> {
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT pg.product_id, p.name, pg.group_id FROM product_modifier_groups pg JOIN products p ON p.id = pg.product_id
      WHERE p.venue_id = ? AND p.archived_at IS NULL ORDER BY p.name, p.id, pg.sort`,
    [venueId],
  );
  return rows.map((row) => ({
    productId: String(row['product_id']),
    productName: String(row['name']),
    groupId: String(row['group_id']),
  }));
}

/** The groups of one dish, in its order. */
export function groupsOfDish(groups: Map<string, ModifierGroup>, links: GroupLink[], productId: string) {
  return links
    .filter((link) => link.productId === productId)
    .map((link) => groups.get(link.groupId))
    .filter((group): group is ModifierGroup => group !== undefined);
}

/** Locks the groups of the venue until the transaction ends, so two edits of a shared group cannot mix. */
export async function lockModifierGroups(db: Db, venueId: string): Promise<void> {
  await db.query('SELECT id FROM modifier_groups WHERE venue_id = ? FOR UPDATE', [venueId]);
}

/** Creates or updates a group and makes its modifiers the given list. */
export async function saveModifierGroup(db: Db, venueId: string, group: ModifierGroup): Promise<void> {
  await db.query(
    `INSERT INTO modifier_groups (id, venue_id, name, min_choices, max_choices) VALUES (?, ?, ?, ?, ?) AS new
     ON DUPLICATE KEY UPDATE name = new.name, min_choices = new.min_choices, max_choices = new.max_choices`,
    [group.id, venueId, group.name, group.min_choices, group.max_choices],
  );
  await db.query('DELETE FROM modifiers WHERE group_id = ? AND id NOT IN (?)', [
    group.id,
    group.modifiers.map((modifier) => modifier.id),
  ]);
  await db.query(
    `INSERT INTO modifiers (id, group_id, name, price_delta_cents, allergens, sort) VALUES ? AS new
     ON DUPLICATE KEY UPDATE name = new.name, price_delta_cents = new.price_delta_cents,
       allergens = new.allergens, sort = new.sort`,
    [
      group.modifiers.map(({ id, name, price_delta_cents, allergens }, sort) => [
        id,
        group.id,
        name,
        price_delta_cents,
        allergens === null ? null : JSON.stringify(allergens),
        sort,
      ]),
    ],
  );
}

/** Makes the groups of a dish the given ones, and deletes the groups that no dish uses any more. */
export async function replaceDishGroups(db: Db, venueId: string, productId: string, groupIds: string[]): Promise<void> {
  await db.query('DELETE FROM product_modifier_groups WHERE product_id = ?', [productId]);
  if (groupIds.length > 0) {
    await db.query('INSERT INTO product_modifier_groups (product_id, group_id, sort) VALUES ?', [
      groupIds.map((groupId, sort) => [productId, groupId, sort]),
    ]);
  }
  await db.query(
    `DELETE FROM modifier_groups
      WHERE venue_id = ? AND NOT EXISTS (SELECT 1 FROM product_modifier_groups pg WHERE pg.group_id = modifier_groups.id)`,
    [venueId],
  );
}
