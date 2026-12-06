// @vitest-environment node
// The Studio Originals as looks (STY-5): each kit's numbers (shared/comic/originalStyles.data.ts) were measured from the
// bundled pages by scripts/ops/originalStyleKits.ts. This reads the same pages (read only; nothing is fetched), checks
// each page's sha256 and the book's title, cuts every crop the way adoption cuts it and re-measures it, so a changed
// page, a moved box or a change to the measures cannot leave a kit reading stale numbers. A page whose hash does not
// match is refused (fail closed).
import { mkdtemp, readFile, rm, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { KIT_CROP_MIN_PX, KIT_KEYS, ORIGINAL_STYLE_KITS } from '../../../../shared/comic/originalStyles.js';
import { STYLE_MEASURES } from '../../../../shared/comic/style/fingerprint.js';
import { originalsRoot, sha256 } from './book.js';
import { KitPageMismatch, cropRect, cutKitCrop, kitPagePath, measureKitCrop, readKitPage } from './kits.js';

/** The data file stores the measures as measured; a fresh measure of the same bytes matches to the last place. */
const CLOSE = 1e-9;
const root = originalsRoot();

describe('each kit against its bundled pages', () => {
  it.each(KIT_KEYS)('%s: the title is the book’s, every page hash matches, every crop re-measures the same', async (key) => {
    const kit = ORIGINAL_STYLE_KITS[key];
    const book = JSON.parse(await readFile(path.join(root, key, 'book.json'), 'utf8')) as { title: string; rating?: string };
    expect(kit.title).toBe(book.title);
    expect(book.rating).toBe('PG');
    for (const crop of kit.crops) {
      const bytes = await readKitPage(root, key, crop);
      expect(sha256(bytes)).toBe(crop.sha256);
      const cut = await cutKitCrop(bytes, crop.box);
      expect([cut.w, cut.h], `${key} p${crop.page}`).toEqual([crop.w, crop.h]);
      expect(Math.max(cut.w, cut.h)).toBeGreaterThanOrEqual(KIT_CROP_MIN_PX);
      expect(cut.mime).toBe('image/webp');
      const fp = await measureKitCrop(cut.buffer);
      for (const m of STYLE_MEASURES) expect(Math.abs(fp[m] - crop.fp[m]), `${key} p${crop.page} ${m}`).toBeLessThanOrEqual(CLOSE);
      expect(fp.palette).toEqual(crop.fp.palette);
    }
  }, 60_000);
});

describe('reading a page fails closed', () => {
  const dirs: string[] = [];
  afterAll(async () => {
    await Promise.all(dirs.map((d) => rm(d, { recursive: true, force: true })));
  });

  it('a changed or missing page is refused; nothing is cut from it', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'kits-'));
    dirs.push(dir);
    const crop = ORIGINAL_STYLE_KITS.harbor.crops[0];
    await mkdir(path.join(dir, 'harbor'), { recursive: true });
    await writeFile(kitPagePath(dir, 'harbor', crop.page), Buffer.from('not the page'));
    await expect(readKitPage(dir, 'harbor', crop)).rejects.toBeInstanceOf(KitPageMismatch);
    await expect(readKitPage(dir, 'harbor', { page: 99, sha256: crop.sha256 })).rejects.toBeInstanceOf(KitPageMismatch);
    // No hash at all is never a match.
    await expect(readKitPage(root, 'harbor', { page: crop.page, sha256: '' })).rejects.toBeInstanceOf(KitPageMismatch);
  });

  it('a box becomes a rectangle inside the page', () => {
    expect(cropRect([100, 200, 300, 400], 1000, 2000)).toEqual({ left: 100, top: 400, width: 300, height: 800 });
    expect(cropRect([900, 900, 500, 500], 1000, 1000)).toEqual({ left: 900, top: 900, width: 100, height: 100 });
    expect(kitPagePath('/r', 'fox', 6)).toBe(path.join('/r', 'fox', 'p06.webp'));
  });
});
