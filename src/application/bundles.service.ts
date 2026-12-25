import { randomUUID } from 'node:crypto';
import { withTransaction, type DbPool } from '@barpraza/service-kit';
import {
  fullTranslations,
  type GivenTranslations,
  listBundles,
  listVariantLabels,
  lockBundle,
  saveBundle,
  type Bundle,
  type VariantLabel,
} from '../infrastructure/bundles.repository.js';
import type { Actor } from './catalog.service.js';
import { recordChange } from './journal.js';
import { invalid, notFound, ok, type Outcome } from './outcome.js';

export type BundleInput = Omit<Bundle, 'id' | 'courses' | 'translations'> & {
  translations: GivenTranslations;
  courses: { name: string; options: { variant_id: string; price_delta_cents: number }[] }[];
};

export interface BundlesService {
  create(actor: Actor, input: BundleInput): Promise<Outcome<Bundle>>;
  /** Replaces the whole bundle. An option of the same course and variant keeps its id. */
  replace(actor: Actor, id: string, input: BundleInput): Promise<Outcome<Bundle>>;
  list(venueId: string): Promise<{ bundles: Bundle[] }>;
}

const UNKNOWN_VARIANT = 'An option is not a dish of the carta';

function toBundle(id: string, input: BundleInput, labels: Map<string, VariantLabel>, before?: Bundle): Bundle {
  const optionId = (course: string, variantId: string) =>
    before?.courses.find((item) => item.name === course)?.options.find((option) => option.variant_id === variantId)
      ?.id ?? randomUUID();
  return {
    id,
    name: input.name,
    description: input.description,
    price_cents: input.price_cents,
    is_active: input.is_active,
    days: [...input.days].sort((a, b) => a - b),
    starts_at: input.starts_at,
    ends_at: input.ends_at,
    starts_on: input.starts_on,
    ends_on: input.ends_on,
    translations: fullTranslations(input.translations, input.courses.length),
    courses: input.courses.map((course) => ({
      name: course.name,
      options: course.options.map((option) => ({
        id: optionId(course.name, option.variant_id),
        variant_id: option.variant_id,
        name: labels.get(option.variant_id)?.label ?? '',
        price_delta_cents: option.price_delta_cents,
      })),
    })),
  };
}

/** The combos of the bar, such as the menú del día: a fixed price and one option of each course. */
export function createBundlesService({ pool }: { pool: DbPool }): BundlesService {
  const write = (actor: Actor, id: string, input: BundleInput, isNew: boolean): Promise<Outcome<Bundle>> =>
    withTransaction(pool, async (tx) => {
      if (!isNew && !(await lockBundle(tx, actor.venueId, id))) return notFound();
      const labels = await listVariantLabels(tx, actor.venueId);
      const variantIds = input.courses.flatMap((course) => course.options.map((option) => option.variant_id));
      if (variantIds.some((variantId) => labels.get(variantId)?.isArchived !== false)) return invalid(UNKNOWN_VARIANT);
      const before = (await listBundles(tx, actor.venueId, labels)).find((bundle) => bundle.id === id);
      const bundle = toBundle(id, input, labels, before);
      const change = {
        before: { bundle: JSON.stringify(before) ?? '' },
        after: { bundle: JSON.stringify(bundle) },
      };
      if (change.before.bundle === change.after.bundle) return ok(bundle);
      await saveBundle(tx, actor.venueId, bundle);
      await recordChange(tx, actor, {
        action: isNew ? 'catalog.bundle_created' : 'catalog.bundle_updated',
        entity: 'bundle',
        entityId: id,
        productId: id,
        ...change,
      });
      return ok(bundle);
    });

  return {
    create: (actor, input) => write(actor, randomUUID(), input, true),
    replace: (actor, id, input) => write(actor, id, input, false),
    list: async (venueId) => ({ bundles: await listBundles(pool, venueId, await listVariantLabels(pool, venueId)) }),
  };
}
