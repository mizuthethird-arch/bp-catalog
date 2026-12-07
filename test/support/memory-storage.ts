import type { JobLock, PhotoStorage } from '../../src/application/ports.js';

export interface MemoryStorage extends PhotoStorage {
  files: Map<string, Buffer>;
  signed: { key: string; type: string; bytes: number; seconds: number }[];
}

/** A bucket in memory for the tests of the service. The signed URL names the file so a test can "upload" to it. */
export function createMemoryStorage(): MemoryStorage {
  const files = new Map<string, Buffer>();
  const signed: MemoryStorage['signed'] = [];
  return {
    files,
    signed,
    signUpload(key, type, bytes, seconds) {
      signed.push({ key, type, bytes, seconds });
      return Promise.resolve(`https://media.test/bp-media/${key}?X-Amz-Expires=${seconds}`);
    },
    read: (key) => Promise.resolve(files.get(key) ?? null),
    write(key, bytes) {
      files.set(key, bytes);
      return Promise.resolve();
    },
    remove(keys) {
      for (const key of keys) files.delete(key);
      return Promise.resolve();
    },
  };
}

export interface MemoryLock extends JobLock {
  clear(): void;
}

/** A lock that is given once per key, like SET NX. */
export function createMemoryLock(): MemoryLock {
  const taken = new Set<string>();
  return {
    clear: () => taken.clear(),
    acquire(key) {
      if (taken.has(key)) return Promise.resolve(false);
      taken.add(key);
      return Promise.resolve(true);
    },
  };
}
