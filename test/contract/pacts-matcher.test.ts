import { describe, expect, it } from 'vitest';
import { mismatches } from '../support/pacts.js';

describe('mismatches', () => {
  it('accepts extra fields, other values and any value for a null example', () => {
    expect(mismatches({ a: '', b: null }, { a: 'x', b: 3, c: true })).toEqual([]);
  });

  it('reports a missing field, also one the pact shows as null', () => {
    expect(mismatches({ a: '', b: null }, {})).toEqual(['body.a is undefined, not string', 'body.b is missing']);
  });

  it('reports a changed type', () => {
    expect(mismatches({ price_cents: 0 }, { price_cents: '9,00' })).toEqual(['body.price_cents is string, not number']);
  });

  it('checks every element of a list against the example and refuses an empty list', () => {
    expect(mismatches({ list: [{ id: '' }] }, { list: [{ id: 'a' }, {}] })).toEqual([
      'body.list[1].id is undefined, not string',
    ]);
    expect(mismatches({ list: [''] }, { list: [] })).toEqual(['body.list is empty']);
    expect(mismatches({ list: [] }, { list: [] })).toEqual([]);
  });
});
