import { PROFILE_PHOTO_MAX_BYTES, PROFILE_PHOTO_MAX_SIDE } from '@lk/shared';
import type { FaceInput } from './engine';

export interface PhotoCrop {
  /** Square source area in frame pixels. */
  sx: number;
  sy: number;
  side: number;
  /** Output size (at most 512). */
  outSide: number;
}

/**
 * A square around the face with room for hair and chin (1.8x the face box), kept inside the
 * frame, scaled down to at most 512x512 (PRD Q13).
 */
export function planPhotoCrop(
  box: readonly [number, number, number, number],
  frameWidth: number,
  frameHeight: number,
): PhotoCrop {
  const [x, y, w, h] = box;
  const side = Math.min(Math.round(Math.max(w, h) * 1.8), frameWidth, frameHeight);
  const cx = x + w / 2;
  const cy = y + h / 2;
  const sx = Math.round(Math.min(Math.max(cx - side / 2, 0), frameWidth - side));
  const sy = Math.round(Math.min(Math.max(cy - side / 2, 0), frameHeight - side));
  return { sx, sy, side, outSide: Math.min(side, PROFILE_PHOTO_MAX_SIDE) };
}

/** JPEG qualities tried in order until the photo is under 200 KB. */
export const PHOTO_QUALITIES = [0.85, 0.75, 0.65, 0.5, 0.35] as const;

/** Encodes with falling quality until it fits; throws if even the lowest does not. */
export async function encodeUnderLimit(
  encode: (quality: number) => Promise<Blob>,
  maxBytes = PROFILE_PHOTO_MAX_BYTES,
): Promise<Blob> {
  for (const q of PHOTO_QUALITIES) {
    const blob = await encode(q);
    if (blob.size > 0 && blob.size <= maxBytes) return blob;
  }
  throw new Error('Profile photo too large');
}

/** Base64 without the data: prefix (what the API takes). */
export async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/**
 * The ONE stored image (PRD Q13): the face area of the current frame as a small JPEG. It stays
 * in memory until the employee confirms it; the caller shows it and uploads it only then.
 */
export async function makeProfilePhoto(
  input: FaceInput,
  box: readonly [number, number, number, number],
): Promise<Blob> {
  const width = 'videoWidth' in input ? input.videoWidth : input.width;
  const height = 'videoHeight' in input ? input.videoHeight : input.height;
  const crop = planPhotoCrop(box, width, height);
  const canvas = document.createElement('canvas');
  canvas.width = crop.outSide;
  canvas.height = crop.outSide;
  const g = canvas.getContext('2d');
  if (!g) throw new Error('No 2D canvas');
  g.drawImage(input, crop.sx, crop.sy, crop.side, crop.side, 0, 0, crop.outSide, crop.outSide);
  try {
    return await encodeUnderLimit(
      (q) =>
        new Promise<Blob>((resolve, reject) =>
          canvas.toBlob(
            (b) => (b ? resolve(b) : reject(new Error('JPEG failed'))),
            'image/jpeg',
            q,
          ),
        ),
    );
  } finally {
    // Drop the pixels at once.
    canvas.width = 0;
    canvas.height = 0;
  }
}

/** Brightness and sharpness need the face area as pixels: drawn small, read, then cleared. */
export function readFacePixels(
  input: FaceInput,
  box: readonly [number, number, number, number],
  size = 96,
): { data: Uint8ClampedArray; width: number; height: number } | null {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const g = canvas.getContext('2d', { willReadFrequently: true });
  if (!g) return null;
  const [x, y, w, h] = box;
  g.drawImage(input, x, y, w, h, 0, 0, size, size);
  const data = g.getImageData(0, 0, size, size).data;
  canvas.width = 0;
  canvas.height = 0;
  return { data, width: size, height: size };
}
