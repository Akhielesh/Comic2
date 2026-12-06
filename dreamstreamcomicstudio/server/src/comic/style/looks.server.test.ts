// @vitest-environment node
// The closest looks (STY-4; style-from-drawings.md § Use what's already yours) are ranked against prints measured once
// from the sample art the app ships (shared/comic/style/looks.ts LOOK_PRINTS). This re-measures each picture the same
// way (decoded at MEASURE_LONG, measured by the one measureStyle) and fails when a print drifts from its picture, so a
// new sample image or a change to the measures cannot leave the ranking reading stale numbers. Nothing is fetched.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { SAMPLE_LOOKS } from '../../../../shared/comic/sampleLooks.js';
import { MEASURE_LONG, STYLE_MEASURES, measureStyle } from '../../../../shared/comic/style/fingerprint.js';
import { LOOK_PRINTS } from '../../../../shared/comic/style/looks.js';
import { decodeRgba } from '../handmade/flatten.js';

const SAMPLE_DIR = fileURLToPath(new URL('../../../../public/assets/comic-sample/', import.meta.url));
/** The prints are stored to three places. */
const CLOSE = 0.0011;

describe('LOOK_PRINTS', () => {
  it('has a print for every look with sample art, and nothing else', () => {
    expect(Object.keys(LOOK_PRINTS).sort()).toEqual([...SAMPLE_LOOKS].sort());
  });

  it.each(SAMPLE_LOOKS)('%s matches its picture', async (id) => {
    const bytes = await readFile(path.join(SAMPLE_DIR, `${id}-thumb.webp`));
    const fp = await measureStyle(await decodeRgba(bytes, MEASURE_LONG));
    const print = LOOK_PRINTS[id];
    for (const k of STYLE_MEASURES) expect(Math.abs(fp[k] - print[k]), `${id} ${k}`).toBeLessThanOrEqual(CLOSE);
    expect(print.palette ?? []).toEqual(fp.palette ?? []);
  }, 30_000);
});
