// Which pictures a change marks, and which it never touches (docs/features/comic-studio-v4.md § A change reaches its
// picture). The money side is the point: a picture the person chose, drew or uploaded is never marked.
import { describe, expect, it } from 'vitest';
import { asset, makeSampleDoc, SAMPLE_NOW } from '../../components/comicstudio/board/__fixtures__/sampleDoc';
import { coverStatus } from './book';
import { coverCastOf, coverSpecHash, normalizeDoc, placeSpecHash, sheetSpecHash, type ComicDoc } from './doc';
import { applyOps, type DocOp } from './ops';
import { changeReachesPicture, changedWhileDrawing, coverOutOfDate, pictureMarks } from './pictureFreshness';
import { coverNeedsDraw, missingSheetsFor } from './plan';
import { inverseOps } from './undo';

const LATER = SAMPLE_NOW + 60_000;

/** Every picture drawn from the comic as it is: Maya's, the market's and the cover's. */
const drawn = (mutate?: (doc: ComicDoc) => void): ComicDoc => {
  const doc = normalizeDoc(
    makeSampleDoc((d) => {
      d.cast[1].sheet = { status: 'ready', history: [], asset: asset('u/proj/sheets/arjun-v1.png') };
      d.places[0].sheet = { status: 'ready', history: [], asset: asset('u/proj/places/market-v1.png') };
      d.cover.render = { status: 'ready', history: [], asset: asset('u/proj/cover-v1.png') };
      mutate?.(d);
    })
  );
  const cast = doc.cast.map((c) => (c.sheet.asset ? { ...c, sheet: { ...c.sheet, specHash: sheetSpecHash(doc, c) } } : c));
  const places = doc.places.map((p) => (p.sheet.asset ? { ...p, sheet: { ...p.sheet, specHash: placeSpecHash(doc, p) } } : p));
  const stamped: ComicDoc = { ...doc, cast, places };
  return { ...stamped, cover: { ...stamped.cover, render: { ...stamped.cover.render, specHash: coverSpecHash(stamped) } } };
};

const CLOTHES: DocOp[] = [{ op: 'character', id: 'ch_maya', patch: { look: { summary: 'Wiry 19-year-old in a mustard kurta', outfit: 'a long green coat' } } }];
/** A change as the server saves it: with its marks. */
const change = (doc: ComicDoc, ops: DocOp[]): ComicDoc => {
  const after = applyOps(doc, ops);
  return applyOps(after, pictureMarks(doc, after));
};
const statusOf = (doc: ComicDoc, id: string) => [...doc.cast, ...doc.places].find((s) => s.id === id)!.sheet.status;

describe('a change marks the pictures it makes wrong', () => {
  it('new clothes mark that character’s picture and nobody else’s, and the next redraw draws it first', () => {
    const doc = drawn();
    expect(missingSheetsFor(doc, doc.pages.slice(0, 1))).toEqual([]);
    const after = change(doc, CLOTHES);
    expect(pictureMarks(doc, applyOps(doc, CLOTHES))).toEqual([{ op: 'render', target: { kind: 'sheet', id: 'ch_maya' }, patch: { status: 'stale' } }]);
    expect([statusOf(after, 'ch_maya'), statusOf(after, 'ch_arjun'), statusOf(after, 'pl_market')]).toEqual(['stale', 'ready', 'ready']);
    expect(after.cast[0].sheet.asset?.path).toBe('u/proj/sheets/maya-v2.png'); // the picture itself stays
    expect(missingSheetsFor(after, after.pages.slice(0, 1)).map((c) => c.id)).toEqual(['ch_maya']);
  });

  it('Undo clears it, and so does going back in two steps', () => {
    const doc = drawn();
    const undo = inverseOps(doc, CLOTHES);
    expect(statusOf(change(change(doc, CLOTHES), undo), 'ch_maya')).toBe('ready');
    const twice: DocOp[] = [{ op: 'character', id: 'ch_maya', patch: { look: { summary: 'Wiry 19-year-old in a mustard kurta', outfit: 'a red scarf' } } }];
    const second = change(change(doc, CLOTHES), twice);
    expect(statusOf(second, 'ch_maya')).toBe('stale');
    expect(statusOf(change(second, undo), 'ch_maya')).toBe('ready');
  });

  it('Undo after its new drawing failed brings the old picture back, current and without the error', () => {
    const doc = drawn();
    const failed = applyOps(change(doc, CLOTHES), [{ op: 'render', target: { kind: 'sheet', id: 'ch_maya' }, patch: { status: 'failed', error: 'It did not work.' } }]);
    const back = change(failed, inverseOps(doc, CLOTHES));
    expect(statusOf(back, 'ch_maya')).toBe('ready');
    expect(back.cast[0].sheet.error).toBeFalsy();
  });

  it('the cleared error still says so on the way to the screen, so an Undo never makes it read the whole comic again', () => {
    const doc = drawn();
    const marked = change(doc, CLOTHES);
    const failed = applyOps(marked, [{ op: 'render', target: { kind: 'sheet', id: 'ch_maya' }, patch: { status: 'failed', error: 'It did not work.' } }]);
    for (const before of [marked, failed]) {
      const sent = JSON.parse(JSON.stringify(pictureMarks(before, applyOps(before, inverseOps(doc, CLOTHES)))));
      expect(sent).toEqual([{ op: 'render', target: { kind: 'sheet', id: 'ch_maya' }, patch: { status: 'ready', error: null } }]);
    }
  });

  it('another look marks every character and place, and its Undo clears them', () => {
    const doc = drawn();
    const look: DocOp[] = [{ op: 'style', patch: { name: 'Soft wash', spec: 'Loose watercolour, soft edges, pale paper.' } }];
    const after = change(doc, look);
    expect([statusOf(after, 'ch_maya'), statusOf(after, 'ch_arjun'), statusOf(after, 'pl_market')]).toEqual(['stale', 'stale', 'stale']);
    const back = change(after, inverseOps(doc, look));
    expect([statusOf(back, 'ch_maya'), statusOf(back, 'ch_arjun'), statusOf(back, 'pl_market')]).toEqual(['ready', 'ready', 'ready']);
  });

  it('new words for a place mark that place only', () => {
    const after = change(drawn(), [{ op: 'place', id: 'pl_market', patch: { look: 'A flooded lane with lanterns' } }]);
    expect([statusOf(after, 'pl_market'), statusOf(after, 'ch_maya')]).toEqual(['stale', 'ready']);
  });
});

describe('what a change never marks', () => {
  it('a change of personality, name or job marks nothing', () => {
    const doc = drawn();
    const ops: DocOp[] = [{ op: 'character', id: 'ch_maya', patch: { personality: 'Quick to laugh', role: 'Courier', name: 'Mina' } }];
    expect(pictureMarks(doc, applyOps(doc, ops))).toEqual([]);
    expect(pictureMarks(doc, doc)).toEqual([]);
  });

  it('a picture the person went back to by choice is never marked', () => {
    const doc = change(drawn(), CLOTHES);
    // The new coat was drawn; they liked the old picture better and went back to it.
    const redrawn = applyOps(doc, [
      { op: 'render', target: { kind: 'sheet', id: 'ch_maya' }, patch: { status: 'ready', asset: asset('u/proj/sheets/maya-v3.png', { at: LATER }), specHash: sheetSpecHash(doc, doc.cast[0]) } }
    ]);
    const back = applyOps(redrawn, [{ op: 'render_use', target: { kind: 'sheet', id: 'ch_maya' }, path: 'u/proj/sheets/maya-v2.png', at: LATER + 1 }]);
    expect(back.cast[0].sheet.asset?.path).toBe('u/proj/sheets/maya-v2.png');
    for (const ops of [CLOTHES, [{ op: 'character', id: 'ch_maya', patch: { look: { summary: 'In a blue raincoat' } } }] as DocOp[], [{ op: 'style', patch: { spec: 'Ink wash.' } }] as DocOp[]]) {
      expect(pictureMarks(back, applyOps(back, ops)).filter((op) => op.op === 'render' && op.target.kind === 'sheet' && op.target.id === 'ch_maya')).toEqual([]);
    }
    expect(missingSheetsFor(back, back.pages.slice(0, 1))).toEqual([]);
  });

  it('artwork drawn by the person, an upload, and a picture with no stamp are never marked', () => {
    const own = drawn((d) => void (d.cast[0].artSource = 'artwork'));
    expect(pictureMarks(own, applyOps(own, CLOTHES))).toEqual([]);
    const upload = drawn((d) => void (d.cast[0].sheet.asset = asset('u/proj/refs/maya.jpg', { source: 'upload' })));
    expect(pictureMarks(upload, applyOps(upload, CLOTHES))).toEqual([]);
    const old = normalizeDoc(makeSampleDoc());
    expect(old.cast[0].sheet.specHash).toBeUndefined();
    expect(pictureMarks(old, applyOps(old, CLOTHES))).toEqual([]);
  });

  it('a picture being drawn is left alone, and is marked when it lands if the comic changed meanwhile', () => {
    const doc = drawn((d) => void (d.cast[0].sheet.status = 'rendering'));
    const after = applyOps(doc, CLOTHES);
    expect(pictureMarks(doc, after)).toEqual([]);
    const landed = applyOps(after, [
      { op: 'render', target: { kind: 'sheet', id: 'ch_maya' }, patch: { status: 'ready', asset: asset('u/proj/sheets/maya-v3.png', { at: LATER }), specHash: sheetSpecHash(doc, doc.cast[0]) } }
    ]);
    const targets = [{ kind: 'sheet', id: 'ch_maya' }, { kind: 'page', id: 'pg_1' }] as const;
    expect(changedWhileDrawing(landed, targets, LATER - 1)).toEqual([{ op: 'render', target: targets[0], patch: { status: 'stale' } }]);
    expect(changedWhileDrawing(landed, targets, LATER + 1)).toEqual([]); // an older picture brought back is not a new one
    const same = applyOps(landed, inverseOps(doc, CLOTHES));
    expect(changedWhileDrawing(same, targets, LATER - 1)).toEqual([]);
    // Put back by a Stop: older than the run, and still marked, because it was right when the run began.
    expect(changedWhileDrawing(landed, [], LATER + 1, targets)).toEqual([{ op: 'render', target: targets[0], patch: { status: 'stale' } }]);
  });

  it('what the character’s page promises is what happens: the next redraw draws the picture only when a change marks it', () => {
    const sheet = (patch: Partial<ComicDoc['cast'][number]['sheet']>) => (d: ComicDoc) => void Object.assign(d.cast[0].sheet, patch);
    const cases: [string, ComicDoc, boolean][] = [
      ['a picture of ours', drawn(), true],
      ['none yet', drawn((d) => void (d.cast[0].sheet = { status: 'none', history: [] })), true],
      ['one that failed', drawn(sheet({ status: 'failed' })), true],
      ['one already waiting for a new one', change(drawn(), CLOTHES), true],
      ['their own drawing', drawn((d) => void (d.cast[0].artSource = 'artwork')), false],
      ['an upload', drawn(sheet({ asset: asset('u/proj/refs/maya.jpg', { source: 'upload' }) })), false],
      ['one from before the stamp', normalizeDoc(makeSampleDoc()), false],
      ['an extra’s', drawn((d) => void (d.cast[0].tier = 'extra')), false],
      ['an older one they went back to', applyOps(drawn(), CLOTHES), false]
    ];
    for (const [name, doc, reaches] of cases) {
      expect(changeReachesPicture(doc, doc.cast[0]), name).toBe(reaches);
      const after = change(doc, [{ op: 'character', id: 'ch_maya', patch: { look: { summary: 'In a blue raincoat', outfit: 'a blue raincoat' } } }]);
      expect(missingSheetsFor(after, after.pages.slice(0, 1)).some((c) => c.id === 'ch_maya'), name).toBe(reaches);
    }
  });
});

describe('the cover', () => {
  const redrawCover = (doc: ComicDoc, path: string, at: number): ComicDoc =>
    applyOps(doc, [{ op: 'render', target: { kind: 'cover' }, patch: { status: 'ready', asset: asset(path, { at }), specHash: coverSpecHash(doc) } }]);
  const goBack = (doc: ComicDoc, path: string): ComicDoc => applyOps(doc, [{ op: 'render_use', target: { kind: 'cover' }, path, at: LATER + 9 }]);

  it('is out of date after new clothes, and current again after Undo or a new drawing', () => {
    const doc = drawn();
    expect(coverOutOfDate(doc)).toBe(false);
    const after = change(doc, CLOTHES);
    expect([coverOutOfDate(after), coverNeedsDraw(after)]).toEqual([true, true]);
    expect(coverOutOfDate(change(after, inverseOps(doc, CLOTHES)))).toBe(false);
    expect(coverOutOfDate(redrawCover(after, 'u/proj/cover-v2.png', LATER))).toBe(false);
  });

  it('an earlier cover the person went back to stays theirs: never out of date, never drawn over', () => {
    const changed = change(drawn(), CLOTHES);
    const back = goBack(redrawCover(changed, 'u/proj/cover-v2.png', LATER), 'u/proj/cover-v1.png');
    expect(back.cover.render.asset?.path).toBe('u/proj/cover-v1.png');
    expect([back.cover.render.kept, coverOutOfDate(back), coverNeedsDraw(back)]).toEqual([true, false, false]);
    expect(normalizeDoc(JSON.parse(JSON.stringify(back))).cover.render.kept).toBe(true); // and the next visit too
    expect(coverStatus(back)).toBe('ready'); // the board says the same
    // An edit of that cover is still that cover.
    const edited = applyOps(back, [
      { op: 'render', target: { kind: 'cover' }, patch: { status: 'ready', asset: asset('u/proj/cover-v3.png', { at: LATER + 20 }), specHash: back.cover.render.specHash, parentPath: 'u/proj/cover-v1.png' } }
    ]);
    expect(coverOutOfDate(edited)).toBe(false);
    // A new drawing of it is a new cover: the next change counts again.
    const anew = redrawCover(back, 'u/proj/cover-v4.png', LATER + 40);
    expect(anew.cover.render.kept).toBeUndefined();
    expect(coverOutOfDate(change(anew, [{ op: 'cover', patch: { title: 'Another title' } }]))).toBe(true);
  });

  it('a cover put back because it fits the comic again is not a choice against it: a later change still counts', () => {
    const doc = drawn();
    const changed = change(doc, CLOTHES);
    // The coat is undone, then the cover from before it comes back: it shows the comic as it is.
    const undone = change(redrawCover(changed, 'u/proj/cover-v2.png', LATER), inverseOps(doc, CLOTHES));
    const back = goBack(undone, 'u/proj/cover-v1.png');
    expect([back.cover.render.kept, coverOutOfDate(back)]).toEqual([undefined, false]);
    const titled = change(back, [{ op: 'cover', patch: { title: 'Another title' } }]);
    expect([coverOutOfDate(titled), coverNeedsDraw(titled)]).toEqual([true, true]);
  });

  it('a look at an older cover and Undo leaves everything as it was: the newest cover is no choice against the comic', () => {
    const titled = redrawCover(change(drawn(), [{ op: 'cover', patch: { title: 'Another title' } }]), 'u/proj/cover-v2.png', LATER);
    const old = change(titled, [{ op: 'cover', patch: { title: 'A third title' } }]);
    expect([coverOutOfDate(old), coverNeedsDraw(old)]).toEqual([true, true]);
    const looked = goBack(old, 'u/proj/cover-v1.png');
    const undone = goBack(looked, 'u/proj/cover-v2.png');
    expect([undone.cover.render.kept, coverOutOfDate(undone), coverNeedsDraw(undone)]).toEqual([undefined, true, true]);
  });

  it('a kept cover stays kept after another picture was tried in its place', () => {
    const back = goBack(redrawCover(change(drawn(), CLOTHES), 'u/proj/cover-v2.png', LATER), 'u/proj/cover-v1.png');
    const upload = applyOps(back, [{ op: 'render', target: { kind: 'cover' }, patch: { status: 'ready', asset: { ...asset('u/proj/mine.png', { at: LATER + 20 }), source: 'upload' }, specHash: undefined, origin: 'upload' } }]);
    const again = goBack(upload, 'u/proj/cover-v1.png');
    expect([again.cover.render.kept, coverOutOfDate(again)]).toEqual([true, false]);
  });

  it('a cover that comes back in place of one held back is not the person’s choice', () => {
    const changed = redrawCover(change(drawn(), CLOTHES), 'u/proj/cover-v2.png', LATER);
    const { asset: shown } = changed.cover.render;
    const held: ComicDoc = { ...changed, cover: { ...changed.cover, render: { ...changed.cover.render, asset: { ...shown!, safety: { assessed: 'X', at: LATER } } } } };
    const back = goBack(held, 'u/proj/cover-v1.png');
    expect([back.cover.render.kept, coverOutOfDate(back)]).toEqual([undefined, true]);
  });

  it('moving people between panels turns no cover out of date: the same people in another order are the same cover', () => {
    const doc = drawn((d) => void (d.cast[1].tier = 'lead'));
    const order = (d: ComicDoc) => coverCastOf(d).map((c) => c.id);
    const pages = doc.pages.map((p) => ({ ...p, panels: p.panels.map((x) => ({ ...x, castIds: ['ch_arjun'] })) }));
    const moved: ComicDoc = { ...doc, pages };
    expect(order(moved)).not.toEqual(order(doc));
    expect(coverSpecHash(moved)).not.toBe(doc.cover.render.specHash);
    expect([coverOutOfDate(moved), coverNeedsDraw(moved), coverStatus(moved)]).toEqual([false, false, 'ready']);
    const after = change(moved, CLOTHES);
    expect([coverOutOfDate(after), coverNeedsDraw(after), coverStatus(after)]).toEqual([true, true, 'stale']);
  });

  it('so it is with all six people a cover can have, and with a crowd nobody leads', () => {
    for (const tier of ['lead', 'extra'] as const) {
      const doc = drawn((d) => {
        const [first] = d.cast;
        d.cast = [1, 2, 3, 4, 5, 6].map((n) => ({ ...first, id: `ch_${n}`, name: `Person ${n}`, tier, companionOf: undefined, look: { ...first.look, outfit: `coat number ${n}` } }));
        d.pages = d.pages.map((p) => ({ ...p, panels: p.panels.map((x, i) => ({ ...x, castIds: d.cast.slice(i % 2).map((c) => c.id) })) }));
      });
      const ids = (d: ComicDoc) => coverCastOf(d).map((c) => c.id);
      const pages = doc.pages.map((p) => ({ ...p, panels: p.panels.map((x, i) => ({ ...x, castIds: [...doc.cast].reverse().slice(0, i === 0 ? 6 : 6 - i).map((c) => c.id) })) }));
      const moved: ComicDoc = { ...doc, pages };
      expect(ids(moved)).toHaveLength(6);
      expect(ids(moved)).not.toEqual(ids(doc));
      expect([coverOutOfDate(moved), coverStatus(moved)]).toEqual([false, 'ready']);
      // Another person's coat is another cover, and a screen may ask as often as it likes.
      const cast = moved.cast.map((c) => (c.id === 'ch_5' ? { ...c, look: { ...c.look, outfit: 'a raincoat' } } : c));
      const at = performance.now();
      for (let i = 0; i < 50; i += 1) expect(coverOutOfDate({ ...moved, cast })).toBe(true);
      expect(performance.now() - at).toBeLessThan(1000);
    }
  });

  it('two takes of the same words are no such choice: the first is out of date like any other after a change', () => {
    const doc = drawn();
    const back = goBack(redrawCover(doc, 'u/proj/cover-v2.png', LATER), 'u/proj/cover-v1.png');
    expect(coverOutOfDate(back)).toBe(false);
    expect([coverOutOfDate(change(back, CLOTHES)), coverNeedsDraw(change(back, CLOTHES))]).toEqual([true, true]);
  });

  it('a book without a cover, a handmade one, an old one without a stamp and one being drawn are not out of date', () => {
    const after = change(drawn(), CLOTHES);
    expect(coverOutOfDate({ ...after, book: { ...after.book, cover: 'none' } as ComicDoc['book'] })).toBe(false);
    expect(coverOutOfDate({ ...after, handmade: {} as ComicDoc['handmade'] })).toBe(false);
    const { specHash: _stamp, ...unstamped } = after.cover.render;
    expect(coverOutOfDate({ ...after, cover: { ...after.cover, render: unstamped } })).toBe(false);
    expect(coverOutOfDate({ ...after, cover: { ...after.cover, render: { ...after.cover.render, status: 'rendering' } } })).toBe(false);
  });
});
