import { FACE_DESCRIPTOR_LENGTH, FACE_MODEL_VERSION, type FaceTemplate } from '@lk/shared';

/** Small seeded generator (mulberry32), so test faces are random but repeatable. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296 - 0.5;
  };
}

/**
 * A face descriptor for tests: a different `seed` gives a different "person" (normalised
 * distance about 1.4), `jitter` a slightly different photo of the same one.
 */
export function testDescriptor(seed: number, jitter = 0): number[] {
  const face = seeded(seed * 7919 + 1);
  const noise = seeded(seed * 104729 + 17);
  return Array.from({ length: FACE_DESCRIPTOR_LENGTH }, () => face() + jitter * noise());
}

export function testTemplate(seed: number, looks = 1): FaceTemplate {
  return {
    modelVersion: FACE_MODEL_VERSION,
    descriptors: Array.from({ length: looks }, (_, i) => testDescriptor(seed + i * 100)),
  };
}

/**
 * The smallest structure the server's JPEG check reads: SOI, APP0, SOF0 with the size, a scan
 * with `padTo` bytes of filler, EOI. Not a picture a viewer can show, which is fine here.
 */
export function testJpeg(width: number, height: number, padTo = 0): Uint8Array {
  const head = [
    0xff,
    0xd8, // SOI
    0xff,
    0xe0,
    0x00,
    0x10,
    0x4a,
    0x46,
    0x49,
    0x46,
    0x00,
    0x01,
    0x01,
    0x00,
    0x00,
    0x01,
    0x00,
    0x01,
    0x00,
    0x00, // APP0 JFIF
    0xff,
    0xc0,
    0x00,
    0x0b,
    0x08,
    height >> 8,
    height & 0xff,
    width >> 8,
    width & 0xff,
    0x01,
    0x01,
    0x11,
    0x00, // SOF0
    0xff,
    0xda,
    0x00,
    0x08,
    0x01,
    0x01,
    0x00,
    0x00,
    0x3f,
    0x00, // SOS
  ];
  const filler = Math.max(4, padTo - head.length - 2);
  return Uint8Array.from([...head, ...new Array<number>(filler).fill(0x55), 0xff, 0xd9]);
}

export function testPhotoBase64(width = 256, height = 256): string {
  return Buffer.from(testJpeg(width, height)).toString('base64');
}
