import { createOutbox, withTransaction, type DbPool } from '@barpraza/service-kit';
import { MAX_DAILY_PER_KIND, type DailyKind } from '../domain/catalog-values.js';
import { businessDateOf } from '../domain/business-day.js';
import { countActiveDishes } from '../infrastructure/catalog-writes.repository.js';
import { replaceDailyFeatures, type DailyPick } from '../infrastructure/daily.repository.js';
import type { Actor } from './catalog.service.js';
import { recordChange } from './journal.js';
import { invalid, ok, type Outcome } from './outcome.js';

export interface DailyItemInput {
  kind: DailyKind;
  product_id: string;
  note?: string | null | undefined;
}

export interface DailyInput {
  date?: string | undefined;
  items: DailyItemInput[];
}

export interface DailyView {
  date: string;
  items: { kind: DailyKind; product_id: string; note: string | null }[];
}

export interface DailyService {
  set(actor: Actor, input: DailyInput): Promise<Outcome<DailyView>>;
}

const UNKNOWN_DISH = 'A chosen dish does not exist or is archived';
const REPEATED_DISH = 'A dish can appear once a day';
const TOO_MANY = 'A day has one plato del día and at most 6 dishes of each other kind';

const valid = (items: DailyItemInput[]): 'repeated' | 'too_many' | null => {
  if (new Set(items.map((item) => item.product_id)).size !== items.length) return 'repeated';
  const count = (kind: DailyKind) => items.filter((item) => item.kind === kind).length;
  const overfull =
    count('plato_del_dia') > 1 || count('temporada') > MAX_DAILY_PER_KIND || count('de_la_casa') > MAX_DAILY_PER_KIND;
  return overfull ? 'too_many' : null;
};

/** Sets Hoy en la barra for one business day. A dish that the public menu hides is simply not shown. */
export function createDailyService(deps: { pool: DbPool; now: () => Date }): DailyService {
  const { pool } = deps;
  const { now } = deps;

  return {
    set(actor, input) {
      const problem = valid(input.items);
      if (problem === 'repeated') return Promise.resolve(invalid(REPEATED_DISH));
      if (problem === 'too_many') return Promise.resolve(invalid(TOO_MANY));
      const date = input.date ?? businessDateOf(now());
      const picks: DailyPick[] = input.items.map((item, position) => ({
        productId: item.product_id,
        kind: item.kind,
        position,
        note: item.note ?? null,
      }));
      return withTransaction(pool, async (tx) => {
        const ids = picks.map((pick) => pick.productId);
        if (ids.length > 0 && (await countActiveDishes(tx, actor.venueId, ids)) !== ids.length) {
          return invalid(UNKNOWN_DISH);
        }
        const before = await replaceDailyFeatures(tx, actor.venueId, date, picks);
        const summary = (rows: { kind: string; productId: string; note: string | null }[]) =>
          rows.map((row) => `${row.kind}:${row.productId}:${row.note ?? ''}`).join(',');
        await recordChange(tx, actor, {
          action: 'catalog.daily_features_changed',
          entity: 'daily_features',
          entityId: actor.venueId,
          before: { [date]: summary(before) },
          after: { [date]: summary(picks) },
        });
        const outbox = createOutbox({ producer: 'catalog', venueId: actor.venueId });
        const touched = new Set([...before.map((row) => row.productId), ...ids]);
        for (const productId of touched) {
          await outbox.enqueue(tx, 'product.updated', { product_id: productId, fields: ['daily_feature'] });
        }
        return ok({
          date,
          items: picks.map((pick) => ({ kind: pick.kind, product_id: pick.productId, note: pick.note })),
        });
      });
    },
  };
}
