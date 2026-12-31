// The name line on a cover ("Mina Vale, May 2027"): software lettering on a textless and on a painted cover alike, and
// nothing moves on a cover that has none. Invented covers only.

import { describe, expect, it } from 'vitest';
import { createEmptyDoc, normalizeDoc, type ComicDoc } from '../doc';
import { applyOp } from '../ops';
import { coverBlocks, coverLettered, planCoverTitle } from './coverTitle';
import { fontsForDoc } from './fonts';
import { estimateMeasure } from './layout';

const withCover = (patch: Partial<ComicDoc['cover']>): ComicDoc => {
  const doc = createEmptyDoc('byline', 'The Tin Lantern', 1);
  return { ...doc, cover: { ...doc.cover, title: 'The Tin Lantern', ...patch } };
};
const plan = (doc: ComicDoc) => planCoverTitle(doc, 2 / 3, estimateMeasure);

describe('the name line on the cover', () => {
  it('is set along the bottom edge of a painted cover and of a textless one', () => {
    for (const lettering of ['in_art', 'overlay'] as const) {
      const p = plan(withCover({ lettering, byline: 'Mina Vale, May 2027' }));
      expect(p.byline?.lines.join(' ')).toMatch(/Mina Vale, May 2027/i);
      expect(p.byline!.ys[0]).toBeGreaterThan(1500 * 0.85);
      expect(coverBlocks(p)).toContain(p.byline);
    }
  });

  it('a line above the title and a name line never share a place on a painted cover', () => {
    const p = plan(withCover({ lettering: 'in_art', kicker: 'A Harbour Story', byline: 'Mina Vale' }));
    const alone = plan(withCover({ lettering: 'in_art', kicker: 'A Harbour Story' }));
    const y = (b: NonNullable<typeof p.kicker>) => b.ys[0];
    expect(y(p.kicker!)).toBeLessThan(y(p.byline!));
    expect(y(alone.kicker!)).toBeGreaterThan(y(p.kicker!));
  });

  it('a cover without one is planned and lettered exactly as before', () => {
    const none = withCover({ lettering: 'in_art' });
    expect(coverLettered(none.cover)).toBe(false);
    expect(coverBlocks(plan(none))).toEqual([]);
    expect(plan(withCover({ lettering: 'overlay' })).byline).toBeNull();
    expect(fontsForDoc(withCover({ lettering: 'in_art', byline: 'Mina' })).length).toBeGreaterThanOrEqual(fontsForDoc(none).length);
  });

  it('is one clean line after a reload, and null takes it off', () => {
    const doc = applyOp(withCover({}), { op: 'cover', patch: { byline: '  Mina \n Vale  ' } });
    expect(normalizeDoc(JSON.parse(JSON.stringify(doc))).cover.byline).toBe('Mina Vale');
    expect(applyOp(doc, { op: 'cover', patch: { byline: null } }).cover).not.toHaveProperty('byline');
  });
});
