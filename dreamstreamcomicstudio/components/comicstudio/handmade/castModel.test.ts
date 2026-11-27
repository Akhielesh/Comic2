import { describe, expect, it } from 'vitest';
import { createEmptyDoc, type ComicDoc } from '../../../shared/comic/doc';
import { applyOps } from '../../../shared/comic/ops';
import { castIdOfName } from '../../../shared/comic/handmade/cast';
import { quoteHandmadePlan } from '../../../shared/comic/handmade/planQuote';
import { buildSource } from '../../../shared/comic/handmade/source';
import { fallbackPlan, pagesOfPlan } from '../../../shared/comic/handmade/verbatim';
import { goldenBook } from '../../../shared/comic/handmade/__fixtures__/synthStory';
import type { CostFormat } from '../conversation/cost';
import {
  ARTWORK_LINE,
  boxCrop,
  castCardsOf,
  dragCorner,
  figuresOf,
  lookOf,
  nameChipsOf,
  nudgeBox,
  planBarOf,
  splitLineAt,
  storyboardOf,
  WORDS_LINE
} from './castModel';

const governed: CostFormat = { governed: true, approx: () => '≈1% of your usage', exact: () => '1%', spoken: () => 'about 1 percent of your usage' } as unknown as CostFormat;
const dollars: CostFormat = { governed: false, approx: (u: number) => `≈ $${u.toFixed(2)}`, exact: (u: number) => `$${u.toFixed(2)}`, spoken: (u: number) => `about ${u.toFixed(2)} dollars` } as unknown as CostFormat;

const PIP = castIdOfName('n_pip');

const docOf = (): ComicDoc => {
  const book = goldenBook();
  book.cover = { ...book.cover!, figures: [{ id: 'f1', box: [100, 300, 300, 400], kind: 'person', look: { hair: 'brown' }, palette: [], characterId: PIP }, { id: 'f2', box: [500, 300, 300, 400], kind: 'person', look: {}, palette: [] }], objects: [{ id: 'o1', box: [700, 700, 200, 150], name: 'a kite' }] };
  return applyOps({ ...createEmptyDoc('c1'), handmade: book }, [{ op: 'character', id: PIP, patch: { name: 'Pip', tier: 'lead', look: { summary: '' }, refs: [] } }]);
};

describe('the cover’s figures', () => {
  it('number the people and things, each with its own tint, named in words', () => {
    const doc = docOf();
    const figs = figuresOf(doc, doc.handmade);
    expect(figs.map((f) => [f.label, f.hue, f.thing])).toEqual([
      ['Pip', 0, false],
      ['Person 2', 1, false],
      ['a kite', 2, true]
    ]);
  });

  it('offers the names found in the words, existing cast or not', () => {
    const doc = docOf();
    const chips = nameChipsOf(doc, doc.handmade);
    expect(chips.map((c) => [c.name, c.exists])).toEqual([
      ['Pip', true],
      ['Tam', false],
      ['Nell', false]
    ]);
  });

  it('moves and resizes a box within the page, by keys or a corner', () => {
    expect(nudgeBox([0, 0, 100, 100], { dx: -50 })).toEqual([0, 0, 100, 100]);
    expect(nudgeBox([900, 900, 100, 100], { dw: 50 })).toEqual([850, 900, 150, 100]);
    expect(dragCorner([100, 100, 200, 200], 2, 500, 450)).toEqual([100, 100, 400, 350]);
    // A corner never crosses the one opposite it: the box keeps 4 % a side.
    expect(dragCorner([100, 100, 200, 200], 0, 290, 290)).toEqual([260, 260, 40, 40]);
    expect(boxCrop([0, 0, 500, 1000])).toEqual({ backgroundSize: '200% 100%', backgroundPosition: '0% 0%' });
  });
});

describe('the cast cards', () => {
  it('a named figure is the artist’s own drawing; names only in the words are drawn like the cover', () => {
    const doc = docOf();
    const cards = castCardsOf(doc, doc.handmade);
    const pip = cards.find((c) => c.characterId === PIP)!;
    expect(pip).toMatchObject({ from: 'cover', note: ARTWORK_LINE, figureId: 'f1' });
    expect(pip.pending?.box).toEqual([100, 300, 300, 400]);
    const nell = cards.find((c) => c.name === 'Nell')!;
    expect(nell).toMatchObject({ from: 'words', note: WORDS_LINE });
    expect(nell.storyWords).toMatch(/bushy tail/);
    expect(cards.find((c) => c.thing)).toMatchObject({ name: 'Kite', from: 'cover' });
  });

  it('the look card waits for the build, then shows the drawing-only board', () => {
    const doc = docOf();
    expect(lookOf(doc, doc.handmade).kind).toBe('waiting');
    const styled = applyOps(doc, [{ op: 'style', patch: { presetId: 'handmade', status: 'locked', board: { path: 'u/u1/p/c1/ref/board.webp', source: 'derived', at: 1 } } }]);
    expect(lookOf(styled, styled.handmade)).toMatchObject({ kind: 'drawn', name: 'Drawn like the cover', words: 'thick marker · crayon fill · lined paper' });
    const other = applyOps(styled, [{ op: 'style', patch: { presetId: 'noir-ink', status: 'locked', name: 'Noir ink' } }]);
    expect(lookOf(other, other.handmade).kind).toBe('other');
  });
});

describe('the Storyboard button', () => {
  it('states its price in usage for the allowance and in dollars for own keys, and matches the server quote', () => {
    const doc = docOf();
    const g = planBarOf(doc, { byok: false, cost: governed });
    expect(g.label).toBe('Make the storyboard · ≈1% of your usage');
    expect(g.label).not.toMatch(/\$/);
    const d = planBarOf(doc, { byok: true, cost: dollars });
    expect(d.label).toMatch(/^Make the storyboard · about \$0\.\d\d$/);
    expect(d.quote!.estimate.usd).toBe(quoteHandmadePlan(doc, { byok: true }).estimate.usd);
  });

  it('asks to confirm the words first', () => {
    const doc = docOf();
    const unconfirmed = { ...doc, handmade: { ...doc.handmade!, text: { ...doc.handmade!.text!, confirmedAt: undefined } } };
    expect(planBarOf(unconfirmed, { byok: false, cost: governed })).toMatchObject({ label: null, blocked: expect.stringMatching(/Confirm the words/) });
  });

  it('offers a re-plan only once a length is picked over a storyboard', () => {
    const doc = docOf();
    const src = buildSource(doc.handmade!);
    let n = 0;
    const planned = { ...doc, pages: pagesOfPlan(fallbackPlan({ src, castIds: new Set([PIP]), speakerCast: () => undefined }), src, (k) => `${k}${(n += 1)}`) };
    expect(planBarOf(planned, { byok: false, cost: governed }).label).toBeNull();
    const fewer = planBarOf(planned, { byok: false, cost: governed, length: 'fewer' });
    expect(fewer.label).toMatch(/^Re-plan with \d+ pages · ≈1% of your usage$/);
    expect(fewer.replan).toBe(true);
  });
});

describe('the plan cards', () => {
  it('show every page with its words, the badge, and split a balloon at a word with the book’s own words', () => {
    const doc = docOf();
    const src = buildSource(doc.handmade!);
    let n = 0;
    const planned = { ...doc, pages: pagesOfPlan(fallbackPlan({ src, castIds: new Set([PIP]), speakerCast: () => undefined }), src, (k) => `${k}${(n += 1)}`) };
    const view = storyboardOf(planned);
    expect(view.pages.length).toBe(planned.pages.length);
    expect(view.badge).toMatchObject({ ok: true, text: expect.stringMatching(/^Every word is here: /) });
    const line = planned.pages[0].panels[0].lines[0];
    const halves = splitLineAt(src, line, 2)!;
    expect(`${halves.first.text} ${halves.second.text}`).toBe(line.text);
    expect(halves.first.src!.to).toBe(halves.second.src!.from);
    expect(splitLineAt(src, line, 0)).toBeNull();
  });
});
