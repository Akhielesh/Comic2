// Which page "Page 1 in 4 looks" shows and which looks it names. Invented stories only.
import { describe, expect, it } from 'vitest';
import { createEmptyDoc, emptyRender, type ComicDoc, type Page, type StyleOption } from './doc';
import { PAGE_LOOKS, lookPageOf, nextPageLooksOf, otherPageLooksOf, pageLooksOf, swapLook } from './pageLooks';
import { isSampleLook } from './sampleLooks';
import { STYLE_PRESETS, getStylePreset } from './stylePresets';

const NOW = 1_700_000_000_000;
const page = (n: number): Page => ({
  id: `pg_${n}`,
  n,
  layout: 'two_row',
  panels: [{ id: `pn_${n}`, size: 'wide', shot: 'wide', action: 'A kite climbs over the harbour.', castIds: [], lines: [] }],
  lettering: [],
  render: emptyRender()
}) as unknown as Page;
const written = (edit: (d: ComicDoc) => void = () => undefined): ComicDoc => {
  const doc = createEmptyDoc('p1', 'Harbour Kites', NOW);
  doc.pages = [page(1), page(2)];
  doc.planStatus = 'draft';
  edit(doc);
  return doc;
};
const drawnIn = (doc: ComicDoc, ids: string[]): void => {
  doc.style.options = ids.map((id): StyleOption => ({ id: `o_${id}`, name: getStylePreset(id)!.name, spec: 'x', pageId: 'pg_1', render: { status: 'ready', history: [], asset: { path: `u/${id}.webp`, source: 'generated', at: NOW } } }));
};

describe('page 1 in four looks', () => {
  it('is page 1 once it is written and nothing is drawn', () => {
    expect(lookPageOf(written())?.id).toBe('pg_1');
    expect(lookPageOf(createEmptyDoc('p1', 'Harbour Kites', NOW))).toBeUndefined();
    expect(lookPageOf(written((d) => (d.pages[1].render = { ...emptyRender(), status: 'ready', asset: { path: 'u/2.webp', source: 'generated', at: NOW } })))).toBeUndefined();
    expect(lookPageOf(written((d) => (d.pages[1].render = { ...emptyRender(), status: 'queued' })))).toBeUndefined();
  });

  it('is never offered in a handmade book or while the person’s own drawings lead the look', () => {
    expect(pageLooksOf(written((d) => (d.handmade = { photos: [], pages: [] } as unknown as ComicDoc['handmade'])))).toBeNull();
    expect(
      pageLooksOf(
        written((d) => {
          d.style.refs = [{ path: 'u/style/d1.png', source: 'upload', at: NOW, w: 800, h: 800, photo: false }];
          d.style.lead = 'samples';
        })
      )
    ).toBeNull();
  });

  it('names four different looks, the comic’s own first', () => {
    const own = STYLE_PRESETS[STYLE_PRESETS.length - 1].id;
    const looks = pageLooksOf(written((d) => ((d.style.status = 'drafted'), (d.style.presetId = own))))!;
    expect(looks.presetIds).toHaveLength(PAGE_LOOKS);
    expect(new Set(looks.presetIds).size).toBe(PAGE_LOOKS);
    expect(looks.presetIds[0]).toBe(own);
  });

  it('shows four looks that have a picture; the looks without one still follow in the next sets', () => {
    const doc = written((d) => (d.brief = { ...d.brief, genre: 'space opera' }));
    const first = pageLooksOf(doc)!.presetIds;
    expect(first.every(isSampleLook), first.join(', ')).toBe(true);
    const all = pageLooksAll(doc);
    expect(all.slice(0, PAGE_LOOKS)).toEqual(first);
    expect([...all].sort()).toEqual(STYLE_PRESETS.map((p) => p.id).sort());
  });

  it('the next set leaves out the looks the page was shown in; a single look left is no choice', () => {
    const doc = written();
    const first = pageLooksOf(doc)!.presetIds;
    expect(nextPageLooksOf(doc)!.presetIds).toEqual(first);
    drawnIn(doc, first);
    const next = nextPageLooksOf(doc)!;
    expect(next).toEqual(otherPageLooksOf(doc, 'pg_1'));
    expect(next.presetIds.some((id) => first.includes(id))).toBe(false);
    drawnIn(doc, pageLooksAll(doc).slice(1));
    expect(nextPageLooksOf(doc)).toBeNull();
    expect(otherPageLooksOf(doc, 'pg_2')).toBeNull();
  });

  it('a swap keeps the place and the count, and never makes two of one look', () => {
    const doc = written();
    const looks = pageLooksOf(doc)!.presetIds;
    const outside = STYLE_PRESETS.find((p) => !looks.includes(p.id))!.id;
    expect(swapLook(doc, looks, looks[1], outside)).toEqual([looks[0], outside, looks[2], looks[3]]);
    expect(swapLook(doc, looks, looks[1], looks[0])).toEqual(looks);
    expect(swapLook(doc, looks, looks[1], 'not-a-look')).toEqual(looks);
  });
});

/** Every look a page can be shown in. */
const pageLooksAll = (doc: ComicDoc): string[] => {
  const out: string[] = [];
  const copy: ComicDoc = { ...doc, style: { ...doc.style, options: [] } };
  for (let next = pageLooksOf(copy); next; next = otherPageLooksOf(copy, 'pg_1')) {
    out.push(...next.presetIds);
    drawnIn(copy, out);
  }
  return out;
};
