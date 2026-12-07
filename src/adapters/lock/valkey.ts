import type { Redis } from 'ioredis';
import type { JobLock } from '../../application/ports.js';

/** A lock in Valkey: SET NX with an expiry, so a crashed run never blocks the next night. */
export function createValkeyLock(valkey: Pick<Redis, 'set'>): JobLock {
  return {
    async acquire(key, seconds) {
      return (await valkey.set(key, '1', 'EX', seconds, 'NX')) === 'OK';
    },
  };
}
