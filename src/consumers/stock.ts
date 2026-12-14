import { consume, type Broker, type Consumer, type DbPool } from '@barpraza/service-kit';
import type { StockAvailability } from '../application/stock-availability.service.js';

export interface StockConsumerDeps {
  broker: Broker;
  pool: DbPool;
  availability: StockAvailability;
  onError: (error: unknown) => void;
}

/** Sells a dish out on stock.depleted and puts it back on stock.restored. */
export function consumeStock(deps: StockConsumerDeps): Promise<Consumer> {
  return consume({
    broker: deps.broker,
    pool: deps.pool,
    queue: 'catalog.events',
    bindings: ['stock.depleted', 'stock.restored'],
    handler: async (event, tx) => {
      const { variant_ids: variantIds } = event.data as { variant_ids: string[] };
      await deps.availability.apply(tx, event.venue_id, variantIds, event.type === 'stock.restored');
    },
    onError: deps.onError,
  });
}
