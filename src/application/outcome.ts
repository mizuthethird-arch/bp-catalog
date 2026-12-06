/** The result of a catalog write: the value, a missing row, or a change the rules refuse with a fixed message. */
export type Outcome<T> =
  | { kind: 'ok'; value: T }
  | { kind: 'not_found' }
  | { kind: 'invalid'; message: string }
  | { kind: 'conflict'; code: string; message: string };

export const ok = <T>(value: T): Outcome<T> => ({ kind: 'ok', value });

export const notFound = (): Outcome<never> => ({ kind: 'not_found' });

export const invalid = (message: string): Outcome<never> => ({ kind: 'invalid', message });

export const conflict = (code: string, message: string): Outcome<never> => ({ kind: 'conflict', code, message });
