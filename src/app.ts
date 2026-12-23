import { createService, pingBroker, pingDb, type Broker, type DbPool } from '@barpraza/service-kit';
import type { Express } from 'express';
import type { Logger } from 'pino';
import { registerCategoryRoutes } from './http/categories.js';
import { registerFeatureWriteRoutes } from './http/feature-writes.js';
import type { RouteDeps } from './http/deps.js';
import { registerInternalDescriptionRoutes } from './http/internal-descriptions.js';
import { registerJobRoutes } from './http/jobs.js';
import { registerMediaRoutes } from './http/media.js';
import { registerMenuRoutes } from './http/menu.js';
import { registerModifierRoutes } from './http/modifiers.js';
import { registerPriceRuleRoutes } from './http/price-rules.js';
import { registerProductWriteRoutes } from './http/product-writes.js';
import { registerProductRoutes } from './http/products.js';

export interface AppDeps extends RouteDeps {
  serviceName: string;
  pool: DbPool;
  logger: Logger;
  broker: Broker;
}

/** Builds bp-catalog: the health routes of service-kit (/readyz checks MySQL and RabbitMQ) and the catalog routes. */
export function buildApp(deps: AppDeps): Express {
  return createService({
    serviceName: deps.serviceName,
    logger: deps.logger,
    ping: () => pingDb(deps.pool),
    pingBroker: () => pingBroker(deps.broker),
    routes: (app) => {
      registerProductRoutes(app, deps);
      registerCategoryRoutes(app, deps);
      registerProductWriteRoutes(app, deps);
      registerModifierRoutes(app, deps);
      registerPriceRuleRoutes(app, deps);
      registerMenuRoutes(app, deps);
      registerMediaRoutes(app, deps);
      registerFeatureWriteRoutes(app, deps);
      registerJobRoutes(app, deps);
      registerInternalDescriptionRoutes(app, deps);
    },
  });
}
