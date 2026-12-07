import sharp from 'sharp';
import type { PhotoResizer } from '../../application/ports.js';
import { PHOTO_WIDTHS } from '../../domain/photo.js';

/** A photo in WebP of the width asked for. It is never made bigger, and sharp drops the EXIF data. */
const copyOf = (bytes: Buffer, width: number): Promise<Buffer> =>
  sharp(bytes).rotate().resize({ width, withoutEnlargement: true }).webp().toBuffer();

/** Resizes uploads with sharp. */
export function createSharpResizer(): PhotoResizer {
  return {
    async resize(bytes) {
      try {
        const large = await copyOf(bytes, PHOTO_WIDTHS.large);
        const thumb = await copyOf(bytes, PHOTO_WIDTHS.thumb);
        const size = await sharp(large).metadata();
        return { large, thumb, width: Number(size.width), height: Number(size.height) };
      } catch {
        return null;
      }
    },
  };
}
