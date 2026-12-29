// @vitest-environment node
// The bundled drawings of the looks: every file a look names is there, at the size it says, small enough to load at once,
// and every file in the folder belongs to a look that shows it. Adding a drawing is two files and one line; this says
// which of the two was forgotten.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { STYLE_PRESETS } from '../../../shared/comic/stylePresets';
import { LOOK_FILES, LOOK_ROOT, LOOK_WIDTHS, lookFileUrl } from './lookFiles';
import { hasLookArt, lookFileOf, lookSourcesOf } from './lookSources';
import { SAMPLE_LOOKS } from './sampleArt';

const PUBLIC = path.join(__dirname, '../../../public');
const on = (url: string) => path.join(PUBLIC, url);

/** A webp's pixel size from its header. */
const webpSize = (url: string): { width: number; height: number } => {
  const b = readFileSync(on(url));
  const chunk = b.toString('ascii', 12, 16);
  if (chunk === 'VP8X') return { width: 1 + b.readUIntLE(24, 3), height: 1 + b.readUIntLE(27, 3) };
  if (chunk === 'VP8 ') return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
  const bits = b.readUInt32LE(21);
  return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
};

describe('bundled look drawings', () => {
  it('every listed look is a real look, with both copies at the size it says', () => {
    for (const [id, entry] of Object.entries(LOOK_FILES)) {
      expect(STYLE_PRESETS.some((p) => p.id === id), `${id} is a look`).toBe(true);
      expect(webpSize(lookFileUrl(id, 960)), id).toEqual({ width: entry.width, height: entry.height });
      const small = webpSize(lookFileUrl(id, 480));
      expect(small.width, id).toBe(480);
      expect(small.width / small.height, id).toBeCloseTo(entry.width / entry.height, 1);
    }
  });

  it('the six sample looks have a small copy of their first page for the gallery', () => {
    for (const id of SAMPLE_LOOKS) {
      const { card } = lookSourcesOf(id);
      expect(card?.w320, id).toBe(lookFileUrl(id, 480));
      expect(webpSize(card!.w320).width, id).toBe(480);
      expect(webpSize(card!.w640), id).toEqual(card!.size);
      const small = webpSize(card!.w320);
      expect(small.width / small.height, id).toBeCloseTo(card!.size!.width / card!.size!.height, 1);
    }
  });

  it('no file is left out: each belongs to a look that shows it, and is light', () => {
    const wanted = new Set([...SAMPLE_LOOKS.map((id) => `${id}-480.webp`), ...Object.keys(LOOK_FILES).flatMap((id) => LOOK_WIDTHS.map((w) => `${id}-${w}.webp`))]);
    const files = readdirSync(on(LOOK_ROOT));
    expect(files.filter((f) => !wanted.has(f))).toEqual([]);
    for (const f of files) expect(statSync(on(`${LOOK_ROOT}/${f}`)).size, f).toBeLessThan(f.endsWith('-480.webp') ? 110_000 : 320_000);
  });

  it('one line in the list gives a look its picture everywhere, with the part to keep', () => {
    const files = { 'cozy-anime': { width: 960, height: 1200, focus: '50% 20%' } };
    const sources = lookSourcesOf('cozy-anime', files);
    expect(lookFileOf(sources, 'card')).toEqual({
      src: '/assets/looks/cozy-anime-480.webp',
      size: { width: 960, height: 1200 },
      srcSet: '/assets/looks/cozy-anime-480.webp 480w, /assets/looks/cozy-anime-960.webp 960w',
      focus: '50% 20%'
    });
    expect(lookFileOf(sources, 'tile')?.src).toBe('/assets/looks/cozy-anime-480.webp');
    expect(lookFileOf(sources, 'large')?.src).toBe('/assets/looks/cozy-anime-960.webp');
  });

  it('a look has a picture only when its file is really there', () => {
    for (const p of STYLE_PRESETS) {
      const card = lookSourcesOf(p.id).card;
      expect(hasLookArt(p.id), p.id).toBe(!!card);
      if (card) for (const src of [card.w320, card.w640]) expect(existsSync(on(src)), src).toBe(true);
    }
  });
});
