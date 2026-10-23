import { describe, expect, it } from 'vitest';
import { testJpeg } from '../test/face-fixtures';
import { checkProfileJpeg, stripJpegMetadata } from './jpeg';

describe('checkProfileJpeg', () => {
  it('accepts a small JPEG and reads its size', () => {
    expect(checkProfileJpeg(testJpeg(320, 240))).toEqual({ ok: true, width: 320, height: 240 });
    expect(checkProfileJpeg(testJpeg(512, 512))).toMatchObject({ ok: true });
  });

  it('refuses a picture larger than 512x512', () => {
    expect(checkProfileJpeg(testJpeg(513, 300))).toEqual({ ok: false, problem: 'dimensions' });
    expect(checkProfileJpeg(testJpeg(300, 640))).toEqual({ ok: false, problem: 'dimensions' });
  });

  it('refuses empty data and more than 200 KB', () => {
    expect(checkProfileJpeg(new Uint8Array())).toEqual({ ok: false, problem: 'size' });
    expect(checkProfileJpeg(testJpeg(100, 100, 210 * 1024))).toEqual({
      ok: false,
      problem: 'size',
    });
  });

  it('refuses other formats and cut-off files', () => {
    const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
    expect(checkProfileJpeg(png)).toMatchObject({ ok: false, problem: 'not_jpeg' });
    const full = testJpeg(100, 100);
    expect(checkProfileJpeg(full.subarray(0, full.length - 1))).toMatchObject({ ok: false });
    // No frame header before the image data.
    expect(checkProfileJpeg(Uint8Array.from([0xff, 0xd8, 0xff, 0xda, 0, 2, 0xff, 0xd9]))).toEqual({
      ok: false,
      problem: 'not_jpeg',
    });
  });

  it('refuses a segment length that runs past the end', () => {
    const bad = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0xff, 0xff, 0xff, 0xd9]);
    expect(checkProfileJpeg(bad)).toEqual({ ok: false, problem: 'not_jpeg' });
  });

  it('strips EXIF and comments but keeps the picture', () => {
    const plain = testJpeg(100, 80);
    const exif = [0xff, 0xe1, 0x00, 0x08, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00];
    const comment = [0xff, 0xfe, 0x00, 0x05, 0x47, 0x50, 0x53];
    // SOI | APP1 (EXIF) | COM | the rest of the plain file.
    const withMeta = Uint8Array.from([0xff, 0xd8, ...exif, ...comment, ...plain.subarray(2)]);
    expect(checkProfileJpeg(withMeta)).toMatchObject({ ok: true });
    const stripped = stripJpegMetadata(withMeta);
    expect(stripped.equals(Buffer.from(plain))).toBe(true);
    expect(checkProfileJpeg(stripped)).toEqual({ ok: true, width: 100, height: 80 });
  });
});
