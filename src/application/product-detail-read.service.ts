import type { DbPool } from '@barpraza/service-kit';
import type { Channel, AllergenCode } from '../domain/catalog-values.js';
import { findProduct, listAllergens, listVariantsWithId } from '../infrastructure/catalog-writes.repository.js';
import {
  groupsOfDish,
  listGroupLinks,
  listModifierGroups,
  type ModifierGroup,
} from '../infrastructure/modifiers.repository.js';
import { listPhotoFolders } from '../infrastructure/media.repository.js';
import { listTranslations, type TranslationsByLocale } from '../infrastructure/translations.repository.js';
import { largeKey, mediaUrl, thumbKey } from '../domain/photo.js';
import { notFound, ok, type Outcome } from './outcome.js';

export interface ProductDetail {
  id: string;
  category: string;
  name: string;
  description: string | null;
  badge: string | null;
  channel: Channel;
  allergens_confirmed: boolean;
  photo: { url: string; thumb_url: string } | null;
  variants: {
    id: string;
    name: string;
    price_cents: number;
    vat_rate_bp: number;
    translations: TranslationsByLocale;
  }[];
  allergens: { code: AllergenCode; may_contain: boolean }[];
  translations: TranslationsByLocale;
  modifier_groups: ModifierGroup[];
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
      const variants = await listVariantsWithId(pool, id);
      const [allergens, translations, variantTexts, photos, groups, links] = await Promise.all([
        listAllergens(pool, id),
        listTranslations(pool, 'product', [id]),
        listTranslations(
          pool,
          'variant',
          variants.map((row) => row.id),
        ),
        listPhotoFolders(pool, [id]),
        listModifierGroups(pool, venueId),
        listGroupLinks(pool, venueId),
      ]);
      const folder = photos.get(id);
      return ok({
        id: product.id,
        category: product.category,
        name: product.name,
        description: product.description,
        badge: product.badge,
        channel: product.channel,
        allergens_confirmed: product.allergensConfirmed,
        photo: folder === undefined ? null : { url: mediaUrl(largeKey(folder)), thumb_url: mediaUrl(thumbKey(folder)) },
        variants: variants.map((row) => ({
          id: row.id,
          name: row.name,
          price_cents: row.price_cents,
          vat_rate_bp: row.vat_rate_bp,
          translations: variantTexts.get(row.id) as TranslationsByLocale,
        })),
        allergens: allergens.map((row) => ({ code: row.code, may_contain: row.may_contain })),
        translations: translations.get(id) as TranslationsByLocale,
        modifier_groups: groupsOfDish(groups, links, id),
      });
    },
  };
}
