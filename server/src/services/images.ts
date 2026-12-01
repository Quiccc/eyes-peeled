import sharp from 'sharp';

import { badRequest } from '../lib/errors';
import { isJpeg } from '../lib/upload';

/**
 * Re-encodes every uploaded picture before it is stored, checked or shown: a file that isn't a
 * real image is refused, metadata (EXIF, GPS, ICC, comments) is dropped, and only the pixels survive.
 * So nothing a modified client sends reaches the disk, Claude or other players as-is.
 */
export type ImageNormalizer = {
  /** A clean JPEG no larger than `maxSide` on its longest edge. Throws a 400 for anything that isn't a decodable image. */
  normalize(image: Buffer, opts: { maxSide: number }): Promise<Buffer>;
};

/** Larger inputs are refused before decoding (a 3.75 MB upload can't honestly be bigger). */
const MAX_INPUT_PIXELS = 50_000_000;

const notAnImage = () => badRequest('The photo must be a JPEG.');

export function sharpNormalizer(): ImageNormalizer {
  return {
    async normalize(image, { maxSide }) {
      if (!isJpeg(image)) throw notAnImage();
      try {
        return await sharp(image, { failOn: 'error', limitInputPixels: MAX_INPUT_PIXELS })
          .rotate() // apply the EXIF orientation before it is dropped
          .resize({ width: maxSide, height: maxSide, fit: 'inside', withoutEnlargement: true })
          .jpeg({ quality: 85 })
          .toBuffer();
      } catch {
        throw notAnImage();
      }
    },
  };
}

/** Tests: accept anything with JPEG magic bytes, unchanged (fixtures aren't real images). */
export function passthroughNormalizer(): ImageNormalizer {
  return {
    async normalize(image) {
      if (!isJpeg(image)) throw notAnImage();
      return image;
    },
  };
}
