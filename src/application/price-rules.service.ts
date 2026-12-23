import { randomUUID } from 'node:crypto';
import { withTransaction, type DbPool } from '@barpraza/service-kit';
import type { PoolConnection } from 'mysql2/promise';
import { offersOf, type PriceRuleValues } from '../domain/price-rules.js';
import { listMenuDishes, listMenuVariants } from '../infrastructure/menu.repository.js';
import {
  listPriceRules,
  listTargetNames,
  savePriceRule,
  type StoredPriceRule,
} from '../infrastructure/price-rules.repository.js';
import type { Actor } from './catalog.service.js';
import { announceDish, recordChange } from './journal.js';
import { invalid, notFound, ok, type Outcome } from './outcome.js';

export type PriceRule = StoredPriceRule & { target_name: string | null };

export interface PriceRulesService {
  create(actor: Actor, input: PriceRuleValues): Promise<Outcome<PriceRule>>;
  replace(actor: Actor, id: string, input: PriceRuleValues): Promise<Outcome<PriceRule>>;
  list(venueId: string): Promise<{ price_rules: PriceRule[] }>;
}

const UNKNOWN_TARGET = 'The category, dish or size of the rule is not on the carta';

const withName = (rule: StoredPriceRule, names: Map<string, string>): PriceRule => ({
  ...rule,
  target_name: names.get(`${rule.scope}:${String(rule.target_id)}`) ?? null,
});

/** The dishes of the carta with a size whose offers are not the same under the two sets of rules. */
async function dishesThatChange(
  tx: PoolConnection,
  venueId: string,
  before: PriceRuleValues[],
  after: PriceRuleValues[],
): Promise<Set<string>> {
  const dishes = await listMenuDishes(tx, venueId);
  const variants = await listMenuVariants(tx, venueId);
  const changed = dishes.flatMap((dish) =>
    variants
      .filter((variant) => variant.productId === dish.id)
      .map((variant) => ({ ...variant, categoryId: dish.categoryId }))
      .filter((variant) => JSON.stringify(offersOf(before, variant)) !== JSON.stringify(offersOf(after, variant)))
      .map(() => dish.id),
  );
  return new Set(changed);
}

/** The prices by time of the carta, such as a happy hour. Each dish whose offers change is announced. */
export function createPriceRulesService({ pool }: { pool: DbPool }): PriceRulesService {
  const write = (actor: Actor, id: string, input: PriceRuleValues, isNew: boolean): Promise<Outcome<PriceRule>> =>
    withTransaction(pool, async (tx) => {
      const rules = await listPriceRules(tx, actor.venueId, true);
      const before = rules.find((rule) => rule.id === id);
      if (!isNew && before === undefined) return notFound();
      const names = await listTargetNames(tx, actor.venueId);
      const rule = withName({ id, ...input, days: [...input.days].sort((a, b) => a - b) }, names);
      if (rule.scope !== 'all' && rule.target_name === null) return invalid(UNKNOWN_TARGET);
      await savePriceRule(tx, actor.venueId, rule);
      await recordChange(tx, actor, {
        action: isNew ? 'catalog.price_rule_created' : 'catalog.price_rule_updated',
        entity: 'price_rule',
        entityId: id,
        before: { rule: before === undefined ? '' : JSON.stringify(withName(before, names)) },
        after: { rule: JSON.stringify(rule) },
      });
      const after = isNew ? [...rules, rule] : rules.map((item) => (item.id === id ? rule : item));
      for (const dishId of await dishesThatChange(tx, actor.venueId, rules, after)) {
        await announceDish(tx, actor, dishId, ['offers']);
      }
      return ok(rule);
    });

  return {
    create: (actor, input) => write(actor, randomUUID(), input, true),
    replace: (actor, id, input) => write(actor, id, input, false),
    async list(venueId) {
      const names = await listTargetNames(pool, venueId);
      return { price_rules: (await listPriceRules(pool, venueId)).map((rule) => withName(rule, names)) };
    },
  };
}
