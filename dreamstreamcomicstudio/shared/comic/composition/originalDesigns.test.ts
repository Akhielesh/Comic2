// The Originals' designs (LAY-5; docs/features/page-compositions.md § The Originals' designs): the nine captured
// designs join the one catalog under the Originals' keys (never a held book's), round-trip through the stored design,
// the op and its inverse, keep every ink readable on their measured paper, and bring a family and a page shape a draft
// line can carry. The draft's "Design:" line reads catalog ids only. Synthetic docs only.

import { describe, expect, it } from 'vitest';
import { createEmptyDoc, letterStyleOf, normalizePageDesign, ORIGINAL_DESIGN_IDS, PAGE_DESIGN_IDS, type ComicDoc, type PageDesign } from '../doc';
import { applyOp, applyOps } from '../ops';
import { inverseOps } from '../undo';
import { contrastRatio, SPEAKER_TONES } from '../lettering/speakers';
import { PUBLISHABLE_ORIGINAL_KEYS } from '../originals';
import { ORIGINAL_STYLE_KITS } from '../originalStyles';
import { layoutChangeCardFor, layoutChangeIsCurrent, undoLayoutChange } from './change';
import { bandWordBudget, designEntry, designOf, designWith, DESIGNS, paperTone, PAPER_TONES, PLATE_INK, PLATE_INK_SOFT, TYPE_PRESET } from './designs';
import { designChangeOf, designPickOps } from './designPick';
import { DESIGN_LINE, DRAFT_PAGE_SHAPES, LAYOUT_LINE_LABEL, draftDesignOf } from './draftLines';
import { LAYOUT_FAMILIES } from './family';
import { asInTitle, isLibraryDesign, LIBRARY_DESIGN_IDS, ORIGINAL_DESIGNS } from './originalDesigns';

const docWith = (patch: (d: ComicDoc) => void = () => undefined): ComicDoc => {
  const doc = createEmptyDoc('doc_originals', 'Synthetic Tale', 1);
  patch(doc);
  return doc;
};

describe('the Originals’ designs in the catalog', () => {
  it('are the nine publishable Originals, in the Library’s order, and never a held book', () => {
    expect([...LIBRARY_DESIGN_IDS]).toEqual([...PUBLISHABLE_ORIGINAL_KEYS]);
    expect([...ORIGINAL_DESIGN_IDS]).toEqual([...PUBLISHABLE_ORIGINAL_KEYS]);
    for (const held of ['tide', 'bubble']) {
      expect(isLibraryDesign(held)).toBe(false);
      expect((PAGE_DESIGN_IDS as readonly string[]).includes(held)).toBe(false);
      expect(normalizePageDesign({ id: held })).toBeUndefined();
    }
    // The Studio designs stay the sheet's own seven; the Originals only join the lookup.
    expect(DESIGNS.map((d) => d.id)).toEqual(['studio', 'classic', 'picturebook', 'editorial', 'story_under', 'manga_margin', 'poster']);
  });

  it('are labelled "As in <title>" with each book’s own title', () => {
    for (const key of LIBRARY_DESIGN_IDS) {
      const o = ORIGINAL_DESIGNS[key];
      expect(o.title).toBe(ORIGINAL_STYLE_KITS[key].title);
      expect(designEntry(key).label).toBe(asInTitle(o.title));
      expect(designEntry(key).label).toBe(`As in ${o.title}`);
      expect(designEntry(key).summary).toContain(o.title);
    }
  });

  it('round-trip through the stored design, the op and its exact inverse', () => {
    for (const key of LIBRARY_DESIGN_IDS) {
      expect(normalizePageDesign({ id: key, extra: '<b>x</b>' })).toEqual({ id: key });
      expect(designWith(key)).toEqual({ id: key });
      const before = docWith();
      const op = { op: 'page_design' as const, design: { id: key } };
      const after = applyOp(before, op);
      expect(after.pageDesign).toEqual({ id: key });
      const back = inverseOps(before, [op]).reduce(applyOp, after);
      expect(back.pageDesign).toEqual(before.pageDesign);
    }
  });

  it('draw on the measured paper until a paper swatch is picked', () => {
    const doc = docWith((d) => (d.pageDesign = { id: 'parrots' }));
    const d = designOf(doc)!;
    expect(d.tone).toBe(ORIGINAL_DESIGNS.parrots.entry.tone);
    expect(paperTone(d)).toBe(ORIGINAL_DESIGNS.parrots.entry.tone);
    const swatched = designOf(docWith((x) => (x.pageDesign = designWith('parrots', { paper: 'white' }))))!;
    expect(swatched.tone).toBeUndefined();
    expect(paperTone(swatched)).toBe(PAPER_TONES.white);
    // The swatch the catalog files it under, picked on purpose, replaces the measured tone too (it is a choice).
    const nearest = ORIGINAL_DESIGNS.parrots.entry.paper;
    expect(designWith('parrots', { paper: nearest })).toEqual({ id: 'parrots', paper: nearest });
    const plain = designOf(docWith((x) => (x.pageDesign = designWith('parrots', { paper: nearest }))))!;
    expect(plain.tone).toBeUndefined();
    expect(paperTone(plain)).toBe(PAPER_TONES[nearest]);
  });

  it('keep every ink readable on their paper (≥ 4.5:1) and stay light paper', () => {
    // Light: no further from white than the darkest paper swatch the sheet already offers.
    const darkest = Math.max(...Object.values(PAPER_TONES).map((t) => contrastRatio('#ffffff', t)));
    for (const key of LIBRARY_DESIGN_IDS) {
      const tone = ORIGINAL_DESIGNS[key].entry.tone!;
      expect(tone).toMatch(/^#[0-9a-f]{6}$/);
      for (const ink of [...SPEAKER_TONES, PLATE_INK, PLATE_INK_SOFT]) expect(contrastRatio(ink, tone), `${ink} on ${key}`).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio('#ffffff', tone)).toBeLessThanOrEqual(darkest);
    }
  });

  it('bring sane numbers: margins, a band that holds words, a family and a page shape a line can carry', () => {
    for (const key of LIBRARY_DESIGN_IDS) {
      const o = ORIGINAL_DESIGNS[key];
      const e = o.entry;
      for (const m of [e.margin.side, e.margin.top, e.margin.bottom]) {
        expect(m).toBeGreaterThanOrEqual(0);
        expect(m).toBeLessThan(0.2);
      }
      expect(e.band.min).toBeLessThanOrEqual(e.band.max);
      expect(e.band.max).toBeLessThanOrEqual(0.46);
      if (e.words === 'balloons') expect(e.band).toEqual({ min: 0, max: 0 });
      else expect(bandWordBudget(e)).toBeGreaterThan(0);
      expect(LAYOUT_FAMILIES[o.family]).toBeDefined();
      expect(DRAFT_PAGE_SHAPES).toContain(o.aspect);
    }
    // Margin is the one varied book; Parrots brings its tall page.
    expect(ORIGINAL_DESIGNS.margin.variety).toBe('varied');
    expect(ORIGINAL_DESIGNS.parrots.aspect).toBe('9:16');
  });
});

describe('picking an Original’s design', () => {
  it('sets the design and the lettering its Type pairs with, in one batch', () => {
    const doc = docWith((d) => (d.format = { ...d.format, lettering: 'overlay' }));
    const ops = designPickOps(doc, 'fox');
    expect(ops[0]).toEqual({ op: 'page_design', design: { id: 'fox' } });
    expect(ops).toContainEqual({ op: 'letter_style', patch: { presetId: TYPE_PRESET.book, keepOverrides: true, auto: null } });
    // A comic-Type Original keeps the comic's balloons look.
    expect(designPickOps(doc, 'hat-shop')).toEqual([{ op: 'page_design', design: { id: 'hat-shop' } }]);
  });

  it('gives the card an exact Undo: the design and the lettering come back', () => {
    const before = docWith((d) => {
      d.format = { ...d.format, lettering: 'overlay' };
      d.pageDesign = { id: 'studio' };
    });
    const after = applyOps(before, designPickOps(before, 'orchard'));
    expect(after.pageDesign).toEqual({ id: 'orchard' });
    const card = layoutChangeCardFor('lc_1', before, after, [], undefined, designChangeOf(before, after))!;
    expect(card.design).toEqual({ before: { id: 'studio' }, after: { id: 'orchard' }, letterBefore: letterStyleOf(before).presetId, letterAfter: TYPE_PRESET.editorial });
    expect(layoutChangeIsCurrent(after, card)).toBe(true);
    const back = applyOps(after, undoLayoutChange(card));
    expect(back.pageDesign).toEqual({ id: 'studio' });
    expect(letterStyleOf(back).presetId).toBe(letterStyleOf(before).presetId);
    // Once the person moves on, the card's Undo is no longer exact.
    expect(layoutChangeIsCurrent(applyOp(after, { op: 'page_design', design: { id: 'poster' } }), card)).toBe(false);
  });

  it('a pick from no design clears back to no design', () => {
    const before = docWith();
    const after = applyOps(before, designPickOps(before, 'night-atlas'));
    const card = layoutChangeCardFor('lc_2', before, after, [], undefined, designChangeOf(before, after))!;
    expect(card.design!.before).toBeNull();
    expect(applyOps(after, undoLayoutChange(card)).pageDesign).toBeUndefined();
  });
});

describe('the draft’s Design line', () => {
  const idea = (...lines: string[]) => ['A lighthouse keeper finds a letter.', ...lines].join('\n');

  it('reads a catalog id, any case, the last line winning', () => {
    expect(draftDesignOf(idea('Design: hat-shop'))).toBe('hat-shop');
    expect(draftDesignOf(idea('design: GLASS-HILLS.'))).toBe('glass-hills');
    expect(draftDesignOf(idea('Design: fox', 'Design: parrots'))).toBe('parrots');
    expect(draftDesignOf(idea('Design: picturebook'))).toBe('picturebook');
  });

  it('ignores anything that is not in the catalog (and never echoes it)', () => {
    for (const line of ['Design: tide', 'Design: bubble', 'Design: <b>x</b>', 'Design: hat shop', 'Design: ' + 'a'.repeat(30), 'Designs: fox', 'The design: fox']) {
      expect(draftDesignOf(idea(line)), line).toBeUndefined();
    }
    expect(draftDesignOf(idea())).toBeUndefined();
  });

  it('is kept out of the story text', () => {
    expect(LAYOUT_LINE_LABEL.test('Design: hat-shop')).toBe(true);
    expect(LAYOUT_LINE_LABEL.test('Designing a hat is hard.')).toBe(false);
    expect([...'Design: fox\nDesign: harbor'.matchAll(DESIGN_LINE)].map((m) => m[1])).toEqual(['fox', 'harbor']);
  });
});

describe('a design on a comic that cannot wear one', () => {
  it('resolves to the page as drawn for handmade books and webtoons', () => {
    const design: PageDesign = { id: 'hat-shop' };
    expect(designOf(docWith((d) => ((d.pageDesign = design), (d.format = { ...d.format, kind: 'webtoon' }))))).toBeNull();
    expect(designOf(docWith((d) => ((d.pageDesign = design), (d.handmade = { status: 'reading' } as never))))).toBeNull();
  });
});
