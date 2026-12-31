// @vitest-environment node
// The Style page's numbers and words: the wall of the comic's own pictures (never cropped, never past its room), which
// pictures stand for a long book, the colours measured in them and their plain names.
import { describe, expect, it } from 'vitest';
import type { AssetRef, ComicDoc, StyleOption } from '../../../shared/comic/doc';
import { makeSampleDoc } from '../board/__fixtures__/sampleDoc';
import { STYLE_PRESETS } from '../../../shared/comic/stylePresets';
import { colourName, mainColours, newColours } from './colours';
import { bestPictures, comicPictures, drawnWords, letteringPageOf } from './comicArt';
import { lookPictureOf } from './lookPick';
import { mosaicLayout } from './mosaic';
import { switchWords } from './SwitchLook';

const asset = (path: string, extra: Partial<AssetRef> = {}): AssetRef => ({ path, source: 'generated', at: 0, w: 800, h: 1000, ...extra }) as AssetRef;

/** A comic with a drawn cover and `n` drawn pages. */
const book = (n: number, edit: (d: ComicDoc) => void = () => undefined): ComicDoc =>
  makeSampleDoc((d) => {
    const page = d.pages[0];
    d.style.status = 'drafted';
    d.cover = { ...(d.cover ?? {}), render: { status: 'ready', asset: asset('u/cover.webp', { w: 768, h: 1152 }), history: [] } } as ComicDoc['cover'];
    d.pages = Array.from({ length: n }, (_, i) => ({ ...page, id: `pg_${i + 1}`, n: i + 1, render: { status: 'ready', asset: asset(`u/p${i + 1}.webp`), history: [] } })) as ComicDoc['pages'];
    edit(d);
  });

describe('mosaicLayout', () => {
  const rooms = [
    { width: 1500, height: 1000, gap: 8, minTile: 116 },
    { width: 860, height: 720, gap: 8, minTile: 116 },
    { width: 360, height: 420, gap: 6, minTile: 84 }
  ];
  const shapes = [
    [2 / 3, ...Array(10).fill(0.8)],
    [2 / 3, 0.8, 0.8],
    [1.2, 1.2],
    [0.25, 0.25, 0.25, 0.25],
    [0.8]
  ];

  it('keeps every picture whole, in its own shape, inside the room and clear of the others', () => {
    for (const room of rooms) {
      for (const aspects of shapes) {
        const wall = mosaicLayout(aspects, room)!;
        expect(wall.tiles.length).toBeGreaterThan(0);
        expect(wall.width).toBeLessThanOrEqual(room.width + 0.01);
        expect(wall.height).toBeLessThanOrEqual(room.height + 0.01);
        for (const t of wall.tiles) {
          expect(t.w / t.h).toBeCloseTo(aspects[t.index], 3);
          expect(t.x + t.w).toBeLessThanOrEqual(wall.width + 0.01);
          expect(t.y + t.h).toBeLessThanOrEqual(wall.height + 0.01);
          if (wall.tiles.length > 1) expect(t.w).toBeGreaterThanOrEqual(room.minTile - 0.01);
        }
        for (const [i, a] of wall.tiles.entries())
          for (const b of wall.tiles.slice(i + 1)) expect(a.x + a.w <= b.x + 0.01 || b.x + b.w <= a.x + 0.01 || a.y + a.h <= b.y + 0.01 || b.y + b.h <= a.y + 0.01).toBe(true);
      }
    }
  });

  it('fills a large screen: a cover and ten pages take at least four fifths of the room, all of them shown', () => {
    const room = { width: 1290, height: 1000, gap: 8, minTile: 116 };
    const wall = mosaicLayout(shapes[0], room)!;
    expect(wall.tiles).toHaveLength(11);
    expect((wall.width * wall.height) / (room.width * room.height)).toBeGreaterThan(0.8);
  });

  it('nothing to show, or no room yet, is no wall', () => {
    expect(mosaicLayout([], rooms[0])).toBeNull();
    expect(mosaicLayout([0.8], { ...rooms[0], width: 0 })).toBeNull();
  });
});

describe('the comic’s own pictures', () => {
  it('the cover first, then every drawn page; one that is withheld or over the rating is never listed', () => {
    const doc = book(3, (d) => {
      d.pages[1].render.asset!.safety = { assessed: 'R', by: 'check', at: 0 } as never;
      d.pages[2].render.status = 'failed';
    });
    expect(comicPictures(doc, 'PG').map((p) => p.label)).toEqual(['Cover', 'Page 1']);
  });

  it('a long book is stood for by its cover and pages from beginning to end, the best checked of each stretch', () => {
    const doc = book(20, (d) => {
      d.pages[3].render.qc = { score: 0.9 } as never;
    });
    const all = comicPictures(doc, 'PG');
    const best = bestPictures(doc, all, 6);
    expect(best).toHaveLength(6);
    expect(best[0].label).toBe('Cover');
    expect(best[1].label).toBe('Page 4');
    expect(Number(best[5].label.slice(5))).toBeGreaterThan(16);
    expect(bestPictures(doc, all.slice(0, 4), 6)).toHaveLength(4);
  });

  it('lettering is shown on the drawn page with the most kinds of line, never on one that is not drawn', () => {
    const doc = makeSampleDoc((d) => {
      const [first, second, third] = d.pages;
      // Page 1 is drawn with one kind only, page 5 with all of them; page 2 has all of them and is not drawn.
      first.panels = first.panels.slice(0, 1);
      expect(second.render.status).toBe('none');
      expect(third.render.status).toBe('queued');
    });
    expect(letteringPageOf(doc, 'PG-13')?.id).toBe('pg_5');
    expect(letteringPageOf(makeSampleDoc((d) => d.pages.forEach((p) => (p.render = { status: 'none', history: [] }))), 'PG-13')).toBeUndefined();
  });

  it('says what is drawn and what a new look does to it, and nothing when there is nothing', () => {
    expect(drawnWords(book(10))).toBe('the cover and 10 pages');
    expect(switchWords(book(10))).toBe('The cover and 10 pages stay exactly as drawn and are marked out of date. Nothing is redrawn until you ask.');
    expect(switchWords(book(1, (d) => (d.cover = undefined as never)))).toBe('1 page stays exactly as drawn and is marked out of date. Nothing is redrawn until you ask.');
    const blank = book(0, (d) => (d.cover = undefined as never));
    expect(switchWords(blank)).toBe('');
    // A look chosen before, and still nothing drawn: nothing is put out of date, so the new one applies at once, with Undo.
    expect(switchWords({ ...blank, style: { ...blank.style, status: 'locked' } })).toBe('');
    expect(switchWords(book(1, (d) => ((d.cover = undefined as never), (d.style.status = 'locked'))))).toBe('1 page stays exactly as drawn and is marked out of date. Nothing is redrawn until you ask. It replaces the look you chose.');
  });
});

describe('what a drawn look allows', () => {
  const look = (render: Partial<StyleOption['render']>): Pick<StyleOption, 'render'> => ({ render: { status: 'ready', history: [], asset: asset('u/look.webp'), ...render } });
  const checked = (safety: AssetRef['safety']) => look({ asset: asset('u/look.webp', { safety }) });

  it('a finished picture opens; one over the comic’s rating or withheld is behind the veil; a failed or unfinished one is nothing', () => {
    expect(lookPictureOf(look({}), 'PG')).toBe('open');
    expect(lookPictureOf(checked({ assessed: 'PG', by: 'check', at: 0 }), 'PG')).toBe('open');
    expect(lookPictureOf(checked({ assessed: 'PG-13', by: 'check', at: 0 }), 'PG')).toBe('veiled');
    expect(lookPictureOf(checked({ assessed: 'PG-13', by: 'check', at: 0 }), 'PG-13')).toBe('open');
    expect(lookPictureOf(checked({ quarantined: true, at: 0 }), 'PG-13')).toBe('veiled');
    // An earlier picture may still be on a look that failed or is drawing again: it is not one to open or choose.
    for (const status of ['failed', 'queued', 'rendering', 'none'] as const) expect(lookPictureOf(look({ status }), 'PG-13'), status).toBe('none');
    expect(lookPictureOf(look({ asset: undefined }), 'PG-13')).toBe('none');
  });
});

describe('colours', () => {
  const block = (hex: string, n: number) => Array.from({ length: n }, () => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).concat(255)).flat();

  it('finds the colours that carry a page, strongest first, without its paper and ink', () => {
    const found = mainColours([[...block('#ffffff', 900), ...block('#000000', 300), ...block('#1d3557', 500), ...block('#e63946', 300), ...block('#2a9d8f', 6)]]);
    expect(found).toHaveLength(2);
    expect(found).toEqual(expect.arrayContaining(['#1d3557', '#e63946']));
    expect(mainColours([[...block('#ffffff', 50), ...block('#777777', 50)]])).toEqual([]);
    expect(mainColours([])).toEqual([]);
  });

  it('offers only what the palette does not already have', () => {
    expect(newColours(['#1c3459', '#e63946'], ['#1d3557'])).toEqual(['#e63946']);
  });

  it('names colours the way people do', () => {
    expect(Object.fromEntries(['#1d3557', '#f1faee', '#e63946', '#000000', '#ffffff', '#808080', '#d8a23a'].map((c) => [c, colourName(c)]))).toMatchObject({
      '#1d3557': 'Navy',
      '#e63946': 'Red',
      '#000000': 'Black',
      '#ffffff': 'White',
      '#808080': 'Grey'
    });
    expect(colourName('nope')).toBe('Colour');
  });

  it('gives the colours of one look different names, so two bars never read the same', () => {
    expect([colourName('#f2cc8f'), colourName('#f4f1de')]).toEqual(['Sand', 'Cream']);
    for (const { id, palette } of STYLE_PRESETS) {
      const names = palette.map((c) => colourName(c));
      expect(new Set(names).size, `${id}: ${names.join(', ')}`).toBe(names.length);
    }
  });
});
