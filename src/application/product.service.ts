import { randomUUID } from 'node:crypto';
import { withTransaction, type DbPool } from '@barpraza/service-kit';
import { PUBLIC_CHANNELS, type Channel } from '../domain/catalog-values.js';
import {
  archiveProductRow,
  findCategoryBySlug,
  insertProduct,
  lockProduct,
  saveProduct,
  type ProductRow,
} from '../infrastructure/catalog-writes.repository.js';
import type { Actor } from './catalog.service.js';
import { recordChange } from './journal.js';
import { conflict, invalid, notFound, ok, type Outcome } from './outcome.js';

export interface ProductView {
  id: string;
  category: string;
  name: string;
  description: string | null;
  badge: string | null;
  channel: Channel;
  sort: number;
  allergens_confirmed: boolean;
}

export interface ProductInput {
  category: string;
  name: string;
  description: string | null;
  badge: string | null;
  channel: Channel;
  sort: number;
}

export type ProductPatch = { [K in keyof ProductInput]?: ProductInput[K] | undefined };

export interface ProductService {
  create(actor: Actor, input: ProductInput): Promise<Outcome<ProductView>>;
  update(actor: Actor, id: string, patch: ProductPatch): Promise<Outcome<ProductView>>;
  archive(actor: Actor, id: string): Promise<Outcome<{ id: string; archived: true }>>;
}

const UNKNOWN_CATEGORY = 'The category does not exist or is hidden';

const toView = (product: ProductRow): ProductView => ({
  id: product.id,
  category: product.category,
  name: product.name,
  description: product.description,
  badge: product.badge,
  channel: product.channel,
  sort: product.sort,
  allergens_confirmed: product.allergensConfirmed,
});

const ALLERGENS_UNCONFIRMED = 'Save the allergens of this dish before showing it to guests';
const isPublic = (channel: Channel): boolean => PUBLIC_CHANNELS.includes(channel);

/** Strings for the audit: JSON for text, so null and an empty text stay different. */
const fieldsOf = (product: ProductRow): Record<string, string> => ({
  category: product.category,
  name: JSON.stringify(product.name),
  description: JSON.stringify(product.description),
  badge: JSON.stringify(product.badge),
  channel: product.channel,
  sort: String(product.sort),
});

/** Creates dishes and changes their category, texts, channel and order. Archiving keeps the row for history. */
export function createProductService(deps: { pool: DbPool }): ProductService {
  const { pool } = deps;

  return {
    create(actor, input) {
      return withTransaction(pool, async (tx) => {
        const category = await findCategoryBySlug(tx, actor.venueId, input.category);
        if (category === null || !category.isActive) return invalid(UNKNOWN_CATEGORY);
        const product: ProductRow = {
          ...input,
          id: randomUUID(),
          categoryId: category.id,
          category: input.category,
          allergensConfirmed: false,
        };
        if (isPublic(product.channel)) return conflict('allergens_unconfirmed', ALLERGENS_UNCONFIRMED);
        await insertProduct(tx, actor.venueId, product);
        await recordChange(tx, actor, {
          action: 'catalog.product_created',
          entity: 'product',
          entityId: product.id,
          before: {},
          after: fieldsOf(product),
        });
        return ok(toView(product));
      });
    },

    update(actor, id, patch) {
      return withTransaction(pool, async (tx) => {
        const current = await lockProduct(tx, actor.venueId, id);
        if (current === null) return notFound();
        const next: ProductRow = {
          ...current,
          name: patch.name ?? current.name,
          description: patch.description === undefined ? current.description : patch.description,
          badge: patch.badge === undefined ? current.badge : patch.badge,
          channel: patch.channel ?? current.channel,
          sort: patch.sort ?? current.sort,
        };
        if (isPublic(next.channel) && !next.allergensConfirmed) {
          return conflict('allergens_unconfirmed', ALLERGENS_UNCONFIRMED);
        }
        if (patch.category !== undefined && patch.category !== current.category) {
          const category = await findCategoryBySlug(tx, actor.venueId, patch.category);
          if (category === null || !category.isActive) return invalid(UNKNOWN_CATEGORY);
          next.categoryId = category.id;
          next.category = patch.category;
        }
        await saveProduct(tx, actor.venueId, next);
        await recordChange(tx, actor, {
          action: 'catalog.product_updated',
          entity: 'product',
          entityId: id,
          before: fieldsOf(current),
          after: fieldsOf(next),
        });
        return ok(toView(next));
      });
    },

    archive(actor, id) {
      return withTransaction(pool, async (tx) => {
        const current = await lockProduct(tx, actor.venueId, id);
        if (current === null) return notFound();
        await archiveProductRow(tx, id, new Date());
        await recordChange(tx, actor, {
          action: 'catalog.product_archived',
          entity: 'product',
          entityId: id,
          before: { archived: 'false' },
          after: { archived: 'true' },
        });
        return ok({ id, archived: true });
      });
    },
  };
}
