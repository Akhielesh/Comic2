// @vitest-environment node
// A picked photo leaves without its hidden data (services/photoPrivacy.ts): real JPEG, PNG and WebP files made here with a
// place, a camera, a time and comments in them. The picture is the same to the last pixel and still the right way up.
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { PHOTO_NOT_OPENED, photoDataUrl, withoutHiddenData } from './photoPrivacy';

const HIDDEN = {
  IFD0: { Make: 'Synthcam', Model: 'Model Nine', Copyright: 'Someone Synthetic', DateTime: '2026:01:02 03:04:05' },
  IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '51/1 30/1 3230/100', GPSLongitudeRef: 'W', GPSLongitude: '0/1 7/1 4366/100' }
};
const WORDS = ['Synthcam', 'Model Nine', 'Someone Synthetic', '2026:01:02'];

/** A small picture where every corner differs, so a turn or a lost pixel shows. */
const picture = () => {
  const [w, h] = [48, 32];
  const raw = Buffer.alloc(w * h * 3);
  for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) raw.set([x * 5, y * 7, x > 24 ? 200 : 30], (y * w + x) * 3);
  return sharp(raw, { raw: { width: w, height: h, channels: 3 } });
};
const photo = async (type: 'jpeg' | 'png' | 'webp', orientation = 1, progressive = false) =>
  picture()
    .withMetadata({ orientation, icc: 'p3', exif: HIDDEN as never })
    .toFormat(type, type === 'jpeg' ? { quality: 90, progressive } : {})
    .toBuffer();
const fileOf = (bytes: Uint8Array, type: string) => new File([bytes as BlobPart], 'me.jpg', { type });
const clean = async (bytes: Uint8Array, type: string) => {
  const out = await withoutHiddenData(fileOf(bytes, type));
  expect(out.type).toBe(type);
  return Buffer.from(await out.arrayBuffer());
};
const pixels = (b: Uint8Array) => sharp(b).raw().toBuffer();
const holds = (b: Uint8Array, text: string) => Buffer.from(b).includes(Buffer.from(text, 'latin1'));

describe('withoutHiddenData', () => {
  it('JPEG: the place, camera, owner and time are gone; the pixels, the colours and which way is up stay', async () => {
    for (const [orientation, progressive] of [[1, false], [6, false], [8, true]] as const) {
      const before = await photo('jpeg', orientation, progressive);
      for (const word of WORDS) expect(holds(before, word)).toBe(true);
      const after = await clean(before, 'image/jpeg');
      for (const word of WORDS) expect(holds(after, word)).toBe(false);
      expect(await pixels(after)).toEqual(await pixels(before));
      const [was, now] = [await sharp(before).metadata(), await sharp(after).metadata()];
      expect(now.icc).toEqual(was.icc);
      expect(now.orientation ?? 1).toBe(orientation);
      // Turned as a browser turns it: the same picture.
      expect(await sharp(after).rotate().raw().toBuffer()).toEqual(await sharp(before).rotate().raw().toBuffer());
    }
  });

  it('JPEG: a comment, an editor’s notes and whatever follows the picture stay behind', async () => {
    const before = await photo('jpeg');
    const segment = (marker: number, text: string) => Buffer.concat([Buffer.from([0xff, marker, 0, text.length + 2]), Buffer.from(text, 'latin1')]);
    const crowded = Buffer.concat([before.subarray(0, 2), segment(0xfe, 'my home address'), segment(0xe1, 'http://ns.adobe.com/xap/1.0/\0<rdf creator/>'), segment(0xed, 'Photoshop 3.0\0byline'), before.subarray(2), Buffer.from('ftypmp42 a short film with its own place')]);
    const after = await clean(crowded, 'image/jpeg');
    for (const word of ['my home address', 'rdf creator', 'byline', 'a short film']) expect(holds(after, word)).toBe(false);
    expect(await pixels(after)).toEqual(await pixels(before));
    expect([...after.subarray(-2)]).toEqual([0xff, 0xd9]);
  });

  it('PNG and WebP: the same, with their colours and transparency', async () => {
    for (const type of ['png', 'webp'] as const) {
      const before = await photo(type);
      expect(holds(before, 'Synthcam')).toBe(true);
      const after = await clean(before, `image/${type}`);
      for (const word of WORDS) expect(holds(after, word)).toBe(false);
      expect(await pixels(after)).toEqual(await pixels(before));
      const now = await sharp(after).metadata();
      expect(now.exif).toBeUndefined();
      expect(now.icc).toBeDefined();
      const clear = await sharp({ create: { width: 9, height: 7, channels: 4, background: { r: 9, g: 99, b: 199, alpha: 0.4 } } }).withMetadata({ exif: HIDDEN as never }).toFormat(type).toBuffer();
      const kept = await clean(clear, `image/${type}`);
      expect((await sharp(kept).metadata()).hasAlpha).toBe(true);
      expect(await pixels(kept)).toEqual(await pixels(clear));
    }
  });

  it('is the same file again when there is nothing to take out', async () => {
    const once = await clean(await photo('jpeg', 6), 'image/jpeg');
    expect(await clean(once, 'image/jpeg')).toEqual(once);
  });

  it('an iPhone photo, an AVIF or a TIFF is drawn again, and never sent as it is', async () => {
    const heic = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypheic'), Buffer.from('Synthcam 51.508 N')]);
    const avif = await picture().withMetadata({ exif: HIDDEN as never }).avif().toBuffer();
    const tiff = await picture().withMetadata({ exif: HIDDEN as never }).tiff().toBuffer();
    const drawn = new Blob(['only the picture'], { type: 'image/webp' });
    for (const [bytes, type] of [[heic, 'image/heic'], [heic, ''], [avif, 'image/avif'], [tiff, 'image/tiff']] as const) {
      const file = fileOf(bytes, type);
      expect(await withoutHiddenData(file, async (given) => (given === file ? drawn : null))).toBe(drawn);
      // No browser here to open it: the person is told what to do, and nothing leaves.
      await expect(withoutHiddenData(file)).rejects.toThrow(PHOTO_NOT_OPENED);
      await expect(photoDataUrl(file)).rejects.toThrow(PHOTO_NOT_OPENED);
    }
  });

  it('a GIF, or a file it cannot read, comes back untouched', async () => {
    const whole = await photo('jpeg');
    for (const [bytes, type] of [[whole.subarray(0, whole.length - 40), 'image/jpeg'], [(await photo('png')).subarray(0, 60), 'image/png'], [Buffer.from('GIF89a and the rest of it, long enough'), 'image/gif'], [Buffer.alloc(0), 'image/jpeg']] as const) {
      const file = fileOf(bytes, type);
      expect(await withoutHiddenData(file)).toBe(file);
    }
  });
});

describe('photoDataUrl', () => {
  it('gives the cleaned picture as a data URL', async () => {
    if (typeof FileReader === 'undefined') {
      class Reader {
        result = '';
        onload?: () => void;
        readAsDataURL(blob: Blob) {
          void blob.arrayBuffer().then((b) => {
            this.result = `data:${blob.type};base64,${Buffer.from(b).toString('base64')}`;
            this.onload?.();
          });
        }
      }
      (globalThis as { FileReader?: unknown }).FileReader = Reader;
    }
    const url = await photoDataUrl(fileOf(await photo('jpeg', 6), 'image/jpeg'));
    expect(url.startsWith('data:image/jpeg;base64,')).toBe(true);
    const bytes = Buffer.from(url.split(',')[1], 'base64');
    expect(holds(bytes, 'Synthcam')).toBe(false);
    expect((await sharp(bytes).metadata()).orientation).toBe(6);
  });
});
