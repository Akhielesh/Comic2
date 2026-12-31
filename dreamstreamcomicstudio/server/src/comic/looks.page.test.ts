// @vitest-environment node
// "Page 1 in 4 looks" end to end on fakes ($0): priced, sized, checked and drawn as the page; a chosen look becomes the
// page and is never paid again; and every case where it can't says so (docs/features/comic-studio-v4.md § Choosing a look).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { emptyRender, findPage, isPageStale, isTargetStale, pageSpecHash, type ComicDoc, type NextStep, type StyleOption } from '../../../shared/comic/doc.js';
import { chipPolicy, READ_THE_PAGES } from '../../../shared/comic/chipPolicy.js';
import { isKeptLook, looksWaiting } from '../../../shared/comic/keptLook.js';
import { applyOps, type SpendAction } from '../../../shared/comic/ops.js';
import { pageTargets } from '../../../shared/comic/plan.js';
import { isSampleLook } from '../../../shared/comic/sampleLooks.js';
import { STYLE_PRESETS, getStylePreset } from '../../../shared/comic/stylePresets.js';
import { JOB_TIMINGS, estimateSpendAction, lookStepFor, nextStepsFor, runAction, startAction } from './jobs.js';
import { fakeImages, newSession, opsOf, plannedDoc, testContext, type TestContext } from './orchestrator.fakes.js';
import { retryNextSteps } from './replies.js';
import { StudioError } from './types.js';
import { analyzePageRender } from './vision.js';
import { writePagePlan } from './writer.js';

vi.mock('./vision.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./vision.js')>();
  return { ...actual, analyzePageRender: vi.fn(actual.analyzePageRender) };
});
vi.mock('./writer.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./writer.js')>();
  return { ...actual, writePagePlan: vi.fn(actual.writePagePlan) };
});
vi.mock('./safety/index.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./safety/index.js')>();
  return { ...actual, checkRenderSafety: vi.fn(async () => undefined) };
});

const LOOKS = ['ligne-claire', 'noir-ink', 'watercolor-storybook', 'retro-pop'];
const LOOKS_ACTION: Extract<SpendAction, { type: 'render_style_options' }> = { type: 'render_style_options', pageId: 'pg_1', presetIds: LOOKS };
const TIMINGS = { ...JOB_TIMINGS };

beforeEach(() => {
  Object.assign(JOB_TIMINGS, { retryBackoffMs: 0, saveRetryMs: 0, rateLimitRequeueMs: 5, requeueJitterMs: 0, requeueMinMs: 0 });
  for (const m of ['info', 'warn', 'error'] as const) vi.spyOn(console, m).mockImplementation(() => undefined);
  vi.mocked(analyzePageRender).mockResolvedValue({ qc: { score: 0.93, issues: [], checkedAt: 1 }, balloons: [], model: 'v' } as never);
});
afterEach(() => {
  Object.assign(JOB_TIMINGS, TIMINGS);
  vi.mocked(analyzePageRender).mockReset();
  vi.mocked(writePagePlan).mockReset();
  vi.restoreAllMocks();
});

const open = (patch: (d: ComicDoc) => void = () => undefined, opts: Parameters<typeof testContext>[1] = {}): TestContext => {
  const doc = plannedDoc();
  patch(doc);
  return testContext(newSession(doc), opts);
};
const optionOf = (ctx: TestContext, presetId: string): StyleOption => ctx.session.doc.style.options.find((o) => o.name === getStylePreset(presetId)!.name)!;
/** Page 1 drawn in the four looks. */
const drawLooks = async (ctx: TestContext) => {
  await runAction(ctx, LOOKS_ACTION, { confirmed: true });
  await ctx.settled();
};
const pick = async (ctx: TestContext, presetId: string) => {
  const out = await startAction(ctx, { type: 'pick_style', optionId: optionOf(ctx, presetId).id }, { confirmed: true });
  await out.done;
  await ctx.settled();
  return out.outcome;
};

describe('page 1 in 4 looks: the price and the drawing', () => {
  it('is priced and named as four drawings of that page, with every look named and no writer call', () => {
    const doc = plannedDoc();
    const est = estimateSpendAction(doc, LOOKS_ACTION, false);
    const pages = estimateSpendAction(doc, { type: 'render_pages', pageIds: ['pg_1'] }, false).lines.find((l) => l.label === 'pages')!;
    expect(est.imageCount).toBe(4);
    expect(est.usd).toBeCloseTo(4 * pages.usd, 3);
    expect(est.lines.map((l) => l.label)).toEqual(['looks']);
  });

  it('draws that page once per look, at the page’s own shape and model, each in its own style, and leaves the page alone', async () => {
    const ctx = open((d) => (d.pages[1].render = { ...emptyRender(), status: 'none' }));
    await drawLooks(ctx);
    const { calls } = ctx.imagesFake;
    expect(calls).toHaveLength(4);
    expect(calls.every((c) => c.prompt.includes('Action 1.1') && !c.prompt.includes('Style test for'))).toBe(true);
    expect(new Set(calls.map((c) => c.aspect))).toEqual(new Set([ctx.session.doc.format.pageAspect]));
    expect(new Set(calls.map((c) => c.spec.id))).toEqual(new Set(['nano-banana-3']));
    for (const id of LOOKS) expect(calls.filter((c) => c.prompt.includes(getStylePreset(id)!.spec.slice(0, 60))).length, id).toBe(1);
    const { doc } = ctx.session;
    expect(doc.style.options.map((o) => [o.pageId, !!o.pageSig, o.render.status])).toEqual(LOOKS.map(() => ['pg_1', true, 'ready']));
    // Nothing is chosen yet: the page is untouched, the comic has no model lock and the old look stays.
    expect(doc.pages[0].render.status).toBe('none');
    expect(doc.imageModel).toBeFalsy();
    expect(doc.style.name).toBe('Ligne claire');
    expect(looksWaiting(doc)).toBe(true);
    expect(doc.spend.entries.filter((e) => e.kind === 'style')).toHaveLength(4);
    // Each was checked as a page is; the report waits on the look.
    expect(vi.mocked(analyzePageRender)).toHaveBeenCalledTimes(4);
    expect(doc.style.options.every((o) => o.render.qc?.score === 0.93)).toBe(true);
  });

  it('a black and white look is drawn in black and white and brings its colours when it is used', async () => {
    const ctx = open();
    await runAction(ctx, { type: 'render_style_options', pageId: 'pg_1', presetIds: ['manga-screentone', 'retro-pop'] }, { confirmed: true });
    await ctx.settled();
    expect(optionOf(ctx, 'manga-screentone').colorMode).toBe('bw');
    expect(ctx.session.doc.format.colorMode).toBe('color');
    await pick(ctx, 'manga-screentone');
    expect(ctx.session.doc.format.colorMode).toBe('bw');
    expect(isPageStale(ctx.session.doc, ctx.session.doc.pages[0])).toBe(false);
  });

  it.each([
    ['a page that is gone', { pageId: 'pg_9' }, /no longer in the plan/],
    ['a page with nothing on it', { pageId: 'pg_3' }, /nothing on it yet/]
  ])('%s: nothing is drawn or paid', async (_name, patch, words) => {
    const ctx = open((d) => (d.pages[2].panels = []));
    const said = await startAction(ctx, { ...LOOKS_ACTION, ...patch }, { confirmed: true }).then((s) => (s.outcome as { message: string }).message, (e: StudioError) => e.userMessage);
    expect(said).toMatch(words);
    await ctx.settled();
    expect(ctx.imagesFake.calls).toHaveLength(0);
    expect(ctx.session.doc.spend.totalUsd).toBe(0);
  });

  it('a page that is still drawing waits', async () => {
    const ctx = open((d) => (d.pages[0].render = { ...emptyRender(), status: 'rendering' }));
    const { outcome } = await startAction(ctx, LOOKS_ACTION, { confirmed: true });
    expect(outcome).toMatchObject({ status: 'blocked' });
    expect((outcome as { message: string }).message).toMatch(/Page 1 is still drawing/);
  });
});

describe('using a look', () => {
  it('its picture is page 1 now: not paid again, lettered, one step to undo, and no message in the chat', async () => {
    const ctx = open();
    await drawLooks(ctx);
    const before = ctx.session.doc;
    const said = before.conversation.length;
    const vision = vi.mocked(analyzePageRender).mock.calls.length;
    const outcome = await pick(ctx, 'noir-ink');
    const { doc } = ctx.session;
    const page = doc.pages[0];
    expect(outcome).toMatchObject({ status: 'done', message: 'Your book now uses “Noir ink”. Page 1 is this picture, and it is not paid again.' });
    expect(page.render).toMatchObject({ status: 'ready', asset: { path: optionOf(ctx, 'noir-ink').render.asset!.path }, qc: { score: 0.93 } });
    expect(isKeptLook(doc, page)).toBe(true);
    expect(isPageStale(doc, page)).toBe(false);
    expect(page.balloons.map((b) => b.lineId)).toEqual(['ln_1_2']);
    expect(doc.style).toMatchObject({ status: 'locked', name: 'Noir ink', chosen: true });
    expect(looksWaiting(doc)).toBe(false);
    // The comic's model is set by its first page, as any first drawing does.
    expect(doc.imageModel).toMatchObject({ modelId: 'nano-banana-3' });
    // The others stay to look at again.
    expect(doc.style.options).toHaveLength(4);
    // No words in the chat, no second paid reading, no second spend.
    expect(doc.conversation.length).toBe(said);
    expect(vi.mocked(analyzePageRender)).toHaveBeenCalledTimes(vision);
    expect(doc.spend.totalUsd).toBe(before.spend.totalUsd);
    expect(ctx.imagesFake.calls).toHaveLength(4);
    // What is left to draw: the two other pages (and the characters), never page 1.
    expect(pageTargets(doc).map((p) => p.n)).toEqual([2, 3]);
    expect(estimateSpendAction(doc, { type: 'render_pages' }, false).lines.find((l) => l.label === 'pages')?.count).toBe(2);
    const event = ctx.events.filter((e) => e.type === 'ops').find((e) => 'undo' in e && e.undo) as { undo?: { note?: string } } | undefined;
    expect(event?.undo).toBeTruthy();
  });

  it('Undo puts the look back; the picture stays, reads out of date and is drawn with the book', async () => {
    const ctx = open();
    await drawLooks(ctx);
    const before = ctx.session.doc.style;
    await pick(ctx, 'retro-pop');
    const event = ctx.events.find((e) => e.type === 'ops' && 'undo' in e && !!e.undo) as unknown as { undo: { inverse: Parameters<typeof applyOps>[1]; note?: string } };
    expect(event.undo.note).toBe('Page 1 will be drawn with the book.');
    const back = applyOps(ctx.session.doc, event.undo.inverse);
    expect(back.style).toMatchObject({ status: before.status, name: before.name, spec: before.spec });
    expect(back.style.board?.path ?? null).toBeNull();
    expect(looksWaiting(back)).toBe(true);
    expect(isPageStale(back, back.pages[0])).toBe(true);
    expect(pageTargets(back).map((p) => p.n)).toEqual([1, 2, 3]);
  });

  it('drawing the characters afterwards keeps page 1: they follow it, and the plan still leaves it out', async () => {
    const ctx = open();
    await drawLooks(ctx);
    await pick(ctx, 'noir-ink');
    await runAction(ctx, { type: 'render_sheets' }, { confirmed: true });
    await ctx.settled();
    const { doc } = ctx.session;
    const sheets = ctx.imagesFake.calls.slice(4);
    expect(sheets).toHaveLength(2);
    // Maya is on page 1, so she is drawn as she looks there; Arjun is not, so the page only shows the style.
    const board = (c: (typeof sheets)[number]) => c.references.filter((r) => r.label.startsWith('STYLE BOARD'));
    const maya = sheets.find((c) => c.prompt.includes('MAYA') && !c.prompt.includes('ARJUN'))!;
    const arjun = sheets.find((c) => c !== maya)!;
    expect(board(maya).map((r) => r.label)).toEqual(['STYLE BOARD, PAGE 1 OF THIS COMIC']);
    expect(maya.prompt).toContain('draw MAYA exactly as MAYA already looks on this page');
    expect(board(arjun).map((r) => r.label)).toEqual(['STYLE BOARD']);
    expect(doc.cast.every((c) => c.sheet.status === 'ready')).toBe(true);
    expect(isPageStale(doc, doc.pages[0])).toBe(false);
    expect(doc.pages[0].render.specHash).toBe(pageSpecHash(doc, doc.pages[0]));
    expect(pageTargets(doc).map((p) => p.n)).toEqual([2, 3]);
    // Redrawing Maya on purpose is a real change: page 1 is out of date, like any page she is on.
    await runAction(ctx, { type: 'render_sheets', characterIds: ['c_maya'], force: true }, { confirmed: true });
    await ctx.settled();
    expect(isPageStale(ctx.session.doc, ctx.session.doc.pages[0])).toBe(true);
  });

  it('characters drawn in the look before get new pictures with the book, at the price shown; the chosen page 1 stays and is not paid again', async () => {
    const ctx = open((d) => (d.planStatus = 'approved'));
    await runAction(ctx, { type: 'render_sheets' }, { confirmed: true });
    await ctx.settled();
    await drawLooks(ctx);
    expect(ctx.session.doc.cast.map((c) => c.sheet.status)).toEqual(['ready', 'ready']);
    await pick(ctx, 'noir-ink');
    const { doc } = ctx.session;
    expect(doc.cast.map((c) => c.sheet.status)).toEqual(['stale', 'stale']);
    expect(isPageStale(doc, doc.pages[0])).toBe(false);
    const path = doc.pages[0].render.asset!.path;
    const quote = estimateSpendAction(doc, { type: 'render_pages' }, false);
    expect(quote.lines.map((l) => [l.label, l.count])).toEqual([['pages', 2], ['character sheets', 2]]);
    const before = ctx.imagesFake.calls.length;
    await runAction(ctx, { type: 'render_pages' }, { confirmed: true });
    await ctx.settled();
    const after = ctx.session.doc;
    expect(ctx.imagesFake.calls.length - before).toBe(quote.imageCount);
    expect(after.cast.map((c) => c.sheet.status)).toEqual(['ready', 'ready']);
    expect(after.pages[0].render.asset!.path).toBe(path);
    expect(after.pages.some((p) => isPageStale(after, p))).toBe(false);
  });

  it('a character’s new picture that fails once does not make the chosen page 1 cost anything when it is tried again', async () => {
    let fail = false;
    const images = fakeImages((req) => {
      if (fail && !req.prompt.includes('Action ')) return new StudioError('TIMEOUT', 'The image provider timed out.', { retryable: false });
      return undefined;
    });
    const ctx = open((d) => (d.planStatus = 'approved'), { images });
    await runAction(ctx, { type: 'render_sheets' }, { confirmed: true });
    await ctx.settled();
    await drawLooks(ctx);
    await pick(ctx, 'noir-ink');
    const path = ctx.session.doc.pages[0].render.asset!.path;
    fail = true;
    await runAction(ctx, { type: 'render_sheets' }, { confirmed: true });
    await ctx.settled();
    fail = false;
    expect(ctx.session.doc.cast.map((c) => c.sheet.status)).toEqual(['failed', 'failed']);
    const quote = estimateSpendAction(ctx.session.doc, { type: 'render_pages' }, false);
    expect(quote.lines.map((l) => [l.label, l.count])).toEqual([['pages', 2], ['character sheets', 2]]);
    await runAction(ctx, { type: 'render_pages' }, { confirmed: true });
    await ctx.settled();
    const { doc } = ctx.session;
    expect(doc.cast.map((c) => c.sheet.status)).toEqual(['ready', 'ready']);
    expect(doc.pages[0].render.asset!.path).toBe(path);
    expect(doc.pages.some((p) => isPageStale(doc, p))).toBe(false);
  });

  it('the next page is sent page 1 once, as the page before it and as the look', async () => {
    const ctx = open();
    await drawLooks(ctx);
    await pick(ctx, 'noir-ink');
    await runAction(ctx, { type: 'render_pages' }, { confirmed: true });
    await ctx.settled();
    const { doc } = ctx.session;
    const path = doc.pages[0].render.asset!.path;
    expect(path).toBe(doc.style.board!.path);
    const page2 = ctx.imagesFake.calls.find((c) => c.prompt.includes('Action 2.1'))!;
    const labels = page2.references.map((r) => r.label);
    expect(labels).toContain('PREVIOUS PAGE');
    expect(labels).not.toContain('STYLE BOARD');
    expect(page2.prompt).toContain('Match its rendering style, line quality and color treatment.');
    expect(doc.pages.every((p) => p.render.status === 'ready' && !isPageStale(doc, p))).toBe(true);
    expect(doc.pages[0].render.asset!.path).toBe(path);
  });

  it('a page that changed after it was kept is out of date, like any other', async () => {
    const ctx = open();
    await drawLooks(ctx);
    await pick(ctx, 'noir-ink');
    ctx.session.commit([{ op: 'panel', pageId: 'pg_1', id: 'pn_1_1', patch: { action: 'Maya jumps the counter' } }], { origin: 'user' });
    expect(isPageStale(ctx.session.doc, ctx.session.doc.pages[0])).toBe(true);
  });

  it('the page changed since the looks were drawn: only the look is used, and it says so', async () => {
    const ctx = open();
    await drawLooks(ctx);
    ctx.session.commit([{ op: 'panel', pageId: 'pg_1', id: 'pn_1_2', patch: { action: 'Maya hides under a cart' } }], { origin: 'user' });
    const outcome = await pick(ctx, 'noir-ink');
    expect(outcome).toMatchObject({ status: 'done', message: 'Your book now uses “Noir ink”. Page 1 will be drawn with the book.' });
    const { doc } = ctx.session;
    expect(doc.style).toMatchObject({ status: 'locked', name: 'Noir ink' });
    expect(doc.pages[0].render.status).toBe('none');
    expect(doc.imageModel).toBeFalsy();
    expect(pageTargets(doc).map((p) => p.n)).toEqual([1, 2, 3]);
  });

  it('a page taken away, or a picture that may not be shown: only the look is used', async () => {
    const gone = open();
    await drawLooks(gone);
    gone.session.commit([{ op: 'page_delete', id: 'pg_1', deletedAt: 5 }], { origin: 'user' });
    expect(await pick(gone, 'noir-ink')).toMatchObject({ status: 'done', message: 'Your book now uses “Noir ink”.' });
    expect(gone.session.doc.pages.every((p) => !p.render.asset)).toBe(true);

    const held = open();
    await drawLooks(held);
    const option = optionOf(held, 'noir-ink');
    held.session.commit([{ op: 'render', target: { kind: 'style_option', id: option.id }, patch: { asset: { ...option.render.asset!, safety: { assessed: 'X', quarantined: true, categories: [], at: 2, by: 'check' } } } }] as never, { origin: 'job' });
    expect(await pick(held, 'noir-ink')).toMatchObject({ status: 'done', message: 'Your book now uses “Noir ink”. Page 1 will be drawn with the book.' });
    expect(held.session.doc.style.board).toBeFalsy();
    expect(held.session.doc.pages[0].render.status).toBe('none');
  });

  it('a look still drawing, or still being checked, asks for a moment and changes nothing', async () => {
    const ctx = open();
    await drawLooks(ctx);
    const option = optionOf(ctx, 'noir-ink');
    const target = { kind: 'style_option' as const, id: option.id };
    ctx.session.commit([{ op: 'render', target, patch: { asset: { ...option.render.asset!, safety: { pending: true } } } }] as never, { origin: 'job' });
    await expect(startAction(ctx, { type: 'pick_style', optionId: option.id }, { confirmed: true })).rejects.toMatchObject({ status: 409, userMessage: expect.stringMatching(/still being checked/) });
    ctx.session.commit([{ op: 'render', target, patch: { status: 'rendering' } }], { origin: 'job' });
    await expect(startAction(ctx, { type: 'pick_style', optionId: option.id }, { confirmed: true })).rejects.toMatchObject({ status: 409, userMessage: expect.stringMatching(/still drawing/) });
    expect(ctx.session.doc.style.name).toBe('Ligne claire');
  });

  it('a look drawn before pages could be kept (no page on it) never becomes a page', async () => {
    const ctx = open((d) => {
      d.style.options = [{ id: 'old', name: 'Old look', spec: 'Soft pencil', render: { ...emptyRender(), status: 'ready', asset: { path: 'old.webp', source: 'generated', at: 1 } } }];
    });
    const { outcome } = await startAction(ctx, { type: 'pick_style', optionId: 'old' }, { confirmed: true });
    expect(outcome).toMatchObject({ status: 'done', message: 'Your book now uses “Old look”.' });
    expect(ctx.session.doc.style).toMatchObject({ name: 'Old look', board: { path: 'old.webp' } });
    expect(ctx.session.doc.pages[0].render.status).toBe('none');
  });

  it('changing to another of the looks swaps page 1 too, and the first stays among its versions', async () => {
    const ctx = open();
    await drawLooks(ctx);
    await pick(ctx, 'noir-ink');
    const first = ctx.session.doc.pages[0].render.asset!.path;
    await pick(ctx, 'retro-pop');
    const { doc } = ctx.session;
    expect(doc.pages[0].render.asset!.path).toBe(optionOf(ctx, 'retro-pop').render.asset!.path);
    expect(doc.pages[0].render.history.map((h) => h.path)).toContain(first);
    expect(isPageStale(doc, doc.pages[0])).toBe(false);
    // A second tap on the same look changes nothing.
    const rev = doc.rev;
    expect(await pick(ctx, 'retro-pop')).toMatchObject({ status: 'done', message: 'The book already uses “Retro pop”.' });
    expect(ctx.session.doc.rev).toBe(rev);
  });

  it('pages drawn in the old look: the answer says they keep it until they are drawn again', async () => {
    const ctx = open();
    await runAction(ctx, { type: 'render_pages' }, { confirmed: true });
    await ctx.settled();
    await runAction(ctx, { type: 'render_style_options', presetIds: ['noir-ink', 'retro-pop'] }, { confirmed: true });
    await ctx.settled();
    const outcome = (await pick(ctx, 'noir-ink')) as { message: string };
    expect(outcome.message).toMatch(/^Your book now uses “Noir ink”\. Pages 1–3 keep the look they were drawn in until they are drawn again\.$/);
  });

  it('the old ready-made look’s own "never draw" words go with it; the person’s own stay', async () => {
    const preset = getStylePreset('watercolor-storybook')!;
    const ctx = open((d) => (d.style = { ...d.style, presetId: preset.id, name: preset.name, spec: preset.spec, avoid: [...preset.avoid, 'spiders'] }));
    await drawLooks(ctx);
    await pick(ctx, 'noir-ink');
    expect(ctx.session.doc.style.avoid).toEqual(['spiders']);
    expect(ctx.session.doc.style.presetId ?? null).toBeNull();
  });
});

describe('failures, retries and more looks', () => {
  it('a look that failed is tried again for the same page, at the page’s price, in its own place', async () => {
    let down = true;
    const noir = getStylePreset('noir-ink')!.spec.slice(0, 60);
    const images = fakeImages((req) => (down && req.prompt.includes(noir) ? new StudioError('BAD_REQUEST', 'The picture service refused this one.') : undefined));
    const ctx = open(undefined, { images });
    await drawLooks(ctx);
    down = false;
    const failed = ctx.session.doc.style.options.find((o) => o.render.status === 'failed')!;
    expect(failed).toBeTruthy();
    const [step] = retryNextSteps(ctx.session.doc, [{ kind: 'style_option', id: failed.id }]);
    expect(step.action).toMatchObject({ type: 'render_style_options', pageId: 'pg_1', directions: [{ name: failed.name, spec: failed.spec }] });
    expect(step.usd).toBeCloseTo(estimateSpendAction(ctx.session.doc, { type: 'render_style_options', pageId: 'pg_1', presetIds: ['noir-ink'] }, false).usd, 4);
    const ids = ctx.session.doc.style.options.map((o) => o.id);
    await runAction(ctx, step.action as SpendAction, { confirmed: true });
    await ctx.settled();
    expect(ctx.session.doc.style.options.map((o) => o.id)).toEqual(ids);
    expect(ctx.session.doc.style.options.every((o) => o.render.status === 'ready' && o.pageId === 'pg_1')).toBe(true);
    expect((await pick(ctx, LOOKS.find((id) => getStylePreset(id)!.name === failed.name)!)).status).toBe('done');
    expect(ctx.session.doc.pages[0].render.asset?.path).toBe(ctx.session.doc.style.options.find((o) => o.id === failed.id)!.render.asset!.path);
  });

  it('the same look asked for as a sample and as a page are two pictures', async () => {
    const ctx = open();
    await runAction(ctx, { type: 'render_style_options', presetIds: ['noir-ink', 'retro-pop'] }, { confirmed: true });
    await ctx.settled();
    await runAction(ctx, { type: 'render_style_options', pageId: 'pg_1', presetIds: ['noir-ink', 'retro-pop'] }, { confirmed: true });
    await ctx.settled();
    expect(ctx.session.doc.style.options.map((o) => o.pageId ?? null)).toEqual([null, null, 'pg_1', 'pg_1']);
    expect(ctx.session.doc.style.options.every((o) => o.render.status === 'ready')).toBe(true);
  });

  it('a second set while one is drawing is refused, not paid', async () => {
    let release!: () => void;
    const hold = new Promise<void>((r) => (release = r));
    const ctx = open(undefined, { images: fakeImages(async () => void (await hold)) });
    const first = await startAction(ctx, LOOKS_ACTION, { confirmed: true });
    const { outcome } = await startAction(ctx, LOOKS_ACTION, { confirmed: true });
    expect(outcome).toMatchObject({ status: 'blocked', message: expect.stringMatching(/looks are still drawing/) });
    release();
    await first.done;
    await ctx.settled();
    expect(ctx.imagesFake.calls).toHaveLength(4);
  });
});

describe('the chip and the approval', () => {
  const asks = (d: ComicDoc) => (d.settings = { ...d.settings, confirm: 'big', bigSpendUsd: 50 });

  it('before the pages are written it is the free picker, in every voice; after, page 1 in 4 looks with its price', () => {
    const early = plannedDoc();
    early.pages = [];
    early.planStatus = 'none';
    early.style = { status: 'empty', refs: [], options: [] };
    for (const voice of ['young', 'simple', 'balanced', 'detailed'] as const) {
      expect(nextStepsFor(early, { voice }).find((s) => /look/i.test(s.label)), voice).toEqual({ label: 'Pick a look', client: { type: 'open_tab', tab: 'style' }, usd: 0 });
      const step = nextStepsFor(plannedDoc(), { voice }).find((s) => /look/i.test(s.label))!;
      expect(step, voice).toMatchObject({ label: 'See page 1 in 4 looks', action: { type: 'render_style_options', pageId: 'pg_1', quotedUsd: 0 } });
      expect((step.action as typeof LOOKS_ACTION).presetIds).toHaveLength(4);
      expect(step.usd).toBeCloseTo(estimateSpendAction(plannedDoc(), LOOKS_ACTION, false).usd, 4);
    }
  });

  it('is there beside the Book card once the pages are written, with its price; with a look chosen it is not', async () => {
    const written = async (chosen: boolean) => {
      const ctx = open((d) => {
        d.pages = [];
        d.planStatus = 'none';
        if (chosen) d.style.chosen = true;
      });
      vi.mocked(writePagePlan).mockImplementation(async () => ({ pages: plannedDoc().pages, newCast: [], model: 'fake-writer' }));
      await (await startAction(ctx, { type: 'plan_pages' }, { confirmed: true, origin: 'user' })).done;
      await ctx.settled();
      const { doc } = ctx.session;
      const msg = [...doc.conversation].reverse().find((m) => m.role === 'assistant')!;
      expect(msg.cards?.some((c) => c.type === 'work_plan')).toBe(true);
      // What the person sees: the Book card's Approve, and one quiet chip in the seat of Read the pages.
      const steps = (msg.nextSteps ?? []).filter((s): s is NextStep => typeof s === 'object');
      return { ctx, shown: chipPolicy([READ_THE_PAGES, ...steps], { voice: 'balanced', cards: msg.cards, doc }) };
    };
    const { ctx, shown } = await written(false);
    expect(shown.map((s) => s.label)).toEqual(['See page 1 in 4 looks']);
    expect(shown[0].usd).toBeCloseTo(estimateSpendAction(ctx.session.doc, LOOKS_ACTION, false).usd, 4);
    // Its tap asks with that price; the book's offer stays, and nothing is drawn before a yes.
    const { outcome } = await startAction(ctx, shown[0].action as SpendAction, { confirmed: true, origin: 'user' });
    expect(outcome.status).toBe('gated');
    expect(ctx.session.doc.gate?.estimateUsd).toBeCloseTo(shown[0].usd!, 4);
    expect(ctx.session.doc.workPlan?.status).toBe('proposed');
    expect(ctx.imagesFake.calls).toHaveLength(0);
    expect((await written(true)).shown).toEqual([READ_THE_PAGES]);
  });

  it('goes once the person chose a look, once drawing started, while looks wait, and never for their own drawings', () => {
    const gone = (patch: (d: ComicDoc) => void) => {
      const d = plannedDoc();
      patch(d);
      return lookStepFor(d);
    };
    expect(gone(() => undefined)).toBeTruthy();
    expect(gone((d) => (d.style.chosen = true))).toBeNull();
    expect(gone((d) => (d.style.status = 'locked'))).toBeNull();
    expect(gone((d) => (d.pages[1].render = { ...emptyRender(), status: 'ready', asset: { path: 'x', source: 'generated', at: 1 } }))).toBeNull();
    expect(gone((d) => (d.pages[1].render = { ...emptyRender(), status: 'queued' }))).toBeNull();
    expect(gone((d) => (d.style = { ...d.style, chosen: false, options: [{ id: 'o', name: 'n', spec: 's', render: { ...emptyRender(), status: 'ready', asset: { path: 'o', source: 'generated', at: 1 } } }] }))).toBeNull();
    expect(gone((d) => (d.style = { ...d.style, lead: 'samples', refs: [{ path: 'u/me/drawing.webp', source: 'upload', at: 1 }] }))).toBeNull();
  });

  it('a tap opens the approval even under the "big spends" rule, with no made-up earlier price; Approve draws', async () => {
    const ctx = open(asks);
    const step = lookStepFor(ctx.session.doc)!;
    const { outcome } = await startAction(ctx, step.action as SpendAction, { confirmed: true });
    expect(outcome.status).toBe('gated');
    const gate = ctx.session.doc.gate!;
    expect(gate).toMatchObject({ status: 'open', title: 'Page 1 in 4 looks', imageCount: 4 });
    // The looks by name and the price; never a model's name.
    expect(gate.summary).toMatch(/^Page 1 in 4 looks: [^,]+, [^,]+, [^,]+ and [^,·]+ · ≈ \$\d/);
    expect(gate.estimateUsd).toBeCloseTo(step.usd!, 4);
    expect(JSON.stringify(ctx.session.doc.conversation)).not.toMatch(/\$0\.00|was \$0/);
    expect(ctx.imagesFake.calls).toHaveLength(0);
    await runAction(ctx, { type: 'approve_gate', gateId: gate.id }, { confirmed: true });
    await ctx.settled();
    expect(ctx.imagesFake.calls).toHaveLength(4);
    expect(ctx.session.doc.gate?.status).toBe('approved');
  });

  it('the four looks have a picture each, and the approval names, offers and draws the same four', async () => {
    const ctx = open(asks);
    await startAction(ctx, lookStepFor(ctx.session.doc)!.action as SpendAction, { confirmed: true });
    const gate = ctx.session.doc.gate!;
    const offered = (gate.action as typeof LOOKS_ACTION).presetIds!;
    const names = offered.map((id) => getStylePreset(id)!.name);
    expect(offered).toHaveLength(4);
    // The comic's own look first; the other three are looks the app has a picture of.
    expect(offered.slice(1).every(isSampleLook), offered.join(', ')).toBe(true);
    for (const name of names) expect(gate.summary).toContain(name);
    await runAction(ctx, { type: 'approve_gate', gateId: gate.id }, { confirmed: true });
    await ctx.settled();
    expect(ctx.session.doc.style.options.map((o) => o.name)).toEqual(names);
    expect(ctx.imagesFake.calls).toHaveLength(4);
  });

  it('an approval that was open before the order of the looks changed draws the four it named, not today’s four', async () => {
    // The order before: the comic's own look, then the best fits, also those without a picture.
    const before = ['noir-ink', 'chalk-pastel', 'modern-heroic', 'webtoon-cel'];
    const ctx = open(asks);
    expect((lookStepFor(ctx.session.doc)!.action as typeof LOOKS_ACTION).presetIds).not.toEqual(before);
    await startAction(ctx, { type: 'render_style_options', pageId: 'pg_1', presetIds: before, quotedUsd: 0 }, { confirmed: true });
    const gate = ctx.session.doc.gate!;
    expect((gate.action as typeof LOOKS_ACTION).presetIds).toEqual(before);
    await runAction(ctx, { type: 'approve_gate', gateId: gate.id }, { confirmed: true });
    await ctx.settled();
    const names = before.map((id) => getStylePreset(id)!.name);
    expect(ctx.session.doc.style.options.map((o) => o.name)).toEqual(names);
    for (const name of names) expect(gate.summary).toContain(name);
    expect(ctx.session.doc.gate).toMatchObject({ id: gate.id, status: 'approved' });
    expect(ctx.imagesFake.calls).toHaveLength(4);
  });

  it('a look swapped on the card is approved with it: the same price, drawn once, and the card reads approved', async () => {
    const ctx = open(asks);
    await startAction(ctx, lookStepFor(ctx.session.doc)!.action as SpendAction, { confirmed: true });
    const gate = ctx.session.doc.gate!;
    const asked = gate.action as typeof LOOKS_ACTION;
    const other = STYLE_PRESETS.find((p) => !asked.presetIds!.includes(p.id))!.id;
    const swapped = [...asked.presetIds!.slice(0, 3), other];
    await runAction(ctx, { ...asked, presetIds: swapped, quotedUsd: gate.estimateUsd }, { confirmed: true });
    await ctx.settled();
    expect(ctx.session.doc.style.options.map((o) => o.name)).toEqual(swapped.map((id) => getStylePreset(id)!.name));
    expect(ctx.imagesFake.calls).toHaveLength(4);
    expect(ctx.session.doc.gate).toMatchObject({ id: gate.id, status: 'approved' });
  });
});

describe('small samples stay what they were', () => {
  it('one picture of the story each, at the sample shape; the one used is the look, and page 1 is drawn with the book', async () => {
    const ctx = open();
    await runAction(ctx, { type: 'render_style_options', presetIds: ['noir-ink', 'retro-pop'] }, { confirmed: true });
    await ctx.settled();
    expect(ctx.imagesFake.calls.every((c) => c.aspect === '4:5' && c.prompt.includes('Style test for'))).toBe(true);
    expect(vi.mocked(analyzePageRender)).not.toHaveBeenCalled();
    await pick(ctx, 'noir-ink');
    expect(ctx.session.doc.pages[0].render.status).toBe('none');
    expect(findPage(ctx.session.doc, 'pg_1')).toBeTruthy();
    expect(isTargetStale(ctx.session.doc, { kind: 'cover' })).toBe(false);
    expect(opsOf(ctx.events).some((o) => o.op === 'image_model')).toBe(false);
  });
});
