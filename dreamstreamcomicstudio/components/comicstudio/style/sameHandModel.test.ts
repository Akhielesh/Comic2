// Same hand's client model (style-from-drawings.md § Same hand), on synthetic comics: the Style check card's view (miss,
// redrawing, kept, pass) and its Redraw closer (the page's own quote travels as quotedUsd, the flags as styleNote);
// a tile's word with Redraw closer only when drifting in Exactly and not drawing; the figures the person can use as
// drawn (the one already used by its own box; none for published-looking art); what still waits of the rest after page
// 1 passes; and a plan that ended.
import { describe, expect, it } from 'vitest';
import type { Character, ComicDoc, Page, QcStyle, RefAsset, StyleFigure } from '../../../shared/comic/doc';
import { makeSampleDoc } from '../board/__fixtures__/sampleDoc';
import { pageDrawUsd } from '../board/boardModel';
import { costFormat } from '../conversation/cost';
import { figureCast, figureRows, redrawCloserAction, SAME_HAND_COPY, styleCheckChatView, tileStyleView } from './sameHandModel';

const drawing = (path: string, extra: Partial<RefAsset> = {}): RefAsset => ({ path, source: 'upload', at: 1, w: 800, h: 600, photo: false, ...extra });
const PASS: QcStyle = { fit: { score: 0.88, flags: [] }, sameHand: 0.8 };
const MISS: QcStyle = { fit: { score: 0.5, flags: ['thin_lines', 'shading'] }, sameHand: 0.4 };
const FIGURES: StyleFigure[] = [
  { sample: 'u/style/d1.png', box: [100, 100, 500, 900], kind: 'person' },
  { sample: 'u/style/d2.png', box: [200, 200, 600, 600], kind: 'animal' },
  { sample: 'u/style/gone.png', box: [0, 0, 500, 500], kind: 'creature' }
];

const withStyle = (p: Page, style?: QcStyle, status: Page['render']['status'] = 'ready'): Page => ({
  ...p,
  render: { ...p.render, status, asset: { path: `u/x/p/${p.id}.webp`, source: 'generated', at: 1 }, ...(style ? { qc: { score: 0.8, issues: [], checkedAt: 1, style } } : {}) }
});

const comic = (opts: { strength?: 'exact' | 'inspired'; p1?: QcStyle; p1Status?: Page['render']['status']; pilot?: 'pass' | 'miss' | 'kept'; edit?: (d: ComicDoc) => void } = {}): ComicDoc =>
  makeSampleDoc((d) => {
    d.style = { ...d.style, refs: [drawing('u/style/d1.png', { best: true }), drawing('u/style/d2.png'), drawing('u/style/d3.png', { hidden: true })], lead: 'samples', strength: opts.strength ?? 'exact' };
    d.style.profile = { v: 1, key: 'k', status: 'read', at: 1, samples: ['u/style/d1.png', 'u/style/d2.png'], bands: {} as never, centre: {} as never, palette: [], figures: FIGURES };
    d.pages = d.pages.map((p, i) => (i === 0 ? withStyle(p, opts.p1, opts.p1Status) : p));
    if (opts.pilot) d.style.pilot = { pageId: d.pages[0].id, verdict: opts.pilot, at: 1 };
    opts.edit?.(d);
  });

const dollars = costFormat({ governed: false });
// The rest: page 2 (never drawn), page 6 (failed), a page that left the comic, and the cover.
const card = (doc: ComicDoc) => ({ pageId: doc.pages[0].id, rest: [doc.pages[1].id, doc.pages[5].id, 'pg_gone'], cover: true });

describe('the Style check card view', () => {
  it('a miss: the drift in words, Redraw page 1 closer at its own quote with the flags, and what Keep going draws', () => {
    const doc = comic({ p1: MISS, pilot: 'miss' });
    const view = styleCheckChatView(doc, card(doc), dollars, { byok: false })!;
    expect(view.state).toBe('miss');
    expect(view.words).toBe('Lines are thinner than yours; added shading; colours match.');
    const usd = pageDrawUsd(doc, doc.pages[0].id, false);
    expect(view.redraw.usd).toBe(usd);
    expect(view.redraw.label).toMatch(/^Redraw page 1 closer · /);
    expect(view.redraw.action).toEqual({ type: 'render_pages', pageIds: [doc.pages[0].id], force: true, includeCover: false, styleNote: ['thin_lines', 'shading'], quotedUsd: usd });
    // Pages that left the comic are not counted.
    expect(view.keep).toEqual({ pages: 2, cover: true });
    expect(SAME_HAND_COPY.keepNote(1, view.keep.pages, view.keep.cover)).toBe('Keep going keeps page 1 as it is and draws the other 2 pages and the cover under the approval you already gave.');
    expect(view.sample?.path).toBe('u/style/d1.png');
    expect(view.exact).toBe(true);
    expect(view.restWaits).toBe(true);
    expect(view.ended).toBe(false);
  });

  it('page 1 passed after Redraw closer: the rest still waits for Keep going; what was drawn since does not', () => {
    const passed = comic({ p1: PASS, pilot: 'pass' });
    const view = styleCheckChatView(passed, { ...card(passed), at: 5 }, dollars, { byok: false })!;
    expect(view.state).toBe('pass');
    expect(view.restWaits).toBe(true);
    expect(view.keep).toEqual({ pages: 2, cover: true });
    expect(SAME_HAND_COPY.keepNotePass(view.keep.pages, view.keep.cover)).toBe('Keep going draws the other 2 pages and the cover under the approval you already gave.');
    // Page 2 and the cover were drawn after the run stopped: only page 6 waits.
    const drawn = comic({
      p1: PASS,
      pilot: 'pass',
      edit: (d) => {
        d.pages[1] = { ...d.pages[1], render: { ...d.pages[1].render, status: 'ready', asset: { path: 'u/x/p2.webp', source: 'generated', at: 9 } } };
        d.cover = { ...d.cover, render: { ...d.cover.render, status: 'ready', asset: { path: 'u/x/cover.webp', source: 'generated', at: 9 } } };
      }
    });
    expect(styleCheckChatView(drawn, { ...card(drawn), at: 5 }, dollars, { byok: false })!.keep).toEqual({ pages: 1, cover: false });
    const none = { pageId: passed.pages[0].id, rest: [] as string[], cover: false };
    expect(styleCheckChatView(passed, none, dollars, { byok: false })!.restWaits).toBe(false);
  });

  it('a card from a plan of work that ended reads as ended', () => {
    const doc = comic({ p1: MISS, pilot: 'miss', edit: (d) => void (d.workPlan = { id: 'wp_1', status: 'declined' } as never) });
    expect(styleCheckChatView(doc, { ...card(doc), planId: 'wp_1' }, dollars, { byok: false })!.ended).toBe(true);
    const paused = comic({ p1: MISS, pilot: 'miss', edit: (d) => void (d.workPlan = { id: 'wp_1', status: 'paused' } as never) });
    expect(styleCheckChatView(paused, { ...card(paused), planId: 'wp_1' }, dollars, { byok: false })!.ended).toBe(false);
    expect(styleCheckChatView(paused, { ...card(paused), planId: 'wp_old' }, dollars, { byok: false })!.ended).toBe(true);
  });

  it('redrawing, kept and passed read as such', () => {
    const drawingAgain = comic({ p1: MISS, pilot: 'miss', p1Status: 'rendering' });
    expect(styleCheckChatView(drawingAgain, card(drawingAgain), dollars, { byok: false })!.state).toBe('redrawing');
    const kept = comic({ p1: MISS, pilot: 'kept' });
    expect(styleCheckChatView(kept, card(kept), dollars, { byok: false })!.state).toBe('kept');
    const passed = comic({ p1: PASS, pilot: 'pass' });
    const view = styleCheckChatView(passed, card(passed), dollars, { byok: false })!;
    expect(view.state).toBe('pass');
    expect(view.words).toBe('Page 1 now reads as the same hand as your drawings.');
    expect(styleCheckChatView(passed, { pageId: 'pg_gone' }, dollars, { byok: false })).toBeNull();
  });

  it('a governed person reads a share of their usage, never a dollar', () => {
    const doc = comic({ p1: MISS, pilot: 'miss' });
    const usage = costFormat({ governed: true, pctPerUsd: 10 });
    const view = styleCheckChatView(doc, card(doc), usage, { byok: false })!;
    expect(view.redraw.label).not.toMatch(/\$/);
    expect(view.redraw.spoken).not.toMatch(/\$/);
  });
});

describe('a tile’s word', () => {
  it('Same hand: the word, no button', () => {
    const doc = comic({ p1: PASS });
    expect(tileStyleView(doc, doc.pages[0], true, { byok: false })).toEqual({ state: 'same', word: 'Same hand', flags: [] });
  });

  it('Drifting in Exactly: the note and Redraw closer at the page’s quote; Inspired: the words only', () => {
    const doc = comic({ p1: MISS });
    const view = tileStyleView(doc, doc.pages[0], true, { byok: false })!;
    expect(view).toMatchObject({ state: 'drifting', word: 'Drifting', note: 'Lines are thinner than yours; added shading; colours match.' });
    expect(view.redraw).toEqual(redrawCloserAction(doc, doc.pages[0], { byok: false }));
    const inspired = comic({ p1: MISS, strength: 'inspired' });
    const loose = tileStyleView(inspired, inspired.pages[0], true, { byok: false })!;
    expect(loose.state).toBe('drifting');
    expect(loose.redraw).toBeUndefined();
  });

  it('no word with the flag off, on a page never checked, or while it draws again', () => {
    const doc = comic({ p1: MISS });
    expect(tileStyleView(doc, doc.pages[0], false, { byok: false })).toBeNull();
    expect(tileStyleView(doc, doc.pages[1], true, { byok: false })).toBeNull();
    const busy = comic({ p1: MISS, p1Status: 'queued' });
    expect(tileStyleView(busy, busy.pages[0], true, { byok: false })).toBeNull();
  });
});

describe('characters in your drawings', () => {
  const adopted = (doc: ComicDoc, id: string, sample: string, box = FIGURES.find((f) => f.sample === sample)!.box): ComicDoc => {
    const crop = drawing(`u/refs/${id}-crop.webp`, { source: 'derived', derivedFrom: sample, subject: 'artwork', addedBy: 'import', figure: { box: [...box] } });
    return { ...doc, cast: doc.cast.map((c) => (c.id === id ? ({ ...c, artSource: 'artwork', refs: [crop], sheet: { status: 'ready', asset: { path: crop.path, source: 'derived', at: 2 }, history: [] } } as Character) : c)) };
  };

  it('one row per figure in a drawing still in Style, numbered as the drawings are, with its crop', () => {
    const rows = figureRows(comic());
    expect(rows.map((r) => [r.kind, r.n, r.alt])).toEqual([
      ['Someone', 1, 'Someone in drawing 1'],
      ['An animal', 2, 'An animal in drawing 2']
    ]);
    expect(rows[0].crop).toEqual({ width: expect.any(String), height: expect.any(String), left: expect.any(String), top: expect.any(String) });
    expect(rows.every((r) => !r.adoptedBy)).toBe(true);
  });

  it('a figure already used reads as its character', () => {
    const doc = adopted(comic(), 'ch_maya', 'u/style/d2.png');
    const rows = figureRows(doc);
    expect(rows[0].adoptedBy).toBeUndefined();
    expect(rows[1].adoptedBy).toEqual({ id: 'ch_maya', name: 'Maya', path: 'u/refs/ch_maya-crop.webp' });
  });

  it('two figures in one drawing are two figures: using one leaves the other free (its box tells them apart)', () => {
    const doc = comic({ edit: (d) => void (d.style.profile!.figures = [FIGURES[0], { sample: 'u/style/d1.png', box: [550, 100, 950, 900], kind: 'animal' }]) });
    const rows = figureRows(adopted(doc, 'ch_maya', 'u/style/d1.png', [101, 99, 501, 900]));
    expect(rows.map((r) => r.adoptedBy?.id)).toEqual(['ch_maya', undefined]);
    // An older crop without its box claims no figure.
    const old = adopted(doc, 'ch_maya', 'u/style/d1.png');
    const c = old.cast.find((x) => x.id === 'ch_maya')!;
    delete c.refs[0].figure;
    expect(figureRows(old).every((r) => !r.adoptedBy)).toBe(true);
  });

  it('drawings that look like published art offer no figure (they lead only as an inspiration)', () => {
    expect(figureRows(comic({ edit: (d) => void (d.style.profile!.published = true) }))).toEqual([]);
  });

  it('the cast to pick from leaves the extras out', () => {
    expect(figureCast(comic()).map((c) => c.name)).toEqual(['Maya', 'Arjun']);
  });
});
