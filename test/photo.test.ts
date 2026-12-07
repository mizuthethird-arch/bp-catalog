import { describe, expect, it } from 'vitest';
import { largeKey, matchesPhotoType, originalKey, photoFolder, thumbKey } from '../src/domain/photo.js';

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0]);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.from([1, 0, 0, 0]), Buffer.from('WEBP')]);
const WAVE = Buffer.concat([Buffer.from('RIFF'), Buffer.from([1, 0, 0, 0]), Buffer.from('WAVE')]);

describe('matchesPhotoType', () => {
  it.each([
    ['image/jpeg', JPEG, true],
    ['image/png', PNG, true],
    ['image/webp', WEBP, true],
    ['image/jpeg', PNG, false],
    ['image/png', JPEG, false],
    ['image/webp', WAVE, false],
    ['image/webp', Buffer.from('RIFF'), false],
    ['image/jpeg', Buffer.alloc(0), false],
  ] as const)('%s with these bytes is %s', (type, bytes, expected) => {
    expect(matchesPhotoType(type, bytes)).toBe(expected);
  });
});

describe('photo keys', () => {
  it('keeps the original and the two copies of a photo in one folder', () => {
    const folder = photoFolder('p1', 'm1');
    expect([originalKey(folder), largeKey(folder), thumbKey(folder)]).toEqual([
      'products/p1/m1/original',
      'products/p1/m1/1200.webp',
      'products/p1/m1/400.webp',
    ]);
  });
});
