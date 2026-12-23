import { createAudit, createOutbox } from '@barpraza/service-kit';
import type { PoolConnection } from 'mysql2/promise';
import type { Actor } from './catalog.service.js';

export interface Change {
  action: string;
  entity: 'category' | 'product' | 'variant' | 'daily_feature' | 'daily_features' | 'bundle' | 'price_rule';
  entityId: string;
  /** The dish that changes with the entity, for entities that are not a dish. Announced as product.updated. */
  productId?: string;
  /** Values before the change, as strings, keyed by field. */
  before: Record<string, string>;
  /** Values after the change, same keys as before. */
  after: Record<string, string>;
}

const changedKeys = ({ before, after }: Pick<Change, 'before' | 'after'>): string[] =>
  Object.keys(after).filter((key) => before[key] !== after[key]);

const pick = (values: Record<string, string>, keys: string[]): Record<string, string> =>
  Object.fromEntries(keys.map((key) => [key, values[key] ?? '']));

/** Announces product.updated for a dish on the caller's transaction. */
export async function announceDish(tx: PoolConnection, actor: Actor, productId: string, fields: string[]) {
  const outbox = createOutbox({ producer: 'catalog', venueId: actor.venueId });
  await outbox.enqueue(tx, 'product.updated', { product_id: productId, fields });
}

/**
 * Audits a catalog change on the caller's transaction and, for a dish, announces product.updated with the changed fields.
 * It writes nothing when no field changed.
 */
export async function recordChange(tx: PoolConnection, actor: Actor, change: Change): Promise<void> {
  const fields = changedKeys(change);
  if (fields.length === 0) return;
  const outbox = createOutbox({ producer: 'catalog', venueId: actor.venueId });
  await createAudit(outbox)(tx, {
    actor_kind: 'staff',
    actor_id: actor.userId,
    action: change.action,
    entity: change.entity,
    entity_id: change.entityId,
    data: {
      fields: fields.join(','),
      before: JSON.stringify(pick(change.before, fields)),
      after: JSON.stringify(pick(change.after, fields)),
    },
    request_id: actor.requestId,
  });
  const productId = change.entity === 'product' ? change.entityId : change.productId;
  if (productId !== undefined) await announceDish(tx, actor, productId, fields);
}
