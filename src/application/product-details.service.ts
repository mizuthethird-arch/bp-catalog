import { withTransaction, type DbPool } from '@barpraza/service-kit';
import type { AllergenCode } from '../domain/catalog-values.js';
import {
  confirmAllergens,
  countActiveDishes,
  insertPriceChange,
  listAllergens,
  listPairings,
  listVariants,
  lockProduct,
  replaceAllergens,
  replacePairings,
  replaceVariants,
  type AllergenRow,
  type VariantRow,
} from '../infrastructure/catalog-writes.repository.js';
import type { Actor } from './catalog.service.js';
import { recordChange } from './journal.js';
import { invalid, notFound, ok, type Outcome } from './outcome.js';

export interface AllergenInput {
  code: AllergenCode;
  may_contain: boolean;
}

/** A variant to save. Without a VAT rate it keeps the one it has, and a new variant gets 10%. */
export type VariantInput = Omit<VariantRow, 'vat_rate_bp'> & { vat_rate_bp?: number | undefined };

export interface ProductDetailsService {
  setVariants(
    actor: Actor,
    id: string,
    variants: VariantInput[],
  ): Promise<Outcome<{ id: string; variants: VariantRow[] }>>;
  setAllergens(
    actor: Actor,
    id: string,
    allergens: AllergenInput[],
  ): Promise<Outcome<{ id: string; allergens: AllergenInput[] }>>;
  setPairings(actor: Actor, id: string, productIds: string[]): Promise<Outcome<{ id: string; pairs_with: string[] }>>;
}

const DEFAULT_VAT_RATE_BP = 1000;
const SELF_PAIRING = 'A dish cannot go with itself';
const UNKNOWN_PAIRING = 'A paired dish does not exist or is archived';

/** Stable text of a list, sorted by code, so the same allergens in another order count as the same. */
const canonicalAllergens = (list: AllergenInput[]): string =>
  JSON.stringify([...list].sort((a, b) => a.code.localeCompare(b.code)));

/** Sets the variants and prices, the allergens and the "Va bien con" pairings of one dish. Every price change is kept. */
export function createProductDetailsService(deps: { pool: DbPool }): ProductDetailsService {
  const { pool } = deps;

  return {
    setVariants(actor, id, input) {
      return withTransaction(pool, async (tx) => {
        if ((await lockProduct(tx, actor.venueId, id)) === null) return notFound();
        const before = await listVariants(tx, id);
        const variants = input.map(({ name, price_cents, vat_rate_bp }) => ({
          name,
          price_cents,
          vat_rate_bp: vat_rate_bp ?? before.find((row) => row.name === name)?.vat_rate_bp ?? DEFAULT_VAT_RATE_BP,
        }));
        if (JSON.stringify(before) === JSON.stringify(variants)) return ok({ id, variants });
        await replaceVariants(tx, id, variants);
        for (const variant of variants) {
          const previous = before.find((item) => item.name === variant.name);
          if (previous?.price_cents === variant.price_cents) continue;
          await insertPriceChange(tx, {
            productId: id,
            variantName: variant.name,
            oldPriceCents: previous?.price_cents ?? null,
            newPriceCents: variant.price_cents,
            changedBy: actor.userId,
          });
        }
        await recordChange(tx, actor, {
          action: 'catalog.variants_changed',
          entity: 'product',
          entityId: id,
          before: { variants: JSON.stringify(before) },
          after: { variants: JSON.stringify(variants) },
        });
        return ok({ id, variants });
      });
    },

    setAllergens(actor, id, allergens) {
      return withTransaction(pool, async (tx) => {
        const current = await lockProduct(tx, actor.venueId, id);
        if (current === null) return notFound();
        const before: AllergenRow[] = await listAllergens(tx, id);
        const changed = canonicalAllergens(before) !== canonicalAllergens(allergens);
        if (!changed && current.allergensConfirmed) return ok({ id, allergens });
        await replaceAllergens(tx, id, allergens);
        await confirmAllergens(tx, id, new Date());
        await recordChange(tx, actor, {
          action: 'catalog.allergens_changed',
          entity: 'product',
          entityId: id,
          before: { allergens: canonicalAllergens(before) },
          after: { allergens: canonicalAllergens(allergens) },
        });
        return ok({ id, allergens });
      });
    },

    setPairings(actor, id, productIds) {
      return withTransaction(pool, async (tx) => {
        if ((await lockProduct(tx, actor.venueId, id)) === null) return notFound();
        if (productIds.includes(id)) return invalid(SELF_PAIRING);
        if (productIds.length > 0) {
          const found = await countActiveDishes(tx, actor.venueId, productIds);
          if (found !== productIds.length) return invalid(UNKNOWN_PAIRING);
        }
        const before = await listPairings(tx, id);
        if (JSON.stringify([...before].sort()) === JSON.stringify([...productIds].sort())) {
          return ok({ id, pairs_with: productIds });
        }
        await replacePairings(tx, id, productIds);
        await recordChange(tx, actor, {
          action: 'catalog.pairings_changed',
          entity: 'product',
          entityId: id,
          before: { pairings: JSON.stringify([...before].sort()) },
          after: { pairings: JSON.stringify([...productIds].sort()) },
        });
        return ok({ id, pairs_with: productIds });
      });
    },
  };
}
