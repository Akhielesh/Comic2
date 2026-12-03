// refs.md §9 client: prepareImageFile — sha256 of the ORIGINAL bytes, downscale ≤ 2048, never larger
// than the original, a 15 MB phone JPEG is accepted (regression: the composer rejected > 10 MB BEFORE
// shrinking), > 40 MB / unsafe SVG / too-small refused with friendly copy, HEIC decode failure is honest.
import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { REF_LIMITS } from '../../../shared/comic/refs';
import { HEIC_HELP, ftypKind, isHeicFile } from './heic';
import { ACCEPT_ATTR, PrepareError, captureRanks, exifTakenAt, fitEdge, prepareImageFile, quickReject, sha256Hex16, type DecodedImage, type PrepareDeps } from './downscale';
import { MAX_SVG_BYTES } from './staticSvg';

const JPEG_HEAD = [0xff, 0xd8, 0xff, 0xe0];
const bytesOf = (size: number, head: number[] = JPEG_HEAD): Uint8Array => {
  const bytes = new Uint8Array(size);
  bytes.set(head.slice(0, size));
  for (let i = head.length; i < Math.min(size, 4096); i += 1) bytes[i] = (i * 31) & 0xff;
  return bytes;
};
const fileOf = (size: number, name: string, type: string, head: number[] = JPEG_HEAD): File => new File([bytesOf(size, head)], name, { type });
const decoded = (width: number, height: number): DecodedImage => ({ width, height, source: {} as CanvasImageSource, close: vi.fn() });
const deps = (w: number, h: number, outBytes = 400_000): PrepareDeps & { encode: ReturnType<typeof vi.fn> } => ({
  decode: vi.fn(async () => decoded(w, h)),
  encode: vi.fn(async (_img, tw: number, th: number, type: string) => new Blob([new Uint8Array(outBytes)], { type })),
  digest: async (b: ArrayBuffer) => {
    const h2 = createHash('sha256').update(Buffer.from(b)).digest();
    return h2.buffer.slice(h2.byteOffset, h2.byteOffset + h2.byteLength);
  }
});

describe('prepareImageFile', () => {
  it('a 15 MB 48 MP phone JPEG is accepted and shrunk to ≤ 2048 WebP, hashed from the ORIGINAL bytes', async () => {
    const file = fileOf(15 * 1024 * 1024, 'IMG_2041.JPG', 'image/jpeg');
    const d = deps(8000, 6000);
    const out = await prepareImageFile(file, d);
    expect(out).toMatchObject({ w: 2048, h: 1536, mimeType: 'image/webp', name: 'IMG_2041.JPG', sourceBytes: file.size });
    expect(d.encode).toHaveBeenCalledWith(expect.anything(), 2048, 1536, 'image/webp', 0.9);
    const want = createHash('sha256').update(bytesOf(15 * 1024 * 1024)).digest('hex').slice(0, 16);
    expect(out.hash).toBe(want);
    expect(out.bytes).toBeLessThanOrEqual(REF_LIMITS.maxUploadBytes);
  });

  it('never larger than the original: a small, right-sized image is sent as is', async () => {
    const small = fileOf(200_000, 'tiny.png', 'image/png', [0x89, 0x50, 0x4e, 0x47]);
    const d = deps(800, 600);
    const out = await prepareImageFile(small, d);
    expect(out.blob).toBe(small);
    expect(d.encode).not.toHaveBeenCalled();
    // Bigger than the send-as-is threshold but the re-encode came out larger: keep the original.
    const mid = fileOf(2_000_000, 'mid.webp', 'image/webp', [0x52, 0x49, 0x46, 0x46]);
    const out2 = await prepareImageFile(mid, deps(1600, 1200, 3_000_000));
    expect(out2.blob).toBe(mid);
  });

  it('falls back to JPEG when the browser cannot encode WebP', async () => {
    const d = deps(4000, 3000);
    d.encode.mockImplementationOnce(async () => null);
    const out = await prepareImageFile(fileOf(5_000_000, 'a.jpg', 'image/jpeg'), d);
    expect(out.mimeType).toBe('image/jpeg');
  });

  it('refuses honestly: over 40 MB, invalid SVG/HTML, empty, too small, undecodable', async () => {
    const big = fileOf(REF_LIMITS.maxSourceBytes + 1, 'huge.jpg', 'image/jpeg');
    await expect(prepareImageFile(big, deps(9000, 9000))).rejects.toMatchObject({ code: 'too_big', message: 'That photo is over 40 MB — choose a smaller one.' });
    await expect(prepareImageFile(new File(['<svg/>'], 'x.svg', { type: 'image/svg+xml' }), deps(10, 10))).rejects.toMatchObject({ code: 'svg' });
    await expect(prepareImageFile(new File(['<html>'], 'x.html', { type: 'text/html' }), deps(10, 10))).rejects.toMatchObject({ code: 'type' });
    await expect(prepareImageFile(new File([], 'empty.jpg', { type: 'image/jpeg' }), deps(10, 10))).rejects.toMatchObject({ code: 'empty' });
    await expect(prepareImageFile(fileOf(5000, 'icon.png', 'image/png'), deps(100, 64))).rejects.toMatchObject({ code: 'too_small', message: expect.stringMatching(/under 128 px/) });
    const broken: PrepareDeps = { ...deps(10, 10), decode: async () => Promise.reject(new Error('nope')) };
    await expect(prepareImageFile(fileOf(5000, 'a.jpg', 'image/jpeg'), broken)).rejects.toMatchObject({ code: 'decode' });
  });

  it('GIF and AVIF are accepted (first frame / decoded by the browser)', async () => {
    await expect(prepareImageFile(fileOf(3_000_000, 'cat.gif', 'image/gif', [0x47, 0x49, 0x46, 0x38]), deps(500, 400))).resolves.toMatchObject({ w: 500, h: 400 });
    await expect(prepareImageFile(fileOf(3_000_000, 'cat.avif', 'image/avif'), deps(3000, 2000))).resolves.toMatchObject({ w: 2048, h: 1365 });
    expect(ACCEPT_ATTR.split(',')).toEqual(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif', 'image/svg+xml', '.svg']);
    expect(ACCEPT_ATTR).not.toMatch(/heic/);
  });

  it('decodes a bounded SVG image and uses PNG when WebP is unavailable to preserve transparency', async () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 16"><rect width="16" height="16" fill="#c00"/></svg>';
    const file = new File([svg], 'sticker.SVG', { type: 'application/octet-stream' });
    const d = deps(2048, 1024);
    d.encode.mockImplementationOnce(async () => null);
    const out = await prepareImageFile(file, d);
    expect(out).toMatchObject({ mimeType: 'image/png', w: 2048, h: 1024, sourceBytes: file.size, hash: createHash('sha256').update(svg).digest('hex').slice(0, 16) });
    expect(out.blob).not.toBe(file);
    expect(d.decode).toHaveBeenCalledWith(expect.objectContaining({ type: 'image/svg+xml' }));
    expect(d.encode.mock.calls.map(([, , , type]) => type)).toEqual(['image/webp', 'image/png']);
  });
});

describe('HEIC, honestly', () => {
  const heicHead = [0, 0, 0, 24, ...Array.from('ftypheic').map((c) => c.charCodeAt(0)), 0, 0, 0, 0, ...Array.from('mif1heic').map((c) => c.charCodeAt(0))];
  const avifHead = [0, 0, 0, 24, ...Array.from('ftypavif').map((c) => c.charCodeAt(0)), 0, 0, 0, 0, ...Array.from('mif1avif').map((c) => c.charCodeAt(0))];

  it('detects HEIC by type, name or bytes (and tells AVIF apart)', async () => {
    expect(ftypKind(new Uint8Array(heicHead))).toBe('heic');
    expect(ftypKind(new Uint8Array(avifHead))).toBe('avif');
    expect(await isHeicFile(fileOf(100, 'IMG_1.HEIC', ''))).toBe(true);
    expect(await isHeicFile(fileOf(100, 'blob', '', heicHead))).toBe(true);
    expect(await isHeicFile(fileOf(100, 'x.avif', '', avifHead))).toBe(false);
  });

  it('a browser that decodes HEIC converts it to WebP; one that cannot says exactly what to do', async () => {
    const heic = fileOf(3_000_000, 'IMG_9.heic', 'image/heic', heicHead);
    await expect(prepareImageFile(heic, deps(4032, 3024))).resolves.toMatchObject({ mimeType: 'image/webp', w: 2048, h: 1536 });
    const cannot: PrepareDeps = { ...deps(1, 1), decode: async () => Promise.reject(new Error('unsupported')) };
    const err = await prepareImageFile(heic, cannot).catch((e) => e);
    expect(err).toBeInstanceOf(PrepareError);
    expect(err).toMatchObject({ code: 'heic', message: HEIC_HELP });
  });
});

describe('helpers', () => {
  it('fitEdge never enlarges', () => {
    expect(fitEdge(800, 600)).toEqual({ w: 800, h: 600 });
    expect(fitEdge(3000, 6000)).toEqual({ w: 1024, h: 2048 });
  });

  it('quickReject pre-checks without decoding', async () => {
    expect(await quickReject(fileOf(10, 'x.svg', 'image/svg+xml'))).toBeNull();
    expect(await quickReject(fileOf(MAX_SVG_BYTES + 1, 'x.svg', 'image/svg+xml'))).toMatch(/over 1 MB/);
    expect(await quickReject(fileOf(REF_LIMITS.maxSourceBytes + 1, 'big.jpg', 'image/jpeg'))).toMatch(/over 40 MB/);
    expect(await quickReject(fileOf(10, 'ok.jpg', 'image/jpeg'))).toBeNull();
  });

  it('sha256Hex16 degrades to undefined without WebCrypto', async () => {
    expect(await sha256Hex16(new Blob(['x']), async () => Promise.reject(new Error('no crypto')))).toBeUndefined();
  });
});

describe('a handmade book’s photos', () => {
  /** A JPEG whose EXIF holds DateTimeOriginal (synthetic; big-endian TIFF). */
  const jpegTakenAt = (when: string, extra = 4096): Uint8Array => {
    const enc = new TextEncoder();
    const tiff: number[] = [];
    const u16 = (v: number) => tiff.push((v >> 8) & 255, v & 255);
    const u32 = (v: number) => tiff.push((v >>> 24) & 255, (v >> 16) & 255, (v >> 8) & 255, v & 255);
    tiff.push(0x4d, 0x4d); // MM
    u16(42);
    u32(8); // IFD0 at 8
    u16(1); // one entry: the Exif IFD pointer
    u16(0x8769);
    u16(4);
    u32(1);
    u32(26); // Exif IFD at 26
    u32(0); // no next IFD
    u16(1); // Exif IFD: one entry, DateTimeOriginal
    u16(0x9003);
    u16(2);
    u32(20);
    u32(44); // string at 44
    u32(0);
    tiff.push(...enc.encode(`${when}\0`));
    const app1 = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff];
    const len = app1.length + 2;
    const head = [0xff, 0xd8, 0xff, 0xe1, (len >> 8) & 255, len & 255, ...app1, 0xff, 0xda, 0, 2];
    const out = new Uint8Array(head.length + extra);
    out.set(head);
    return out;
  };

  it('is always re-encoded at up to 3072 px, so no original byte (EXIF, GPS, the time) leaves the phone', async () => {
    // A small JPEG that would otherwise be sent as it is.
    const small = new File([jpegTakenAt('2026:05:04 10:11:12', 200_000)], 'page.jpg', { type: 'image/jpeg' });
    const asIs = await prepareImageFile(small, deps(1200, 1600));
    expect(asIs.blob).toBe(small);
    const d = deps(1200, 1600);
    const out = await prepareImageFile(small, d, { maxEdge: 3072, alwaysReencode: true, captureTime: true });
    expect(out.blob).not.toBe(small);
    expect(d.encode).toHaveBeenCalledWith(expect.anything(), 1200, 1600, 'image/webp', 0.92);
    expect(out.takenAt).toBe(Date.UTC(2026, 4, 4, 10, 11, 12));
    const big = await prepareImageFile(fileOf(9_000_000, 'IMG.JPG', 'image/jpeg'), deps(6000, 8000), { maxEdge: 3072, alwaysReencode: true });
    expect([big.w, big.h]).toEqual([2304, 3072]);
    // Any other edge asked for is the ordinary 2048.
    const other = await prepareImageFile(fileOf(9_000_000, 'IMG.JPG', 'image/jpeg'), deps(6000, 8000), { maxEdge: 9999 });
    expect([other.w, other.h]).toEqual([1536, 2048]);
  });

  it('turns capture times into ranks only (untimed photos keep their picked order, last)', async () => {
    expect(await exifTakenAt(new Blob([jpegTakenAt('2026:01:02 03:04:05')]))).toBe(Date.UTC(2026, 0, 2, 3, 4, 5));
    expect(await exifTakenAt(new Blob([bytesOf(2000)]))).toBeUndefined();
    expect(captureRanks([{ takenAt: 30 }, {}, { takenAt: 10 }, { takenAt: 20 }])).toEqual([2, 3, 0, 1]);
  });
});
