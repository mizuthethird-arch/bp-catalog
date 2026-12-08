import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export interface Interaction {
  description: string;
  request: { method: 'get' | 'post' | 'put' | 'patch'; path: string; perms?: string[]; body?: unknown };
  response: { status: number; body: unknown };
}

export interface Pact {
  consumer: string;
  interactions: Interaction[];
}

const checkouts = ['.bp-platform', '../bp-platform'];

/** Reads the consumer pacts from the bp-platform checkout: .bp-platform in CI, the sibling repo on a laptop. */
export function loadPacts(): Pact[] {
  const dir = checkouts.map((root) => join(root, 'contracts', 'pacts')).find((path) => existsSync(path));
  if (dir === undefined) throw new Error(`no contracts/pacts in ${checkouts.join(' or ')}`);
  return readdirSync(dir).map((file) => JSON.parse(readFileSync(join(dir, file), 'utf8')) as Pact);
}

const kind = (value: unknown): string => (value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value);

/**
 * Lists where an answer misses what a consumer reads. Values are compared by type only, extra fields are fine,
 * null in the pact asks only for the field, and one example element describes every element of a list.
 */
export function mismatches(expected: unknown, actual: unknown, path = 'body'): string[] {
  if (expected === null) return actual === undefined ? [`${path} is missing`] : [];
  if (kind(expected) !== kind(actual)) return [`${path} is ${kind(actual)}, not ${kind(expected)}`];
  if (Array.isArray(expected)) {
    const items = actual as unknown[];
    if (expected.length === 0) return [];
    if (items.length === 0) return [`${path} is empty`];
    return items.flatMap((item, index) => mismatches(expected[0], item, `${path}[${String(index)}]`));
  }
  if (typeof expected !== 'object') return [];
  const record = actual as Record<string, unknown>;
  return Object.entries(expected).flatMap(([key, value]) => mismatches(value, record[key], `${path}.${key}`));
}
