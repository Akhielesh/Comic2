// @vitest-environment node
// "From a picture in the book · Free" (cover_from_page, PUB-1 docs/features/publishing-releases.md): a part of a drawn
// page becomes the cover through one commit, fitted to the cover's shape and cut into the comic's art lane; the painted
// cover stays in the versions and Undo brings it back with its lettering. Fakes only: no paid call, no network,
// synthetic docs.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { coverSpecHash, emptyRender, normalizeDoc, type AssetRef, type ComicDoc } from '../../../../shared/comic/doc.js';
import type { StudioAction } from '../../../../shared/comic/ops.js';
import { coverOutOfDate } from '../../../../shared/comic/pictureFreshness.js';
import { startAction } from '../jobs.js';
import { fakeAssetStore, newSession, plannedDoc, testContext } from '../orchestrator.fakes.js';
import { isServerArt } from '../publication/snapshot.js';
import { ACTION_HANDLERS } from './index.js';
import { coverCutBox } from './release.js';

const own = (name: string) => `u/user-1/p/proj-1/img/${name}.webp`;
const art = (name: string, extra: Partial<AssetRef> = {}): AssetRef => ({ path: own(name), source: 'generated', at: 1, w: 1600, h: 2400, safety: { assessed: 'G', at: 1 }, ...extra });

/** plannedDoc at 2:3 with every page drawn and a painted cover (title in the art, a reader description). */
const drawnDoc = (cover = true): ComicDoc => {
  const doc = plannedDoc();
  doc.format = { ...doc.format, pageAspect: '2:3' };
  doc.planStatus = 'approved';
  doc.pages = doc.pages.map((p) => ({ ...p, render: { ...emptyRender(), status: 'ready', asset: art(`p${p.n}`) } }));
  if (cover) doc.cover = { ...doc.cover, title: 'Spice Run', lettering: 'in_art', readerAlt: 'Maya on a rooftop', render: { ...emptyRender(), status: 'ready', asset: art('cover'), costUsd: 0.04 } };
  return doc;
};

const act = async (doc: ComicDoc, action: StudioAction, assets = fakeAssetStore()) => {
  const session = newSession(doc);
  const ctx = testContext(session, { assets });
  const started = await startAction(ctx, action as never, { confirmed: false });
  await started.done;
  return { session, ctx, started, assets };
};

beforeEach(() => {
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

describe('cover_from_page: a cover from a picture in the book (free)', () => {
  it('is a registered free action, never a spend', () => {
    expect(ACTION_HANDLERS.cover_from_page).toMatchObject({ type: 'cover_from_page', spend: false });
    expect(ACTION_HANDLERS.cover_from_page_undo).toMatchObject({ type: 'cover_from_page_undo', spend: false });
  });

  it('cuts the picked part, fitted to the cover shape, into the art lane and sets it as the cover in one commit', async () => {
    const { session, ctx, started, assets } = await act(drawnDoc(), { type: 'cover_from_page', pageId: 'pg_2', box: { x: 0, y: 0, w: 1, h: 0.5 } });
    expect(started.outcome).toMatchObject({ status: 'done', message: expect.stringMatching(/Page 2’s picture is your cover now, free/) });
    // The cut keeps the cover's 2:3 shape inside the picked part.
    expect(assets.cuts).toHaveLength(1);
    const cut = assets.cuts[0];
    expect(cut.path).toBe(own('p2'));
    expect((cut.box.w * 1600) / (cut.box.h * 2400)).toBeCloseTo(2 / 3, 2);
    expect(cut.box.y + cut.box.h).toBeLessThanOrEqual(0.5 + 1e-9);
    const cover = session.doc.cover;
    expect(cover.render).toMatchObject({ status: 'ready', origin: 'derived', parentPath: own('p2'), costUsd: 0, note: 'Cut from page 2' });
    expect(cover.render.asset).toMatchObject({ source: 'derived', derivedFrom: own('p2') });
    // Publishes like drawn art (the server's own lane, never an upload).
    expect(isServerArt(cover.render.asset)).toBe(true);
    // The painted cover is kept in the versions; the title is software lettering now.
    expect(cover.render.history.map((v) => v.path)).toContain(own('cover'));
    expect(cover.lettering).toBe('overlay');
    expect(cover.readerAlt).toBeUndefined();
    expect(cover.source).toMatchObject({ kind: 'page', pageId: 'pg_2', prev: { lettering: 'in_art', readerAlt: 'Maya on a rooftop' } });
    // Nothing spent, nothing drawn.
    expect(ctx.imagesFake.calls).toHaveLength(0);
    expect(ctx.billingFake.reserves).toHaveLength(0);
  });

  it('Undo brings the painted cover back with its lettering and description, and is refused once the cover changed', async () => {
    const first = await act(drawnDoc(), { type: 'cover_from_page', pageId: 'pg_1', box: { x: 0, y: 0, w: 1, h: 1 } });
    const cutPath = first.session.doc.cover.render.asset!.path;
    const undo = await act(first.session.doc, { type: 'cover_from_page_undo', path: cutPath });
    expect(undo.started.outcome).toMatchObject({ status: 'done', message: 'Your earlier cover is back.' });
    const cover = undo.session.doc.cover;
    expect(cover.render.asset?.path).toBe(own('cover'));
    expect(cover.lettering).toBe('in_art');
    expect(cover.readerAlt).toBe('Maya on a rooftop');
    expect(cover.source).toBeUndefined();
    // A stale Undo (the cover is not that cut any more) changes nothing.
    const stale = await act(undo.session.doc, { type: 'cover_from_page_undo', path: cutPath });
    expect(stale.started.outcome).toMatchObject({ status: 'blocked', code: 'CONFLICT' });
    expect(stale.session.doc.cover.render.asset?.path).toBe(own('cover'));
  });

  it('Undo leaves the cover as current or as out of date as it was: nobody chose it against the comic', async () => {
    for (const title of [undefined, 'A title from later']) {
      const doc = drawnDoc();
      doc.cover.lettering = 'in_art';
      doc.cover.render.specHash = coverSpecHash(doc);
      if (title) doc.cover.title = title;
      const cut = await act(doc, { type: 'cover_from_page', pageId: 'pg_1', box: { x: 0, y: 0, w: 1, h: 1 } });
      const undo = await act(cut.session.doc, { type: 'cover_from_page_undo', path: cut.session.doc.cover.render.asset!.path });
      const after = undo.session.doc;
      expect(after.cover.render.kept).toBeUndefined();
      expect(coverOutOfDate(after)).toBe(!!title);
      expect(coverOutOfDate({ ...after, cover: { ...after.cover, title: 'Another one' } })).toBe(true);
    }
  });

  it('a comic with no cover yet: Undo empties the cover and keeps the cut in its versions', async () => {
    const first = await act(drawnDoc(false), { type: 'cover_from_page', pageId: 'pg_1', box: { x: 0.1, y: 0.1, w: 0.8, h: 0.8 } });
    const cutPath = first.session.doc.cover.render.asset!.path;
    const undo = await act(first.session.doc, { type: 'cover_from_page_undo', path: cutPath });
    expect(undo.started.outcome).toMatchObject({ status: 'done', message: 'The cover is empty again.' });
    expect(undo.session.doc.cover.render.status).toBe('none');
    expect(undo.session.doc.cover.render.asset).toBeUndefined();
    expect(undo.session.doc.cover.render.history.map((v) => v.path)).toContain(cutPath);
  });

  it('cut, undo, cut again with no cover: Undo goes back to no cover, never to the first cut', async () => {
    const assets = fakeAssetStore();
    const a = await act(drawnDoc(false), { type: 'cover_from_page', pageId: 'pg_1', box: { x: 0.1, y: 0.1, w: 0.8, h: 0.8 } }, assets);
    const cutA = a.session.doc.cover.render.asset!.path;
    expect(a.session.doc.cover.source?.prev).toMatchObject({ none: true });
    const back = await act(a.session.doc, { type: 'cover_from_page_undo', path: cutA }, assets);
    expect(back.session.doc.cover.render.status).toBe('none');
    const b = await act(back.session.doc, { type: 'cover_from_page', pageId: 'pg_2', box: { x: 0.1, y: 0.1, w: 0.8, h: 0.8 } }, assets);
    const cutB = b.session.doc.cover.render.asset!.path;
    expect(cutB).not.toBe(cutA);
    const undo = await act(b.session.doc, { type: 'cover_from_page_undo', path: cutB }, assets);
    expect(undo.started.outcome).toMatchObject({ status: 'done', message: 'The cover is empty again.' });
    expect(undo.session.doc.cover.render.status).toBe('none');
    expect(undo.session.doc.cover.render.asset).toBeUndefined();
    expect(undo.session.doc.cover.render.history.map((v) => v.path)).toEqual(expect.arrayContaining([cutA, cutB]));
  });

  it('a second cut over a first one: Undo goes back to exactly the cover it replaced', async () => {
    const assets = fakeAssetStore();
    const a = await act(drawnDoc(), { type: 'cover_from_page', pageId: 'pg_1', box: { x: 0, y: 0, w: 1, h: 1 } }, assets);
    const cutA = a.session.doc.cover.render.asset!.path;
    const b = await act(a.session.doc, { type: 'cover_from_page', pageId: 'pg_2', box: { x: 0, y: 0, w: 1, h: 0.5 } }, assets);
    expect(b.session.doc.cover.source?.prev).toMatchObject({ path: cutA, lettering: 'overlay' });
    const undo = await act(b.session.doc, { type: 'cover_from_page_undo', path: b.session.doc.cover.render.asset!.path }, assets);
    expect(undo.session.doc.cover.render.asset?.path).toBe(cutA);
    expect(undo.session.doc.cover.lettering).toBe('overlay');
  });

  it('refuses a handmade book, an undrawn page, an outside image, a busy cover and a part too small to be sharp', async () => {
    const handmade = normalizeDoc({ ...drawnDoc(), handmade: { v: 1 } as unknown as ComicDoc['handmade'] });
    expect((await act(handmade, { type: 'cover_from_page', pageId: 'pg_1', box: { x: 0, y: 0, w: 1, h: 1 } })).started.outcome).toMatchObject({ status: 'blocked', code: 'CONFLICT', message: expect.stringMatching(/handmade/) });

    const undrawn = drawnDoc();
    undrawn.pages[2] = { ...undrawn.pages[2], render: emptyRender() };
    expect((await act(undrawn, { type: 'cover_from_page', pageId: 'pg_3', box: { x: 0, y: 0, w: 1, h: 1 } })).started.outcome).toMatchObject({ status: 'blocked', message: expect.stringMatching(/isn’t drawn/) });

    const outside = drawnDoc();
    outside.pages[0] = { ...outside.pages[0], render: { ...outside.pages[0].render, asset: art('p1', { source: 'upload' }) } };
    expect((await act(outside, { type: 'cover_from_page', pageId: 'pg_1', box: { x: 0, y: 0, w: 1, h: 1 } })).started.outcome).toMatchObject({ status: 'blocked', message: expect.stringMatching(/from outside the studio/) });

    const busy = drawnDoc();
    busy.cover = { ...busy.cover, render: { ...busy.cover.render, status: 'rendering' } };
    expect((await act(busy, { type: 'cover_from_page', pageId: 'pg_1', box: { x: 0, y: 0, w: 1, h: 1 } })).started.outcome).toMatchObject({ status: 'blocked', code: 'CONFLICT' });

    const tiny = await act(drawnDoc(), { type: 'cover_from_page', pageId: 'pg_1', box: { x: 0, y: 0, w: 0.2, h: 0.2 } });
    expect(tiny.started.outcome).toMatchObject({ status: 'blocked', message: expect.stringMatching(/too small/) });
    expect(tiny.assets.cuts).toHaveLength(0);

    const junk = await act(drawnDoc(), { type: 'cover_from_page', pageId: '../pg_1', box: { x: 0, y: 0, w: 1, h: 1 } });
    expect(junk.started.outcome).toMatchObject({ status: 'blocked' });
  });

  it('leaves the cover alone (and removes the cut) when the page changed while the cut was made', async () => {
    const assets = fakeAssetStore();
    const doc = drawnDoc();
    const session = newSession(doc);
    const ctx = testContext(session, { assets });
    const cropArt = assets.cropArt!.bind(assets);
    assets.cropArt = async (args) => {
      const out = await cropArt(args);
      // A redraw lands meanwhile.
      session.commit([{ op: 'render', target: { kind: 'page', id: 'pg_1' }, patch: { asset: art('p1-new') } }], { origin: 'job', label: 'redraw' });
      return out;
    };
    const started = await startAction(ctx, { type: 'cover_from_page', pageId: 'pg_1', box: { x: 0, y: 0, w: 1, h: 1 } } as never, { confirmed: false });
    await started.done;
    expect(started.outcome).toMatchObject({ status: 'blocked', code: 'CONFLICT' });
    expect(session.doc.cover.render.asset?.path).toBe(own('cover'));
    await new Promise((r) => setTimeout(r, 0));
    expect(assets.removed).toEqual(expect.arrayContaining([expect.stringMatching(/cut-/)]));
  });

  it('coverCutBox keeps the cover shape for square and wide pages', () => {
    const square = coverCutBox({ x: 0, y: 0, w: 1, h: 1 }, '1:1', { w: 1000, h: 1000 });
    expect(square.w * 1000).toBeCloseTo(square.h * 1000, 3);
    const tall = coverCutBox({ x: 0, y: 0, w: 1, h: 0.5 }, '2:3', { w: 1200, h: 1800 });
    expect((tall.w * 1200) / (tall.h * 1800)).toBeCloseTo(2 / 3, 2);
  });
});
