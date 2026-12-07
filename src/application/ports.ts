import type { PhotoType } from '../domain/photo.js';

/** Where the photos live: an S3 bucket in the platform. */
export interface PhotoStorage {
  /** A URL that takes one PUT of a file of this type and size until the seconds pass. */
  signUpload(key: string, type: PhotoType, bytes: number, seconds: number): Promise<string>;
  /** The bytes of a file, or null when there is no such file. */
  read(key: string): Promise<Buffer | null>;
  write(key: string, bytes: Buffer, type: string): Promise<void>;
  /** Removes the files. A file that does not exist is not an error. */
  remove(keys: string[]): Promise<void>;
}

export interface ResizedPhoto {
  large: Buffer;
  thumb: Buffer;
  width: number;
  height: number;
}

/** Turns an upload into the two WebP copies the menu uses, without the EXIF data of the original. */
export interface PhotoResizer {
  /** Null when the bytes are not an image that can be decoded. */
  resize(bytes: Buffer): Promise<ResizedPhoto | null>;
}

/** Lets one instance at a time run a job. */
export interface JobLock {
  /** True when this caller got the lock for the key. It frees itself after the seconds. */
  acquire(key: string, seconds: number): Promise<boolean>;
}
