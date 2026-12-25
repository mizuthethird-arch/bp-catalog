import type { DbPool } from '@barpraza/service-kit';
import { businessDateOf } from '../domain/business-day.js';
import type { AllergenCode, DailyKind, Locale } from '../domain/catalog-values.js';
import { offersOf, type PriceOffer } from '../domain/price-rules.js';
import { largeKey, mediaUrl, thumbKey } from '../domain/photo.js';
import { listDailyFeatures } from '../infrastructure/daily.repository.js';
import {
  listAllergenNames,
  listMenuAllergens,
  listMenuCategories,
  listMenuDishes,
  listMenuPairings,
  listMenuVariants,
  readAllergenNames,
  type MenuDishRow,
} from '../infrastructure/menu.repository.js';
import { listBundles, listVariantLabels, type Bundle } from '../infrastructure/bundles.repository.js';
import {
  groupsOfDish,
  listGroupLinks,
  listModifierGroups,
  type Modifier,
  type ModifierAllergen,
  type ModifierGroup,
} from '../infrastructure/modifiers.repository.js';
import { listPriceRules } from '../infrastructure/price-rules.repository.js';
import { listTexts } from '../infrastructure/translations.repository.js';
import { notFound, ok, type Outcome } from './outcome.js';

interface MenuAllergen {
  code: string;
  name: string;
  may_contain: boolean;
}

interface MenuModifierGroup extends Omit<ModifierGroup, 'modifiers'> {
  /** An option has allergens_confirmed false while nobody has said its allergens. */
  modifiers: (Omit<Modifier, 'allergens'> & { allergens: MenuAllergen[]; allergens_confirmed: boolean })[];
}

export interface MenuItem {
  id: string;
  name: string;
  description: string | null;
  badge: string | null;
  photo_url: string | null;
  photo_thumb_url: string | null;
  variants: { id: string; name: string; price_cents: number; vat_rate_bp: number; offers: PriceOffer[] }[];
  prices_cents: number[];
  is_available: boolean;
  sold_out_reason: string | null;
  allergens: MenuAllergen[];
  /** False while nobody has confirmed the allergens, so the list may be incomplete. */
  allergens_confirmed: boolean;
  pairs_with: string[];
  modifier_groups: MenuModifierGroup[];
}

export type MenuBundle = Omit<Bundle, 'is_active' | 'courses' | 'translations'> & {
  courses: {
    name: string;
    options: (Bundle['courses'][number]['options'][number] &
      Pick<MenuItem, 'is_available' | 'allergens' | 'allergens_confirmed'>)[];
  }[];
};

export interface Menu {
  categories: { slug: string; name: string; items: MenuItem[] }[];
  bundles: MenuBundle[];
}

export interface TodayFeature {
  note: string | null;
  dish: MenuItem;
}

export interface TodayMenu {
  date: string;
  plato_del_dia: TodayFeature | null;
  temporada: TodayFeature[];
  de_la_casa: TodayFeature[];
}

export interface MenuService {
  read(venueId: string, locale: Locale, excludeAllergens?: AllergenCode[]): Promise<Menu>;
  readDish(venueId: string, productId: string, locale: Locale): Promise<Outcome<MenuItem>>;
  /** Hoy en la barra for a business date. Without a date it is the business date of now. */
  readToday(venueId: string, locale: Locale, date?: string): Promise<TodayMenu>;
  allergens(): Promise<{ allergens: { code: AllergenCode; name_es: string; name_gl: string }[] }>;
}

/**
 * An active bundle that is not over, with the options whose dish is on the carta being read, or null when a course has
 * none left. Its texts are in the locale asked for, and Spanish where a translation is missing.
 */
function toMenuBundle(
  { is_active, courses, translations, ...bundle }: Bundle,
  items: MenuItem[],
  locale: Locale,
  today: string,
): MenuBundle | null {
  if (!is_active || (bundle.ends_on !== null && bundle.ends_on < today)) return null;
  const texts = locale === 'es' ? null : translations[locale];
  const shown = courses.map((course, index) => ({
    name: texts?.courses[index] ?? course.name,
    options: course.options.flatMap((option) => {
      const dish = items.find((item) => item.variants.some((variant) => variant.id === option.variant_id));
      if (dish === undefined) return [];
      const size = dish.variants.find((variant) => variant.id === option.variant_id)?.name;
      const name = dish.variants.length > 1 ? `${dish.name} · ${String(size)}` : dish.name;
      const { is_available, allergens, allergens_confirmed } = dish;
      return [{ ...option, name, is_available, allergens, allergens_confirmed }];
    }),
  }));
  if (shown.some((course) => course.options.length === 0)) return null;
  return {
    ...bundle,
    name: texts?.name ?? bundle.name,
    description: texts?.description ?? bundle.description,
    courses: shown,
  };
}

/**
 * Builds the public carta: active categories, the dishes a guest can see, their allergens and pairings.
 * A dish or an option that contains or may contain an excluded allergen is left out. So is a dish whose group keeps
 * fewer options than it asks for, and the place of the dish in the pairings.
 * Every text is in the locale asked for, field by field, and Spanish where a translation is missing.
 */
export function createMenuService(deps: { pool: DbPool; now: () => Date }): MenuService {
  const { pool } = deps;
  const { now } = deps;

  const read = async (venueId: string, locale: Locale, excludeAllergens: AllergenCode[] = []): Promise<Menu> => {
    const [categories, dishes, variants, allergens, pairings, groups, links, bundles, rules, names] = await Promise.all(
      [
        listMenuCategories(pool, venueId),
        listMenuDishes(pool, venueId),
        listMenuVariants(pool, venueId),
        listMenuAllergens(pool, venueId),
        listMenuPairings(pool, venueId),
        listModifierGroups(pool, venueId),
        listGroupLinks(pool, venueId),
        listVariantLabels(pool, venueId).then((labels) => listBundles(pool, venueId, labels)),
        listPriceRules(pool, venueId),
        readAllergenNames(pool, locale),
      ],
    );
    const [categoryTexts, dishTexts, variantTexts] = await Promise.all([
      listTexts(
        pool,
        'category',
        locale,
        categories.map((row) => row.id),
      ),
      listTexts(
        pool,
        'product',
        locale,
        dishes.map((row) => row.id),
      ),
      listTexts(
        pool,
        'variant',
        locale,
        variants.map((row) => row.id),
      ),
    ]);
    const excluded = new Set<string>(excludeAllergens);
    const isExcluded = (list: ModifierAllergen[]) => list.some((allergen) => excluded.has(allergen.code));
    const named = (list: ModifierAllergen[]): MenuAllergen[] =>
      list.map(({ code, may_contain }) => ({ code, name: names[code], may_contain }));
    const allergensOf = (productId: string) => allergens.filter((row) => row.productId === productId);
    const choicesOf = (productId: string) =>
      groupsOfDish(groups, links, productId).map((group) => ({
        ...group,
        modifiers: group.modifiers.filter((option) => !isExcluded(option.allergens ?? [])),
      }));
    const shown = dishes.filter(
      (dish) =>
        !isExcluded(allergensOf(dish.id)) &&
        choicesOf(dish.id).every((group) => group.modifiers.length >= group.min_choices),
    );
    const visible = new Set(shown.map((dish) => dish.id));
    const variantsOf = (dish: MenuDishRow) =>
      variants
        .filter((row) => row.productId === dish.id)
        .map((row) => ({
          id: row.id,
          name: variantTexts.get(row.id)?.name ?? row.name,
          price_cents: row.priceCents,
          vat_rate_bp: row.vatRateBp,
          offers: offersOf(rules, { ...row, categoryId: dish.categoryId }),
        }));
    const itemOf = (dish: MenuDishRow): MenuItem => {
      const own = variantsOf(dish);
      return {
        id: dish.id,
        name: dishTexts.get(dish.id)?.name ?? dish.name,
        description: dishTexts.get(dish.id)?.description ?? dish.description,
        badge: dish.badge,
        photo_url: dish.photoFolder === null ? null : mediaUrl(largeKey(dish.photoFolder)),
        photo_thumb_url: dish.photoFolder === null ? null : mediaUrl(thumbKey(dish.photoFolder)),
        variants: own,
        prices_cents: own.map((variant) => variant.price_cents),
        is_available: dish.isAvailable,
        sold_out_reason: dish.soldOutReason,
        allergens: named(allergensOf(dish.id)),
        allergens_confirmed: dish.allergensConfirmed,
        pairs_with: pairings
          .filter((row) => row.productId === dish.id && visible.has(row.pairedId))
          .map((row) => row.pairedId),
        modifier_groups: choicesOf(dish.id)
          .filter((group) => group.modifiers.length > 0)
          .map((group) => ({
            ...group,
            modifiers: group.modifiers.map((option) => ({
              ...option,
              allergens: named(option.allergens ?? []),
              allergens_confirmed: option.allergens !== null,
            })),
          })),
      };
    };

    const items = shown.map((dish) => ({ categoryId: dish.categoryId, item: itemOf(dish) }));

    return {
      categories: categories.map((category) => ({
        slug: category.slug,
        name: categoryTexts.get(category.id)?.name ?? category.name,
        items: items.filter((row) => row.categoryId === category.id).map((row) => row.item),
      })),
      bundles: bundles
        .map((bundle) =>
          toMenuBundle(
            bundle,
            items.map((row) => row.item),
            locale,
            businessDateOf(now()),
          ),
        )
        .filter((bundle) => bundle !== null),
    };
  };

  return {
    read,
    async readDish(venueId, productId, locale) {
      const menu = await read(venueId, locale);
      const dish = menu.categories.flatMap((category) => category.items).find((item) => item.id === productId);
      return dish === undefined ? notFound() : ok(dish);
    },
    async readToday(venueId, locale, date) {
      const day = date ?? businessDateOf(now());
      const menu = await read(venueId, locale);
      const items = menu.categories.flatMap((category) => category.items);
      const daily = await listDailyFeatures(pool, venueId, day);
      const notes = await listTexts(
        pool,
        'daily_feature',
        locale,
        daily.map((row) => row.id),
      );
      const featuresOf = (kind: DailyKind): TodayFeature[] =>
        daily
          .filter((row) => row.kind === kind)
          .flatMap((row) => {
            const dish = items.find((item) => item.id === row.productId);
            return dish === undefined ? [] : [{ note: notes.get(row.id)?.note ?? row.note, dish }];
          });
      return {
        date: day,
        plato_del_dia: featuresOf('plato_del_dia')[0] ?? null,
        temporada: featuresOf('temporada'),
        de_la_casa: featuresOf('de_la_casa'),
      };
    },
    allergens: async () => ({ allergens: await listAllergenNames(pool) }),
  };
}
