// @vitest-environment node
// The cast, the look and the verbatim storyboard of a handmade book on the server, with a seeded synthetic cover and an
// invented story only (never a real child's book): the child's figures adopted as their sheets (so no sheet is drawn or
// quoted), the drawing-only board without its rules and with the writing whitened, the measured style, and the
// storyboard that keeps every word, as a direct ask that gates past the big-spend line.

import sharp from 'sharp';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createEmptyDoc, normalizeDoc, type ComicDoc } from '../../../../shared/comic/doc.js';
import { applyOps } from '../../../../shared/comic/ops.js';
import { missingSheetsFor, sheetTargets } from '../../../../shared/comic/plan.js';
import { castIdOfName } from '../../../../shared/comic/handmade/cast.js';
import { hueOf } from '../../../../shared/comic/handmade/board.js';
import { chromaOf } from '../../../../shared/comic/handmade/image.js';
import { measurePaper } from '../../../../shared/comic/handmade/paper.js';
import { quoteHandmadePlan } from '../../../../shared/comic/handmade/planQuote.js';
import { buildSource, wordsOf } from '../../../../shared/comic/handmade/source.js';
import { coverageOf, fallbackPlan } from '../../../../shared/comic/handmade/verbatim.js';
import { VERBATIM_PLAN_PRICES_PER_M } from '../../../../shared/comic/models.js';
import { goldenBook } from '../../../../shared/comic/handmade/__fixtures__/synthStory.js';
import { synthNotebook } from '../../../../shared/comic/handmade/__fixtures__/synthNotebook.js';
import type { Box1000 } from '../../../../shared/comic/handmade/types.js';
import { createMemoryAssetStore } from '../assets.js';
import { estimateSpendAction, startAction } from '../jobs.js';
import { fakeImages, newSession, scriptedLlm, testContext, type FakeAssetStore, type ScriptedLlm } from '../orchestrator.fakes.js';
import { OP_SANITIZERS } from '../sanitize/index.js';
import { TEXT_MODEL_PRICES_PER_M, TEXT_ROLE_DEFAULTS } from '../textModels.js';
import { StudioError, type LlmRequest } from '../types.js';
import { verbatimContextOf } from './planRun.js';
import { ARTWORK_NOTE } from './build.js';

const SLOW = 120_000;
const TITLE: Box1000 = [180, 60, 720, 140];
const BYLINE: Box1000 = [530, 860, 300, 70];
const truth = synthNotebook({ kind: 'cover', seed: 3 }).truth;
let coverPng: Buffer;
beforeAll(async () => {
  coverPng = await sharp(Buffer.from(truth.page.data.buffer), { raw: { width: truth.page.w, height: truth.page.h, channels: 4 } }).png().toBuffer();
}, SLOW);
beforeEach(() => {
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

const PIP = castIdOfName('n_pip');
const TAM = castIdOfName('n_tam');

/** The golden book, its words confirmed, its cover read with two figures the family named (Pip and Tam) and a kite. */
const bookDoc = (): ComicDoc => {
  const book = goldenBook();
  const cover = book.photos[0];
  book.photos[0] = { ...cover, flat: { ...cover.flat!, w: truth.page.w, h: truth.page.h } };
  book.paper = measurePaper(truth.page);
  book.cover = {
    ...book.cover!,
    title: { box: TITLE, text: 'The Kite Day' },
    byline: { box: BYLINE, tokenHashes: [] },
    figures: [
      { id: 'f1', box: [180, 290, 300, 470], kind: 'person', look: { hair: 'brown ponytail', outfit: 'red dress' }, palette: [], characterId: PIP },
      { id: 'f2', box: [470, 290, 300, 470], kind: 'person', look: { outfit: 'blue dress' }, palette: [], characterId: TAM }
    ],
    objects: [{ id: 'o1', box: [700, 640, 240, 160], name: 'a kite' }]
  };
  const base = createEmptyDoc('doc-1', 'Untitled comic', 1_700_000_000_000);
  const doc = normalizeDoc({ ...base, handmade: book, format: { ...base.format, pageAspect: '3:4', lettering: 'overlay' } });
  return applyOps(doc, [
    { op: 'character', id: PIP, patch: { name: 'Pip', tier: 'lead', look: { summary: '' }, refs: [] } },
    { op: 'character', id: TAM, patch: { name: 'Tam', tier: 'lead', look: { summary: '' }, refs: [] } }
  ]);
};

const assetsFor = (doc: ComicDoc) => {
  const assets = createMemoryAssetStore();
  assets.put(doc.handmade!.photos[0].flat!.path, `data:image/png;base64,${coverPng.toString('base64')}`);
  return assets;
};

const decode = async (assets: ReturnType<typeof createMemoryAssetStore>, path: string) => {
  const url = assets.files.get(path)!;
  const { data, info } = await sharp(Buffer.from(url.split(',')[1], 'base64')).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data: new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength), w: info.width, h: info.height };
};

const build = async (doc = bookDoc()) => {
  const session = newSession(doc, undefined, 'user-1');
  const assets = assetsFor(doc);
  const images = fakeImages();
  const ctx = testContext(session, { assets: assets as unknown as FakeAssetStore, images });
  const started = await startAction(ctx, { type: 'handmade_build' }, { confirmed: true, origin: 'user' });
  await started.done;
  return { session, assets, images, ctx, started };
};

describe('handmade_build', () => {
  it('adopts the child’s figures as their sheets, so no sheet is drawn or quoted', async () => {
    const { session, images, started } = await build();
    expect(started.outcome.status).toBe('done');
    expect(images.calls).toHaveLength(0);
    const doc = session.doc;
    for (const id of [PIP, TAM]) {
      const c = doc.cast.find((x) => x.id === id)!;
      expect(c.artSource).toBe('artwork');
      expect(c.sheet).toMatchObject({ status: 'ready', origin: 'adopted' });
      expect(c.sheet.specHash).toBeUndefined();
      expect(c.refs[0]).toMatchObject({ subject: 'artwork', label: 'full_body', addedBy: 'import', note: ARTWORK_NOTE, source: 'derived' });
      expect(c.sheet.asset?.path).toBe(c.refs[0].path);
      expect(Math.min(c.refs[0].w!, c.refs[0].h!)).toBeGreaterThanOrEqual(512);
    }
    // The look from the cover reading, in their look fields.
    expect(doc.cast.find((x) => x.id === PIP)!.look).toMatchObject({ hair: 'brown ponytail', outfit: 'red dress' });
    // Names only in the words: drawn the way the cover draws people (support), with the story's own words.
    expect(doc.cast.find((x) => x.id === castIdOfName('n_nell'))).toMatchObject({ tier: 'support' });
    // The kite the story names is a prop with the child's drawing.
    const kite = doc.cast.find((x) => x.kind === 'object')!;
    expect(kite).toMatchObject({ name: 'Kite', artSource: 'artwork' });
    // No sheet for any of the artist's own drawings.
    const drawn = doc.cast.filter((c) => c.artSource === 'artwork').map((c) => c.id);
    expect(sheetTargets(doc).map((c) => c.id).filter((id) => drawn.includes(id))).toEqual([]);
    const planned = { ...doc, pages: [{ id: 'pg1', n: 1, summary: '', layout: 'Row 1: one wide panel.', panels: [{ id: 'pn1', n: 1, size: 'wide' as const, shot: 'full' as const, action: 'Pip and Tam fly a kite.', castIds: drawn, lines: [] }], render: { status: 'none' as const, history: [] }, balloons: [] }] };
    expect(missingSheetsFor(planned, planned.pages)).toEqual([]);
    const quote = estimateSpendAction(planned, { type: 'render_pages', pageIds: ['pg1'] }, false);
    expect(quote.lines.some((l) => /sheet|character/i.test(l.label))).toBe(false);
  }, SLOW);

  it('sets a board with no rule pixels and the title and by-line whitened, and the measured look', async () => {
    const { session, assets } = await build();
    const doc = session.doc;
    const board = await decode(assets, doc.style.board!.path);
    // Pale printed-rule blue (the blue crayon dress is darker and stronger, and stays).
    const paleBlue = (img: { data: Uint8ClampedArray; w: number; h: number }) => {
      let n = 0;
      for (let i = 0; i < img.w * img.h; i += 1) {
        const r = img.data[i * 4];
        const g = img.data[i * 4 + 1];
        const b = img.data[i * 4 + 2];
        const hue = hueOf(r, g, b);
        if (chromaOf(r, g, b) > 18 && chromaOf(r, g, b) < 90 && hue > 195 && hue < 235 && r > 120) n += 1;
      }
      return n / (img.w * img.h);
    };
    // The cover is full of rules; the board keeps under a fifth of that much pale blue (what is left hugs the strokes).
    expect(paleBlue(truth.page)).toBeGreaterThan(0.03);
    expect(paleBlue(board)).toBeLessThan(paleBlue(truth.page) * 0.35);
    // The board is cropped to the drawing: the title line at the top is outside it or white.
    expect(board.h).toBeLessThan(truth.page.h);
    expect(doc.style).toMatchObject({ presetId: 'handmade', status: 'locked', paperGround: 'ruled', name: 'Drawn like the cover' });
    const pct = ((doc.handmade!.hand!.strokeW! * 100 * 10) | 0) / 10;
    expect(doc.style.spec).toMatch(/outlines about \d(\.\d)?% of the page width/);
    expect(pct).toBeGreaterThan(0.6);
    expect(doc.style.spec).not.toMatch(/\b(child|children|kid|kids)\b/i);
    expect(doc.style.refs.map((r) => r.label).sort()).toEqual(['color', 'linework']);
    expect(doc.letterStyle).toMatchObject({ presetId: 'notebook' });
    expect(doc.format).toMatchObject({ pageAspect: '3:4', lettering: 'overlay' });
  }, SLOW);

  it('skips when nothing changed, and crops again when a box moves', async () => {
    const first = await build();
    const again = await startAction(first.ctx, { type: 'handmade_build' }, { confirmed: true, origin: 'user' });
    expect(again.outcome.status).toBe('nothing');
    const before = first.session.doc.cast.find((c) => c.id === PIP)!.sheet.asset!.path;
    first.session.commit([{ op: 'handmade_figure', figureId: 'f1', patch: { box: [190, 300, 280, 450] } }], { origin: 'user' });
    const moved = await startAction(first.ctx, { type: 'handmade_build' }, { confirmed: true, origin: 'user' });
    await moved.done;
    const pip = first.session.doc.cast.find((c) => c.id === PIP)!;
    expect(pip.sheet.asset!.path).not.toBe(before);
    // The old crop left their photos: one drawing per character.
    expect(pip.refs.filter((r) => r.note === ARTWORK_NOTE)).toHaveLength(1);
  }, SLOW);

  it('a name tapped while a build runs is never lost: the build starts over from the doc as it is, one at a time', async () => {
    const doc = bookDoc();
    // Only Pip named at first; Tam is named while the first build decodes the cover.
    const start = { ...doc, handmade: { ...doc.handmade!, cover: { ...doc.handmade!.cover!, figures: doc.handmade!.cover!.figures.map((f) => (f.id === 'f2' ? { ...f, characterId: undefined } : f)) } } };
    const session = newSession(normalizeDoc(start), undefined, 'user-1');
    const assets = assetsFor(start);
    const load = assets.loadDataUrl.bind(assets);
    let tapped = false;
    assets.loadDataUrl = async (path: string) => {
      if (!tapped) {
        tapped = true;
        session.commit([{ op: 'handmade_figure', figureId: 'f2', patch: { characterId: TAM } }], { origin: 'user' });
      }
      return load(path);
    };
    const ctx = testContext(session, { assets: assets as unknown as FakeAssetStore, images: fakeImages() });
    const [a, b] = await Promise.all([
      startAction(ctx, { type: 'handmade_build' }, { confirmed: true, origin: 'user' }),
      startAction(ctx, { type: 'handmade_build' }, { confirmed: true, origin: 'user' })
    ]);
    await Promise.all([a.done, b.done]);
    const after = session.doc;
    for (const id of [PIP, TAM]) {
      const c = after.cast.find((x) => x.id === id)!;
      expect(c.artSource, id).toBe('artwork');
      expect(c.refs.filter((r) => r.note === ARTWORK_NOTE)).toHaveLength(1);
    }
    expect(after.style.refs.filter((r) => r.addedBy === 'import')).toHaveLength(2);
    // Nothing left to do: the hash is of what the build made from the doc it read.
    const again = await startAction(ctx, { type: 'handmade_build' }, { confirmed: true, origin: 'user' });
    expect(again.outcome.status).toBe('nothing');
  }, SLOW);

  it('renaming a figure keeps the board (no drawn page goes out of date) and gives the drawing back from the old name', async () => {
    const first = await build();
    const board = first.session.doc.style.board!.path;
    const styleRefs = first.session.doc.style.refs.map((r) => r.path);
    // Figure 1 was Tam all along; figure 2 is nobody.
    first.session.commit([{ op: 'handmade_figure', figureId: 'f1', patch: { characterId: TAM } }, { op: 'handmade_figure', figureId: 'f2', patch: { characterId: null } }], { origin: 'user' });
    const again = await startAction(first.ctx, { type: 'handmade_build' }, { confirmed: true, origin: 'user' });
    await again.done;
    const doc = first.session.doc;
    expect(doc.style.board!.path).toBe(board);
    expect(doc.style.refs.map((r) => r.path)).toEqual(styleRefs);
    const pip = doc.cast.find((c) => c.id === PIP)!;
    expect(pip.artSource).toBeUndefined();
    expect(pip.refs.filter((r) => r.note === ARTWORK_NOTE)).toHaveLength(0);
    // Pip's sheet was figure 1's drawing: it is out of date now (drawn the way the cover draws people when asked).
    expect(pip.sheet.status).toBe('stale');
    expect(sheetTargets(doc).map((c) => c.id)).toContain(PIP);
    // The look Pip took from figure 1's reading went with it.
    expect(pip.look.hair).toBeUndefined();
    expect(doc.cast.find((c) => c.id === TAM)!.artSource).toBe('artwork');
  }, SLOW);

  it('a look, a page shape or lettering the family picks after the build stays theirs', async () => {
    const first = await build();
    first.session.commit(
      [
        { op: 'style', patch: { presetId: 'noir-ink', status: 'drafted', name: 'Noir ink' } },
        { op: 'format', patch: { pageAspect: '2:3' } },
        { op: 'letter_style', patch: { presetId: 'classic', kinds: null as unknown as undefined } }
      ],
      { origin: 'user' }
    );
    first.session.commit([{ op: 'handmade_figure', figureId: 'f1', patch: { box: [190, 300, 280, 450] } }], { origin: 'user' });
    const again = await startAction(first.ctx, { type: 'handmade_build' }, { confirmed: true, origin: 'user' });
    await again.done;
    const doc = first.session.doc;
    expect(doc.style.presetId).toBe('noir-ink');
    expect(doc.format.pageAspect).toBe('2:3');
    expect(doc.letterStyle?.presetId).toBe('classic');
  }, SLOW);

  it('words edited after Confirm build nothing until they are confirmed again', async () => {
    const doc = bookDoc();
    const changed = { ...doc, handmade: { ...doc.handmade!, text: { ...doc.handmade!.text!, hash: 'not-these-words' } } };
    await expect(build(changed)).rejects.toThrow(/Confirm the words again/);
  }, SLOW);

  it('the family names a figure from a chip, a new name in the same patch', () => {
    const doc = bookDoc();
    const sanitize = OP_SANITIZERS.handmade_figure;
    expect(() => sanitize.sanitize(doc, { op: 'handmade_figure', figureId: 'f1', patch: { characterId: 'hm_nobody' } } as never, {} as never)).toThrow(/cast first/);
    expect(() => sanitize.sanitize(doc, { op: 'handmade_figure', figureId: 'f1', patch: { cropPath: 'x' } } as never, {} as never)).toThrow();
    expect(sanitize.sanitize(doc, { op: 'handmade_figure', figureId: 'f1', patch: { characterId: TAM } } as never, {} as never)).toEqual({ op: 'handmade_figure', figureId: 'f1', patch: { characterId: TAM } });
    const pick = OP_SANITIZERS.handmade_pick;
    expect(() => pick.sanitize(doc, { op: 'handmade_pick', id: 'p1', pick: { id: 'p1', photoId: 'page2', box: [10, 10, 300, 300], kind: 'figure', cropPath: 'u/x.webp' } } as never, {} as never)).toThrow();
  });
});

// ── The storyboard ───────────────────────────────────────────────────────────

/** A planner that returns the adapter's own layout as spans for each part it is asked for (a well-behaved model). */
const plannerFor = (doc: ComicDoc, opts: { garble?: boolean } = {}): ScriptedLlm => {
  const src = buildSource(doc.handmade!);
  const llm = scriptedLlm({});
  const inner = llm.complete.bind(llm);
  llm.complete = async (req: LlmRequest) => {
    if (req.jsonSchema?.name !== 'handmade_storyboard') return inner(req);
    const user = String(req.messages.find((m) => m.role === 'user')?.content ?? '');
    const ids = [...user.matchAll(/^\[(s\d+_\d+)\]/gm)].map((m) => m[1]);
    const segs = src.scenes.flatMap((s) => s.segments).filter((g) => ids.includes(g.id));
    const range = { from: segs[0].from, to: segs[segs.length - 1].to };
    const pages = fallbackPlan(verbatimContextOf(doc, src, range));
    const json = opts.garble
      ? { pages: [{ panels: [{ description: 'x', castIds: [], shot: 'full', lines: [{ seg: segs[0].id, from: 0, to: 0, kind: 'caption', speakerId: '' }] }] }] }
      : {
          pages: pages.map((p) => ({
            panels: p.panels.map((pan) => ({
              description: pan.description,
              castIds: pan.castIds,
              shot: pan.shot,
              lines: pan.lines.map((l) => {
                const g = segs.find((s) => s.id === l.segmentId)!;
                return { seg: l.segmentId, from: l.from - g.from, to: l.to === g.to ? 0 : l.to - g.from, kind: l.kind, speakerId: l.speakerId ?? '' };
              })
            }))
          }))
        };
    llm.script[req.role] = [{ json, model: 'anthropic/claude-sonnet-5.5', costUsd: 0.02, promptTokens: 4000, completionTokens: 2000 }];
    return inner(req);
  };
  return llm;
};

const plan = async (doc: ComicDoc, llm: ScriptedLlm, opts: { confirmed?: boolean } = {}) => {
  const session = newSession(doc, undefined, 'user-1');
  const assets = assetsFor(doc);
  const ctx = testContext(session, { llm, assets: assets as unknown as FakeAssetStore, images: fakeImages() });
  const quotedUsd = quoteHandmadePlan(doc, { byok: false }).estimate.usd;
  const started = await startAction(ctx, { type: 'handmade_plan', quotedUsd }, { confirmed: opts.confirmed ?? true, origin: 'user' });
  await started.done;
  return { session, started };
};

describe('handmade_plan', () => {
  it('keeps every word in order, each scene on a new page, with the plan card and its spend', async () => {
    const doc = bookDoc();
    const { session, started } = await plan(doc, plannerFor(doc));
    expect(started.outcome.status).toBe('started');
    const after = session.doc;
    const src = buildSource(after.handmade!);
    expect(after.pages.length).toBeGreaterThanOrEqual(src.scenes.length);
    expect(coverageOf(after, src)).toEqual({ words: src.words, here: src.words, changed: 0 });
    const text = after.pages.flatMap((p) => p.panels.flatMap((pan) => pan.lines.map((l) => l.text))).join(' ');
    expect(wordsOf(text)).toEqual(wordsOf(src.tokens.join(' ')));
    expect(after.planStatus).toBe('draft');
    expect(after.handmade!.status).toBe('planned');
    const card = after.conversation.flatMap((m) => m.cards ?? []).find((c) => c.type === 'handmade_plan');
    expect(card).toMatchObject({ type: 'handmade_plan', pages: after.pages.length, words: src.words });
    expect((card as { arranged?: string }).arranged).toBeUndefined();
    expect(after.spend.entries.some((e) => e.kind === 'plan')).toBe(true);
    // The drawn figures are named in the panels.
    expect(after.pages.some((p) => p.panels.some((pan) => pan.castIds.includes(PIP)))).toBe(true);
  }, SLOW);

  it('lays a part out simply when the planner cannot keep every word twice', async () => {
    const doc = bookDoc();
    const { session } = await plan(doc, plannerFor(doc, { garble: true }));
    const after = session.doc;
    const src = buildSource(after.handmade!);
    expect(coverageOf(after, src)!.changed).toBe(0);
    const card = after.conversation.flatMap((m) => m.cards ?? []).find((c) => c.type === 'handmade_plan');
    expect(card).toMatchObject({ arranged: 'simply' });
  }, SLOW);

  it('is a direct ask within the big-spend line, and shows the approval card past it or under confirm always', async () => {
    for (const settings of [{ confirm: 'always' as const }, { bigSpendUsd: 0.01 }]) {
      const doc = bookDoc();
      const { session } = await plan({ ...doc, settings: { ...doc.settings, ...settings } }, plannerFor(doc));
      expect(session.doc.gate?.status, JSON.stringify(settings)).toBe('open');
      expect(session.doc.gate?.action.type).toBe('handmade_plan');
      expect(session.doc.pages).toHaveLength(0);
    }
  }, SLOW);

  it('prices the planner at the dearest of the writer chain (the server list agrees)', () => {
    expect(TEXT_MODEL_PRICES_PER_M['anthropic/claude-sonnet-5.5']).toEqual(VERBATIM_PLAN_PRICES_PER_M);
    for (const m of TEXT_ROLE_DEFAULTS.writer.models) {
      const p = TEXT_MODEL_PRICES_PER_M[m];
      expect(p.input).toBeLessThanOrEqual(VERBATIM_PLAN_PRICES_PER_M.input);
      expect(p.output).toBeLessThanOrEqual(VERBATIM_PLAN_PRICES_PER_M.output);
    }
  });

  it('a refusal keeps its own words (never a retryable "Try again"), and nothing half-made stays', async () => {
    const doc = bookDoc();
    const llm = scriptedLlm({});
    const inner = llm.complete.bind(llm);
    llm.complete = async (req: LlmRequest) => {
      if (req.jsonSchema?.name === 'handmade_storyboard') throw new StudioError('SAFETY_BLOCKED', 'The story planner would not arrange this part.', { status: 422 });
      return inner(req);
    };
    const { session } = await plan(doc, llm);
    expect(session.doc.pages).toHaveLength(0);
    const notice = session.doc.conversation.flatMap((m) => m.cards ?? []).find((c) => c.type === 'notice') as { text: string } | undefined;
    expect(notice?.text).toBe('The story planner would not arrange this part.');
  }, SLOW);

  it('words edited after Confirm are never planned', async () => {
    const doc = bookDoc();
    const llm = plannerFor(doc);
    const { session } = await plan({ ...doc, handmade: { ...doc.handmade!, text: { ...doc.handmade!.text!, hash: 'not-these-words' } } }, llm);
    expect(session.doc.pages).toHaveLength(0);
    expect(llm.calls.filter((c) => c.jsonSchema?.name === 'handmade_storyboard')).toHaveLength(0);
  }, SLOW);

  it('the approval card names the pages the storyboard plans, not the comic’s default count', async () => {
    const doc = bookDoc();
    const { session } = await plan({ ...doc, format: { ...doc.format, pageCount: 1 }, settings: { ...doc.settings, confirm: 'always' } }, plannerFor(doc));
    const pages = quoteHandmadePlan(doc, { byok: false }).pages;
    expect(pages).toBeGreaterThan(1);
    expect(session.doc.gate?.status).toBe('open');
    expect(`${session.doc.gate?.title} ${session.doc.gate?.summary}`).toContain(`${pages} pages`);
  }, SLOW);

  it('a confirmed book is never rewritten page by page', async () => {
    const doc = bookDoc();
    const session = newSession({ ...doc, pages: [] }, undefined, 'user-1');
    const ctx = testContext(session, { llm: plannerFor(doc), assets: assetsFor(doc) as unknown as FakeAssetStore });
    const { planPages } = await import('../jobs.js');
    const out = await planPages(ctx, { pageIds: ['pg_x'], instructions: 'make it funnier' });
    expect(out.status).toBe('blocked');
    expect(out.message).toMatch(/never rewritten/);
  }, SLOW);
});

// A Director draft of the book is its storyboard: the draft's own end (its deadline, or a shutdown that stops it:
// drainStudioSessions → stopDirectorDraft) aborts the turn, never the session, and that must stop the storyboard too.
describe('a Director draft of the book', () => {
  for (const how of ['deadline', 'shutdown'] as const) {
    it(`stops at its ${how}: no later part is bought or kept, and the storyboard is as it was`, async () => {
      const doc = bookDoc();
      const llm = plannerFor(doc);
      const before = { ...doc, directorDraft: { status: 'planning' as const, idea: 'Make the storyboard' }, settings: { ...doc.settings, confirm: 'never' as const } };
      const session = newSession(before, undefined, 'user-1');
      const turn = new AbortController();
      const ctx = testContext(session, { llm, assets: assetsFor(doc) as unknown as FakeAssetStore, images: fakeImages(), signal: turn.signal });
      const release = session.holdDirectorDraft(() => turn.abort());
      const parts = quoteHandmadePlan(doc, { byok: false }).parts;
      expect(parts).toBeGreaterThan(1);
      // The draft ends while the planner arranges part 2: part 1's pages have landed by then.
      const inner = llm.complete.bind(llm);
      let asked = 0;
      let landed = 0;
      llm.complete = async (req: LlmRequest) => {
        if (req.jsonSchema?.name === 'handmade_storyboard') {
          asked += 1;
          if (asked === 2) {
            landed = session.doc.pages.length;
            if (how === 'shutdown') expect(session.stopDirectorDraft()).toBe(true);
            else turn.abort();
          }
        }
        return inner(req);
      };
      const { runDirectorDraft } = await import('../directorDraft.js');
      await expect(runDirectorDraft(ctx, 'Make the storyboard')).rejects.toMatchObject({ code: 'CANCELLED' });
      release();
      expect(landed).toBeGreaterThan(0);
      expect(asked).toBe(2);
      const after = session.doc;
      expect(after.pages).toHaveLength(0);
      expect(after.planStatus).toBe(before.planStatus);
      expect(after.format.pageCount).toBe(before.format.pageCount);
      expect(after.handmade!.status).toBe(before.handmade!.status);
      expect(after.conversation.flatMap((m) => m.cards ?? []).some((c) => c.type === 'handmade_plan')).toBe(false);
      // What the planner used is recorded (paid), and nothing is held back for it any more.
      expect(after.spend.entries.some((e) => e.kind === 'plan')).toBe(true);
    }, SLOW);
  }
});
