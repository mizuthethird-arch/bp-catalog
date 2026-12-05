import { createPool, loadConfig } from '@barpraza/service-kit';
import { z } from 'zod';
import { seedDemoMenu } from '../src/infrastructure/demo-menu.js';

const config = loadConfig({ VENUE_ID: z.string().min(1) });
if (config.NODE_ENV === 'production') throw new Error('The seed refuses to run in production');
const pool = createPool(config);
await seedDemoMenu(pool, config.VENUE_ID);
await pool.end();
