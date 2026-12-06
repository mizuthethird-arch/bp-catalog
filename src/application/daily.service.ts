import { withTransaction, type DbPool } from '@barpraza/service-kit';
import { countActiveDishes } from '../infrastructure/catalog-writes.repository.js';
import { replaceDailyFeatures, type DailyRow } from '../infrastructure/daily.repository.js';
import type { Actor } from './catalog.service.js';
import { recordChange } from './journal.js';
import { invalid, ok, type Outcome } from './outcome.js';

export interface DailyFeatures {
  plato_del_dia: string | null;
  specials: string[];
}

export interface DailyService {
  set(actor: Actor, input: DailyFeatures): Promise<Outcome<DailyFeatures>>;
}

const UNKNOWN_DISH = 'A chosen dish does not exist or is archived';

/** Sets the plato del día and the specials of Hoy en la barra. A dish that the public menu hides is simply not shown. */
export function createDailyService(deps: { pool: DbPool }): DailyService {
  const { pool } = deps;

  return {
    set(actor, input) {
      const ids = input.plato_del_dia === null ? input.specials : [input.plato_del_dia, ...input.specials];
      return withTransaction(pool, async (tx) => {
        if (ids.length > 0 && (await countActiveDishes(tx, actor.venueId, ids)) !== ids.length) {
          return invalid(UNKNOWN_DISH);
        }
        const rows: DailyRow[] = input.specials.map((productId, position) => ({
          productId,
          kind: 'special',
          position,
        }));
        if (input.plato_del_dia !== null)
          rows.push({ productId: input.plato_del_dia, kind: 'plato_del_dia', position: 0 });
        await replaceDailyFeatures(tx, actor.venueId, rows);
        await recordChange(tx, actor, {
          action: 'catalog.daily_features_changed',
          entity: 'daily_features',
          entityId: actor.venueId,
          before: {},
          after: { plato_del_dia: input.plato_del_dia ?? '', specials: input.specials.join(',') },
        });
        return ok(input);
      });
    },
  };
}
