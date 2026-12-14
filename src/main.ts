import {
  createAuth,
  createBroker,
  createLogger,
  createPool,
  createRelay,
  createSessionDenylist,
  listenForShutdown,
} from '@barpraza/service-kit';
import { Redis } from 'ioredis';
import { createS3Storage } from './adapters/storage/s3.js';
import { createSharpResizer } from './adapters/images/sharp.js';
import { createValkeyLock } from './adapters/lock/valkey.js';
import { buildApp } from './app.js';
import { createCatalogServices } from './application/services.js';
import { createStockAvailability } from './application/stock-availability.service.js';
import { consumeStock } from './consumers/stock.js';
import { loadCatalogConfig } from './config.js';

const config = loadCatalogConfig();
const logger = createLogger(config.LOG_LEVEL);
const pool = createPool(config);
const broker = createBroker(config.RABBITMQ_URL);
const valkey = new Redis(config.VALKEY_URL, { maxRetriesPerRequest: 1 });
valkey.on('error', (error) => logger.error({ err: error }, 'valkey failed'));
const relay = createRelay({ pool, broker, onError: (error) => logger.error({ err: error }, 'outbox relay failed') });
relay.start();
const stock = await consumeStock({
  broker,
  pool,
  availability: createStockAvailability({ now: () => new Date() }),
  onError: (error) => logger.error({ err: error }, 'stock event failed'),
});

const app = buildApp({
  serviceName: config.SERVICE_NAME,
  pool,
  logger,
  broker,
  services: createCatalogServices({
    pool,
    storage: createS3Storage({
      endpoint: config.S3_ENDPOINT,
      publicEndpoint: config.S3_PUBLIC_ENDPOINT,
      bucket: config.S3_BUCKET,
      accessKeyId: config.S3_ACCESS_KEY_ID,
      secretAccessKey: config.S3_SECRET_ACCESS_KEY,
    }),
    resizer: createSharpResizer(),
    now: () => new Date(),
  }),
  jobLock: createValkeyLock(valkey),
  venueId: config.VENUE_ID,
  auth: createAuth({
    jwksUrl: config.JWKS_URL,
    issuer: config.JWT_ISSUER,
    staffCookie: config.STAFF_COOKIE,
    denylist: createSessionDenylist(valkey),
  }),
  csrf: { allowedOrigins: config.CSRF_ALLOWED_ORIGINS, cookieName: config.CSRF_COOKIE },
});
const server = app.listen(config.PORT, () => {
  logger.info({ port: config.PORT }, 'listening');
});
listenForShutdown({
  server,
  pool,
  logger,
  consumers: [relay, stock, { stop: () => broker.close() }, { stop: async () => valkey.disconnect() }],
});
