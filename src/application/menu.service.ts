import type { DbPool } from '@barpraza/service-kit';
import type { AllergenCode, Locale } from '../domain/catalog-values.js';
import { listPrices } from '../infrastructure/catalog.repository.js';
import {
  listMenuAllergens,
  listMenuCategories,
  listMenuDishes,
  listMenuPairings,
  type MenuAllergenRow,
  type MenuDishRow,
} from '../infrastructure/menu.repository.js';
import { notFound, ok, type Outcome } from './outcome.js';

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
  read(venueId: string, locale: Locale, excludeAllergens?: AllergenCode[]): Promise<Menu>;
  readDish(venueId: string, productId: string, locale: Locale): Promise<Outcome<MenuItem>>;
}

/**
 * Builds the public carta: active categories, the dishes a guest can see, their allergens and pairings.
 * A dish that contains or may contain an excluded allergen is left out, and so is its place in the pairings.
 */
export function createMenuService(deps: { pool: DbPool }): MenuService {
  const { pool } = deps;

  const read = async (venueId: string, locale: Locale, excludeAllergens: AllergenCode[] = []): Promise<Menu> => {
    const [categories, dishes, prices, allergens, pairings] = await Promise.all([
      listMenuCategories(pool, venueId),
      listMenuDishes(pool, venueId),
      listPrices(pool, venueId),
      listMenuAllergens(pool, venueId, locale),
      listMenuPairings(pool, venueId),
    ]);
    const excluded = new Set<string>(excludeAllergens);
    const allergensOf = (productId: string) => allergens.filter((row: MenuAllergenRow) => row.productId === productId);
    const shown = dishes.filter((dish) => !allergensOf(dish.id).some((row) => excluded.has(row.code)));
    const visible = new Set(shown.map((dish) => dish.id));
    const itemOf = (dish: MenuDishRow) => ({
      id: dish.id,
      name: dish.name,
      description: dish.description,
      badge: dish.badge,
      prices_cents: prices.get(dish.id) ?? [],
      is_available: dish.isAvailable,
      sold_out_reason: dish.soldOutReason,
      allergens: allergensOf(dish.id).map((row) => ({ code: row.code, name: row.name, may_contain: row.mayContain })),
      pairs_with: pairings
        .filter((row) => row.productId === dish.id && visible.has(row.pairedId))
        .map((row) => row.pairedId),
    });

    return {
      categories: categories.map((category) => ({
        slug: category.slug,
        name: category.name,
        items: shown.filter((dish) => dish.categoryId === category.id).map(itemOf),
      })),
    };
  };

  return {
    read,
    async readDish(venueId, productId, locale) {
      const menu = await read(venueId, locale);
      const dish = menu.categories.flatMap((category) => category.items).find((item) => item.id === productId);
      return dish === undefined ? notFound() : ok(dish);
    },
  };
}
