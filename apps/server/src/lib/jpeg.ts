import { PROFILE_PHOTO_MAX_BYTES, PROFILE_PHOTO_MAX_SIDE } from '@lk/shared';

/** Start-of-frame markers (baseline, extended, progressive, lossless ...); not DHT/JPG/DAC. */
const SOF_MARKERS = new Set([
  0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf,
]);

export type JpegCheck =
  | { ok: true; width: number; height: number }
  | { ok: false; problem: 'size' | 'not_jpeg' | 'dimensions' };

/**
 * Checks that the profile photo (PRD Q13) is a JPEG of at most 512x512 and 200 KB, without
 * decoding it: SOI at the start, EOI at the end, and the frame size from the first SOF segment.
 */
export function checkProfileJpeg(bytes: Uint8Array): JpegCheck {
  if (bytes.length === 0 || bytes.length > PROFILE_PHOTO_MAX_BYTES) {
    return { ok: false, problem: 'size' };
  }
  const n = bytes.length;
  if (n < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return { ok: false, problem: 'not_jpeg' };
  if (bytes[n - 2] !== 0xff || bytes[n - 1] !== 0xd9) return { ok: false, problem: 'not_jpeg' };

  let i = 2;
  while (i + 4 <= n) {
    if (bytes[i] !== 0xff) return { ok: false, problem: 'not_jpeg' };
    const marker = bytes[i + 1] ?? 0;
    // Fill bytes and stand-alone markers carry no length.
    if (marker === 0xff) {
      i += 1;
      continue;
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      i += 2;
      continue;
    }
    if (marker === 0xd9 || marker === 0xda) break; // end of image, or entropy data before any SOF
    const length = ((bytes[i + 2] ?? 0) << 8) | (bytes[i + 3] ?? 0);
    if (length < 2 || i + 2 + length > n) return { ok: false, problem: 'not_jpeg' };
    if (SOF_MARKERS.has(marker)) {
      if (length < 7) return { ok: false, problem: 'not_jpeg' };
      const height = ((bytes[i + 5] ?? 0) << 8) | (bytes[i + 6] ?? 0);
      const width = ((bytes[i + 7] ?? 0) << 8) | (bytes[i + 8] ?? 0);
      if (width === 0 || height === 0) return { ok: false, problem: 'not_jpeg' };
      if (width > PROFILE_PHOTO_MAX_SIDE || height > PROFILE_PHOTO_MAX_SIDE) {
        return { ok: false, problem: 'dimensions' };
      }
      return { ok: true, width, height };
    }
    i += 2 + length;
  }
  return { ok: false, problem: 'not_jpeg' };
}

/**
 * A copy without APP1-APP15 and comment segments (EXIF with GPS or the camera model, embedded
 * thumbnails, any other data riding along). Call only after `checkProfileJpeg` passed.
 */
export function stripJpegMetadata(bytes: Uint8Array): Buffer {
  const parts: Uint8Array[] = [bytes.subarray(0, 2)];
  let i = 2;
  while (i + 4 <= bytes.length) {
    const marker = bytes[i + 1] ?? 0;
    if (marker === 0xff) {
      i += 1;
      continue;
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      parts.push(bytes.subarray(i, i + 2));
      i += 2;
      continue;
    }
    if (marker === 0xda || marker === 0xd9) break; // image data (and the end) copied as is
    const length = ((bytes[i + 2] ?? 0) << 8) | (bytes[i + 3] ?? 0);
    const metadata = (marker >= 0xe1 && marker <= 0xef) || marker === 0xfe;
    if (!metadata) parts.push(bytes.subarray(i, i + 2 + length));
    i += 2 + length;
  }
  parts.push(bytes.subarray(i));
  return Buffer.concat(parts);
}
