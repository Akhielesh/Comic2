// @vitest-environment node
// Private by default, safe to share, on the server (a seeded synthetic cover with an invented by-line, never a real
// child's book or name): the pub/ cover and the link's preview image show paper where the artist's name was, and the
// name only once the family shows it; the publish gate rates the masked copy; the snapshot holds no handmade key and no
// private path; a family link is read-only with downloads on; removing the photos takes the originals and the page
// flats and keeps the cover, its masked copy, the crops and the board; logs never carry a name or a word of the story.

import sharp from 'sharp';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createEmptyDoc, emptyRender, normalizeDoc, type AssetRef, type ComicDoc } from '../../../../shared/comic/doc.js';
import { applyOps } from '../../../../shared/comic/ops.js';
import { PUBLISH_DEFAULTS } from '../../../../shared/comic/publication.js';
import { castIdOfName } from '../../../../shared/comic/handmade/cast.js';
import { bylineTokenHashes, namesCheck } from '../../../../shared/comic/handmade/privacy.js';
import { publicCoverState } from '../../../../shared/comic/handmade/publicCover.js';
import { goldenBook } from '../../../../shared/comic/handmade/__fixtures__/synthStory.js';
import { synthNotebook } from '../../../../shared/comic/handmade/__fixtures__/synthNotebook.js';
import { measurePaper } from '../../../../shared/comic/handmade/paper.js';
import type { Box1000 } from '../../../../shared/comic/handmade/types.js';
import { createMemoryAssetStore, type MemoryAssetStore } from '../assets.js';
import { startAction } from '../jobs.js';
import { fakeAssetStore, newSession, scriptedLlm, testContext, type FakeAssetStore, type TestContext } from '../orchestrator.fakes.js';
import { synthBook } from '../../../../shared/comic/handmade/__fixtures__/synthBook.js';
import type { LlmRequest } from '../types.js';
import { OP_SANITIZERS } from '../sanitize/index.js';
import { installSafetyFakes, resetSafety, type SafetyFakes } from '../safety/testkit.js';
import { __resetPublishBudget, configurePublication, payloadOf, publishWithOutcome } from '../publication/publication.js';
import { createMemoryPublicationStore, type MemoryPublicationStore } from '../publication/store.js';
import { StudioError } from '../types.js';
import { __resetFlattenQueueForTests } from './flatten.js';

const SLOW = 120_000;
const USER = 'u1';
const DOC = 'c1';
/** An invented artist's name: it is drawn as strokes in the by-line box and hashed; it is never stored as words. */
const ARTIST = 'Wren Halloway';
const BYLINE: Box1000 = [300, 870, 400, 80];
const TITLE: Box1000 = [180, 60, 720, 140];

const truth = synthNotebook({ kind: 'cover', seed: 3 }).truth;
let coverPng: Buffer;
let pagePng: Buffer;
beforeAll(async () => {
  // The synthetic cover, with the invented by-line written in thick dark strokes inside its box.
  const img = { data: new Uint8ClampedArray(truth.page.data), w: truth.page.w, h: truth.page.h };
  const [bx, by, bw, bh] = [BYLINE[0] / 1000 * img.w, BYLINE[1] / 1000 * img.h, BYLINE[2] / 1000 * img.w, BYLINE[3] / 1000 * img.h].map(Math.round);
  for (let y = by + 6; y < by + bh - 6; y += 1) for (let x = bx + 6; x < bx + bw - 6; x += 1) if (((x - bx) >> 3) % 2 === 0) img.data.set([24, 22, 30, 255], (y * img.w + x) * 4);
  coverPng = await sharp(Buffer.from(img.data.buffer), { raw: { width: img.w, height: img.h, channels: 4 } }).png().toBuffer();
  pagePng = await sharp({ create: { width: 600, height: 800, channels: 3, background: { r: 240, g: 236, b: 226 } } }).png().toBuffer();
}, SLOW);

const logs: string[] = [];
let safety: SafetyFakes;
let pubStore: MemoryPublicationStore;
let restore: (() => void) | undefined;
let clock = 1_800_000_000_000;
beforeEach(() => {
  __resetFlattenQueueForTests();
  __resetPublishBudget();
  clock += 3_600_000;
  logs.length = 0;
  for (const level of ['info', 'warn', 'error', 'log'] as const) vi.spyOn(console, level).mockImplementation((...args: unknown[]) => void logs.push(args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' ')));
  safety = installSafetyFakes();
  pubStore = createMemoryPublicationStore();
  restore = configurePublication({ store: pubStore, now: () => clock, publicUrl: (p) => `https://cdn.test/${p}` });
});
afterEach(() => {
  restore?.();
  resetSafety();
  vi.restoreAllMocks();
});

const dataUrl = (png: Buffer) => `data:image/png;base64,${png.toString('base64')}`;
const pageAsset = (n: number): AssetRef => ({ path: `u/${USER}/p/${DOC}/img/page-${n}.webp`, w: 600, h: 800, source: 'generated', at: 1, safety: { assessed: 'G', at: 1, by: 'check' } });

/** A handmade comic: the golden book read and confirmed, its cover adopted as the comic's cover, two drawn pages. */
const handmadeDoc = (): ComicDoc => {
  const book = goldenBook();
  const cover = book.photos[0];
  book.photos[0] = { ...cover, flat: { ...cover.flat!, w: truth.page.w, h: truth.page.h } };
  book.paper = measurePaper(truth.page);
  book.cover = { ...book.cover!, title: { box: TITLE, text: 'The Kite Day' }, byline: { box: BYLINE, tokenHashes: bylineTokenHashes(`by ${ARTIST}`, DOC) }, figures: [], objects: [] };
  const base = createEmptyDoc(DOC, 'The Kite Day', 1_700_000_000_000);
  const doc = normalizeDoc({ ...base, handmade: book, format: { ...base.format, pageAspect: '3:4', lettering: 'overlay' }, brief: { ...base.brief, title: 'The Kite Day', audience: 'kids' } });
  const pages = [1, 2].map((n) => ({
    id: `pg_${n}`,
    n,
    summary: '',
    layout: '',
    panels: [{ id: `pn_${n}`, n: 1, size: 'wide' as const, shot: 'wide' as const, action: '', castIds: [], lines: [{ id: `ln_${n}`, kind: 'caption' as const, text: `Page ${n} of the kite day.` }] }],
    render: { ...emptyRender(), status: 'ready' as const, asset: pageAsset(n) },
    balloons: []
  }));
  return { ...doc, pages, planStatus: 'approved', cover: { ...doc.cover, lettering: 'in_art', render: { status: 'ready', origin: 'adopted', asset: book.photos[0].flat!, history: [] } } };
};

const setup = (doc: ComicDoc = handmadeDoc()) => {
  const assets = createMemoryAssetStore();
  assets.put(doc.handmade!.photos[0].flat!.path, dataUrl(coverPng));
  for (const p of doc.pages) assets.put(p.render.asset!.path, dataUrl(pagePng));
  const session = newSession(doc, undefined, USER);
  const ctx = testContext(session, { assets: assets as unknown as FakeAssetStore });
  pubStore.seedProject(doc.id, USER);
  return { session, ctx, assets };
};

const raw = async (bytes: Buffer) => {
  const { data, info } = await sharp(bytes).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, w: info.width, h: info.height };
};
const fileBytes = (assets: MemoryAssetStore, path: string) => Buffer.from(assets.files.get(path)!.split(',')[1], 'base64');

/** The darkest luma inside a rect (fractions of the image), a few pixels in from its edges. */
const darkestIn = (img: { data: Buffer; w: number; h: number }, r: { x: number; y: number; w: number; h: number }): number => {
  let min = 255;
  for (let y = Math.ceil(r.y * img.h) + 3; y < Math.floor((r.y + r.h) * img.h) - 3; y += 1) {
    for (let x = Math.ceil(r.x * img.w) + 3; x < Math.floor((r.x + r.w) * img.w) - 3; x += 1) {
      const p = (y * img.w + x) * 3;
      min = Math.min(min, 0.2126 * img.data[p] + 0.7152 * img.data[p + 1] + 0.0722 * img.data[p + 2]);
    }
  }
  return min;
};
const bylineRect = { x: BYLINE[0] / 1000 + 0.02, y: BYLINE[1] / 1000 + 0.01, w: BYLINE[2] / 1000 - 0.04, h: BYLINE[3] / 1000 - 0.02 };

/** Where the cover card sits on the 1200×630 preview image (ogImage.ts: fit inside 440×530 at x 88). */
const ogCardRect = (coverW: number, coverH: number) => {
  const scale = Math.min(440 / coverW, 530 / coverH);
  const cw = Math.round(coverW * scale);
  const ch = Math.round(coverH * scale);
  return { left: 88, top: Math.round((630 - ch) / 2) - 6, cw, ch };
};
const ogBylineRect = (coverW: number, coverH: number) => {
  const c = ogCardRect(coverW, coverH);
  return { x: (c.left + bylineRect.x * c.cw) / 1200, y: (c.top + bylineRect.y * c.ch) / 630, w: (bylineRect.w * c.cw) / 1200, h: (bylineRect.h * c.ch) / 630 };
};

const publish = async (ctx: TestContext, visibility: 'unlisted' | 'public' = 'unlisted') => {
  __resetPublishBudget();
  clock += 60_000;
  return publishWithOutcome(ctx, { visibility });
};

describe('the shared cover of a handmade book', () => {
  it('shows paper in the by-line box on the pub/ cover and on the preview image, and the name only when the family shows it', async () => {
    const { session, ctx, assets } = setup();
    expect(publicCoverState(session.doc)).toBe('pending');
    await publish(ctx);
    const book = session.doc.handmade!;
    expect(book.photos[0].publicFlat).toBeDefined();
    expect(publicCoverState(session.doc)).toBe('masked');
    const row = (await pubStore.get(DOC, USER))!;
    const pubCover = row.snapshot!.cover.render.asset!;
    expect(pubCover.path).toMatch(/^pub\/[A-Za-z0-9]{22}\/cover-[0-9a-f]{12}\.webp$/);
    // The pub/ cover: paper where the name was (no dark stroke at all inside the box).
    const shared = await raw(fileBytes(assets, pubCover.path));
    expect(darkestIn(shared, bylineRect)).toBeGreaterThan(150);
    // The live cover keeps the child's name (it is theirs), and the masked copy is the only thing that went out.
    const live = await raw(fileBytes(assets, session.doc.cover.render.asset!.path));
    expect(darkestIn(live, bylineRect)).toBeLessThan(80);
    // The link's preview image is drawn from the masked copy too.
    const og = row.card as { og: Record<string, { path: string }> };
    const ogImg = await raw(fileBytes(assets, og.og.en.path));
    expect(darkestIn(ogImg, ogBylineRect(truth.page.w, truth.page.h))).toBeGreaterThan(110);

    // The family turns the name on: the next update shows the cover as it is, name and all.
    session.commit([{ op: 'handmade_share', patch: { hideByline: false } }], { origin: 'user' });
    await publish(ctx);
    const again = (await pubStore.get(DOC, USER))!;
    const shown = await raw(fileBytes(assets, again.snapshot!.cover.render.asset!.path));
    expect(darkestIn(shown, bylineRect)).toBeLessThan(80);
    const ogShown = await raw(fileBytes(assets, (again.card as { og: Record<string, { path: string }> }).og.en.path));
    expect(darkestIn(ogShown, ogBylineRect(truth.page.w, truth.page.h))).toBeLessThan(90);
  }, SLOW);

  it('is rated by the publish gate as the masked copy, never the live cover', async () => {
    const { session, ctx } = setup();
    await publish(ctx);
    const photo = session.doc.handmade!.photos[0];
    // The masked copy had no verdict of its own: the gate checked it (image only) and recorded the verdict on it.
    expect(photo.publicFlat!.safety).toMatchObject({ by: 'check' });
    expect(session.doc.cover.render.asset!.safety).toBeUndefined();
    expect(safety.llm.calls.filter((c) => c.jsonSchema?.name === 'comic_safety_image')).toHaveLength(1);
  }, SLOW);

  it('publishes a snapshot with no handmade key and no original or flat path', async () => {
    const { session, ctx } = setup();
    await publish(ctx);
    const row = (await pubStore.get(DOC, USER))!;
    const json = JSON.stringify(row.snapshot);
    expect(json).not.toContain('handmade');
    for (const p of session.doc.handmade!.photos) {
      for (const a of [p.ref, p.flat, p.publicFlat]) if (a) expect(json).not.toContain(a.path);
    }
    expect(json).not.toMatch(/\/ref\/|u\/u1\//);
    // The name is in the snapshot nowhere (it was never in the doc as words).
    expect(json).not.toMatch(/wren|halloway/i);
  }, SLOW);

  it('goes out as a family link: read-only, downloads on, the username off (the defaults are untouched)', async () => {
    const { ctx } = setup();
    const out = await publish(ctx, 'unlisted');
    expect(out.view.visibility).toBe('unlisted');
    const row = (await pubStore.get(DOC, USER))!;
    expect([row.visibility, row.allowDownload, row.showCreator]).toEqual(['unlisted', true, false]);
    expect(PUBLISH_DEFAULTS).toMatchObject({ allowDownload: true, showCreator: false });
    expect((row.card as { creator?: string }).creator).toBeUndefined();
    const payload = payloadOf(row)!;
    expect(payload.publication).toMatchObject({ visibility: 'unlisted', allowDownload: true });
    // A reader's payload carries the snapshot and its public URLs only: nothing a reader could write back.
    expect(Object.keys(payload).sort()).toEqual(['doc', 'publication', 'urls']);
    expect(Object.keys(payload.urls).every((p) => p.startsWith('pub/'))).toBe(true);
  }, SLOW);

  it('leaves the cover out while there is no box over the name, and never sends the plain cover', async () => {
    const doc = handmadeDoc();
    doc.handmade!.cover = { ...doc.handmade!.cover!, byline: undefined };
    const { session, ctx } = setup(normalizeDoc(doc));
    expect(publicCoverState(session.doc)).toBe('no_box');
    await publish(ctx);
    const row = (await pubStore.get(DOC, USER))!;
    expect(row.snapshot!.cover.render.asset).toBeUndefined();
    expect(row.snapshot!.cover.render.status).toBe('none');
  }, SLOW);

  it('refuses to publish when the masked copy cannot be made, rather than show the name', async () => {
    const { ctx, assets } = setup();
    assets.files.delete(ctx.session.doc.cover.render.asset!.path);
    await expect(publish(ctx)).rejects.toMatchObject({ status: 503 });
    expect(await pubStore.get(DOC, USER)).toBeNull();
  }, SLOW);

  it('makes the masked copy again for a moved box (handmade_mask), and drops the old one from storage', async () => {
    const { session, ctx, assets } = setup();
    await startAction(ctx, { type: 'handmade_mask' }, { confirmed: true, origin: 'user' }).then((s) => s.done);
    const first = session.doc.handmade!.photos[0].publicFlat!;
    expect(assets.files.has(first.path)).toBe(true);
    session.commit([{ op: 'handmade_share', patch: { box: [250, 860, 500, 100] } }], { origin: 'user' });
    expect(publicCoverState(session.doc)).toBe('pending');
    const started = await startAction(ctx, { type: 'handmade_mask' }, { confirmed: true, origin: 'user' });
    await started.done;
    expect(started.outcome.status).toBe('done');
    const second = session.doc.handmade!.photos[0].publicFlat!;
    expect(second.path).not.toBe(first.path);
    expect(assets.files.has(first.path)).toBe(false);
    expect(publicCoverState(session.doc)).toBe('masked');
  }, SLOW);

  /** Moves the family's box each time the cover is read for a masked copy (the first `times` reads), as a quick hand would. */
  const moveBoxWhileMasking = (ctx: TestContext, times: number) => {
    const load = ctx.assets.loadDataUrl.bind(ctx.assets);
    let n = 0;
    vi.spyOn(ctx.assets, 'loadDataUrl').mockImplementation(async (path: string) => {
      if (n < times) {
        n += 1;
        ctx.session.commit([{ op: 'handmade_share', patch: { box: [250 + n * 10, 860, 400, 100] } }], { origin: 'user' });
      }
      return load(path);
    });
  };
  const savedPaths = (ctx: TestContext): string[] => {
    const save = ctx.assets.saveRef.bind(ctx.assets);
    const out: string[] = [];
    vi.spyOn(ctx.assets, 'saveRef').mockImplementation(async (args) => {
      const saved = await save(args);
      out.push(saved.path);
      return saved;
    });
    return out;
  };

  it('makes the copy for the box as it is now when the box moves while a copy is made (and drops the stale one)', async () => {
    const { session, ctx, assets } = setup();
    const saved = savedPaths(ctx);
    moveBoxWhileMasking(ctx, 1);
    const started = await startAction(ctx, { type: 'handmade_mask' }, { confirmed: true, origin: 'user' });
    await started.done;
    expect(started.outcome.status).toBe('done');
    expect(publicCoverState(session.doc)).toBe('masked');
    expect(saved).toHaveLength(2);
    expect(session.doc.handmade!.photos[0].publicFlat!.path).toBe(saved[1]);
    expect(assets.files.has(saved[0])).toBe(false);
  }, SLOW);

  it('says the name isn’t hidden yet when the box keeps moving, never that the cover is shown as it is', async () => {
    const { session, ctx, assets } = setup();
    const saved = savedPaths(ctx);
    moveBoxWhileMasking(ctx, 10);
    const started = await startAction(ctx, { type: 'handmade_mask' }, { confirmed: true, origin: 'user' });
    await started.done;
    expect(started.outcome).toMatchObject({ status: 'blocked', code: 'CONFLICT', message: 'The name isn’t hidden yet: the box changed while it was being hidden. Try again.' });
    expect(publicCoverState(session.doc)).toBe('pending');
    // A few tries at most, and none of their copies is kept.
    expect(saved).toHaveLength(3);
    expect(saved.filter((p) => assets.files.has(p))).toEqual([]);
  }, SLOW);

  it('keeps the masked copy a publish is copying when the box moves meanwhile, and drops it once the publish is over', async () => {
    const { session, ctx, assets } = setup();
    await startAction(ctx, { type: 'handmade_mask' }, { confirmed: true, origin: 'user' }).then((s) => s.done);
    const first = session.doc.handmade!.photos[0].publicFlat!;
    // Mid-publish (after it took the doc as readers get it), the family moves the box and the new copy is made.
    const flags = pubStore.projectFlags.bind(pubStore);
    let moved = false;
    let heldDuring: boolean | undefined;
    vi.spyOn(pubStore, 'projectFlags').mockImplementation(async (...args: Parameters<typeof flags>) => {
      if (!moved) {
        moved = true;
        session.commit([{ op: 'handmade_share', patch: { box: [250, 860, 500, 100] } }], { origin: 'user' });
        await startAction(ctx, { type: 'handmade_mask' }, { confirmed: true, origin: 'user' }).then((s) => s.done);
        heldDuring = assets.files.has(first.path);
      }
      return flags(...args);
    });
    const out = await publish(ctx);
    expect(out.view.status).toBe('live');
    expect(heldDuring).toBe(true);
    expect(session.doc.handmade!.photos[0].publicFlat!.path).not.toBe(first.path);
    // The published cover is the copy made for the box at the time (paper over the name), and the old file is gone now.
    const row = (await pubStore.get(DOC, USER))!;
    expect(row.snapshot!.cover.render.asset?.path).toMatch(/^pub\//);
    expect(assets.files.has(first.path)).toBe(false);
  }, SLOW);
});

describe('handmade_share (sanitized)', () => {
  const sanitize = (doc: ComicDoc, op: unknown) => OP_SANITIZERS.handmade_share.sanitize(doc, op as never, {} as never);
  it('takes the switch and a box, and nothing else', () => {
    const doc = handmadeDoc();
    expect(sanitize(doc, { op: 'handmade_share', patch: { hideByline: false } })).toEqual({ op: 'handmade_share', patch: { hideByline: false } });
    expect(sanitize(doc, { op: 'handmade_share', patch: { box: [100, 800, 300, 100] } })).toEqual({ op: 'handmade_share', patch: { box: [100, 800, 300, 100] } });
    expect(sanitize(doc, { op: 'handmade_share', patch: { box: null } })).toEqual({ op: 'handmade_share', patch: { box: null } });
    expect(() => sanitize(doc, { op: 'handmade_share', patch: { publicFlat: { path: 'x' } } })).toThrow(StudioError);
    expect(() => sanitize(doc, { op: 'handmade_share', patch: { box: [1, 1, 2, 2] } })).toThrow(/Draw a box/);
    expect(() => sanitize(doc, { op: 'handmade_share', patch: { hideByline: 'no' } })).toThrow(StudioError);
  });
  it('takes a box on a child’s cover whose photo left the book, and still asks for a cover photo otherwise', () => {
    const doc = handmadeDoc();
    const ref = doc.handmade!.photos.find((p) => p.id === doc.handmade!.coverPhotoId)!.ref!;
    const orphan = applyOps(doc, [{ op: 'ref_remove', owner: { kind: 'handmade' }, path: ref.path }], doc.updatedAt);
    expect(orphan.handmade!.coverPhotoId).toBeUndefined();
    expect(publicCoverState(orphan)).toBe('no_box');
    expect(sanitize(orphan, { op: 'handmade_share', patch: { box: [100, 800, 300, 100] } })).toEqual({ op: 'handmade_share', patch: { box: [100, 800, 300, 100] } });
    const noCover = { ...orphan, cover: { ...orphan.cover, render: emptyRender() } };
    expect(() => sanitize(noCover, { op: 'handmade_share', patch: { box: [100, 800, 300, 100] } })).toThrow(/Choose the cover photo first/);
  });
  it('never lets a client write the masked copy or remove the photos', () => {
    expect(OP_SANITIZERS.handmade_public_flat).toBeUndefined();
    expect(OP_SANITIZERS.handmade_forget).toBeUndefined();
  });
});

describe('removing the photos of the book', () => {
  const PIP = castIdOfName('n_pip');
  /** The book built (a crop for Pip from page 2, the board), every file the book holds in storage. */
  const builtDoc = () => {
    const doc = handmadeDoc();
    const book = doc.handmade!;
    const crop: AssetRef = { path: `u/${USER}/p/${DOC}/ref/crop-pip.webp`, source: 'derived', at: 2, w: 512, h: 683 };
    const board: AssetRef = { path: `u/${USER}/p/${DOC}/ref/board.webp`, source: 'derived', at: 2, w: 800, h: 1000 };
    const page2 = book.photos.find((p) => p.id === 'page2')!;
    book.picks = [{ id: 'pk1', photoId: page2.id, box: [100, 100, 400, 500], kind: 'figure', characterId: PIP, cropPath: crop.path }];
    book.build = { at: 2, hash: 'h', board: board.path };
    const out = applyOps(normalizeDoc(doc), [
      { op: 'character', id: PIP, patch: { name: 'Pip', tier: 'lead', look: { summary: '' }, refs: [], artSource: 'artwork' } },
      { op: 'ref_add', owner: { kind: 'character', id: PIP }, ref: { ...crop, subject: 'artwork', label: 'full_body', addedBy: 'import' } },
      { op: 'render_use', target: { kind: 'sheet', id: PIP }, path: crop.path, at: 3 },
      { op: 'style', patch: { board } }
    ]);
    return { doc: out, crop, board };
  };
  const filesOf = (doc: ComicDoc) => doc.handmade!.photos.flatMap((p) => [p.ref?.path, p.flat?.path].filter((x): x is string => !!x));

  it('deletes the originals and the page flats, and keeps the cover, its masked copy, the crops and the board', async () => {
    const { doc, crop, board } = builtDoc();
    const { session, ctx, assets } = setup(doc);
    for (const path of filesOf(doc)) if (!assets.files.has(path)) assets.put(path, dataUrl(pagePng));
    assets.put(crop.path, dataUrl(pagePng));
    assets.put(board.path, dataUrl(pagePng));
    await startAction(ctx, { type: 'handmade_mask' }, { confirmed: true, origin: 'user' }).then((s) => s.done);
    const before = session.doc;
    const coverFlat = before.handmade!.photos[0].flat!.path;
    const masked = before.handmade!.photos[0].publicFlat!.path;
    const originals = before.handmade!.photos.map((p) => p.ref!.path);
    const pageFlats = before.handmade!.photos.slice(1).map((p) => p.flat!.path);

    const started = await startAction(ctx, { type: 'handmade_forget_photos' }, { confirmed: true, origin: 'user' });
    await started.done;
    expect(started.outcome).toMatchObject({ status: 'done' });
    for (const p of [...originals, ...pageFlats]) expect(assets.files.has(p), p).toBe(false);
    for (const p of [coverFlat, masked, crop.path, board.path]) expect(assets.files.has(p), p).toBe(true);
    const book = session.doc.handmade!;
    expect(book.photosRemovedAt).toBeGreaterThan(0);
    expect(book.photos.every((p) => !p.ref)).toBe(true);
    expect(book.photos.filter((p) => p.flat).map((p) => p.id)).toEqual(['cover']);
    // The cast keeps its drawing; every word is still there; the shared cover is still masked.
    expect(session.doc.cast.find((c) => c.id === PIP)!.sheet.asset?.path).toBe(crop.path);
    expect(book.picks?.[0].cropPath).toBe(crop.path);
    expect(publicCoverState(session.doc)).toBe('masked');
    // A second tap has nothing left to do.
    const again = await startAction(ctx, { type: 'handmade_forget_photos' }, { confirmed: true, origin: 'user' });
    expect(again.outcome.status).toBe('nothing');
    // Nothing that needs an original can change any more.
    expect(() => OP_SANITIZERS.handmade_recipe.sanitize(session.doc, { op: 'handmade_recipe', photoId: 'page1', patch: { rotate: 90 } } as never, {} as never)).toThrow(/removed/);
    const flatten = await startAction(ctx, { type: 'handmade_flatten', photoId: 'page1' }, { confirmed: true, origin: 'user' });
    expect(flatten.outcome).toMatchObject({ status: 'blocked', code: 'CONFLICT' });
  }, SLOW);

  it('takes a page that was an earlier cover out of the cover’s versions too, and keeps a file the cast still uses', async () => {
    const { doc } = builtDoc();
    const page3 = doc.handmade!.photos.find((p) => p.id === 'page3')!;
    const page1 = doc.handmade!.photos.find((p) => p.id === 'page1')!;
    // Page 3's straight page was the cover once; page 1's is a reference the cast uses.
    const withVersion: ComicDoc = applyOps(
      { ...doc, cover: { ...doc.cover, render: { ...doc.cover.render, history: [{ ...page3.flat! }] } } },
      [{ op: 'ref_add', owner: { kind: 'character', id: PIP }, ref: { ...page1.flat!, source: 'upload', subject: 'artwork', label: 'pose', addedBy: 'import' } }]
    );
    const { session, ctx, assets } = setup(withVersion);
    for (const path of filesOf(withVersion)) if (!assets.files.has(path)) assets.put(path, dataUrl(pagePng));
    await startAction(ctx, { type: 'handmade_forget_photos' }, { confirmed: true, origin: 'user' }).then((s) => s.done);
    expect(assets.files.has(page3.flat!.path)).toBe(false);
    expect(session.doc.cover.render.history).toEqual([]);
    expect(assets.files.has(page3.ref!.path)).toBe(false);
    expect(assets.files.has(page1.flat!.path)).toBe(true);
  }, SLOW);

  it('waits while the photos are the only copy: a cover not straight yet, or words not read and confirmed', async () => {
    const { doc } = builtDoc();
    // The cover's straightening failed: it has no straight page, so its photo is the only copy of the cover.
    const crooked: ComicDoc = { ...doc, handmade: { ...doc.handmade!, photos: doc.handmade!.photos.map((p) => (p.id === 'cover' ? { ...p, flat: undefined, flatHash: undefined } : p)) } };
    const oneAssets = createMemoryAssetStore();
    for (const path of filesOf(crooked)) oneAssets.put(path, dataUrl(pagePng));
    const oneSession = newSession(crooked, undefined, USER);
    const one = { session: oneSession, assets: oneAssets, ctx: testContext(oneSession, { assets: oneAssets as unknown as FakeAssetStore }) };
    const refused = await startAction(one.ctx, { type: 'handmade_forget_photos' }, { confirmed: true, origin: 'user' });
    expect(refused.outcome).toMatchObject({ status: 'blocked', code: 'CONFLICT', message: expect.stringMatching(/The cover isn’t straight yet/) });
    expect(one.session.doc.handmade!.photosRemovedAt).toBeUndefined();
    for (const path of filesOf(crooked)) expect(one.assets.files.has(path)).toBe(true);
    // The words were never confirmed.
    const unconfirmed: ComicDoc = { ...doc, handmade: { ...doc.handmade!, text: { ...doc.handmade!.text!, confirmedAt: undefined } } };
    const two = setup(unconfirmed);
    const wait = await startAction(two.ctx, { type: 'handmade_forget_photos' }, { confirmed: true, origin: 'user' });
    expect(wait.outcome).toMatchObject({ status: 'blocked', code: 'CONFLICT', message: 'Read and confirm the words first; the photos are their only copy.' });
    expect(two.session.doc.handmade!.photosRemovedAt).toBeUndefined();
  }, SLOW);

  it('waits while the book is being read, and changes nothing', async () => {
    const { doc } = builtDoc();
    const reading = applyOps(doc, [{ op: 'handmade_status', status: 'reading', read: { startedAt: Date.now(), leaseUntil: Date.now() + 60_000, model: 'm' } }]);
    const { session, ctx, assets } = setup(reading);
    for (const path of filesOf(reading)) if (!assets.files.has(path)) assets.put(path, dataUrl(pagePng));
    const started = await startAction(ctx, { type: 'handmade_forget_photos' }, { confirmed: true, origin: 'user' });
    expect(started.outcome).toMatchObject({ status: 'blocked', code: 'CONFLICT' });
    expect(session.doc.handmade!.photosRemovedAt).toBeUndefined();
    for (const path of filesOf(reading)) expect(assets.files.has(path)).toBe(true);
  }, SLOW);

  it('forgets the photos before storage deletes them: files storage refuses stay listed, and the next tap deletes them', async () => {
    const { doc } = builtDoc();
    const { session, ctx, assets } = setup(doc);
    for (const path of filesOf(doc)) if (!assets.files.has(path)) assets.put(path, dataUrl(pagePng));
    const originals = doc.handmade!.photos.map((p) => p.ref!.path);
    const remove = assets.remove.bind(assets);
    assets.remove = async () => {
      throw new StudioError('NOT_AVAILABLE', 'storage down', { status: 503 });
    };
    const started = await startAction(ctx, { type: 'handmade_forget_photos' }, { confirmed: true, origin: 'user' });
    await started.done;
    // The book never points at a file that may be gone; what storage kept is listed to finish later.
    expect(started.outcome).toMatchObject({ status: 'done', message: expect.stringMatching(/couldn’t be deleted just now/) });
    expect(session.doc.handmade!.photos.every((p) => !p.ref)).toBe(true);
    expect(session.doc.handmade!.removePending).toEqual(expect.arrayContaining(originals));
    for (const p of originals) expect(assets.files.has(p)).toBe(true);
    // Storage is back: the next tap deletes them, and the list is gone.
    assets.remove = remove;
    const again = await startAction(ctx, { type: 'handmade_forget_photos' }, { confirmed: true, origin: 'user' });
    await again.done;
    expect(again.outcome).toMatchObject({ status: 'done' });
    for (const p of originals) expect(assets.files.has(p)).toBe(false);
    expect(session.doc.handmade!.removePending).toBeUndefined();
  }, SLOW);
});

describe('the by-line read from the cover', () => {
  it('is kept as salted hashes only: the doc holds the name nowhere, and Names in this story still finds it', async () => {
    const book = synthBook({ docId: DOC, pages: [['Once there was a kite.']] });
    book.photos = book.photos.map(({ read: _r, ...p }) => p);
    delete book.cover;
    const base = createEmptyDoc(DOC, 'Untitled comic', 1_700_000_000_000);
    const doc = normalizeDoc({ ...base, handmade: book, format: { ...base.format, pageAspect: '3:4', lettering: 'overlay' } });
    const llm = scriptedLlm({});
    const inner = llm.complete.bind(llm);
    llm.complete = async (req: LlmRequest) => {
      const name = req.jsonSchema?.name;
      const json =
        name === 'handmade_cover_read'
          ? { title: { text: 'The Kite Day', box: TITLE }, byline: { text: `by ${ARTIST}`, box: BYLINE }, figures: [], objects: [], alt: 'A kite.' }
          : name === 'handmade_page_read'
            ? { readable: 'ok', kind: 'story', pageNumberSeen: '', startsMid: false, endsMid: false, lines: [{ text: 'Once there was a kite.', tidy: '', conf: 0.97, cut: 'none', box: [60, 100, 880, 70], kind: 'text', unclear: [], quotes: [] }], names: [] }
            : { lines: [] };
      llm.script[req.role] = [{ json, model: 'google/gemini-3.8-flash', costUsd: 0.01, promptTokens: 3000, completionTokens: 500 }];
      return inner(req);
    };
    const assets = fakeAssetStore();
    for (const p of doc.handmade!.photos) assets.files.set(p.flat!.path, dataUrl(pagePng));
    const session = newSession(doc, undefined, USER);
    const ctx = testContext(session, { llm, assets });
    const started = await startAction(ctx, { type: 'handmade_read' } as never, { confirmed: true, origin: 'user' });
    await started.done;
    await ctx.settled();
    expect(session.doc.handmade!.cover?.byline?.tokenHashes.length).toBeGreaterThan(0);
    // Nowhere in the doc, nowhere in the logs.
    expect(JSON.stringify(session.doc)).not.toMatch(/wren|halloway/i);
    expect(logs.join('\n')).not.toMatch(/wren|halloway/i);
    // The family types the name into the title: the check finds it from the hashes alone.
    const titled = { ...session.doc, brief: { ...session.doc.brief, title: 'Wren’s Kite Day' } };
    expect(namesCheck(titled).byline.map((m) => [m.place, m.word])).toEqual([['title', 'Wren’s']]);
  }, SLOW);
});

describe('logs', () => {
  it('carry no name and no word of the story: the mask, the publish, the name check and removing the photos', async () => {
    const doc = handmadeDoc();
    const { session, ctx } = setup({ ...doc, brief: { ...doc.brief, title: `${ARTIST}'s Kite Day` } });
    expect(namesCheck(session.doc).byline.length).toBeGreaterThan(0);
    await startAction(ctx, { type: 'handmade_mask' }, { confirmed: true, origin: 'user' }).then((s) => s.done);
    session.commit([{ op: 'brief', patch: { title: 'The Kite Day' } }], { origin: 'user' });
    await publish(ctx);
    await startAction(ctx, { type: 'handmade_forget_photos' }, { confirmed: true, origin: 'user' }).then((s) => s.done);
    const all = logs.join('\n');
    expect(all).toMatch(/comic_handmade_masked/);
    expect(all).toMatch(/comic_handmade_photos_removed/);
    expect(all).not.toMatch(/wren|halloway/i);
    for (const word of ['Pip', 'Tam', 'Nell', 'kite']) expect(all).not.toContain(word);
  }, SLOW);
});
