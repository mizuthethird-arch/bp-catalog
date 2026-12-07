import type { DbPool } from '@barpraza/service-kit';
import { businessDateOf } from '../domain/business-day.js';
import type { DailyKind } from '../domain/catalog-values.js';
import { listDailyFeatures } from '../infrastructure/daily.repository.js';
import { listProductNames } from '../infrastructure/catalog-writes.repository.js';
import { listTranslations, type TranslationsByLocale } from '../infrastructure/translations.repository.js';

export interface DailyAdminView {
  date: string;
  items: {
    id: string;
    kind: DailyKind;
    product_id: string;
    product_name: string;
    note: string | null;
    translations: TranslationsByLocale;
  }[];
}

export interface DailyAdminReader {
  read(venueId: string, date?: string): Promise<DailyAdminView>;
}

/** Reads the features of a business day as the owner saved them, hidden dishes included, for the Hoy form. */
export function createDailyAdminReader(deps: { pool: DbPool; now: () => Date }): DailyAdminReader {
  const { pool } = deps;
  const { now } = deps;

  return {
    async read(venueId, date) {
      const day = date ?? businessDateOf(now());
      const rows = await listDailyFeatures(pool, venueId, day);
      const [names, texts] = await Promise.all([
        listProductNames(
          pool,
          venueId,
          rows.map((row) => row.productId),
        ),
        listTranslations(
          pool,
          'daily_feature',
          rows.map((row) => row.id),
        ),
      ]);
      return {
        date: day,
        items: rows.map((row) => ({
          id: row.id,
          kind: row.kind,
          product_id: row.productId,
          product_name: names.get(row.productId) ?? '',
          note: row.note,
          translations: texts.get(row.id) as TranslationsByLocale,
        })),
      };
    },
  };
}
