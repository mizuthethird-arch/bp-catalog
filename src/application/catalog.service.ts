import { createAudit, createOutbox, withTransaction, type DbPool } from '@barpraza/service-kit';
import {
  listAllergens,
  listCategories,
  listPrices,
  listProducts,
  lockAvailability,
  saveAvailability,
  type Category,
} from '../infrastructure/catalog.repository.js';
import { largeKey, mediaUrl, thumbKey } from '../domain/photo.js';
import { listPhotoFolders } from '../infrastructure/media.repository.js';
import { listTranslations, type TranslationsByLocale } from '../infrastructure/translations.repository.js';

export interface AdminProduct {
  id: string;
  name: string;
  category: string;
  prices_cents: number[];
  allergens: string[];
  may_contain: string[];
  allergens_confirmed: boolean;
  photo: { url: string; thumb_url: string } | null;
  is_available: boolean;
  sold_out_reason: string | null;
  badge: string | null;
  channel_visibility: string[];
  stock_level: null;
}

/** The staff member making a change, as read from the verified access token. */
export interface Actor {
  venueId: string;
  userId: string;
  requestId: string;
}

export interface AvailabilityBody {
  id: string;
  is_available: boolean;
  sold_out_reason: string | null;
}

export interface CatalogService {
  products(
    venueId: string,
    category?: string,
  ): Promise<{ categories: (Category & { translations: TranslationsByLocale })[]; items: AdminProduct[] }>;
  /** Answers null when the venue has no such dish. */
  setAvailability(
    actor: Actor,
    id: string,
    change: { isAvailable: boolean; reason: string },
  ): Promise<AvailabilityBody | null>;
}

const CHANNELS: Record<string, string[]> = { all: ['app', 'bar'], app: ['app'], bar: ['bar'] };

/** The dishes of the carta and their availability. */
export function createCatalogService(deps: { pool: DbPool; now: () => Date }): CatalogService {
  const { pool } = deps;
  const { now } = deps;

  return {
    async products(venueId, category) {
      const [categories, rows, prices, allergens] = await Promise.all([
        listCategories(pool, venueId),
        listProducts(pool, venueId, category),
        listPrices(pool, venueId),
        listAllergens(pool, venueId),
      ]);
      const [texts, photos] = await Promise.all([
        listTranslations(
          pool,
          'category',
          categories.map((row) => row.id),
        ),
        listPhotoFolders(
          pool,
          rows.map((row) => row.id),
        ),
      ]);
      const items = rows.map((row) => {
        const own = allergens.get(row.id) ?? [];
        const folder = photos.get(row.id);
        return {
          id: row.id,
          name: row.name,
          category: row.category,
          prices_cents: prices.get(row.id) ?? [],
          allergens: own.map((item) => item.code),
          may_contain: own.filter((item) => item.mayContain).map((item) => item.code),
          allergens_confirmed: row.allergensConfirmed,
          photo:
            folder === undefined ? null : { url: mediaUrl(largeKey(folder)), thumb_url: mediaUrl(thumbKey(folder)) },
          is_available: row.isAvailable,
          sold_out_reason: row.soldOutReason,
          badge: row.badge,
          channel_visibility: CHANNELS[row.channel] ?? [],
          stock_level: null,
        };
      });
      return {
        categories: categories.map((row) => ({ ...row, translations: texts.get(row.id) as TranslationsByLocale })),
        items,
      };
    },

    setAvailability(actor, id, change) {
      return withTransaction(pool, async (tx) => {
        const before = await lockAvailability(tx, actor.venueId, id);
        if (before === null) return null;
        const next = { isAvailable: change.isAvailable, soldOutReason: change.isAvailable ? null : change.reason };
        const body = { id, is_available: next.isAvailable, sold_out_reason: next.soldOutReason };
        if (before.isAvailable === next.isAvailable && before.soldOutReason === next.soldOutReason) return body;
        await saveAvailability(tx, id, next, now());
        const outbox = createOutbox({ producer: 'catalog', venueId: actor.venueId });
        await outbox.enqueue(tx, 'menu.availability', {
          product_id: id,
          is_available: next.isAvailable,
          reason: next.soldOutReason,
        });
        await createAudit(outbox)(tx, {
          actor_kind: 'staff',
          actor_id: actor.userId,
          action: 'catalog.availability_changed',
          entity: 'product',
          entity_id: id,
          data: { before: JSON.stringify(before), after: JSON.stringify(next) },
          request_id: actor.requestId,
        });
        return body;
      });
    },
  };
}
