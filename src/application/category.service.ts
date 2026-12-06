import { randomUUID } from 'node:crypto';
import { withTransaction, type DbPool } from '@barpraza/service-kit';
import {
  insertCategory,
  lockCategory,
  findCategoryBySlug,
  saveCategory,
  type CategoryRow,
} from '../infrastructure/catalog-writes.repository.js';
import type { Actor } from './catalog.service.js';
import { invalid, notFound, ok, type Outcome } from './outcome.js';
import { recordChange } from './journal.js';

export interface CategoryView {
  id: string;
  slug: string;
  name: string;
  sort: number;
  is_active: boolean;
}

export interface CategoryPatch {
  name?: string | undefined;
  sort?: number | undefined;
  is_active?: boolean | undefined;
}

export interface CategoryService {
  create(actor: Actor, input: { slug: string; name: string; sort: number }): Promise<Outcome<CategoryView>>;
  update(actor: Actor, id: string, patch: CategoryPatch): Promise<Outcome<CategoryView>>;
}

const SLUG_TAKEN = 'The slug is already in use';

const toView = (category: CategoryRow): CategoryView => ({
  id: category.id,
  slug: category.slug,
  name: category.name,
  sort: category.sort,
  is_active: category.isActive,
});

const fieldsOf = (category: CategoryRow): Record<string, string> => ({
  slug: category.slug,
  name: JSON.stringify(category.name),
  sort: String(category.sort),
  is_active: String(category.isActive),
});

/** Creates the categories of the carta and changes their name, order and visibility. */
export function createCategoryService(deps: { pool: DbPool }): CategoryService {
  const { pool } = deps;

  return {
    create(actor, input) {
      return withTransaction(pool, async (tx) => {
        if ((await findCategoryBySlug(tx, actor.venueId, input.slug)) !== null) return invalid(SLUG_TAKEN);
        const category: CategoryRow = {
          id: randomUUID(),
          slug: input.slug,
          name: input.name,
          sort: input.sort,
          isActive: true,
        };
        await insertCategory(tx, actor.venueId, category);
        await recordChange(tx, actor, {
          action: 'catalog.category_created',
          entity: 'category',
          entityId: category.id,
          before: {},
          after: fieldsOf(category),
        });
        return ok(toView(category));
      });
    },

    update(actor, id, patch) {
      return withTransaction(pool, async (tx) => {
        const current = await lockCategory(tx, actor.venueId, id);
        if (current === null) return notFound();
        const next: CategoryRow = {
          ...current,
          name: patch.name ?? current.name,
          sort: patch.sort ?? current.sort,
          isActive: patch.is_active ?? current.isActive,
        };
        await saveCategory(tx, actor.venueId, next);
        await recordChange(tx, actor, {
          action: 'catalog.category_updated',
          entity: 'category',
          entityId: id,
          before: fieldsOf(current),
          after: fieldsOf(next),
        });
        return ok(toView(next));
      });
    },
  };
}
