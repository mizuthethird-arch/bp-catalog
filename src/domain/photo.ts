export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;

export type PhotoType = (typeof PHOTO_TYPES)[number];

/** One photo per dish, at most 1 MB, so the upload and the menu stay light. */
export const MAX_PHOTO_BYTES = 1024 * 1024;

const SIGNATURES: Record<PhotoType, (bytes: Buffer) => boolean> = {
  'image/jpeg': (bytes) => bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])),
  'image/png': (bytes) => bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  'image/webp': (bytes) =>
    bytes.subarray(0, 4).equals(Buffer.from('RIFF')) && bytes.subarray(8, 12).equals(Buffer.from('WEBP')),
};

export const isPhotoType = (value: string | undefined): value is PhotoType =>
  (PHOTO_TYPES as readonly (string | undefined)[]).includes(value);

/** True when the first bytes are the signature of the type the upload claims, so no file is served as another type. */
export const matchesPhotoType = (type: PhotoType, bytes: Buffer): boolean => SIGNATURES[type](bytes);
