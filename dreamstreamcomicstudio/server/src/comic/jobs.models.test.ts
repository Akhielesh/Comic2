// Image-model lock, real-price quotes, per-call recording and the money-safe preflight in the job runner
// (models.md §3.4 items 1–10, §3.6 G/H, §5.1 M1-LOCK-SERVER; reliability.md §2 wiring). Fakes only: no network,
// no database, no paid call.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { emptyRender, getRender, type Card, type ComicDoc, type ImageModelLock, type Msg } from '../../../shared/comic/doc.js';
import { DEFAULT_CAPS, type StudioCaps } from '../../../shared/comic/capabilities.js';
import type { DocOp } from '../../../shared/comic/ops.js';
import { inverseOps } from '../../../shared/comic/undo.js';
import { logger } from '../lib/logger.js';
import { castOpsForUncast, findUncastBeings } from './castScan.js';
import { JOB_TIMINGS, MODEL_LOCKED, estimateSpendAction, lockOf, nextStepsFor, runAction, sanitizePatchOps, startAction, steppedBackText, swatchSteppedBackText, type RunActionOptions } from './jobs.js';
import { createImageGenerator, __resetImageClientForTests, type GeminiModelsLike } from './imageClient.js';
import { priceBookFromSources } from './models/pricing.js';
import { fakeImageCalls, fakeImages, newSession, plannedDoc, testContext, type TestContext } from './orchestrator.fakes.js';
import { checkRenderSafety, onRenderVerdict } from './safety/index.js';
import { StudioError, type ImageRequest, type StudioKeys } from './types.js';
import { fakeModelHealth } from './models/health.fakes.js';
import { routePausedError } from './models/health.js';
import { makeLakeComic } from '../../../shared/comic/__fixtures__/lakeComic.js';
import { analyzePageRender } from './vision.js';

vi.mock('./vision.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./vision.js')>();
  return { ...actual, analyzePageRender: vi.fn(actual.analyzePageRender) };
});
vi.mock('./safety/index.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./safety/index.js')>();
  return { ...actual, onRenderVerdict: vi.fn(actual.onRenderVerdict), checkRenderSafety: vi.fn(actual.checkRenderSafety) };
});
vi.mock('./castScan.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./castScan.js')>();
  return { ...actual, findUncastBeings: vi.fn(actual.findUncastBeings), castOpsForUncast: vi.fn(actual.castOpsForUncast) };
});

const TIMINGS = { ...JOB_TIMINGS };
beforeEach(() => {
  JOB_TIMINGS.retryBackoffMs = 0;
  JOB_TIMINGS.saveRetryMs = 0;
  JOB_TIMINGS.rateLimitRequeueMs = 1;
  JOB_TIMINGS.requeueJitterMs = 0;
  JOB_TIMINGS.requeueMinMs = 0;
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.mocked(analyzePageRender).mockRejectedValue(new StudioError('RATE_LIMIT', 'The page checker is busy.', { retryable: true }));
  vi.mocked(onRenderVerdict).mockResolvedValue(undefined);
  vi.mocked(checkRenderSafety).mockResolvedValue(undefined);
  vi.mocked(findUncastBeings).mockReturnValue([]);
  vi.mocked(castOpsForUncast).mockReturnValue([]);
});
afterEach(() => {
  Object.assign(JOB_TIMINGS, TIMINGS);
  vi.mocked(analyzePageRender).mockReset();
  vi.mocked(onRenderVerdict).mockReset();
  vi.mocked(checkRenderSafety).mockReset();
  vi.mocked(findUncastBeings).mockReset();
  vi.mocked(castOpsForUncast).mockReset();
  vi.restoreAllMocks();
});

const PAID_CAPS: StudioCaps = { ...DEFAULT_CAPS, plan: 'paid', qualityTiers: ['draft', 'standard', 'pro'], modelOverride: true };
const UI: RunActionOptions = { confirmed: true, caps: PAID_CAPS };
const lockTo = (modelId: string, origin: ImageModelLock['origin'] = 'first_render'): ImageModelLock => ({ modelId, lockedAt: 1_700_000_000_000, origin });

/** plannedDoc with both sheets and the market drawn (generated, on `model`) and the comic locked to `lock`. */
const drawnDoc = (lock?: string, model = lock ?? 'nano-banana-2.1'): ComicDoc => {
  const doc = plannedDoc();
  doc.planStatus = 'approved';
  const sheet = (id: string) => ({ ...emptyRender(), status: 'ready' as const, model, asset: { path: `u/user-1/p/proj-1/img/${id}.webp`, source: 'generated' as const, model, at: 1, w: 1024, h: 1024 } });
  doc.cast = doc.cast.map((c) => ({ ...c, sheet: sheet(c.id) }));
  doc.places = doc.places.map((p) => ({ ...p, sheet: sheet(p.id) }));
  if (lock) doc.imageModel = lockTo(lock);
  return doc;
};

const setup = (doc: ComicDoc, opts: Parameters<typeof testContext>[1] = {}) => {
  const session = newSession(doc);
  const ctx = testContext(session, opts);
  return { session, ctx };
};
const lastMsg = (doc: ComicDoc): Msg => doc.conversation[doc.conversation.length - 1];
const cardsOf = (doc: ComicDoc): Card[] => doc.conversation.flatMap((m) => m.cards || []);
const opsOf = (ctx: TestContext): DocOp[][] => ctx.events.flatMap((e) => (e.type === 'ops' ? [e.ops] : []));

// ── §3.4 items 1–5, 10: the lock ─────────────────────────────────────────────

describe('model lock (models.md §3.4)', () => {
  it('the first sheet commit sets imageModel in the SAME op batch as the image; style swatches never lock', async () => {
    const { session, ctx } = setup(plannedDoc());
    await runAction(ctx, { type: 'render_style_options', directions: [{ name: 'Ink', spec: 'Bold ink lines.' }] }, UI);
    expect(session.doc.imageModel).toBeUndefined();
    expect(lockOf(session.doc)).toBeUndefined();

    await runAction(ctx, { type: 'render_sheets', characterIds: ['c_maya'] }, UI);
    const batches = opsOf(ctx).filter((ops) => ops.some((o) => o.op === 'image_model'));
    expect(batches).toHaveLength(1);
    // Same batch = same rev bump as the sheet's image.
    expect(batches[0].some((o) => o.op === 'render' && o.target.kind === 'sheet' && o.target.id === 'c_maya' && !!o.patch.asset)).toBe(true);
    expect(session.doc.imageModel).toMatchObject({ modelId: 'nano-banana-3', providerModel: 'google/gemini-nano-banana-3', origin: 'first_render' });

    // Later images never re-lock.
    await runAction(ctx, { type: 'render_sheets', characterIds: ['c_arjun'] }, UI);
    expect(opsOf(ctx).filter((ops) => ops.some((o) => o.op === 'image_model'))).toHaveLength(1);
  });

  it('every job resolves through the lock — swatches, sheets, pages and the cover all draw on the locked model; the tier picks only the resolution', async () => {
    const doc = drawnDoc('nano-banana-pro');
    doc.cast[0].sheet = emptyRender();
    doc.settings.quality = 'standard'; // the standard preset's model is Nano Banana 3: the lock must win
    const { ctx } = setup(doc);
    await runAction(ctx, { type: 'render_style_options', directions: [{ name: 'Ink', spec: 'Bold ink lines.' }] }, UI);
    await runAction(ctx, { type: 'render_pages', pageIds: ['pg_1'], includeCover: true }, UI);
    const calls = ctx.imagesFake.calls;
    expect(calls.length).toBeGreaterThanOrEqual(4); // swatch, missing sheet, page, cover
    expect(new Set(calls.map((c) => c.spec.id))).toEqual(new Set(['nano-banana-pro']));
    expect(calls[0].resolution).toBe('1K'); // the swatch at the locked model's nearest 1K
    const page = getRender(ctx.session.doc, { kind: 'page', id: 'pg_1' })!;
    expect(page).toMatchObject({ status: 'ready', model: 'nano-banana-pro', resolution: '2K' }); // the standard tier's page size
    expect(getRender(ctx.session.doc, { kind: 'cover' })).toMatchObject({ model: 'nano-banana-pro', resolution: '2K' });
    expect(ctx.session.doc.style.options[0].render.model).toBe('nano-banana-pro');
  });

  it('a forced spec mismatch is refused with MODEL_LOCKED before any provider call or reservation', async () => {
    const error = vi.spyOn(logger, 'error');
    const doc = drawnDoc('nano-banana-2.1');
    const images = fakeImages((_req, index) => {
      // While page 1 draws, the lock moves under the run (defence in depth: the action itself refuses during a run).
      if (index === 0) session.commit([{ op: 'image_model', lock: lockTo('nano-banana-pro', 'user_change') }], { origin: 'job' });
      return undefined;
    });
    const { session, ctx } = setup(doc, { images });
    await runAction(ctx, { type: 'render_pages', pageIds: ['pg_1', 'pg_2'] }, UI);
    expect(images.calls).toHaveLength(1); // page 2 never reached the provider
    expect(ctx.billingFake.reserves).toHaveLength(1);
    const page2 = getRender(session.doc, { kind: 'page', id: 'pg_2' })!;
    expect(page2.status).toBe('failed');
    expect(page2.error).toMatch(/drawn with Nano Banana Pro/);
    expect(error).toHaveBeenCalledWith('comic_model_lock_violation', expect.objectContaining({ model: 'nano-banana-2.1', locked: 'nano-banana-pro' }));
    expect(MODEL_LOCKED).toBe('MODEL_LOCKED');
    // Every "Drawing…" activity that started also ended — page 2's with ok:false (the live line stops drawing).
    const acts = ctx.events.filter((e): e is Extract<typeof e, { type: 'activity' }> => e.type === 'activity' && e.cost === 'image');
    const starts = acts.filter((e) => e.phase === 'start');
    expect(starts.map((e) => e.label)).toEqual(['Drawing pages 1–2', 'Drawing page 1', 'Drawing page 2']);
    for (const s of starts) expect(acts.some((e) => e.id === s.id && e.phase === 'end')).toBe(true);
    const page2Act = starts.find((e) => e.label === 'Drawing page 2')!;
    expect(acts.find((e) => e.id === page2Act.id && e.phase === 'end')).toMatchObject({ ok: false });
  });

  it('a lock on a model the registry no longer lists fails honestly (H) — never re-pointed, no call', async () => {
    const { session, ctx } = setup(drawnDoc('ghost-model-9'));
    const started = await startAction(ctx, { type: 'render_pages', pageIds: ['pg_1'] }, UI);
    expect(started.outcome).toMatchObject({ status: 'blocked', code: 'MODEL_LOCKED' });
    expect(started.outcome.message).toBe(
      "ghost-model-9 isn't available for this comic right now (it's no longer offered in Comic Studio). Nothing was drawn. You can wait, or switch models. Switching can affect consistency."
    );
    expect(ctx.imagesFake.calls).toHaveLength(0);
    expect(lastMsg(session.doc).nextSteps).toEqual([{ label: 'See other models', client: { type: 'open_model_picker' } }]);
    expect(session.doc.imageModel?.modelId).toBe('ghost-model-9');
  });

  it('access drift: a free plan locked to Nano Banana Pro gets H and no fallback; the own key draws it', async () => {
    const free = setup(drawnDoc('nano-banana-pro'), { caps: DEFAULT_CAPS });
    const out = await startAction(free.ctx, { type: 'render_pages', pageIds: ['pg_1'] }, { confirmed: true, caps: DEFAULT_CAPS });
    expect(out.outcome.status).toBe('blocked');
    expect(out.outcome.message).toBe(
      "Nano Banana Pro isn't available for this comic right now (needs a paid plan or your own key). Nothing was drawn. You can wait, or switch models. Switching can affect consistency."
    );
    expect(free.ctx.imagesFake.calls).toHaveLength(0);

    const own: StudioKeys = { gemini: { key: 'AIza-mine', byok: true } };
    const byok = setup(drawnDoc('nano-banana-pro'), { caps: DEFAULT_CAPS, keys: own });
    await runAction(byok.ctx, { type: 'render_pages', pageIds: ['pg_1'] }, { confirmed: true, caps: DEFAULT_CAPS });
    expect(byok.ctx.imagesFake.calls.map((c) => c.spec.id)).toEqual(['nano-banana-pro']);
  });

  it('settings: imageModelOverride is accepted before the lock and refused with 409 MODEL_LOCKED after it (quality stays free)', () => {
    const before = sanitizePatchOps(plannedDoc(), [{ op: 'settings', patch: { imageModelOverride: 'nano-banana-pro' } }]);
    expect(before).toEqual([{ op: 'settings', patch: { imageModelOverride: 'nano-banana-pro' } }]);

    const locked = drawnDoc('nano-banana-2.1');
    let err: unknown;
    try {
      sanitizePatchOps(locked, [{ op: 'settings', patch: { imageModelOverride: 'nano-banana-pro' } }]);
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(StudioError);
    expect(err).toMatchObject({ code: 'MODEL_LOCKED', status: 409, userMessage: 'This comic is locked to Nano Banana 2.1. Use Change model (consistency can be affected).' });
    // Clearing it is a change too (it could re-point a legacy comic's derived lock).
    const withOverride = drawnDoc('nano-banana-2.1');
    withOverride.settings.imageModelOverride = 'nano-banana-2.1';
    expect(() => sanitizePatchOps(withOverride, [{ op: 'settings', patch: { imageModelOverride: null } }])).toThrow(/locked to Nano Banana 2\.1/);
    // A legacy comic (derived lock, nothing persisted) is locked too.
    const legacy = drawnDoc(undefined, 'nano-banana-2.1');
    expect(() => sanitizePatchOps(legacy, [{ op: 'settings', patch: { imageModelOverride: 'nano-banana-pro' } }])).toThrow(/locked to Nano Banana 2\.1/);
    // An echo of the current value and a tier change pass.
    expect(sanitizePatchOps(withOverride, [{ op: 'settings', patch: { imageModelOverride: 'nano-banana-2.1', quality: 'pro' } }])).toEqual([
      { op: 'settings', patch: { imageModelOverride: 'nano-banana-2.1', quality: 'pro' } }
    ]);
    expect(sanitizePatchOps(locked, [{ op: 'settings', patch: { quality: 'draft' } }])).toEqual([{ op: 'settings', patch: { quality: 'draft' } }]);
  });

  it('a stored version drawn on another model is never put back for free on a locked comic (R2)', async () => {
    const doc = drawnDoc('nano-banana-2.1');
    const { pageSpecHash } = await import('../../../shared/comic/doc.js');
    const page = doc.pages[0];
    page.render = {
      ...emptyRender(),
      status: 'failed',
      history: [{ path: 'u/user-1/p/proj-1/img/old-pro.webp', source: 'generated', model: 'nano-banana-pro', at: 5, w: 1024, h: 1536, specHash: pageSpecHash(doc, page) }]
    };
    const { ctx } = setup(doc);
    await runAction(ctx, { type: 'render_pages', pageIds: ['pg_1'] }, UI);
    expect(ctx.imagesFake.calls.map((c) => c.spec.id)).toEqual(['nano-banana-2.1']);
  });
});


// ── §3.4 item 9: recording ───────────────────────────────────────────────────

describe('per-attempt recording (models.md §3.4 item 9)', () => {
  it('a drawn page writes a SpendEntry with res, route, outcome, listUsd and refs, the running totals, and one comic_image_calls row', async () => {
    const doc = drawnDoc('nano-banana-2.1');
    const images = fakeImages(() => ({ costUsd: 0.0386 }));
    const { session, ctx } = setup(doc, { images });
    await runAction(ctx, { type: 'render_pages', pageIds: ['pg_1'] }, UI);
    const entry = session.doc.spend.entries.find((e) => e.kind === 'page')!;
    expect(entry).toMatchObject({
      label: 'Page 1',
      model: 'nano-banana-2.1',
      res: '2K',
      route: 'openrouter',
      outcome: 'ok',
      usd: Math.round(0.0386 * 1.3 * 10000) / 10000,
      // The list price with the references it sent, in the same (charged) unit as usd.
      listUsd: Math.round((0.0504 + 0.0017 * ctx.imagesFake.calls[0].references.length) * 1.3 * 10000) / 10000,
      target: 'page:pg_1',
      estimated: false
    });
    expect(entry.refs).toBe(ctx.imagesFake.calls[0].references.length);
    expect(session.doc.spend.byModel?.['nano-banana-2.1']).toMatchObject({ images: 1, failed: 0 });
    expect(session.doc.spend.byTarget?.['page:pg_1']).toBe(entry.usd);
    const rows = ctx.callsFake.rows.filter((r) => r.kind === 'page');
    expect(rows).toEqual([
      expect.objectContaining({
        userId: 'user-1',
        projectId: 'proj-1',
        modelId: 'nano-banana-2.1',
        providerModel: 'google/gemini-nano-banana-2.1',
        route: 'openrouter',
        res: '2K',
        outcome: 'ok',
        httpStatus: 200,
        providerCostUsd: 0.0386,
        billedUsd: entry.usd,
        byok: false
      })
    ]);
  });

  it('a failed attempt is recorded with what the provider reported (usually $0) and counts in failed totals', async () => {
    const doc = drawnDoc('nano-banana-2.1');
    const images = fakeImages(() => new StudioError('PROVIDER_ERROR', 'The image model rejected the request.', { status: 502, retryable: false }));
    const { session, ctx } = setup(doc, { images });
    await runAction(ctx, { type: 'render_pages', pageIds: ['pg_1'] }, UI);
    expect(session.doc.spend.entries).toEqual([expect.objectContaining({ label: 'Page 1 (failed attempt)', outcome: 'failed', usd: 0, model: 'nano-banana-2.1', res: '2K' })]);
    expect(session.doc.spend.failed).toEqual({ count: 1, usd: 0 });
    expect(session.doc.spend.byModel?.['nano-banana-2.1']).toMatchObject({ images: 0, failed: 1 });
    expect(ctx.callsFake.rows).toEqual([expect.objectContaining({ outcome: 'failed', errorCode: 'PROVIDER_ERROR', providerCostUsd: null, billedUsd: 0 })]);
  });

  it('a breaker refusal that already carries spend from an earlier attempt is recorded as a billed failed attempt', async () => {
    const images = fakeImages(() =>
      Object.assign(routePausedError({ route: 'openrouter', model: 'google/gemini-nano-banana-2.1', nickname: 'Nano Banana 2.1' }), { spentUsd: 0.02 })
    );
    const { session, ctx } = setup(drawnDoc('nano-banana-2.1'), { images });
    await runAction(ctx, { type: 'render_pages', pageIds: ['pg_1'] }, UI);
    const billed = Math.round(0.02 * 1.3 * 10000) / 10000;
    expect(ctx.billingFake.settled).toEqual([expect.objectContaining({ costUsd: 0.02 })]); // the ledger charges it…
    // …and the comic shows it: a failed SpendEntry, the failed totals, byModel and a billed 'failed' call row.
    expect(session.doc.spend.entries).toEqual([expect.objectContaining({ outcome: 'failed', usd: billed, model: 'nano-banana-2.1' })]);
    expect(session.doc.spend.totalUsd).toBeCloseTo(billed, 4);
    expect(session.doc.spend.failed).toEqual({ count: 1, usd: billed });
    expect(session.doc.spend.byModel?.['nano-banana-2.1']).toMatchObject({ failed: 1 });
    expect(ctx.callsFake.rows).toEqual([expect.objectContaining({ outcome: 'failed', errorCode: 'ROUTE_PAUSED', providerCostUsd: 0.02, billedUsd: billed })]);
  });

  it('a breaker refusal that cost nothing stays a $0 blocked call row with no spend entry', async () => {
    const images = fakeImages(() => routePausedError({ route: 'openrouter', model: 'google/gemini-nano-banana-2.1', nickname: 'Nano Banana 2.1' }));
    const { session, ctx } = setup(drawnDoc('nano-banana-2.1'), { images });
    await runAction(ctx, { type: 'render_pages', pageIds: ['pg_1'] }, UI);
    expect(session.doc.spend.entries).toEqual([]);
    expect(session.doc.spend.totalUsd).toBe(0);
    expect(ctx.callsFake.rows).toEqual([expect.objectContaining({ outcome: 'blocked', errorCode: 'ROUTE_PAUSED', billedUsd: 0 })]);
  });

  it('recording failures never fail the job', async () => {
    const calls = fakeImageCalls();
    calls.failWith = 'throw';
    const { session, ctx } = setup(drawnDoc('nano-banana-2.1'), { calls });
    await runAction(ctx, { type: 'render_pages', pageIds: ['pg_1'] }, UI);
    expect(session.doc.pages[0].render.status).toBe('ready');
    expect(session.doc.spend.entries.filter((e) => e.kind === 'page' && e.outcome === 'ok')).toHaveLength(1);
  });

  it('vision QC calls are recorded as kind qc rows (model = the vision model, res null)', async () => {
    vi.mocked(analyzePageRender).mockImplementation(async ({ llm }) => {
      await llm.complete({ role: 'vision', messages: [{ role: 'user', content: 'check' }] });
      throw new StudioError('NO_IMAGE', 'unreadable');
    });
    const { ctx } = setup(drawnDoc('nano-banana-2.1'));
    await runAction(ctx, { type: 'render_pages', pageIds: ['pg_1'] }, UI);
    expect(ctx.callsFake.rows.filter((r) => r.kind === 'qc')).toEqual([expect.objectContaining({ kind: 'qc', modelId: 'fake-vision', res: null, outcome: 'failed' })]);
  });
});

// ── §2.3 real prices ─────────────────────────────────────────────────────────

describe('quotes through the PriceBook (models.md §2.3)', () => {
  const observedBook = (medianUsd = 0.07) =>
    priceBookFromSources({
      rows: [],
      observed: [{ modelId: 'nano-banana-2.1', kind: 'page', res: '2K', n: 4, medianUsd, minUsd: 0.06, maxUsd: 0.1, scope: 'you' }]
    });

  it('a gate is quoted at the real price (observed median above the list) and says its basis, with no dollar figure in the phrase', async () => {
    const doc = drawnDoc('nano-banana-2.1');
    doc.settings.confirm = 'always';
    const { session, ctx } = setup(doc, { prices: observedBook() });
    const started = await startAction(ctx, { type: 'render_pages', pageIds: ['pg_1'] }, { confirmed: false, caps: PAID_CAPS });
    expect(started.outcome.status).toBe('gated');
    const gate = session.doc.gate!;
    expect(gate.estimateUsd).toBeCloseTo((0.07 + 0.003) * 1.3, 4);
    expect(gate.estimateUsd).toBeGreaterThan(estimateSpendAction(session.doc, { type: 'render_pages', pageIds: ['pg_1'] }, false).usd);
    expect(gate.summary).toContain('priced from your recent real costs');
    expect(ctx.imagesFake.calls).toHaveLength(0);
  });

  it('a list-price quote the real price outgrew by more than 15% + $0.01 is re-gated at the real price (never runs under-quoted)', async () => {
    const doc = drawnDoc('nano-banana-2.1');
    const { session, ctx } = setup(doc, { prices: observedBook(0.09) });
    const action = { type: 'render_pages' as const, pageIds: ['pg_1'] };
    const quotedUsd = estimateSpendAction(session.doc, action, false).usd;
    const real = estimateSpendAction(session.doc, action, false, observedBook(0.09)).usd;
    expect(real).toBeGreaterThan(quotedUsd * 1.15 + 0.01);
    const started = await startAction(ctx, { ...action, quotedUsd }, UI);
    expect(started.outcome.status).toBe('gated');
    expect(session.doc.gate).toMatchObject({ status: 'open', reason: 'policy' });
    expect(session.doc.gate!.estimateUsd).toBeCloseTo(real, 4);
    // staleFrom: the card says the price changed, from the quote on the button.
    expect(lastMsg(session.doc).text).toContain(`Drawing page 1 now costs ≈ $${real.toFixed(2)}, not $${quotedUsd.toFixed(2)}.`);
    expect(ctx.imagesFake.calls).toHaveLength(0);
    expect(ctx.billingFake.reserves).toHaveLength(0);
  });

  it('a chip priced from the same PriceBook starts directly (server chips carry real-price quotes)', async () => {
    const doc = drawnDoc('nano-banana-2.1');
    const book = observedBook();
    const { session, ctx } = setup(doc, { prices: book });
    const chip = nextStepsFor(session.doc, { prices: book }).find((s) => s.label === 'Draw all pages');
    expect(chip?.action).toMatchObject({ type: 'render_pages' });
    const quotedUsd = (chip!.action as { quotedUsd: number }).quotedUsd;
    expect(quotedUsd).toBeCloseTo(estimateSpendAction(session.doc, { type: 'render_pages' }, false, book).usd, 4);
    expect(quotedUsd).toBeGreaterThan(estimateSpendAction(session.doc, { type: 'render_pages' }, false).usd);
    const started = await startAction(ctx, chip!.action!, UI);
    expect(started.outcome.status).toBe('started');
    expect(session.doc.gate?.status).not.toBe('open');
    await started.done;
    expect(ctx.imagesFake.calls.length).toBeGreaterThan(0);
  });

  it("the chips a run posts (the G 'Try again', a fresh take, next steps) are quoted from the run's PriceBook", async () => {
    const doc = drawnDoc('nano-banana-2.1');
    const book = observedBook();
    const images = fakeImages(() => new StudioError('RATE_LIMIT', 'Too many requests', { status: 429, retryable: true }));
    const { session, ctx } = setup(doc, { prices: book, images });
    await runAction(ctx, { type: 'render_pages', pageIds: ['pg_1'] }, UI);
    const retry = lastMsg(session.doc).nextSteps?.find((s) => /^Try again/.test(s.label));
    expect(retry?.action).toMatchObject({ type: 'render_pages', pageIds: ['pg_1'] });
    const real = estimateSpendAction(session.doc, { type: 'render_pages', pageIds: ['pg_1'] }, false, book).usd;
    expect((retry!.action as { quotedUsd: number }).quotedUsd).toBeCloseTo(real, 4);
    expect(retry!.usd).toBeCloseTo(real, 4);
  });
});

// ── reliability.md §2: preflight and outage cards ────────────────────────────

describe('money-safe preflight (reliability.md §2)', () => {
  it('a model down on every reachable route starts NOTHING: no reservation, no job, no failed tile, no spend, one calm outage card', async () => {
    const health = fakeModelHealth();
    health.forceRoute('openrouter', 'google/gemini-nano-banana-2.1', 'down', 'Every provider reports a problem');
    const { session, ctx } = setup(drawnDoc('nano-banana-2.1'), { health });
    const before = session.doc.conversation.length;
    const started = await startAction(ctx, { type: 'render_pages', pageIds: ['pg_1', 'pg_2'] }, UI);
    expect(started.outcome).toMatchObject({ status: 'blocked' });
    expect(started.outcome.message).toMatch(/^Not started: Nano Banana 2\.1 is down/);
    expect(ctx.imagesFake.calls).toHaveLength(0);
    expect(ctx.billingFake.reserves).toHaveLength(0);
    expect(session.doc.spend.entries).toHaveLength(0);
    expect(session.doc.pages.every((p) => p.render.status === 'none')).toBe(true);
    expect(opsOf(ctx).flat().some((o) => o.op === 'render')).toBe(false);
    const added = session.doc.conversation.slice(before);
    expect(added).toHaveLength(1);
    expect(added[0].text).toBe(
      "I haven't started pages 1–2: Nano Banana 2.1 is down right now (every provider reports a problem). Nothing was charged — your comic stays on Nano Banana 2.1 so every page matches."
    );
    expect(added[0].cards).toHaveLength(1);
    expect(added[0].cards![0]).toMatchObject({
      type: 'model_outage',
      modelId: 'nano-banana-2.1',
      origin: 'preflight',
      blockedAction: { type: 'render_pages', pageIds: ['pg_1', 'pg_2'] },
      options: expect.arrayContaining([expect.objectContaining({ kind: 'wait_and_retry' })])
    });
    expect(health.preflights).toHaveLength(1);
    expect(ctx.callsFake.rows).toEqual([expect.objectContaining({ modelId: 'nano-banana-2.1', outcome: 'blocked', errorCode: 'MODEL_DOWN', billedUsd: 0 })]);
  });

  it('picks the same model on the same-payer route when only the primary is down (the run starts, routed there)', async () => {
    const health = fakeModelHealth();
    health.forceRoute('openrouter', 'google/gemini-nano-banana-2.1', 'down');
    const keys: StudioKeys = { openrouter: { key: 'sk-or-platform', byok: false }, gemini: { key: 'AIza-platform', byok: false } };
    const { ctx } = setup(drawnDoc('nano-banana-2.1'), { health, keys });
    await runAction(ctx, { type: 'render_pages', pageIds: ['pg_1'] }, UI);
    expect(ctx.imagesFake.calls).toHaveLength(1);
    expect((ctx.imagesFake.calls[0] as ImageRequest & { preferRoute?: string }).preferRoute).toBe('gemini');
  });

  it('unknown health never blocks a run (no public data, no observations)', async () => {
    const { ctx } = setup(drawnDoc('nano-banana-2.1'));
    const started = await startAction(ctx, { type: 'render_pages', pageIds: ['pg_1'] }, UI);
    expect(started.outcome.status).toBe('started');
    await started.done;
    expect(ctx.healthFake.preflights).toHaveLength(1);
    expect(ctx.imagesFake.calls).toHaveLength(1);
  });

  it('a mid-run provider failure ends with the outage card (mid_run, $0 charged, narrowed re-send) and the calm G copy, never raw error text', async () => {
    const limited = () =>
      Object.assign(new StudioError('RATE_LIMIT', 'Nano Banana 2.1 is being throttled by its provider (Google AI Studio) for everyone on OpenRouter right now — your key and limits are fine.', { status: 429, retryable: true }), {
        imageFailure: { route: 'openrouter', status: 429, providerName: 'Google AI Studio', retryAfterMs: 1_000 }
      });
    const images = fakeImages((req) => (req.prompt.includes('Action 2.1') ? limited() : undefined));
    const { session, ctx } = setup(drawnDoc('nano-banana-2.1'), { images });
    await runAction(ctx, { type: 'render_pages', pageIds: ['pg_1', 'pg_2'] }, UI);
    const last = lastMsg(session.doc);
    // Plain words in the message; the service, the model and the provider's own words are on the outage card.
    expect(last.text).toContain('1 of 2 pages is drawn: page 1.');
    expect(last.text).toContain("The picture service is very busy right now. Page 2 wasn't drawn, and you weren't charged for it.");
    expect(last.text).not.toMatch(/Nano|Google|OpenRouter|429|throttled by its provider/);
    const outage = (last.cards || []).filter((c) => c.type === 'model_outage');
    expect(outage).toEqual([
      expect.objectContaining({ modelId: 'nano-banana-2.1', origin: 'mid_run', chargedUsd: 0, blockedAction: expect.objectContaining({ type: 'render_pages', pageIds: ['pg_2'] }), options: [{ kind: 'wait_and_retry' }] })
    ]);
    expect((last.cards || []).some((c) => c.type === 'notice' && c.tone === 'error')).toBe(false);
    expect(last.nextSteps?.slice(0, 2)).toEqual([
      expect.objectContaining({ label: 'Try again in 1s', action: expect.objectContaining({ type: 'render_pages', pageIds: ['pg_2'], quotedUsd: expect.any(Number) }) }),
      { label: 'See other models', client: { type: 'open_model_picker' } }
    ]);
    // The tile keeps the precise reason for its Details row.
    expect(session.doc.pages[1].render).toMatchObject({ status: 'failed', error: expect.stringContaining('throttled'), errorDetail: { code: '429', provider: 'OpenRouter' } });
    expect(session.doc.pages[0].render.status).toBe('ready');
  });
});

// ── The 429 replay (models.md §5.1) and the 16:52 incident (reliability.md §5) ──

describe('replays with the real image client over fake transports', () => {
  const ORG_429 = { error: { code: 429, message: 'Provider returned error', metadata: { provider_name: 'Google AI Studio', raw: 'RESOURCE_EXHAUSTED' } } };
  const transports = (opts: { gemini?: boolean } = {}) => {
    const bodies: Array<Record<string, unknown>> = [];
    const fetchMock = vi.fn(async (_url: unknown, init?: RequestInit) => {
      bodies.push(JSON.parse(String(init?.body)));
      return new Response(JSON.stringify(ORG_429), { status: 429, headers: { 'content-type': 'application/json' } });
    });
    const geminiCalls: Array<Record<string, unknown>> = [];
    const gemini: GeminiModelsLike = {
      generateContent: vi.fn(async (params: Record<string, unknown>) => {
        geminiCalls.push(params);
        throw Object.assign(new Error('RESOURCE_EXHAUSTED: rate limited'), { status: 429 });
      })
    };
    return { bodies, geminiCalls, fetchMock, gemini, withGemini: !!opts.gemini };
  };
  const realImages = (keys: StudioKeys, t: ReturnType<typeof transports>) =>
    createImageGenerator(keys, { fetch: t.fetchMock as unknown as typeof fetch, createGemini: () => t.gemini, sleep: async () => undefined, imageEndpoints: async () => null });

  beforeEach(() => __resetImageClientForTests());

  it('429 on both routes: every call carries the locked model, the notice says it stays on it, a $0 failed SpendEntry and a RATE_LIMIT call row', async () => {
    const keys: StudioKeys = { openrouter: { key: 'sk-or-platform', byok: false }, gemini: { key: 'AIza-platform', byok: false } };
    const t = transports({ gemini: true });
    const doc = drawnDoc('nano-banana-2.1');
    const session = newSession(doc);
    const ctx = testContext(session, { keys });
    ctx.images = realImages(keys, t);
    await runAction(ctx, { type: 'render_pages', pageIds: ['pg_1'] }, UI);
    expect(t.bodies.length + t.geminiCalls.length).toBeGreaterThan(0);
    expect(t.bodies.every((b) => b.model === 'google/gemini-nano-banana-2.1' && !('models' in b))).toBe(true);
    expect(t.geminiCalls.every((c) => c.model === 'gemini-nano-banana-2.1')).toBe(true);
    expect(t.geminiCalls.length).toBeGreaterThan(0); // the same model was tried on the other same-payer route
    const last = lastMsg(session.doc);
    expect(last.text).toMatch(/^The picture service .*Page 1 wasn't drawn, and you weren't charged for it\./);
    expect(last.cards?.find((c) => c.type === 'model_outage')).toMatchObject({ modelId: 'nano-banana-2.1' });
    const failedEntries = session.doc.spend.entries.filter((e) => e.outcome === 'failed');
    expect(failedEntries.length).toBeGreaterThan(0);
    expect(failedEntries.every((e) => e.usd === 0 && e.model === 'nano-banana-2.1')).toBe(true);
    expect(ctx.callsFake.rows.some((r) => r.outcome === 'failed' && r.errorCode === 'RATE_LIMIT' && r.modelId === 'nano-banana-2.1')).toBe(true);
    expect(session.doc.spend.totalUsd).toBe(0);
    expect(session.doc.imageModel?.modelId).toBe('nano-banana-2.1');
  });

  it('16:52 incident: 3 style tests on a down single-provider model — the breaker caps the calls, nothing is spent, one calm card, and the next request starts nothing', async () => {
    const keys: StudioKeys = { openrouter: { key: 'sk-or-platform', byok: false } };
    const t = transports();
    const health = fakeModelHealth();
    const session = newSession(drawnDoc(undefined));
    const ctx = testContext(session, { keys, health, caps: PAID_CAPS });
    ctx.images = realImages(keys, t);
    const styles = { type: 'render_style_options' as const, directions: [{ name: 'Ink', spec: 'Bold ink.' }, { name: 'Wash', spec: 'Soft wash.' }, { name: 'Pop', spec: 'Pop art.' }] };
    await runAction(ctx, styles, UI);
    // Three parallel jobs, three 429s: the breaker opened and refused every later attempt (the incident burned 12).
    expect(t.bodies).toHaveLength(3);
    expect(health.acquires.filter((a) => !a.allowed).length).toBeGreaterThan(0);
    expect(health.outcomes.filter((o) => !o.ok)).toHaveLength(3);
    expect(session.doc.spend.totalUsd).toBe(0);
    expect(ctx.billingFake.settled).toHaveLength(0);
    const first = lastMsg(session.doc);
    const outageCards = (first.cards || []).filter((c) => c.type === 'model_outage');
    expect(outageCards).toHaveLength(1);
    expect(outageCards[0]).toMatchObject({ origin: 'mid_run', chargedUsd: 0 });
    const kinds = (outageCards[0] as Extract<Card, { type: 'model_outage' }>).options.map((o) => o.kind);
    expect(kinds).toEqual(expect.arrayContaining(['wait_and_retry', 'add_key', 'switch_model']));
    expect((first.cards || []).some((c) => c.type === 'notice' && c.tone === 'error')).toBe(false);

    // The director asks again a moment later: the preflight sees the open breaker and nothing starts.
    const cards: Card[] = [];
    const out = await startAction(ctx, styles, { confirmed: true, caps: PAID_CAPS, collectCard: (c) => cards.push(c), origin: 'director' });
    expect(t.bodies).toHaveLength(3); // zero image calls after the breaker opened
    expect(out.outcome.status).toBe('blocked');
    expect(out.outcome.message).toMatch(/^Not started: /);
    expect(out.outcome.message).not.toMatch(/Started drawing/);
    expect(cards).toEqual([expect.objectContaining({ type: 'model_outage', origin: 'preflight', modelId: 'nano-banana-2.1' })]);
    expect(session.doc.spend.totalUsd).toBe(0);
    expect(session.doc.conversation.some((m) => /Started drawing/.test(m.text))).toBe(false);
  });
});

// ── §3.9 edge cases and the §5.1 acceptance ──────────────────────────────────

describe('locked model edge cases (models.md §3.9)', () => {
  /** What the image client throws for a 404 on the model call (imageClient marks it modelUnavailable). */
  const gone = (reason = 'the provider no longer serves it') =>
    Object.assign(new StudioError('PROVIDER_ERROR', "That image model isn't available on OpenRouter right now. Please try again later.", { status: 502, retryable: false }), {
      imageFailure: { route: 'openrouter', status: 404 },
      modelUnavailable: reason
    });

  it('a new comic whose newest model is refused for this key is drawn with the everyday model before it, at no higher price, and says so once', async () => {
    const images = fakeImages((req) => (req.spec.id === 'nano-banana-3' ? gone() : undefined));
    const { session, ctx } = setup(plannedDoc(), { images });
    await runAction(ctx, { type: 'render_sheets' }, UI);
    const sheets = session.doc.cast.map((c) => c.sheet);
    expect(sheets.every((r) => r.status === 'ready' && r.model === 'nano-banana-2.1')).toBe(true);
    // The comic keeps that model, so its pages match and its next quotes are its real ones.
    expect(session.doc.settings.imageModelOverride).toBe('nano-banana-2.1');
    expect(session.doc.imageModel).toMatchObject({ modelId: 'nano-banana-2.1', origin: 'first_render' });
    const said = cardsOf(session.doc).filter((c) => c.type === 'notice' && c.text === steppedBackText('Nano Banana 3', 'Nano Banana 2.1'));
    expect(said).toHaveLength(1);
    // Nothing was paid for the refused calls.
    expect(session.doc.spend.entries.some((e) => e.model === 'nano-banana-3' && e.usd > 0)).toBe(false);
    images.calls.length = 0;
    await runAction(ctx, { type: 'render_pages', pageIds: ['pg_1'] }, UI);
    expect(new Set(images.calls.map((c) => c.spec.id))).toEqual(new Set(['nano-banana-2.1']));
  });

  it('a refused style test in a comic whose pages use another model steps back for the tests only: Pro quality and a picked Pro keep their model', async () => {
    const setups: Array<[string, (doc: ComicDoc) => void]> = [
      ['Pro quality', (doc) => { doc.settings.quality = 'pro'; }],
      ['a picked Nano Banana Pro', (doc) => { doc.settings.imageModelOverride = 'nano-banana-pro'; }]
    ];
    for (const [label, choose] of setups) {
      const doc = plannedDoc();
      choose(doc);
      const before = { ...doc.settings };
      const images = fakeImages((req) => (req.spec.id === 'nano-banana-3' ? gone() : undefined));
      const { session, ctx } = setup(doc, { images });
      await runAction(ctx, { type: 'render_style_options', directions: [{ name: 'Ink', spec: 'Bold ink.' }, { name: 'Wash', spec: 'Soft wash.' }] }, UI);
      expect(session.doc.style.options.map((o) => [o.render.status, o.render.model]), label).toEqual([['ready', 'nano-banana-2.1'], ['ready', 'nano-banana-2.1']]);
      // The book was never moved: no override written, no lock, and the notice says which part changed.
      expect(session.doc.settings, label).toEqual(before);
      expect(session.doc.imageModel, label).toBeUndefined();
      const said = cardsOf(session.doc).filter((c) => c.type === 'notice' && c.text === swatchSteppedBackText('Nano Banana 3', 'Nano Banana 2.1'));
      expect(said, label).toHaveLength(1);
      expect(cardsOf(session.doc).some((c) => c.type === 'notice' && c.text === steppedBackText('Nano Banana 3', 'Nano Banana 2.1')), label).toBe(false);
      images.calls.length = 0;
      await runAction(ctx, { type: 'render_sheets', characterIds: ['c_maya'] }, UI);
      expect(images.calls.map((c) => c.spec.id), label).toEqual(['nano-banana-pro']);
      expect(session.doc.imageModel, label).toMatchObject({ modelId: 'nano-banana-pro', origin: 'first_render' });
    }
  });

  it('a refused style test in a comic on the everyday default still moves the whole comic, so its pages match', async () => {
    const images = fakeImages((req) => (req.spec.id === 'nano-banana-3' ? gone() : undefined));
    const { session, ctx } = setup(plannedDoc(), { images });
    await runAction(ctx, { type: 'render_style_options', directions: [{ name: 'Ink', spec: 'Bold ink.' }] }, UI);
    expect(session.doc.settings.imageModelOverride).toBe('nano-banana-2.1');
    images.calls.length = 0;
    await runAction(ctx, { type: 'render_sheets', characterIds: ['c_maya'] }, UI);
    expect(images.calls.map((c) => c.spec.id)).toEqual(['nano-banana-2.1']);
  });

  describe('the quality the person chooses after the studio stepped back', () => {
    const quality = (session: ReturnType<typeof setup>['session'], tier: string) => session.commit(sanitizePatchOps(session.doc, [{ op: 'settings', patch: { quality: tier } }]), { origin: 'client' } as never);
    const steppedBack = async () => {
      const images = fakeImages((req) => (req.spec.id === 'nano-banana-3' ? gone() : undefined));
      const at = setup(plannedDoc(), { images });
      await runAction(at.ctx, { type: 'render_style_options', directions: [{ name: 'Ink', spec: 'Bold ink.' }] }, UI);
      expect(at.session.doc.settings).toMatchObject({ imageModelOverride: 'nano-banana-2.1', imageModelStepBack: { model: 'nano-banana-2.1', tiers: ['draft', 'standard'] } });
      images.calls.length = 0;
      return { ...at, images, drew: () => [...new Set(images.calls.map((c) => c.spec.id))] };
    };

    it('Pro draws on the model Pro names, and the comic keeps that one', async () => {
      const { session, ctx, drew } = await steppedBack();
      quality(session, 'pro');
      await runAction(ctx, { type: 'render_pages', pageIds: ['pg_1'] }, UI);
      expect(drew()).toEqual(['nano-banana-pro']);
      expect(session.doc.imageModel).toMatchObject({ modelId: 'nano-banana-pro', origin: 'first_render' });
    });

    it('Draft, and Standard again after a look at Pro, draw on the model it stepped back to without asking for the refused one again', async () => {
      for (const way of [['draft'], ['pro', 'standard']]) {
        const { session, ctx, drew } = await steppedBack();
        way.forEach((tier) => quality(session, tier));
        await runAction(ctx, { type: 'render_sheets', characterIds: ['c_maya'] }, UI);
        expect(drew(), way.join()).toEqual(['nano-banana-2.1']);
        // Locked now: a quality is a size, never another model.
        quality(session, 'pro');
        await runAction(ctx, { type: 'render_pages', pageIds: ['pg_1'] }, UI);
        expect(drew(), way.join()).toEqual(['nano-banana-2.1']);
      }
    });

    it('a model they pick instead stays at every quality, and Undo of the pick saves', async () => {
      const { session } = await steppedBack();
      const before = session.doc;
      const pick: DocOp = { op: 'settings', patch: { imageModelOverride: 'nano-banana-pro' } };
      session.commit(sanitizePatchOps(session.doc, [pick]), { origin: 'client' } as never);
      quality(session, 'draft');
      expect(session.doc.settings.imageModelOverride).toBe('nano-banana-pro');
      quality(session, 'standard');
      session.commit(sanitizePatchOps(session.doc, JSON.parse(JSON.stringify(inverseOps(before, [pick])))), { origin: 'client' } as never);
      expect(session.doc.settings).toEqual(before.settings);
      quality(session, 'pro');
      expect(session.doc.settings.imageModelOverride).toBeUndefined();
    });

    it('a locked comic takes no step back from a client, and one never arrives without its model', () => {
      const back = { model: 'nano-banana-2.1', tiers: ['draft', 'standard'] };
      expect(() => sanitizePatchOps(drawnDoc('nano-banana-pro'), [{ op: 'settings', patch: { imageModelOverride: null, imageModelStepBack: back } }])).toThrow(/locked to Nano Banana Pro/);
      expect(sanitizePatchOps(plannedDoc(), [{ op: 'settings', patch: { quality: 'draft', imageModelStepBack: back } }])).toEqual([{ op: 'settings', patch: { quality: 'draft' } }]);
      expect(() => sanitizePatchOps(plannedDoc(), [{ op: 'settings', patch: { imageModelOverride: 'nano-banana-pro', imageModelStepBack: { model: 'nano-banana-pro', tiers: ['pro'] } } }])).toThrow(/imageModelStepBack/);
    });
  });

  it("the person's own pick is never swapped for another model, and a dearer one is never drawn with instead", async () => {
    for (const picked of ['nano-banana-3', 'nano-banana-2.1', 'nano-banana-pro']) {
      const doc = plannedDoc();
      doc.settings.imageModelOverride = picked;
      const images = fakeImages(() => gone());
      const { session, ctx } = setup(doc, { images });
      await runAction(ctx, { type: 'render_sheets', characterIds: ['c_maya'] }, UI);
      expect(new Set(images.calls.map((c) => c.spec.id)), picked).toEqual(new Set([picked]));
      expect(session.doc.settings.imageModelOverride, picked).toBe(picked);
      expect(session.doc.imageModel, picked).toBeUndefined();
    }
  });

  it('the provider no longer serving the locked model ends with H — no other model is tried, no raw error line beside it', async () => {
    const images = fakeImages(() => gone());
    const { session, ctx } = setup(drawnDoc('nano-banana-2.1'), { images });
    await runAction(ctx, { type: 'render_pages', pageIds: ['pg_1'] }, UI);
    const last = lastMsg(session.doc);
    expect(cardsOf(session.doc).some((c) => c.type === 'notice' && c.text.startsWith("Nano Banana 2.1 isn't available for this comic right now (the provider no longer serves it). Nothing was drawn."))).toBe(true);
    expect(last.nextSteps).toEqual(expect.arrayContaining([{ label: 'See other models', client: { type: 'open_model_picker' } }]));
    expect(new Set(images.calls.map((c) => c.spec.id))).toEqual(new Set(['nano-banana-2.1']));
    // H carries the message: no "Page 1 failed — <raw error>", no retry line.
    expect(last.text).toBe("Page 1 wasn't drawn.");
    expect(session.doc.conversation.some((m) => /failed —|isn't available on OpenRouter right now|Retry from the board/.test(m.text))).toBe(false);
    expect(session.doc.pages[0].render).toMatchObject({ status: 'failed', error: "That image model isn't available on OpenRouter right now. Please try again later." });
  });

  it('an Images-API refusal (no endpoint within the quote) is H with its reason, and a kept-status edit gets no red notice', async () => {
    const images = fakeImages(() => gone('no provider serves 2K at the quoted price'));
    const { session, ctx } = setup(makeLakeComic(), { images, keys: { openrouter: { key: 'sk-or-platform', byok: false } } });
    await runAction(ctx, { type: 'edit_page', pageId: 'pg_1', instruction: 'Make the sky a little brighter.' }, UI);
    const cards = cardsOf(session.doc);
    expect(cards.some((c) => c.type === 'notice' && c.text.startsWith("Nano Banana 2.1 isn't available for this comic right now (no provider serves 2K at the quoted price). Nothing was drawn."))).toBe(true);
    expect(cards.some((c) => c.type === 'notice' && c.tone === 'error')).toBe(false);
    expect(session.doc.pages[0].render.status).toBe('ready'); // the edit kept the page as it was
  });

  it("an older comic whose assets name the provider's id is locked to that registry entry (no false violation)", async () => {
    const { session, ctx } = setup(drawnDoc(undefined, 'google/gemini-nano-banana-2.1'));
    await runAction(ctx, { type: 'render_pages', pageIds: ['pg_1'] }, UI);
    expect(session.doc.pages[0].render.status).toBe('ready');
    expect(session.doc.imageModel).toMatchObject({ modelId: 'nano-banana-2.1', origin: 'migrated' });
    expect(ctx.imagesFake.calls.map((c) => c.spec.id)).toEqual(['nano-banana-2.1']);
  });

  it('a legacy comic on a deprecated model keeps drawing on it, with one notice that offers the picker', async () => {
    const { session, ctx } = setup(drawnDoc(undefined, 'nano-banana-2'));
    await runAction(ctx, { type: 'render_pages', pageIds: ['pg_1'] }, UI);
    await runAction(ctx, { type: 'render_pages', pageIds: ['pg_2'] }, UI);
    expect(ctx.imagesFake.calls.map((c) => c.spec.id)).toEqual(['nano-banana-2', 'nano-banana-2']);
    expect(session.doc.imageModel).toMatchObject({ modelId: 'nano-banana-2', origin: 'migrated' });
    const notices = cardsOf(session.doc).filter((c) => c.type === 'notice' && /no longer offered for new comics/.test(c.text));
    expect(notices).toHaveLength(1);
    expect(notices[0].type === 'notice' && notices[0].text).toBe(
      'This comic is drawn with Nano Banana 2, which is no longer offered for new comics. It keeps working while the provider serves it; you can switch in the model picker (switching can affect consistency).'
    );
    // "retired" is reserved for the H case (§3.9): a model still served is never called retired.
    expect(cardsOf(session.doc).some((c) => c.type === 'notice' && /retired/.test(c.text))).toBe(false);
  });

  it('a legacy comic on a now-hidden (not deprecated) model gets the same one notice (§3.9 row 1)', async () => {
    const { session, ctx } = setup(drawnDoc(undefined, 'nano-banana-lite'));
    await runAction(ctx, { type: 'render_pages', pageIds: ['pg_1'] }, UI);
    expect(ctx.imagesFake.calls.map((c) => c.spec.id)).toEqual(['nano-banana-lite']);
    const notices = cardsOf(session.doc).filter((c) => c.type === 'notice' && /^This comic is drawn with Nano Banana Lite, which is no longer offered for new comics\./.test(c.text));
    expect(notices).toHaveLength(1);
  });
});

describe('acceptance (models.md §5.1 M1-LOCK-SERVER): the f8312c86 replay with a tier change mid-book', () => {
  it('every render stays on nano-banana-2.1 and the model never changes without the action', async () => {
    const own: StudioKeys = { openrouter: { key: 'sk-or-mine', byok: true } };
    const session = newSession(makeLakeComic());
    const ctx = testContext(session, { keys: own, caps: DEFAULT_CAPS });
    const opts: RunActionOptions = { confirmed: true, caps: DEFAULT_CAPS, origin: 'user' };
    expect(session.doc.imageModel).toBeUndefined(); // legacy: derived, not yet persisted

    await runAction(ctx, { type: 'render_pages', pageIds: ['pg_2'], force: true }, opts);
    expect(session.doc.imageModel).toMatchObject({ modelId: 'nano-banana-2.1', origin: 'migrated' });

    // The tier changes mid-book: Pro's preset model is Nano Banana Pro, but on a locked comic the tier is resolution only.
    const tierOps = sanitizePatchOps(session.doc, [{ op: 'settings', patch: { quality: 'pro' } }]);
    session.commit(tierOps, { origin: 'user' });
    await runAction(ctx, { type: 'render_pages', pageIds: ['pg_3', 'pg_4', 'pg_5'], force: true, includeCover: true }, opts);
    await runAction(ctx, { type: 'edit_page', pageId: 'pg_1', instruction: 'Make the sky a little brighter.' }, opts);
    await runAction(ctx, { type: 'render_sheets', characterIds: ['c_frog'], force: true }, opts);
    await runAction(ctx, { type: 'render_style_options', directions: [{ name: 'Sunset', spec: 'Warm sunset wash.' }] }, opts);
    // A model change by settings is refused; nothing else can change it.
    expect(() => sanitizePatchOps(session.doc, [{ op: 'settings', patch: { imageModelOverride: 'nano-banana-pro' } }])).toThrow(/locked to Nano Banana 2\.1/);

    const doc = session.doc;
    expect(new Set(ctx.imagesFake.calls.map((c) => c.spec.id))).toEqual(new Set(['nano-banana-2.1']));
    const renders = [...doc.pages.map((p) => p.render), ...doc.cast.map((c) => c.sheet), doc.cover.render, ...doc.style.options.map((o) => o.render)];
    expect(renders.every((r) => r.model === 'nano-banana-2.1')).toBe(true);
    expect(doc.pages.slice(2).every((p) => p.render.resolution === '2K')).toBe(true); // the tier picked the size only
    expect(doc.imageModel).toMatchObject({ modelId: 'nano-banana-2.1', origin: 'migrated' });
    expect(doc.imageModel?.changes ?? []).toEqual([]);
    const lockOps = ctx.events.flatMap((e) => (e.type === 'ops' ? e.ops : [])).filter((o) => o.op === 'image_model');
    expect(lockOps).toHaveLength(1);
  });
});
