import { randomUUID } from 'node:crypto';
import type { RowDataPacket } from 'mysql2/promise';
import type { DailyKind } from '../domain/catalog-values.js';
import type { Db } from './catalog.repository.js';
import { deleteTranslationsOf } from './translations.repository.js';

export interface DailyRow {
  id: string;
  productId: string;
  kind: DailyKind;
  position: number;
  note: string | null;
}

export type DailyPick = Omit<DailyRow, 'id'>;

const toRow = (row: RowDataPacket): DailyRow => ({
  id: String(row['id']),
  productId: String(row['product_id']),
  kind: String(row['kind']) as DailyKind,
  position: Number(row['position']),
  note: row['note'] === null ? null : String(row['note']),
});

/**
 * Replaces the picks of one business day on the caller's transaction. A dish that stays keeps its row and so its
 * translated notes; a dish that leaves takes its notes with it. Answers the rows before the change.
 */
export async function replaceDailyFeatures(
  db: Db,
  venueId: string,
  date: string,
  picks: DailyPick[],
): Promise<DailyRow[]> {
  const before = await listDailyFeatures(db, venueId, date);
  const kept = new Set(picks.map((pick) => pick.productId));
  const removed = before.filter((row) => !kept.has(row.productId));
  if (removed.length > 0) {
    await db.query('DELETE FROM daily_features WHERE id IN (?)', [removed.map((row) => row.id)]);
    await deleteTranslationsOf(
      db,
      'daily_feature',
      removed.map((row) => row.id),
    );
  }
  for (const pick of picks) {
    const existing = before.find((row) => row.productId === pick.productId);
    if (existing) {
      await db.query('UPDATE daily_features SET kind = ?, position = ?, note = ? WHERE id = ?', [
        pick.kind,
        pick.position,
        pick.note,
        existing.id,
      ]);
      continue;
    }
    await db.query(
      'INSERT INTO daily_features (id, venue_id, business_date, product_id, kind, position, note) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [randomUUID(), venueId, date, pick.productId, pick.kind, pick.position, pick.note],
    );
  }
  return before;
}

export async function listDailyFeatures(db: Db, venueId: string, date: string): Promise<DailyRow[]> {
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT id, product_id, kind, position, note FROM daily_features
      WHERE venue_id = ? AND business_date = ?
      ORDER BY FIELD(kind, 'plato_del_dia', 'temporada', 'de_la_casa'), position`,
    [venueId, date],
  );
  return rows.map(toRow);
}
