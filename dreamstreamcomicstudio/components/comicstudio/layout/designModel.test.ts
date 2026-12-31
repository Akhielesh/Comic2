// The Page design sheet's model (LAY-4): the cards (seven, or four for young voices), what each says to a screen reader,
// the ops a tap or a tweak sends (Classic clears the design; a Type change brings its lettering look along, only for
// words over the art), and Undo putting the comic back exactly. Synthetic comic only.
import { describe, expect, it } from 'vitest';
import type { ComicDoc } from '../../../shared/comic/doc';
import { applyOps, type DocOp } from '../../../shared/comic/ops';
import { inverseOps } from '../../../shared/comic/undo';
import { DESIGNS, designOf, KIDS_DESIGN_IDS, paperTone, PAPER_TONES } from '../../../shared/comic/composition/designs';
import { ORIGINAL_DESIGNS } from '../../../shared/comic/composition/originalDesigns';
import { designGalleryDoc } from './designGalleryDoc';
import { folioShown } from '../../../shared/comic/composition/designPick';
import { currentDesignId, designChoices, designPickOps, designTweakOps, libraryLayoutsOffer, OWN_PAPER, previewPageOf, spokenDesign, tweaksOf, withDesign } from './designModel';

const roundTrip = (doc: ComicDoc, ops: DocOp[]) => {
  const after = applyOps(doc, ops);
  const undone = applyOps(after, inverseOps(doc, ops));
  return { after, undone };
};
const stripVolatile = (d: ComicDoc) => ({ ...d, rev: 0, updatedAt: 0 });

describe('design choices', () => {
  it('lists every design in the catalog order, the one on the pages marked', () => {
    const doc = designGalleryDoc({ design: { id: 'story_under' } });
    const choices = designChoices(doc, false);
    expect(choices.map((c) => c.id)).toEqual(DESIGNS.map((d) => d.id));
    expect(choices.filter((c) => c.current).map((c) => c.id)).toEqual(['story_under']);
    expect(choices.find((c) => c.id === 'classic')?.design).toBeNull();
  });

  it('young voices see four big cards, Picture book first', () => {
    const choices = designChoices(designGalleryDoc(), true);
    expect(choices.map((c) => c.id)).toEqual([...KIDS_DESIGN_IDS]);
    expect(choices[0].id).toBe('picturebook');
    expect(choices.find((c) => c.current)?.id).toBe('classic');
  });

  it("the current card keeps the person's tweaks; the others are the catalog's own", () => {
    const doc = designGalleryDoc({ design: { id: 'studio', paper: 'kraft' } });
    const choices = designChoices(doc, false);
    expect(choices.find((c) => c.id === 'studio')?.design).toEqual({ id: 'studio', paper: 'kraft' });
    expect(choices.find((c) => c.id === 'picturebook')?.design).toEqual({ id: 'picturebook' });
  });

  it('a comic without a design is on Classic', () => {
    expect(currentDesignId(designGalleryDoc())).toBe('classic');
    expect(currentDesignId(designGalleryDoc({ design: { id: 'classic' } }))).toBe('classic');
  });
});

describe('spoken words', () => {
  it('adults hear the label, paper, type and where the words go', () => {
    const doc = designGalleryDoc();
    expect(spokenDesign(doc, { id: 'story_under' })).toBe('Story text under, cream paper, book type, story text under the art');
    expect(spokenDesign(doc, { id: 'studio' }, { current: true })).toMatch(/^Studio, white paper, comic type, on the pages now$/);
    expect(spokenDesign(doc, null)).toBe('Classic, the pages as drawn');
  });

  it('young voices hear the label and its summary', () => {
    const s = spokenDesign(designGalleryDoc(), { id: 'picturebook' }, { kids: true });
    expect(s.startsWith('Picture book. ')).toBe(true);
    expect(s).not.toMatch(/child|age|\d+ years/i);
  });

  it('words drawn into the picture stay there, so no "under the art" is said', () => {
    expect(spokenDesign(designGalleryDoc({ inArt: true }), { id: 'story_under' })).toBe('Story text under, cream paper, book type');
  });
});

describe('a tapped card', () => {
  it('sets the design as the catalog has it, with the lettering its Type pairs with', () => {
    const doc = designGalleryDoc();
    expect(designPickOps(doc, 'story_under')).toEqual([
      { op: 'page_design', design: { id: 'story_under' } },
      { op: 'letter_style', patch: { presetId: 'storybook', keepOverrides: true, auto: null } }
    ]);
  });

  it('the same Type brings no lettering change', () => {
    expect(designPickOps(designGalleryDoc(), 'studio')).toEqual([{ op: 'page_design', design: { id: 'studio' } }]);
  });

  it('Classic clears the design (the pages as drawn) and puts the comic lettering back', () => {
    const doc = applyOps(designGalleryDoc(), designPickOps(designGalleryDoc(), 'story_under'));
    const ops = designPickOps(doc, 'classic');
    expect(ops[0]).toEqual({ op: 'page_design', design: null });
    expect(ops[1]).toEqual({ op: 'letter_style', patch: { presetId: 'classic', keepOverrides: true, auto: null } });
    expect(applyOps(doc, ops).pageDesign).toBeUndefined();
  });

  it('the card already on the pages sends nothing', () => {
    expect(designPickOps(designGalleryDoc({ design: { id: 'poster' } }), 'poster')).toEqual([]);
    expect(designPickOps(designGalleryDoc(), 'classic')).toEqual([]);
  });

  it('words drawn into the picture keep their lettering look', () => {
    expect(designPickOps(designGalleryDoc({ inArt: true }), 'story_under')).toEqual([{ op: 'page_design', design: { id: 'story_under' } }]);
  });

  it('a lettering look already the paired one is left alone, and stays when the pages go back to Classic', () => {
    const doc = designGalleryDoc();
    doc.letterStyle = { presetId: 'storybook', auto: false };
    // No lettering change; the comic's own look is remembered, so Classic keeps it rather than the comic default.
    const pick = designPickOps(doc, 'picturebook');
    expect(pick).toEqual([{ op: 'page_design', design: { id: 'picturebook', letteringBefore: 'storybook' } }]);
    const book = applyOps(doc, pick);
    expect(book.letterStyle?.presetId).toBe('storybook');
    const back = applyOps(book, designPickOps(book, 'classic'));
    expect(back.pageDesign ?? null).toBeNull();
    expect(back.letterStyle?.presetId).toBe('storybook');
  });

  it("Classic puts the comic's own lettering look back (manga stays manga), through a switch on the way", () => {
    const doc = designGalleryDoc();
    doc.letterStyle = { presetId: 'manga', auto: false };
    const pick = designPickOps(doc, 'picturebook');
    expect(pick[0]).toEqual({ op: 'page_design', design: { id: 'picturebook', letteringBefore: 'manga' } });
    const book = applyOps(doc, pick);
    expect(book.letterStyle?.presetId).toBe('storybook');
    const editorial = applyOps(book, designPickOps(book, 'editorial'));
    expect(editorial.pageDesign?.letteringBefore).toBe('manga');
    expect(editorial.letterStyle?.presetId).toBe('minimal');
    const tweaked = applyOps(editorial, designTweakOps(editorial, 'paper', 'kraft'));
    expect(tweaked.pageDesign?.letteringBefore).toBe('manga');
    const ops = designPickOps(tweaked, 'classic');
    expect(ops).toEqual([
      { op: 'page_design', design: null },
      { op: 'letter_style', patch: { presetId: 'manga', keepOverrides: true, auto: null } }
    ]);
    expect(applyOps(tweaked, ops).letterStyle?.presetId).toBe('manga');
  });

  it('a lettering look the person changed while a design was on stays theirs on Classic', () => {
    const doc = designGalleryDoc({ design: { id: 'picturebook', letteringBefore: 'manga' } });
    doc.letterStyle = { presetId: 'noir', auto: false };
    expect(designPickOps(doc, 'classic')).toEqual([{ op: 'page_design', design: null }]);
  });

  it('one Undo puts the design and the lettering back exactly', () => {
    const doc = designGalleryDoc();
    const ops = designPickOps(doc, 'story_under');
    const { after, undone } = roundTrip(doc, ops);
    expect(designOf(after)?.id).toBe('story_under');
    expect(after.letterStyle?.presetId).toBe('storybook');
    expect(stripVolatile(undone)).toEqual(stripVolatile(doc));
  });
});

describe('tweaks', () => {
  const studio = () => designGalleryDoc({ design: { id: 'studio' } });

  it('paper: the design with that one setting', () => {
    expect(designTweakOps(studio(), 'paper', 'cream')).toEqual([{ op: 'page_design', design: { id: 'studio', paper: 'cream' } }]);
  });

  it("back to the design's own value drops the tweak", () => {
    const doc = designGalleryDoc({ design: { id: 'studio', paper: 'cream' } });
    expect(designTweakOps(doc, 'paper', 'white')).toEqual([{ op: 'page_design', design: { id: 'studio' } }]);
  });

  it('the value already on the pages sends nothing', () => {
    expect(designTweakOps(studio(), 'paper', 'white')).toEqual([]);
  });

  it('no design on the pages: nothing to tweak', () => {
    expect(designTweakOps(designGalleryDoc(), 'paper', 'cream')).toEqual([]);
  });

  it('type: the lettering look follows in the same change', () => {
    expect(designTweakOps(studio(), 'type', 'handwritten')).toEqual([
      { op: 'page_design', design: { id: 'studio', type: 'handwritten' } },
      { op: 'letter_style', patch: { presetId: 'handwritten', keepOverrides: true, auto: null } }
    ]);
  });

  it('words: refused where the words are drawn into the picture', () => {
    expect(designTweakOps(designGalleryDoc({ design: { id: 'studio' }, inArt: true }), 'words', 'prose_under')).toEqual([]);
    expect(designTweakOps(studio(), 'words', 'captions_under')).toEqual([{ op: 'page_design', design: { id: 'studio', words: 'captions_under' } }]);
  });

  it("frames: the design's own look picked while the drawings lead with another is kept as the person's pick", () => {
    const doc = studio();
    doc.style = {
      ...doc.style,
      lead: 'samples',
      profile: { status: 'ready', traits: [{ id: 't1', axis: 'borders', value: 'Rough, hand-drawn panel borders' }] }
    } as unknown as ComicDoc['style'];
    expect(designOf(doc)?.frames).toBe('rough');
    expect(designTweakOps(doc, 'frames', 'clean')).toEqual([{ op: 'page_design', design: { id: 'studio', frames: 'clean' } }]);
  });

  it('a tweak undoes exactly', () => {
    const doc = studio();
    const { after, undone } = roundTrip(doc, designTweakOps(doc, 'type', 'book'));
    expect(designOf(after)?.type).toBe('book');
    expect(stripVolatile(undone)).toEqual(stripVolatile(doc));
  });
});

describe("an Original's design (LAY-5)", () => {
  const harbor = (design: ComicDoc['pageDesign'] = { id: 'harbor' }) => designGalleryDoc({ design });
  const entry = ORIGINAL_DESIGNS.harbor.entry;

  it("its own paper is the tone measured from the book: the Paper row reads it as its own choice", () => {
    const d = designOf(harbor())!;
    expect(d.tone).toBe(entry.tone);
    expect(tweaksOf(d).paper).toBe(OWN_PAPER);
  });

  it('its nearest swatch replaces the tone (the swatch the catalog files it under, picked on purpose)', () => {
    const ops = designTweakOps(harbor(), 'paper', entry.paper);
    expect(ops).toEqual([{ op: 'page_design', design: { id: 'harbor', paper: entry.paper } }]);
    const d = designOf(applyOps(harbor(), ops))!;
    expect(d.tone).toBeUndefined();
    expect(paperTone(d)).toBe(PAPER_TONES[entry.paper]);
    expect(tweaksOf(d).paper).toBe(entry.paper);
  });

  it('"Its own" puts the measured paper back; on it already, nothing is sent', () => {
    const swatched = harbor({ id: 'harbor', paper: 'kraft', grain: !entry.grain });
    expect(designTweakOps(swatched, 'paper', OWN_PAPER)).toEqual([{ op: 'page_design', design: { id: 'harbor', grain: !entry.grain } }]);
    expect(designTweakOps(harbor(), 'paper', OWN_PAPER)).toEqual([]);
    // A Studio design has no paper of its own to go back to.
    expect(designTweakOps(designGalleryDoc({ design: { id: 'studio', paper: 'kraft' } }), 'paper', OWN_PAPER)).toEqual([]);
  });

  it('"Use its layouts too" reads a book with no variety stored as varied (the default every comic starts with)', () => {
    const o = ORIGINAL_DESIGNS.harbor;
    expect(o.variety).toBe('steady');
    const doc = harbor();
    doc.format = { ...doc.format, layoutFamily: o.family };
    delete doc.format.layoutVariety;
    expect(libraryLayoutsOffer(doc, false, true)).toMatchObject({ id: 'harbor', family: o.family, variety: 'steady' });
    doc.format = { ...doc.format, layoutVariety: 'steady' };
    expect(libraryLayoutsOffer(doc, false, true)).toBeUndefined();
  });

  it('"Use its layouts too" is never offered with composed pages off (the server refuses every new layout then)', () => {
    const doc = harbor();
    expect(libraryLayoutsOffer(doc, false, true)).toMatchObject({ id: 'harbor' });
    expect(libraryLayoutsOffer(doc, false, false)).toBeUndefined();
  });
});

describe('the comic the cards draw', () => {
  it('withDesign leaves the comic untouched for Classic when it has no design', () => {
    const doc = designGalleryDoc();
    expect(withDesign(doc, null)).toBe(doc);
    expect('pageDesign' in withDesign(designGalleryDoc({ design: { id: 'poster' } }), null)).toBe(false);
  });

  it('the cards show page 1, or an empty page when there is none', () => {
    const doc = designGalleryDoc();
    expect(previewPageOf(doc).id).toBe('pg_1');
    expect(previewPageOf({ ...doc, pages: [] }).id).toBe('pg_preview');
  });
});

describe('the Page numbers row and the book’s own switch say the same thing', () => {
  const doc = (pageNumbers?: boolean, folio?: 'none' | 'outer' | 'center') => {
    const d = designGalleryDoc({ design: { id: 'studio', ...(folio ? { folio } : {}) } });
    return { ...d, book: { titlePage: false, endPage: true, backCover: 'auto' as const, firstPageRight: true, uniformTrim: true, ...(pageNumbers === undefined ? {} : { pageNumbers, auto: [] }) } };
  };
  it('None switches the numbers off and keeps their place; a place switches them on there', () => {
    expect(designTweakOps(doc(true), 'folio', 'none')).toEqual([{ op: 'book', patch: { pageNumbers: false } }]);
    expect(folioShown(doc(false))).toBe('none');
    expect(designTweakOps(doc(false), 'folio', 'none')).toEqual([]);
    const back = designTweakOps(doc(false), 'folio', 'center');
    expect(back).toEqual([{ op: 'page_design', design: { id: 'studio', folio: 'center' } }, { op: 'book', patch: { pageNumbers: true } }]);
    expect(folioShown(applyOps(doc(false), back))).toBe('center');
  });
  it('an older comic changes its design only, as before', () => {
    expect(designTweakOps(doc(undefined), 'folio', 'none')).toEqual([{ op: 'page_design', design: { id: 'studio', folio: 'none' } }]);
  });
});
