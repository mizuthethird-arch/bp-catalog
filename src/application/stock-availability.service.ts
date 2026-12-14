import { createOutbox } from '@barpraza/service-kit';
import type { PoolConnection } from 'mysql2/promise';
import { lockProductsOfVariants, saveAvailability } from '../infrastructure/catalog.repository.js';

export const STOCK_REASON = 'stock';

export interface StockAvailability {
  /** Sells out the dishes that own the variants, or puts back the ones the stock sold out; a dish sold out by hand stays as it is. */
  apply(tx: PoolConnection, venueId: string, variantIds: string[], available: boolean): Promise<void>;
}

/** Keeps the carta in step with the stock events of inventory. */
export function createStockAvailability(deps: { now: () => Date }): StockAvailability {
  return {
    async apply(tx, venueId, variantIds, available) {
      const outbox = createOutbox({ producer: 'catalog', venueId });
      for (const product of await lockProductsOfVariants(tx, venueId, variantIds)) {
        const changes = available
          ? !product.isAvailable && product.soldOutReason === STOCK_REASON
          : product.isAvailable;
        if (!changes) continue;
        const reason = available ? null : STOCK_REASON;
        await saveAvailability(tx, product.id, { isAvailable: available, soldOutReason: reason }, deps.now());
        await outbox.enqueue(tx, 'menu.availability', { product_id: product.id, is_available: available, reason });
      }
    },
  };
}
