import type { RowDataPacket } from 'mysql2/promise';
import type { Db } from './catalog.repository.js';

export type DailyKind = 'plato_del_dia' | 'special';

export interface DailyRow {
  productId: string;
  kind: DailyKind;
  position: number;
}

/** Replaces every pick of Hoy en la barra for the venue on the caller's transaction. */
export async function replaceDailyFeatures(db: Db, venueId: string, rows: DailyRow[]): Promise<void> {
  await db.query('DELETE FROM daily_features WHERE venue_id = ?', [venueId]);
  for (const row of rows) {
    await db.query('INSERT INTO daily_features (venue_id, product_id, kind, position) VALUES (?, ?, ?, ?)', [
      venueId,
      row.productId,
      row.kind,
      row.position,
    ]);
  }
}

export async function listDailyFeatures(db: Db, venueId: string): Promise<DailyRow[]> {
  const [rows] = await db.query<RowDataPacket[]>(
    'SELECT product_id, kind, position FROM daily_features WHERE venue_id = ? ORDER BY kind, position',
    [venueId],
  );
  return rows.map((row) => ({
    productId: String(row['product_id']),
    kind: String(row['kind']) as DailyKind,
    position: Number(row['position']),
  }));
}
