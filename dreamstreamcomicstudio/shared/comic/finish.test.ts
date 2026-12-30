// shared/comic/finish.ts (fn-premiere): the one home for title ideas, who is on the Meet the cast page and which part
// of their sheet, and when "Your comic is ready" plays. Synthetic docs only.
import { describe, expect, it } from 'vitest';
import { createEmptyDoc, emptyRender, type AssetRef, type Character, type ComicDoc, type Page } from './doc';
import {
  bookComplete,
  CAST_FIGURE_ASPECT,
  CAST_PLATE_MAX,
  castCropBox,
  castPageShown,
  castPlateMembers,
  castPlateRole,
  completedAt,
  dedicationFor,
  finishInProgress,
  bookOfferStands,
  PREMIERE_SINCE,
  premiereDue,
  titleIdeas
} from './finish';

const AFTER = PREMIERE_SINCE + 60_000;
const sheet = (path: string, w = 1536, h = 1024, extra: Partial<AssetRef> = {}): Character['sheet'] => ({
  status: 'ready',
  history: [],
  asset: { path, source: 'generated', at: AFTER, w, h, ...extra }
});
const member = (id: string, tier: Character['tier'], over: Partial<Character> = {}): Character => ({
  id,
  name: id.replace('c_', ''),
  tier,
  look: { summary: '' },
  refs: [],
  sheet: sheet(`u/x/p/${id}.webp`),
  ...over
});
const drawnPage = (n: number, at = AFTER): Page => ({
  id: `pg_${n}`,
  n,
  summary: '',
  layout: '',
  panels: [],
  balloons: [],
  render: { status: 'ready', history: [], asset: { path: `u/x/p/pg_${n}.webp`, source: 'generated', at } }
});
const docWith = (over: Partial<ComicDoc> = {}): ComicDoc => ({ ...createEmptyDoc('proj_finish', 'The Lost Kite', AFTER), ...over });

describe('titleIdeas (the one title-idea path)', () => {
  const doc = docWith();
  it('cleans, dedupes and caps at three, never the current title', () => {
    expect(
      titleIdeas(['  "The Kite That Flew Away."  ', 'the kite that flew away', 'The Lost Kite', 'Up, Up and Gone', 42, 'Sky Chase', 'One More'], doc)
    ).toEqual(['The Kite That Flew Away', 'Up, Up and Gone', 'Sky Chase']);
  });
  it('drops an idea over the word or length limit instead of cutting it', () => {
    expect(titleIdeas(['A Very Long Title For Young Readers', 'Kite Day'], doc, { kids: true })).toEqual(['Kite Day']);
    expect(titleIdeas(['A Very Long Title For Young Readers'], doc)).toEqual(['A Very Long Title For Young Readers']);
    expect(titleIdeas(['x'.repeat(61), ''], doc)).toEqual([]);
    expect(titleIdeas('not a list', doc)).toEqual([]);
  });
});

describe('Meet the cast members', () => {
  it('leads first, then support, then extras (cast order within a tier), at most six, only shown sheets', () => {
    const cast = [
      member('c_extra', 'extra'),
      member('c_side', 'support'),
      member('c_hero', 'lead'),
      member('c_nosheet', 'lead', { sheet: emptyRender() }),
      member('c_nosize', 'support', { sheet: sheet('u/x/p/nosize.webp', 0, 0) }),
      member('c_blocked', 'support', { sheet: sheet('u/x/p/blocked.webp', 1536, 1024, { safety: { assessed: 'X', at: 1 } }) }),
      member('c_stale', 'support', { sheet: { ...sheet('u/x/p/stale.webp'), status: 'stale' } }),
      member('c_hero2', 'lead'),
      member('c_e2', 'extra'),
      member('c_e3', 'extra')
    ];
    const members = castPlateMembers({ cast });
    expect(members.map((m) => m.id)).toEqual(['c_hero', 'c_hero2', 'c_side', 'c_stale', 'c_extra', 'c_e2']);
    expect(members).toHaveLength(CAST_PLATE_MAX);
    expect(members[0]).toMatchObject({ name: 'hero', role: 'Lead', asset: { path: 'u/x/p/c_hero.webp' } });
  });

  it('role words come from tier and kind, never the private role notes', () => {
    expect(castPlateRole({ tier: 'lead' })).toBe('Lead');
    expect(castPlateRole({ tier: 'support' })).toBe('Support');
    expect(castPlateRole({ tier: 'support', kind: 'animal' })).toBe('Companion');
    expect(castPlateRole({ tier: 'extra' })).toBe('Extra');
    expect(castPlateRole({ tier: 'extra', kind: 'vehicle' })).toBe('Prop');
    const [m] = castPlateMembers({ cast: [member('c_spy', 'lead', { role: 'secretly the villain' })] });
    expect(m.role).toBe('Lead');
  });

  it('the crop is the figure in the frame’s 3:4 shape: the front view of a turnaround, the top of a squarish sheet', () => {
    const shape = (b: { w: number; h: number }, w: number, h: number) => (b.w * w) / (b.h * h);
    const turnaround = castCropBox({ w: 1536, h: 1024 });
    expect(turnaround.x).toBe(0);
    expect(turnaround.w).toBeCloseTo(1 / 3);
    expect(shape(turnaround, 1536, 1024)).toBeCloseTo(CAST_FIGURE_ASPECT);
    const square = castCropBox({ w: 1024, h: 1024 });
    expect(square).toMatchObject({ y: 0, h: 0.6 });
    expect(square.x + square.w / 2).toBeCloseTo(0.5);
    expect(shape(square, 1024, 1024)).toBeCloseTo(CAST_FIGURE_ASPECT);
    const tall = castCropBox({ w: 600, h: 1200 });
    expect(tall).toMatchObject({ x: 0, y: 0, w: 1 });
    expect(shape(tall, 600, 1200)).toBeCloseTo(CAST_FIGURE_ASPECT);
    // A published crop (already 3:4) is used whole, so the public page shows the same figure.
    expect(castCropBox({ w: 512, h: 683 })).toEqual({ x: 0, y: 0, w: 1, h: 1 });
    expect(castCropBox({ w: 1536, h: 2048 })).toEqual({ x: 0, y: 0, w: 1, h: 1 });
    expect(castCropBox({})).toEqual({ x: 0, y: 0, w: 1, h: 1 });
  });

  it('the page shows only when switched on and someone has a sheet', () => {
    const cast = [member('c_hero', 'lead')];
    expect(castPageShown({ cast, book: undefined })).toBe(false);
    expect(castPageShown({ cast, book: { castPage: true } as ComicDoc['book'] })).toBe(true);
    expect(castPageShown({ cast: [member('c_hero', 'lead', { sheet: emptyRender() })], book: { castPage: true } as ComicDoc['book'] })).toBe(false);
  });
});

describe('the premiere', () => {
  it('is due the first time every planned page is drawn, once (premieredAt), never for a handmade book', () => {
    const doc = docWith({ pages: [drawnPage(1), drawnPage(2)] });
    expect(bookComplete(doc)).toBe(true);
    expect(premiereDue(doc)).toBe(true);
    expect(premiereDue({ ...doc, book: { ...doc.book!, premieredAt: AFTER + 1 } })).toBe(false);
    expect(premiereDue({ ...doc, handmade: {} as ComicDoc['handmade'] })).toBe(false);
  });

  it('a page still drawing, failed or withheld is not drawn; an empty book is never complete', () => {
    const base = docWith({ pages: [drawnPage(1), drawnPage(2)] });
    const set = (render: Page['render']) => ({ ...base, pages: [base.pages[0], { ...base.pages[1], render }] });
    expect(bookComplete(set({ status: 'rendering', history: [] }))).toBe(false);
    expect(bookComplete(set({ status: 'failed', history: [] }))).toBe(false);
    expect(bookComplete(set({ status: 'ready', history: [], asset: { path: 'u/x/p/w.webp', source: 'generated', at: AFTER, safety: { assessed: 'X', at: 1 } } }))).toBe(false);
    expect(bookComplete(docWith({ pages: [] }))).toBe(false);
  });

  it('an older comic finished before the premiere shipped never suddenly premieres', () => {
    expect(premiereDue(docWith({ pages: [drawnPage(1, PREMIERE_SINCE - 86_400_000)] }))).toBe(false);
    expect(premiereDue(docWith({ pages: [drawnPage(1, PREMIERE_SINCE - 86_400_000), drawnPage(2)] }))).toBe(true);
  });

  it('a redraw today of a comic finished before the cutoff is not a premiere (its pages were first drawn long ago)', () => {
    const OLD = PREMIERE_SINCE - 30 * 86_400_000;
    const redrawn = (p: Page): Page => ({ ...p, render: { ...p.render, asset: { ...p.render.asset!, path: `${p.render.asset!.path}-v2`, at: AFTER }, history: [p.render.asset!] } });
    const old = docWith({ pages: [drawnPage(1, OLD), redrawn(drawnPage(2, OLD))] });
    expect(completedAt(old)).toBe(OLD);
    expect(premiereDue(old)).toBe(false);
    // The earliest version moved to the archive still counts.
    const archived = docWith({
      pages: [drawnPage(1, OLD), drawnPage(2, AFTER)],
      archive: [{ path: 'u/x/p/pg_2-v0.webp', source: 'generated', at: OLD, targetKey: 'page:pg_2', label: 'Page 2', archivedAt: AFTER }]
    });
    expect(premiereDue(archived)).toBe(false);
    // A page drawn for the first time after the cutoff finishes the book now: that is a premiere.
    expect(premiereDue(docWith({ pages: [drawnPage(1, OLD), drawnPage(2, AFTER)] }))).toBe(true);
  });

  it('waits while the finish is still on the way: a live plan of work, the cover or a page drawing', () => {
    const done = docWith({ pages: [drawnPage(1), drawnPage(2)] });
    const plan = (status: NonNullable<ComicDoc['workPlan']>['status']): ComicDoc['workPlan'] => ({ id: 'wp_1', kind: 'run', status, steps: [], createdAt: AFTER });
    for (const status of ['proposed', 'running', 'paused'] as const) {
      expect(finishInProgress({ ...done, workPlan: plan(status) })).toBe(true);
      expect(premiereDue({ ...done, workPlan: plan(status) })).toBe(false);
    }
    for (const status of ['done', 'declined', 'replaced'] as const) expect(premiereDue({ ...done, workPlan: plan(status) })).toBe(true);
    // A book offer is over once every page is drawn, however it was drawn (a board button, an older card): "Your comic
    // is ready" never waits on a card that has nothing left to offer.
    const book = (status: NonNullable<ComicDoc['workPlan']>['status']): ComicDoc['workPlan'] => ({ ...plan(status)!, kind: 'book' });
    expect(bookOfferStands({ ...done, workPlan: book('proposed') })).toBe(false);
    expect(premiereDue({ ...done, workPlan: book('proposed') })).toBe(true);
    expect(finishInProgress({ ...done, workPlan: book('running') })).toBe(true);
    // With a page still to draw it stands, and so does an older plan of work on a finished comic.
    const half = docWith({ pages: [drawnPage(1), { ...drawnPage(2), render: { status: 'failed', history: [] } }] });
    expect(bookOfferStands({ ...half, workPlan: book('proposed') })).toBe(true);
    expect(bookOfferStands({ ...done, workPlan: plan('proposed') })).toBe(true);
    expect(bookOfferStands({ ...half, workPlan: book('declined') })).toBe(false);
    expect(bookOfferStands({ pages: undefined as never, workPlan: book('proposed') })).toBe(true);
    // The plan's cover step queued or drawing after the last page landed.
    expect(premiereDue({ ...done, cover: { ...done.cover, render: { status: 'queued', history: [] } } })).toBe(false);
    expect(premiereDue({ ...done, cover: { ...done.cover, render: { status: 'rendering', history: [] } } })).toBe(false);
    // A failed cover is not on the way: the book premieres, and its End card offers to make one.
    expect(premiereDue({ ...done, cover: { ...done.cover, render: { status: 'failed', history: [] } } })).toBe(true);
  });
});

describe('dedicationFor', () => {
  it('turns a name into "For …", keeps a whole line as written, and trims to 140', () => {
    expect(dedicationFor('  Grandma ')).toBe('For Grandma');
    expect(dedicationFor('to my brave little brother')).toBe('to my brave little brother');
    expect(dedicationFor('everyone who ever lost a kite')).toBe('everyone who ever lost a kite');
    expect(dedicationFor('   ')).toBe('');
    expect(dedicationFor('x'.repeat(200))).toHaveLength(140);
  });
});
