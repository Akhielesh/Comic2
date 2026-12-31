// @vitest-environment node
// A cover's picture leaves and comes back with what goes with it: its title setting, its description, and whether the
// person had chosen it (shared/comic/coverPicture.ts). Painted covers, covers cut from a page, held-back ones and Undo.
// Fakes and synthetic comics only: no paid call.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { coverBefore, isCoverCut } from '../../../shared/comic/coverPicture.js';
import { coverSpecHash, emptyRender, normalizeDoc, type AssetRef, type ComicDoc } from '../../../shared/comic/doc.js';
import { applyOps, type DocOp, type StudioAction } from '../../../shared/comic/ops.js';
import { coverOutOfDate } from '../../../shared/comic/pictureFreshness.js';
import { coverNeedsDraw } from '../../../shared/comic/plan.js';
import { inverseOps } from '../../../shared/comic/undo.js';
import { startAction } from './jobs.js';
import { fakeAssetStore, newSession, plannedDoc, testContext } from './orchestrator.fakes.js';
import { contentFingerprint, fingerprintMatches } from './publication/snapshot.js';
import { onRenderVerdict } from './safety/index.js';

beforeEach(() => {
  for (const k of ['info', 'warn', 'error'] as const) vi.spyOn(console, k).mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

const T = 1_700_000_000_000;
const own = (name: string) => `u/user-1/p/proj-1/img/${name}.webp`;
const art = (name: string, at: number, extra: Partial<AssetRef> = {}): AssetRef => ({ path: own(name), source: 'generated', at, w: 1600, h: 2400, safety: { assessed: 'G', at }, ...extra });

/** Every page and character picture drawn, the cover still empty, its title painted into the art. */
const base = (): ComicDoc => {
  const d = plannedDoc();
  d.pages.forEach((p, i) => (p.render = { ...emptyRender(), status: 'ready', asset: art(`p${i + 1}`, T) }));
  d.cast.forEach((c) => (c.sheet = { ...emptyRender(), status: 'ready', asset: art(`s_${c.id}`, T) }));
  d.cover = { ...d.cover, title: 'Title A', lettering: 'in_art', render: emptyRender() };
  return normalizeDoc(d);
};
const draw = (d: ComicDoc, name: string, at: number, extra: Partial<AssetRef> = {}) =>
  applyOps(d, [{ op: 'render', target: { kind: 'cover' }, patch: { status: 'ready', asset: art(name, at, extra), specHash: coverSpecHash(d), updatedAt: at } }]);
const cover = (d: ComicDoc, patch: Record<string, unknown>) => applyOps(d, [{ op: 'cover', patch } as DocOp]);
const use = (name: string): DocOp => ({ op: 'render_use', target: { kind: 'cover' }, path: own(name), at: T + 9_000 });
const shows = (d: ComicDoc) => d.cover.render.asset?.path?.split('/').pop()?.replace('.webp', '');
const act = async (doc: ComicDoc, action: StudioAction, assets = fakeAssetStore()) => {
  const session = newSession(doc);
  const ctx = testContext(session, { assets });
  const started = await startAction(ctx, action, { confirmed: true, origin: 'user' });
  await started.done;
  await ctx.settled();
  return { doc: session.doc, outcome: started.outcome, images: ctx.imagesFake.calls.length };
};
const CUT: StudioAction = { type: 'cover_from_page', pageId: 'pg_1', box: { x: 0, y: 0, w: 1, h: 1 } };
const back = (d: ComicDoc): StudioAction => ({ type: 'cover_from_page_undo', path: d.cover.render.asset!.path });

describe('a painted cover picked again after a cut from a page', () => {
  it('comes back with its own title and description, once, and is not offered to be drawn again', async () => {
    const painted = cover(draw(base(), 'v1', T + 1), { readerAlt: 'Maya on a rooftop' });
    const cut = (await act(painted, CUT)).doc;
    expect(isCoverCut(cut)).toBe(true);
    expect(cut.cover.lettering).toBe('overlay');
    const again = applyOps(cut, [use('v1')]);
    expect(shows(again)).toBe('v1');
    expect(again.cover).toMatchObject({ lettering: 'in_art', readerAlt: 'Maya on a rooftop' });
    expect(coverOutOfDate(again)).toBe(false);
    expect(coverNeedsDraw(again)).toBe(false);
    expect(coverBefore(again)).toBeNull();
    // And the cut, picked again, has its title over it.
    const cutPath = cut.cover.render.asset!.path;
    const third = applyOps(again, [{ ...use('x'), path: cutPath } as DocOp]);
    expect(third.cover.lettering).toBe('overlay');
    expect(coverOutOfDate(third)).toBe(false);
  });

  it('what a version remembers survives saving, its archive and a reload', async () => {
    const cut = (await act(cover(draw(base(), 'v1', T + 1), { readerAlt: 'Maya on a rooftop' }), CUT)).doc;
    const saved = normalizeDoc(JSON.parse(JSON.stringify(cut)));
    expect(saved.cover.render.history.find((v) => v.path === own('v1'))?.shown).toEqual({ lettering: 'in_art', alt: 'Maya on a rooftop' });
    expect(applyOps(saved, [use('v1')]).cover.lettering).toBe('in_art');
  });
});

describe('a cover picture that says nothing about its title', () => {
  it('saved before versions remembered it: the painted cover comes back without a second title, the textless one with it', () => {
    const forget = (d: ComicDoc): ComicDoc => ({ ...d, cover: { ...d.cover, render: { ...d.cover.render, history: d.cover.render.history.map(({ shown: _shown, ...v }) => v) } } });
    const textless = forget(draw(cover(draw(base(), 'v1', T + 1), { lettering: 'overlay' }), 'v2', T + 1_000));
    const painted = forget(applyOps(textless, [use('v1')]));
    expect(painted.cover).toMatchObject({ lettering: 'in_art', render: { asset: { path: own('v1') } } });
    expect(painted.cover.render.kept).toBeUndefined();
    expect(applyOps(painted, [use('v2')]).cover.lettering).toBe('overlay');
  });

  it('a page’s drawing used as the cover gets the title laid over it, and Undo brings the painted cover back', () => {
    const d = cover(draw(base(), 'v1', T + 1), { readerAlt: 'Maya on a rooftop' });
    const page = applyOps(d, [use('p1')]);
    expect(shows(page)).toBe('p1');
    expect(page.cover.lettering).toBe('overlay');
    expect(page.cover.readerAlt).toBeUndefined();
    expect(applyOps(page, inverseOps(d, [use('p1')])!).cover).toMatchObject({ lettering: 'in_art', readerAlt: 'Maya on a rooftop' });
  });
});

describe('a cover asked for after a cut was taken back', () => {
  it('is drawn: the cut they put away does not come back in its place', async () => {
    const none = cover(base(), { lettering: 'overlay' });
    const cut = (await act(none, CUT)).doc;
    const empty = (await act(cut, back(cut))).doc;
    expect(empty.cover.render.asset).toBeUndefined();
    const drawn = await act(empty, { type: 'render_cover', quotedUsd: 5 });
    expect(drawn.images).toBeGreaterThan(0);
    expect(isCoverCut(drawn.doc)).toBe(false);
  });
});

describe('a published comic whose cover is as it was', () => {
  /** Most comics never say where the title is: it is painted in. */
  const silent = () => cover(base(), { lettering: undefined });
  it('has no unpublished change after another cover was looked at, or a cut was taken back', async () => {
    let d = cover(draw(silent(), 'v1', T + 1), { title: 'Title B' });
    d = draw(d, 'v2', T + 1_000);
    expect(d.cover.lettering).toBeUndefined();
    const published = contentFingerprint(d, ['en']);
    const undone = applyOps(applyOps(d, [use('v1')]), inverseOps(d, [use('v1')])!);
    expect(shows(undone)).toBe('v2');
    expect(fingerprintMatches(undone, ['en'], published)).toBe(true);
    const cut = (await act(d, CUT)).doc;
    expect(fingerprintMatches(cut, ['en'], published)).toBe(false);
    const again = (await act(cut, back(cut))).doc;
    expect(shows(again)).toBe('v2');
    expect(fingerprintMatches(again, ['en'], published)).toBe(true);
  });
});

describe('"Back to the cover you had"', () => {
  it('goes back to the page’s own picture when that was the cover before the cut', async () => {
    const d = applyOps(draw(base(), 'v1', T + 1), [use('p1')]);
    expect(d.cover.render.origin).toBe('adopted');
    const cut = (await act(d, CUT)).doc;
    expect(isCoverCut(cut)).toBe(true);
    const undo = await act(cut, back(cut));
    expect(undo.outcome).toMatchObject({ status: 'done', message: 'Your earlier cover is back.' });
    expect(shows(undo.doc)).toBe('p1');
    expect(isCoverCut(undo.doc)).toBe(false);
  });

  it('is over once a paid cover took the cut’s place', async () => {
    for (const first of [false, true]) {
      const assets = fakeAssetStore();
      const cut = (await act(first ? draw(base(), 'v1', T + 1) : base(), CUT, assets)).doc;
      const paid = await act(cut, { type: 'render_cover', quotedUsd: 5 }, assets);
      expect(paid.images).toBe(1);
      expect(coverBefore(paid.doc)).toBeNull();
      const undo = await act(paid.doc, back(paid.doc), assets);
      expect(undo.outcome).toMatchObject({ status: 'blocked', message: 'The cover changed since, so I left it as it is.' });
      expect(shows(undo.doc)).toBe(shows(paid.doc));
    }
  });

  it('never puts back a cover the safety check holds back, and says so', async () => {
    const held = draw(base(), 'v1', T + 1, { safety: { assessed: 'X', at: 1, quarantined: true } });
    const cut = (await act(held, CUT)).doc;
    expect(coverBefore(cut)).toEqual({ held: true });
    const undo = await act(cut, back(cut));
    expect(undo.outcome).toMatchObject({ status: 'blocked', message: expect.stringMatching(/held back by the safety check/) });
    expect(shows(undo.doc)).toBe(shows(cut));
  });

  it('a cover they had kept on purpose comes back kept', async () => {
    let d = cover(draw(base(), 'v1', T + 1), { title: 'Title B' });
    d = applyOps(draw(d, 'v2', T + 1_000), [use('v1')]);
    expect(d.cover.render.kept).toBe(true);
    const cut = (await act(d, CUT)).doc;
    const undo = await act(cut, back(cut));
    expect(undo.outcome).toMatchObject({ status: 'done', message: 'Your earlier cover is back.' });
    expect(undo.doc.cover.render.kept).toBe(true);
    expect(coverOutOfDate(undo.doc)).toBe(false);
  });
});

describe('a cover the studio or an Undo puts back is no choice of the person', () => {
  it('a later cover that is held back: the one before it is still out of date, and is offered', async () => {
    let d = cover(draw(base(), 'v1', T + 1), { title: 'Title B' });
    d = draw(d, 'v2', T + 1_000, { safety: { assessed: 'X', at: 1 } });
    const session = newSession(draw(d, 'v3', T + 5_000, { safety: undefined }));
    await onRenderVerdict(testContext(session), { kind: 'cover' }, session.doc.cover.render.asset!, { assessed: 'X', categories: ['graphic_gore'], at: 1, by: 'qc' });
    expect(shows(session.doc)).toBe('v1');
    expect(session.doc.cover.render.kept).toBeUndefined();
    expect(coverOutOfDate(session.doc)).toBe(true);
  });

  it('and one they had kept before that is still theirs', async () => {
    let d = cover(draw(base(), 'v1', T + 1), { title: 'Title B' });
    d = applyOps(draw(d, 'v2', T + 1_000), [use('v1')]);
    expect(d.cover.render.kept).toBe(true);
    const session = newSession(draw(d, 'v3', T + 5_000, { safety: undefined }));
    await onRenderVerdict(testContext(session), { kind: 'cover' }, session.doc.cover.render.asset!, { assessed: 'X', categories: ['graphic_gore'], at: 1, by: 'qc' });
    expect(shows(session.doc)).toBe('v1');
    expect(session.doc.cover.render.kept).toBe(true);
    expect(coverNeedsDraw(session.doc)).toBe(false);
  });

  it('looking at another cover and undoing it leaves the first as it stood', () => {
    let d = cover(draw(base(), 'v1', T + 1), { title: 'Title B' });
    d = cover(draw(d, 'v2', T + 1_000), { title: 'Title A' });
    d = cover(applyOps(d, [use('v1')]), { title: 'Title C' });
    expect(coverOutOfDate(d)).toBe(true);
    const undone = applyOps(applyOps(d, [use('v2')]), inverseOps(d, [use('v2')])!);
    expect(shows(undone)).toBe('v1');
    expect(undone.cover.render.kept).toBeUndefined();
    expect(coverOutOfDate(undone)).toBe(true);
  });

  it('undoing a fit leaves the cover as out of date as it was', async () => {
    const wide = cover(draw(cover(draw(base(), 'v1', T + 1, { w: 1600, h: 1600 }), { title: 'Title B' }), 'v2', T + 1_000), { title: 'Title A' });
    const old = cover(applyOps(wide, [use('v1')]), { title: 'Title C' });
    expect(coverOutOfDate(old)).toBe(true);
    const session = newSession(old);
    const commit = vi.spyOn(session, 'commit');
    const started = await startAction(testContext(session), { type: 'fit_render', target: { kind: 'cover' }, mode: 'pad' } as StudioAction, { confirmed: true, origin: 'user' });
    await started.done;
    const undo = commit.mock.calls.map((c) => (c[1] as { undo?: { inverse: DocOp[] } } | undefined)?.undo).find(Boolean)!;
    expect(shows(session.doc)).not.toBe('v1');
    const undone = applyOps(session.doc, undo.inverse);
    expect(shows(undone)).toBe('v1');
    expect(coverOutOfDate(undone)).toBe(true);
  });

  it('and a kept one comes back kept', () => {
    let d = cover(draw(base(), 'v1', T + 1), { title: 'Title B' });
    d = applyOps(draw(d, 'v2', T + 1_000), [use('v1')]);
    expect(d.cover.render.kept).toBe(true);
    const undone = applyOps(applyOps(d, [use('v2')]), inverseOps(d, [use('v2')])!);
    expect(undone.cover.render.kept).toBe(true);
  });
});
