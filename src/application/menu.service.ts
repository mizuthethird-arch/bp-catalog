import type { DbPool } from '@barpraza/service-kit';
import type { AllergenCode, Locale } from '../domain/catalog-values.js';
import { listPrices } from '../infrastructure/catalog.repository.js';
import { listDailyFeatures } from '../infrastructure/daily.repository.js';
import {
  listMenuAllergens,
  listMenuCategories,
  listMenuDishes,
  listMenuPairings,
  type MenuAllergenRow,
  type MenuDishRow,
} from '../infrastructure/menu.repository.js';
import { listTranslatedNames } from '../infrastructure/translations.repository.js';
import { notFound, ok, type Outcome } from './outcome.js';

export interface MenuItem {
  id: string;
  name: string;
  description: string | null;
  badge: string | null;
  photo_url: string | null;
  prices_cents: number[];
  is_available: boolean;
  sold_out_reason: string | null;
  allergens: { code: string; name: string; may_contain: boolean }[];
  pairs_with: string[];
}

export interface Menu {
  categories: { slug: string; name: string; items: MenuItem[] }[];
}

export interface TodayMenu {
  plato_del_dia: MenuItem | null;
  specials: MenuItem[];
}

export interface MenuService {
  read(venueId: string, locale: Locale, excludeAllergens?: AllergenCode[]): Promise<Menu>;
  readDish(venueId: string, productId: string, locale: Locale): Promise<Outcome<MenuItem>>;
  readToday(venueId: string, locale: Locale): Promise<TodayMenu>;
}

/**
 * Builds the public carta: active categories, the dishes a guest can see, their allergens and pairings.
 * A dish that contains or may contain an excluded allergen is left out, and so is its place in the pairings.
 */
export function createMenuService(deps: { pool: DbPool }): MenuService {
  const { pool } = deps;

  const read = async (venueId: string, locale: Locale, excludeAllergens: AllergenCode[] = []): Promise<Menu> => {
    const [categories, dishes, prices, allergens, pairings, names] = await Promise.all([
      listMenuCategories(pool, venueId),
      listMenuDishes(pool, venueId),
      listPrices(pool, venueId),
      listMenuAllergens(pool, venueId, locale),
      listMenuPairings(pool, venueId),
      listTranslatedNames(pool, venueId, locale),
    ]);
    const excluded = new Set<string>(excludeAllergens);
    const allergensOf = (productId: string) => allergens.filter((row: MenuAllergenRow) => row.productId === productId);
    const shown = dishes.filter((dish) => !allergensOf(dish.id).some((row) => excluded.has(row.code)));
    const visible = new Set(shown.map((dish) => dish.id));
    const itemOf = (dish: MenuDishRow): MenuItem => ({
      id: dish.id,
      name: names.get(dish.id) ?? dish.name,
      description: dish.description,
      badge: dish.badge,
      photo_url: dish.photoId === null ? null : `/api/v1/media/${dish.photoId}`,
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
    async readToday(venueId, locale) {
      const menu = await read(venueId, locale);
      const items = menu.categories.flatMap((category) => category.items);
      const daily = await listDailyFeatures(pool, venueId);
      const dishOf = (productId: string | undefined) => items.find((item) => item.id === productId) ?? null;
      const plato = daily.find((row) => row.kind === 'plato_del_dia');
      const specials = daily
        .filter((row) => row.kind === 'special')
        .map((row) => dishOf(row.productId))
        .filter((item): item is MenuItem => item !== null);
      return { plato_del_dia: dishOf(plato?.productId), specials };
    },
  };
}
