// The layout sheets in words (LAY-1; docs/features/page-compositions.md): the family list, the preview line before Use
// (drawn pages and pages a person chose are kept and counted), the book's one-line family, and the layout card's rows.
// Synthetic docs only.

import { describe, expect, it } from 'vitest';
import { createEmptyDoc, emptyRender, type ComicDoc, type Page, type Panel } from '../../../shared/comic/doc';
import { applyOps } from '../../../shared/comic/ops';
import { chooseCompositions, withChoices } from '../../../shared/comic/composition/choose';
import { familyChangeOps, layoutChangeCardFor, pickComposition } from '../../../shared/comic/composition/change';
import { compositionById } from '../../../shared/comic/composition/catalog';
import { bookLayoutWords, familyChangeWords, familyPreview, familyRows, layoutChangeRows, layoutSheetView, spokenLabelOf } from './layoutModel';

const panelsOf = (pageN: number, count: number): Panel[] =>
  Array.from({ length: count }, (_, k) => ({ id: `pn_${pageN}_${k + 1}`, n: k + 1, size: 'medium', shot: 'medium', action: `Beat ${k + 1}.`, castIds: [], lines: [] })) as Panel[];

const bookOf = (pages = 4): ComicDoc => {
  const doc = createEmptyDoc('doc_layout_model', 'Harbor Lights', 1);
  doc.format = { ...doc.format, pageAspect: '2:3', layoutFamily: 'classic', layoutVariety: 'varied' };
  doc.pages = Array.from({ length: pages }, (_, i) => ({ id: `pg_${i + 1}`, n: i + 1, summary: `Page ${i + 1}.`, layout: '', panels: panelsOf(i + 1, 3), render: emptyRender(), balloons: [] }) as unknown as Page);
  doc.pages = withChoices(doc.pages, chooseCompositions(doc, { family: 'classic' }));
  return doc;
};

const drawnAt = (doc: ComicDoc, i: number): ComicDoc => ({
  ...doc,
  pages: doc.pages.map((p, k) => (k === i ? { ...p, render: { ...p.render, status: 'ready', asset: { path: `u/proj/pages/${p.id}.png`, w: 1000, h: 1500 } } } : p)) as Page[]
});

describe('the family sheet in words', () => {
  it('lists every family with the book’s marked now; kids get the three calm families', () => {
    const doc = bookOf();
    const rows = familyRows(doc);
    expect(rows).toHaveLength(9);
    expect(rows.filter((r) => r.current).map((r) => r.id)).toEqual(['classic']);
    expect(familyRows(doc, true).map((r) => r.id)).toEqual(['picturebook', 'quiet', 'classic']);
    expect(bookLayoutWords(doc)).toBe('Pages: Classic, varied');
  });

  it('the preview counts the pages it lays out again and the ones it keeps, in the same ops arrange_book commits', () => {
    let doc = bookOf();
    doc = drawnAt(doc, 0);
    const chosen = layoutSheetView(doc, doc.pages[2]).options.find((o) => !o.pick)!;
    doc = applyOps(doc, [pickComposition(doc, doc.pages[2], chosen.entry)!]);
    const preview = familyPreview(doc, 'cinematic', 'varied');
    expect(preview.ops).toEqual(familyChangeOps(doc, 'cinematic', 'varied').ops);
    expect(preview.changes).toBeGreaterThan(0);
    expect(preview.words).toBe(`Lays out ${preview.changes} ${preview.changes === 1 ? 'page' : 'pages'} again. 1 drawn page and 1 you chose stay as they are.`);
    // One page kept reads in the singular.
    const one = familyPreview(drawnAt(bookOf(), 0), 'cinematic', 'varied');
    expect(one.words).toMatch(/ 1 drawn page stays as it is\.$/);
  });
});

describe('the layout card in words', () => {
  it('names each page before and after; the family line reads Pages: old → new', () => {
    const before = bookOf(3);
    const { ops } = familyChangeOps(before, 'cinematic', 'steady');
    const after = applyOps(before, ops);
    const card = layoutChangeCardFor('lc_words', before, after, before.pages.map((p) => p.id), { before: 'classic', after: 'cinematic', variety: 'steady', beforeVariety: 'varied' })!;
    const rows = layoutChangeRows(after, card);
    expect(rows.map((r) => r.n)).toEqual(card.changes.map((c) => c.n));
    for (const [i, r] of rows.entries()) {
      expect(r.before.name).toBe(compositionById(card.changes[i].before.composition?.id)?.name ?? 'As planned');
      expect(r.after.boxes.length).toBe(3);
    }
    expect(familyChangeWords(card)).toBe('Pages: Classic → Cinematic, steady');
  });

  it('the layout on the page now stays among the options when it came from More layouts, and the More count leaves it out', () => {
    const doc = bookOf();
    const page = doc.pages[1];
    const view = layoutSheetView(doc, page, { more: true });
    const extra = view.options.find((o) => !o.inBook)!;
    expect(extra).toBeTruthy();
    const after = applyOps(doc, [pickComposition(doc, page, extra.entry)!]);
    const reopened = layoutSheetView(after, after.pages[1]);
    const current = reopened.options.find((o) => o.current);
    expect(current?.key).toBe(extra.key);
    expect(reopened.options.filter((o) => o.key === extra.key)).toHaveLength(1);
    const withMore = layoutSheetView(after, after.pages[1], { more: true });
    expect(withMore.options.filter((o) => o.key === extra.key)).toHaveLength(1);
    expect(reopened.more).toBe(withMore.options.length - reopened.options.length);
  });

  it('a kids strip or webtoon lists its own family, so the family it starts with is one the kids sheet offers', () => {
    const strip = bookOf();
    strip.format = { ...strip.format, kind: 'strip', layoutFamily: 'strip', layoutVariety: 'steady' };
    const rows = familyRows(strip, true);
    expect(rows.map((r) => r.id)).toEqual(['strip', 'picturebook', 'quiet', 'classic']);
    expect(rows.filter((r) => r.current).map((r) => r.id)).toEqual(['strip']);
    const webtoon = bookOf();
    webtoon.format = { ...webtoon.format, kind: 'webtoon', layoutFamily: 'webtoon', layoutVariety: 'steady' };
    expect(familyRows(webtoon, true)[0]).toMatchObject({ id: 'webtoon', current: true });
  });

  it('a card option reads aloud with its name, its role and its note', () => {
    const doc = bookOf();
    const [pick] = layoutSheetView(doc, doc.pages[1]).options;
    const spoken = spokenLabelOf(pick);
    expect(spoken.startsWith(`${pick.name}. The Director's pick.`)).toBe(true);
    expect(spokenLabelOf(pick, true)).not.toMatch(/Fits|Tight|Too full/);
  });
});
