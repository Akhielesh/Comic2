// "Your drawings lead" (style-from-drawings.md) on a real render run with fakes (no network, nothing spent, synthetic
// docs): every page is drawn with a drawing in view and records it in refPaths; one lost drawing is a notice and the page
// is drawn from the others; all lost stops before anything is reserved (the ledger unchanged); a route cap that would cut
// a drawing is compiled again within it; the gate's quote equals the client's (one quote, the drawings' line included);
// the style is never overwritten by a default preset.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CAPS } from '../../../shared/comic/capabilities.js';
import { asset } from '../../../shared/comic/__fixtures__/consistencyBooks.js';
import type { ComicDoc, RefAsset } from '../../../shared/comic/doc.js';
import { quoteRenderPages, SAMPLES_REFS_LABEL } from '../../../shared/comic/plan.js';
import { ReferenceCapError } from './imageClient.js';
import { JOB_TIMINGS, drawingsLostLine, drawingsUnloaded, estimateSpendAction, jobWords, runAction } from './jobs.js';
import { fakeImages, newSession, plannedDoc, testContext } from './orchestrator.fakes.js';
import { checkRenderSafety, onRenderVerdict } from './safety/index.js';
import { StudioError } from './types.js';
import { analyzePageRender } from './vision.js';

vi.mock('./vision.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./vision.js')>();
  return { ...actual, analyzePageRender: vi.fn(actual.analyzePageRender) };
});
vi.mock('./safety/index.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./safety/index.js')>();
  return { ...actual, onRenderVerdict: vi.fn(actual.onRenderVerdict), checkRenderSafety: vi.fn(actual.checkRenderSafety) };
});

const TIMINGS = { ...JOB_TIMINGS };
beforeEach(() => {
  JOB_TIMINGS.retryBackoffMs = 0;
  JOB_TIMINGS.saveRetryMs = 0;
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.mocked(analyzePageRender).mockRejectedValue(new StudioError('RATE_LIMIT', 'The page checker is busy.', { retryable: true }));
  vi.mocked(onRenderVerdict).mockResolvedValue(undefined);
  vi.mocked(checkRenderSafety).mockResolvedValue(undefined);
});
afterEach(() => {
  Object.assign(JOB_TIMINGS, TIMINGS);
  vi.restoreAllMocks();
});

const ON = { ...DEFAULT_CAPS, styleSamples: true };
const SAMPLES = ['u/x/p/proj-1/img/d1.png', 'u/x/p/proj-1/img/d2.png'];
const drawing = (path: string, extra: Partial<RefAsset> = {}): RefAsset => ({ ...asset(path), source: 'upload', photo: false, ...extra });

/** plannedDoc with two drawings in Style, leading the look (Exactly like mine), sheets already drawn. */
const ledDoc = (lead = true): ComicDoc => {
  const doc = plannedDoc();
  doc.style = { ...doc.style, refs: [drawing(SAMPLES[0]), drawing(SAMPLES[1], { best: true })], ...(lead ? { lead: 'samples' as const, strength: 'exact' as const } : {}) };
  doc.cast = doc.cast.map((c) => ({ ...c, artSource: 'artwork' as const }));
  return doc;
};

const errorTexts = (ctx: ReturnType<typeof testContext>) => JSON.stringify(ctx.events);

describe('a render run its drawings lead (flag on)', () => {
  it('every image call carries a drawing; each page records it in refPaths; the style is never replaced by a preset', async () => {
    const session = newSession(ledDoc());
    const ctx = testContext(session, { caps: ON });
    const specBefore = session.doc.style.spec;
    await runAction(ctx, { type: 'render_pages' }, { confirmed: true });
    await ctx.settled();
    const calls = ctx.imagesFake.calls;
    expect(calls.length).toBeGreaterThan(0);
    for (const call of calls) expect(call.references.some((r) => r.sample && /THE ARTIST'S OWN DRAWING 1/.test(r.label))).toBe(true);
    const drawn = session.doc.pages.filter((p) => p.render.status === 'ready');
    expect(drawn.length).toBe(session.doc.pages.length);
    // VersionMeta.refPaths (PagesTab's "Drawn from 2 of your drawings" reads it).
    for (const p of drawn) expect(p.render.refPaths ?? []).toContain(SAMPLES[1]);
    expect(session.doc.style.spec).toBe(specBefore);
  });

  it('one drawing lost: the page is drawn from the other, with a notice that says so', async () => {
    const session = newSession(ledDoc());
    const ctx = testContext(session, { caps: ON });
    ctx.assetsFake.missing.add(SAMPLES[0]);
    await runAction(ctx, { type: 'render_pages', pageIds: ['pg_1'] }, { confirmed: true });
    await ctx.settled();
    expect(session.doc.pages[0].render.status).toBe('ready');
    expect(errorTexts(ctx)).toContain("Couldn't send 1 of your drawings: page 1 was drawn from the other 1.");
  });

  it('every drawing lost: nothing drawn, nothing reserved, "Nothing was charged"', async () => {
    const session = newSession(ledDoc());
    const ctx = testContext(session, { caps: ON });
    for (const p of SAMPLES) ctx.assetsFake.missing.add(p);
    await runAction(ctx, { type: 'render_pages', pageIds: ['pg_1'] }, { confirmed: true }).catch(() => undefined);
    await ctx.settled();
    expect(ctx.imagesFake.calls).toHaveLength(0);
    expect(ctx.billingFake.reserves.filter((r) => r.operation !== 'text')).toHaveLength(0);
    expect(ctx.billingFake.settled).toHaveLength(0);
    expect(session.doc.pages[0].render.status).not.toBe('ready');
    expect(errorTexts(ctx)).toContain("Your drawings couldn't be loaded, so page 1 wasn't drawn. Nothing was charged.");
  });

  it('one drawing lost and the draw then fails: no line says the page was drawn', async () => {
    const session = newSession(ledDoc());
    const images = fakeImages(() => new StudioError('PROVIDER_ERROR', 'The image service is down.', { status: 502, retryable: false }));
    const ctx = testContext(session, { caps: ON, images });
    ctx.assetsFake.missing.add(SAMPLES[0]);
    await runAction(ctx, { type: 'render_pages', pageIds: ['pg_1'] }, { confirmed: true }).catch(() => undefined);
    await ctx.settled();
    expect(images.calls.length).toBeGreaterThan(0);
    expect(session.doc.pages[0].render.status).not.toBe('ready');
    expect(errorTexts(ctx)).not.toContain('was drawn from the other');
  });

  it('a route cap that would cut a drawing: compiled again within it and sent once, inside the same reservation', async () => {
    const session = newSession(ledDoc());
    const images = fakeImages((req, i) => (i === 0 ? new ReferenceCapError(1) : req.references.length <= 1 && req.references[0]?.sample ? undefined : new Error('not recompiled within the cap')));
    const ctx = testContext(session, { caps: ON, images });
    await runAction(ctx, { type: 'render_pages', pageIds: ['pg_1'] }, { confirmed: true });
    await ctx.settled();
    expect(images.calls).toHaveLength(2);
    expect(images.calls[1].references).toHaveLength(1);
    expect(images.calls[1].references[0].sample).toBe(true);
    expect(session.doc.pages[0].render.status).toBe('ready');
    expect(ctx.billingFake.reserves.filter((r) => r.operation !== 'text')).toHaveLength(1);
  });
});

describe('the lines name the job in words', () => {
  it('a sheet, a place, the cover, a page, an edit and a panel each read as part of a sentence', () => {
    expect(jobWords('Sheet: Maya')).toBe("Maya's picture");
    expect(jobWords('Location: The Harbour')).toBe('the picture of the Harbour');
    expect(jobWords('Location: Night Market')).toBe('the picture of the Night Market');
    expect(jobWords('Cover')).toBe('the cover');
    expect(jobWords('Page 4')).toBe('page 4');
    expect(jobWords('Edit page 3')).toBe('the edit to page 3');
    expect(jobWords('Panel 2 on page 3')).toBe('panel 2 on page 3');
  });

  it('what a lost drawing says, and what all of them lost says (an edit is made, not drawn)', () => {
    expect(drawingsLostLine('Sheet: Maya', 1, 2)).toBe("Couldn't send 1 of your drawings: Maya's picture was drawn from the other 2.");
    expect(drawingsLostLine('Edit page 3', 2, 1)).toBe("Couldn't send 2 of your drawings: the edit to page 3 was made from the other 1.");
    const cover = drawingsUnloaded('Cover');
    expect(cover.userMessage).toBe("Your drawings couldn't be loaded, so the cover wasn't drawn. Nothing was charged.");
    expect([cover.code, cover.status, cover.retryable]).toEqual(['NOT_FOUND', 404, true]);
    expect(drawingsUnloaded('Location: The Harbour').userMessage).toBe("Your drawings couldn't be loaded, so the picture of the Harbour wasn't drawn. Nothing was charged.");
    expect(drawingsUnloaded('Edit page 2').userMessage).toBe("Your drawings couldn't be loaded, so the edit to page 2 wasn't made. Nothing was charged.");
  });
});

describe('flag off: today', () => {
  it('a led comic drawn without the flag sends no drawing as a sample and keeps its style', async () => {
    const session = newSession(ledDoc());
    const ctx = testContext(session, { caps: { ...DEFAULT_CAPS, styleSamples: false } });
    await runAction(ctx, { type: 'render_pages', pageIds: ['pg_1'] }, { confirmed: true });
    await ctx.settled();
    expect(ctx.imagesFake.calls.length).toBeGreaterThan(0);
    for (const call of ctx.imagesFake.calls) expect(call.references.some((r) => r.sample)).toBe(false);
  });
});

describe('quote parity', () => {
  it('the gate quotes what the client quotes, the drawings\' line included', () => {
    const doc = ledDoc();
    for (const byok of [false, true]) {
      const client = quoteRenderPages(doc, { byok, tier: doc.settings.quality, modelOverride: doc.settings.imageModelOverride });
      const server = estimateSpendAction(doc, { type: 'render_pages' }, byok);
      expect(server.usd).toBe(client.usd);
      expect(server.lines).toEqual(client.lines);
      if (client.samples) expect(client.lines.at(-1)?.label).toBe(SAMPLES_REFS_LABEL);
    }
  });

  it('a comic the drawings do not lead quotes exactly as today (no line, same total)', () => {
    const notLed = ledDoc(false);
    const q = quoteRenderPages(notLed, { byok: false, tier: notLed.settings.quality });
    expect(q.samples).toBeUndefined();
    expect(q.lines.some((l) => l.label === SAMPLES_REFS_LABEL)).toBe(false);
  });
});
