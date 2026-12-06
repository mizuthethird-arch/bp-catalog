import type { DbPool } from '@barpraza/service-kit';
import type { Channel, AllergenCode } from '../domain/catalog-values.js';
import { findProduct, listAllergens, listVariants } from '../infrastructure/catalog-writes.repository.js';
import { listTranslations, type Translations } from '../infrastructure/translations.repository.js';
import { notFound, ok, type Outcome } from './outcome.js';

export interface ProductDetail {
  id: string;
  category: string;
  name: string;
  description: string | null;
  badge: string | null;
  channel: Channel;
  allergens_confirmed: boolean;
  variants: { name: string; price_cents: number }[];
  allergens: { code: AllergenCode; may_contain: boolean }[];
  translations: Translations;
}

export interface ProductDetailReader {
  read(venueId: string, id: string): Promise<Outcome<ProductDetail>>;
}

/** Reads every field of one dish for the carta form. Hidden dishes are included; archived ones are not. */
export function createProductDetailReader(deps: { pool: DbPool }): ProductDetailReader {
  const { pool } = deps;

  return {
    async read(venueId, id) {
      const product = await findProduct(pool, venueId, id);
      if (product === null) return notFound();
      const [variants, allergens, translations] = await Promise.all([
        listVariants(pool, id),
        listAllergens(pool, id),
        listTranslations(pool, id),
      ]);
      return ok({
        id: product.id,
        category: product.category,
        name: product.name,
        description: product.description,
        badge: product.badge,
        channel: product.channel,
        allergens_confirmed: product.allergensConfirmed,
        variants: variants.map((row) => ({ name: row.name, price_cents: row.price_cents })),
        allergens: allergens.map((row) => ({ code: row.code, may_contain: row.may_contain })),
        translations,
      });
    },
  };
}
