import type { DbPool } from '@barpraza/service-kit';
import type { Locale } from '../domain/catalog-values.js';
import { listPrices } from '../infrastructure/catalog.repository.js';
import {
  listMenuAllergens,
  listMenuCategories,
  listMenuDishes,
  listMenuPairings,
  type MenuAllergenRow,
} from '../infrastructure/menu.repository.js';

export interface MenuItem {
  id: string;
  name: string;
  description: string | null;
  badge: string | null;
  prices_cents: number[];
  is_available: boolean;
  sold_out_reason: string | null;
  allergens: { code: string; name: string; may_contain: boolean }[];
  pairs_with: string[];
}

export interface Menu {
  categories: { slug: string; name: string; items: MenuItem[] }[];
}

export interface MenuService {
  read(venueId: string, locale: Locale): Promise<Menu>;
}

/** Builds the public carta: active categories, the dishes a guest can see, their allergens and pairings. */
export function createMenuService(deps: { pool: DbPool }): MenuService {
  const { pool } = deps;

  return {
    async read(venueId, locale) {
      const [categories, dishes, prices, allergens, pairings] = await Promise.all([
        listMenuCategories(pool, venueId),
        listMenuDishes(pool, venueId),
        listPrices(pool, venueId),
        listMenuAllergens(pool, venueId, locale),
        listMenuPairings(pool, venueId),
      ]);
      const visible = new Set(dishes.map((dish) => dish.id));
      const allergensOf = (productId: string) =>
        allergens
          .filter((row: MenuAllergenRow) => row.productId === productId)
          .map((row) => ({ code: row.code, name: row.name, may_contain: row.mayContain }));
      const pairsOf = (productId: string) =>
        pairings.filter((row) => row.productId === productId && visible.has(row.pairedId)).map((row) => row.pairedId);

      return {
        categories: categories.map((category) => ({
          slug: category.slug,
          name: category.name,
          items: dishes
            .filter((dish) => dish.categoryId === category.id)
            .map((dish) => ({
              id: dish.id,
              name: dish.name,
              description: dish.description,
              badge: dish.badge,
              prices_cents: prices.get(dish.id) ?? [],
              is_available: dish.isAvailable,
              sold_out_reason: dish.soldOutReason,
              allergens: allergensOf(dish.id),
              pairs_with: pairsOf(dish.id),
            })),
        })),
      };
    },
  };
}
