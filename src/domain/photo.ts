export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;

export type PhotoType = (typeof PHOTO_TYPES)[number];

/** The biggest photo the owner can upload, in bytes. */
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

/** How long a signed upload URL works, in seconds. */
export const UPLOAD_URL_SECONDS = 600;

/** The widths of the two copies the menu uses: the dish page and the list. */
export const PHOTO_WIDTHS = { large: 1200, thumb: 400 } as const;

/** A photo upload that was never confirmed is removed after this many hours. */
export const UNCONFIRMED_PHOTO_HOURS = 24;

const SIGNATURES: Record<PhotoType, (bytes: Buffer) => boolean> = {
  'image/jpeg': (bytes) => bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])),
  'image/png': (bytes) => bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  'image/webp': (bytes) =>
    bytes.subarray(0, 4).equals(Buffer.from('RIFF')) && bytes.subarray(8, 12).equals(Buffer.from('WEBP')),
};

/** True when the first bytes are the signature of the type the upload claims, so no file is read as another type. */
export const matchesPhotoType = (type: PhotoType, bytes: Buffer): boolean => SIGNATURES[type](bytes);

/** The folder of a photo in the bucket and the paths of its files. */
export const photoFolder = (productId: string, mediaId: string): string => `products/${productId}/${mediaId}`;
export const originalKey = (folder: string): string => `${folder}/original`;
export const largeKey = (folder: string): string => `${folder}/${PHOTO_WIDTHS.large}.webp`;
export const thumbKey = (folder: string): string => `${folder}/${PHOTO_WIDTHS.thumb}.webp`;

/** The public address of a file in the bucket. Caddy serves /media from the bucket. */
export const mediaUrl = (key: string): string => `/media/${key}`;
