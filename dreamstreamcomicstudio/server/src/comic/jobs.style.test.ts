// Same hand on every page (style-from-drawings.md § Same hand) on a real render run with fakes (no network, nothing
// spent, synthetic docs, never a person's drawing): page 1 of a run the drawings lead draws first; a measured miss in
// Exactly stops the rest before it starts (nothing more reserved, the run's hold given back) and posts one Style check
// card; a pass, Inspired and the kill switch never stop; later pages say Same hand or Drifting, and Exactly offers an
// ink, priced Redraw closer (never automatic); Keep going carries on under the same approval; a plan of work pauses on
// it; Redraw closer's note is validated and compiled; a figure from the drawings is used exactly as drawn.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import sharp from 'sharp';
import { DEFAULT_CAPS, type StudioCaps } from '../../../shared/comic/capabilities.js';
import { asset } from '../../../shared/comic/__fixtures__/consistencyBooks.js';
import type { Card, ComicDoc, RefAsset, StyleCheckCard, StyleFit, StyleProfile } from '../../../shared/comic/doc.js';

type NoticeCard = Extract<Card, { type: 'notice' }>;
import { STYLE_PASS } from '../../../shared/comic/style/thresholds.js';
import { styleNoteLine } from '../../../shared/comic/style/check.js';
import { planTotalUsd } from '../../../shared/comic/workPlan.js';
import { JOB_TIMINGS, STYLE_STOP_REASON, runAction, startAction, type RunActionOptions } from './jobs.js';
import { newSession, plannedDoc, testContext, type TestContext } from './orchestrator.fakes.js';
import { checkRenderSafety, onRenderVerdict } from './safety/index.js';
import { measurePageFit, styleCheckOn } from './style/pageCheck.js';
import { StudioError } from './types.js';
import { analyzePageRender } from './vision.js';
import { proposeWorkPlan } from './workPlan.js';
import { compilePage } from './prompts.js';

vi.mock('./vision.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./vision.js')>();
  return { ...actual, analyzePageRender: vi.fn(actual.analyzePageRender) };
});
vi.mock('./safety/index.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./safety/index.js')>();
  return { ...actual, onRenderVerdict: vi.fn(actual.onRenderVerdict), checkRenderSafety: vi.fn(actual.checkRenderSafety) };
});
vi.mock('./style/pageCheck.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./style/pageCheck.js')>();
  return { ...actual, measurePageFit: vi.fn(actual.measurePageFit) };
});

const TIMINGS = { ...JOB_TIMINGS };
beforeEach(() => {
  JOB_TIMINGS.retryBackoffMs = 0;
  JOB_TIMINGS.saveRetryMs = 0;
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  // The page check is busy: the free fit decides alone (sameHand unread).
  vi.mocked(analyzePageRender).mockRejectedValue(new StudioError('RATE_LIMIT', 'The page checker is busy.', { retryable: true }));
  vi.mocked(onRenderVerdict).mockResolvedValue(undefined);
  vi.mocked(checkRenderSafety).mockResolvedValue(undefined);
});
afterEach(() => {
  Object.assign(JOB_TIMINGS, TIMINGS);
  vi.restoreAllMocks();
});

const PAUSE: StudioCaps = { ...DEFAULT_CAPS, styleSamples: true, stylePause: true };
const SAMPLES = ['u/x/p/proj-1/img/d1.png', 'u/x/p/proj-1/img/d2.png'];
const PASS: StyleFit = { score: 0.9, flags: [] };
const MISS: StyleFit = { score: 0.42, flags: ['too_polished', 'shading'] };
const USER: RunActionOptions = { confirmed: true, origin: 'user' };
/** A free tap (Keep going, This is…): never a confirmation of anything paid by itself. */
const TAP: RunActionOptions = { confirmed: false, origin: 'user' };

/** A measured set (numbers only). */
const CENTRE: StyleProfile['centre'] = { strokeW: 0.011, strokeVar: 0.35, lineDark: 0.85, textureHf: 0.3, shadingLf: 0.05, edgeDensity: 0.2, detail: 0.25, chroma: 0.4, satMean: 0.45, whiteSpace: 0.62, screentone: 0 };
const PROFILE: StyleProfile = {
  v: 1,
  key: 'k-set-1',
  status: 'measured',
  at: 1,
  samples: [SAMPLES[1], SAMPLES[0]],
  bands: Object.fromEntries(Object.entries(CENTRE).map(([k, v]) => [k, [v * 0.9, v * 1.1]])) as StyleProfile['bands'],
  centre: CENTRE,
  palette: ['#d93a2b', '#2b6fd9']
};
const drawing = (path: string, extra: Partial<RefAsset> = {}): RefAsset => ({ ...asset(path), source: 'upload', photo: false, ...extra });

/** plannedDoc led by two measured drawings (Exactly like mine unless `strength`), cast already drawn by the artist. */
const ledDoc = (strength: 'exact' | 'inspired' = 'exact'): ComicDoc => {
  const doc = plannedDoc();
  doc.style = { ...doc.style, refs: [drawing(SAMPLES[0]), drawing(SAMPLES[1], { best: true })], lead: 'samples', strength, profile: PROFILE };
  doc.cast = doc.cast.map((c) => ({ ...c, artSource: 'artwork' as const }));
  return doc;
};

/** The fit each page measures, by the order the run saves them (page 1 first: it draws alone). */
const fits = (...seq: StyleFit[]) => {
  const m = vi.mocked(measurePageFit);
  m.mockReset();
  for (const f of seq) m.mockResolvedValueOnce(f);
  m.mockResolvedValue(PASS);
};

const cardsOf = (doc: ComicDoc): Card[] => doc.conversation.flatMap((m) => m.cards || []);
const styleChecks = (doc: ComicDoc) => cardsOf(doc).filter((c): c is StyleCheckCard => c.type === 'style_check');
const driftNotes = (doc: ComicDoc) => cardsOf(doc).filter((c): c is NoticeCard => c.type === 'notice' && c.text.includes('is drifting from your drawings'));
const drawnPages = (doc: ComicDoc) => doc.pages.filter((p) => p.render.status === 'ready').map((p) => p.id);
const pageCalls = (ctx: TestContext) => ctx.imagesFake.calls.filter((c) => /PANELS:/.test(c.prompt));

async function drawAll(ctx: TestContext, action: Parameters<typeof runAction>[1] = { type: 'render_pages', includeCover: true }) {
  await runAction(ctx, action, USER);
  await ctx.settled();
}

describe('page 1 first: a measured miss in Exactly stops the run', () => {
  it('only page 1 is drawn; the rest never starts, nothing more is reserved, and one Style check card says what is left', async () => {
    fits(MISS);
    const session = newSession(ledDoc());
    const ctx = testContext(session, { caps: PAUSE });
    await drawAll(ctx);
    const doc = session.doc;
    expect(drawnPages(doc)).toEqual(['pg_1']);
    expect(pageCalls(ctx)).toHaveLength(1);
    expect(doc.cover.render.status).not.toBe('ready');
    // One image reserved (page 1) and settled; the run's hold given back.
    const imageReserves = ctx.billingFake.reserves.filter((r) => r.operation !== 'text');
    expect(imageReserves).toHaveLength(ctx.imagesFake.calls.length);
    expect(doc.style.pilot).toMatchObject({ pageId: 'pg_1', verdict: 'miss', key: PROFILE.key });
    const [card, ...more] = styleChecks(doc);
    expect(more).toHaveLength(0);
    expect(card).toMatchObject({ type: 'style_check', pageId: 'pg_1', rest: ['pg_2', 'pg_3'], cover: true });
    expect(card.force).toBeUndefined();
    expect(card.restUsd).toBeGreaterThan(0);
    // Page 1's own drift note would say it twice: the Style check tells its story.
    expect(driftNotes(doc)).toHaveLength(0);
    const last = doc.conversation.at(-1)!;
    expect(last.text).toContain(STYLE_STOP_REASON);
    // No other paid chip beside the card (Redraw closer and Keep going are the ways on).
    expect((last.nextSteps ?? []).filter((s) => s.action && 'quotedUsd' in s.action)).toEqual([]);
    // The drifted page is not a reference for later pages (its style finding).
    expect(doc.pages[0].render.qc?.findings?.some((f) => f.kind === 'style')).toBe(true);
  });

  it('a pass never stops: every page drawn, page 1 remembered, no Style check', async () => {
    fits(PASS);
    const session = newSession(ledDoc());
    const ctx = testContext(session, { caps: PAUSE });
    await drawAll(ctx);
    expect(drawnPages(session.doc)).toEqual(['pg_1', 'pg_2', 'pg_3']);
    expect(session.doc.style.pilot).toMatchObject({ pageId: 'pg_1', verdict: 'pass', key: PROFILE.key });
    expect(styleChecks(session.doc)).toHaveLength(0);
  });

  it('page 1 is drawn alone first: no other page is saved before its check', async () => {
    fits(PASS);
    const session = newSession(ledDoc());
    const ctx = testContext(session, { caps: PAUSE });
    await drawAll(ctx, { type: 'render_pages' });
    expect(pageCalls(ctx)[0].prompt).toContain('Must show: Action 1.1.');
    expect(vi.mocked(measurePageFit).mock.calls.length).toBe(3);
  });

  it('Inspired never pauses: the miss is a note in words only (no Redraw closer)', async () => {
    fits(MISS);
    const session = newSession(ledDoc('inspired'));
    const ctx = testContext(session, { caps: PAUSE });
    await drawAll(ctx);
    expect(drawnPages(session.doc)).toEqual(['pg_1', 'pg_2', 'pg_3']);
    expect(styleChecks(session.doc)).toHaveLength(0);
    const [note] = driftNotes(session.doc);
    expect(note.tone).toBe('info');
    expect(note.fixes ?? []).toEqual([]);
    expect(session.doc.style.pilot).toBeUndefined();
  });

  it('the kill switch off: the miss is a note with Redraw closer; nothing stops', async () => {
    fits(MISS);
    const session = newSession(ledDoc());
    const ctx = testContext(session, { caps: { ...PAUSE, stylePause: false } });
    await drawAll(ctx);
    expect(drawnPages(session.doc)).toEqual(['pg_1', 'pg_2', 'pg_3']);
    expect(styleChecks(session.doc)).toHaveLength(0);
    const [note] = driftNotes(session.doc);
    expect(note.text).toMatch(/^Page 1 is drifting from your drawings: .* Nothing was redrawn\.$/);
    expect(note.fixes?.[0]).toMatchObject({ label: 'Redraw closer to your drawings', free: false, action: { type: 'render_pages', pageIds: ['pg_1'], force: true, includeCover: false, styleNote: ['too_polished', 'shading'] } });
  });

  it('COMIC_STYLE_SAMPLES off: no pilot, nothing measured, no word on any page', async () => {
    // The real gate (styleCheckOn) in front of a fit that would miss.
    vi.mocked(measurePageFit).mockReset().mockImplementation(async (c, d) => (styleCheckOn(c, d) ? MISS : undefined));
    const session = newSession(ledDoc());
    const ctx = testContext(session, { caps: { ...DEFAULT_CAPS, stylePause: true } });
    await drawAll(ctx);
    expect(drawnPages(session.doc)).toEqual(['pg_1', 'pg_2', 'pg_3']);
    expect(session.doc.style.pilot).toBeUndefined();
    expect(driftNotes(session.doc)).toHaveLength(0);
  });

  it('a page 1 that already passed for these drawings is not checked first again', async () => {
    fits(MISS);
    const doc = ledDoc();
    doc.style = { ...doc.style, pilot: { pageId: 'pg_1', verdict: 'pass', at: 1, key: PROFILE.key } };
    const session = newSession(doc);
    const ctx = testContext(session, { caps: PAUSE });
    await drawAll(ctx, { type: 'render_pages', pageIds: ['pg_2', 'pg_3'] });
    expect(drawnPages(session.doc)).toEqual(['pg_2', 'pg_3']);
    expect(styleChecks(session.doc)).toHaveLength(0);
    // The miss on page 2 is its own drift note, with Redraw closer.
    expect(driftNotes(session.doc).map((n) => n.text)).toEqual([expect.stringMatching(/^Page 2 is drifting/)]);
  });
});

describe('later pages: Same hand or Drifting, never redrawn by themselves', () => {
  it('a drifting page 2 says what moved and offers an ink, priced Redraw closer; page 1 and 3 stay quiet', async () => {
    fits(PASS, MISS, PASS);
    const session = newSession(ledDoc());
    const ctx = testContext(session, { caps: PAUSE });
    await drawAll(ctx, { type: 'render_pages' });
    const notes = driftNotes(session.doc);
    expect(notes).toHaveLength(1);
    expect(notes[0].tone).toBe('warn');
    const fix = notes[0].fixes?.[0];
    expect(fix?.action).toMatchObject({ type: 'render_pages', pageIds: [expect.any(String)], force: true, styleNote: ['too_polished', 'shading'] });
    expect((fix?.action as { quotedUsd?: number }).quotedUsd).toBeGreaterThan(0);
    // Nothing was redrawn: one drawing per page.
    expect(pageCalls(ctx)).toHaveLength(3);
  });
});

describe('Redraw closer: one page and what drifted on it', () => {
  it('a valid note draws that page again with a line that names only what to correct', async () => {
    fits(PASS);
    const doc = ledDoc();
    doc.style = { ...doc.style, pilot: { pageId: 'pg_1', verdict: 'pass', at: 1, key: PROFILE.key } };
    const session = newSession(doc);
    const ctx = testContext(session, { caps: PAUSE });
    await drawAll(ctx, { type: 'render_pages', pageIds: ['pg_2'], force: true, includeCover: false, styleNote: ['thin_lines', 'shading'] });
    const [call] = pageCalls(ctx);
    expect(call.prompt).toContain(`CLOSER TO THE DRAWINGS — ${styleNoteLine(['thin_lines', 'shading'])}`);
    expect(call.prompt).toContain('Correct only: draw the lines as thick as in the drawings; keep fills as flat as the drawings, with no added shading. Keep everything else as it is.');
  });

  it.each([
    ['two pages', { pageIds: ['pg_1', 'pg_2'], force: true, styleNote: ['thin_lines'] }],
    ['not a new take', { pageIds: ['pg_1'], styleNote: ['thin_lines'] }],
    ['the cover too', { pageIds: ['pg_1'], force: true, includeCover: true, styleNote: ['thin_lines'] }],
    ['an unknown flag', { pageIds: ['pg_1'], force: true, styleNote: ['make it pretty'] }],
    ['no flags', { pageIds: ['pg_1'], force: true, styleNote: [] }],
    ['free text', { pageIds: ['pg_1'], force: true, styleNote: 'draw it like a famous artist' }]
  ])('refused (400) with %s, and nothing is drawn', async (_name, extra) => {
    const session = newSession(ledDoc());
    const ctx = testContext(session, { caps: PAUSE });
    const err = await runAction(ctx, { type: 'render_pages', ...(extra as object) } as Parameters<typeof runAction>[1], USER).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(StudioError);
    expect((err as StudioError).status).toBe(400);
    await ctx.settled();
    expect(ctx.imagesFake.calls).toHaveLength(0);
  });

  it('the note only rides while the drawings lead (another comic’s prompt is as it was)', () => {
    const doc = plannedDoc();
    const plain = compilePage(doc, doc.pages[0], {});
    const noted = compilePage(doc, doc.pages[0], { styleNote: ['thin_lines'] });
    expect(noted.prompt).toBe(plain.prompt);
  });
});

describe('Keep going: the rest under the same approval', () => {
  it('draws the pages and cover page 1 held, at the card’s price; page 1 is kept and later runs never pause on it', async () => {
    fits(MISS);
    const session = newSession(ledDoc());
    const ctx = testContext(session, { caps: PAUSE });
    await drawAll(ctx);
    expect(drawnPages(session.doc)).toEqual(['pg_1']);
    fits(PASS);
    const started = await startAction(ctx, { type: 'style_keep', pageId: 'pg_1' }, TAP);
    await started.done;
    await ctx.settled();
    expect(drawnPages(session.doc)).toEqual(['pg_1', 'pg_2', 'pg_3']);
    expect(session.doc.cover.render.status).toBe('ready');
    expect(session.doc.style.pilot).toMatchObject({ pageId: 'pg_1', verdict: 'kept' });
    // Page 1 was never drawn again.
    expect(pageCalls(ctx)).toHaveLength(3);
    // A second tap draws nothing more.
    const again = await startAction(ctx, { type: 'style_keep', pageId: 'pg_1' }, TAP);
    await again.done;
    await ctx.settled();
    expect(pageCalls(ctx)).toHaveLength(3);
    expect(again.outcome.status).toBe('done');
  });

  it('a price that moved past the card’s opens the normal Approve; nothing starts', async () => {
    fits(MISS);
    const session = newSession(ledDoc());
    const ctx = testContext(session, { caps: PAUSE });
    await drawAll(ctx);
    // The card as an older price showed it.
    const msg = session.doc.conversation.find((m) => m.cards?.some((c) => c.type === 'style_check'))!;
    session.commit([{ op: 'message', msg: { ...msg, cards: msg.cards!.map((c) => (c.type === 'style_check' ? { ...c, restUsd: 0.001 } : c)) } }], { origin: 'user', label: 'test' });
    const calls = ctx.imagesFake.calls.length;
    const started = await startAction(ctx, { type: 'style_keep', pageId: 'pg_1' }, TAP);
    await started.done;
    await ctx.settled();
    expect(ctx.imagesFake.calls.length).toBe(calls);
    expect(started.outcome.status).toBe('gated');
  });

  it('a stale card (page 1 checked again since, or another page) is refused and starts nothing', async () => {
    const session = newSession(ledDoc());
    const ctx = testContext(session, { caps: PAUSE });
    const none = await startAction(ctx, { type: 'style_keep', pageId: 'pg_2' }, TAP);
    expect(none.outcome).toMatchObject({ status: 'blocked', code: 'CONFLICT' });
    await expect(startAction(ctx, { type: 'style_keep', pageId: '../x' } as never, TAP)).rejects.toMatchObject({ status: 400 });
    expect(ctx.imagesFake.calls).toHaveLength(0);
  });
});

describe('a plan of work pauses on page 1’s miss', () => {
  it('the plan reads paused (style_check); Keep going is its Resume and keeps page 1 in the same step', async () => {
    fits(MISS);
    const session = newSession(ledDoc());
    const ctx = testContext(session, { caps: PAUSE });
    const offered = await proposeWorkPlan(ctx, 'run', { origin: 'job' });
    if (!offered.ok) throw new Error(offered.reason);
    const started = await startAction(ctx, { type: 'approve_work_plan', planId: offered.plan.id, quotedUsd: planTotalUsd(offered.plan.steps) }, USER);
    await started.done;
    await ctx.settled();
    expect(session.doc.workPlan).toMatchObject({ id: offered.plan.id, status: 'paused', stop: { reason: 'style_check' } });
    expect(drawnPages(session.doc)).toEqual(['pg_1']);
    expect(session.doc.conversation.at(-1)!.text).toMatch(/page 1 missed your drawings/);

    fits(PASS);
    const kept = await startAction(ctx, { type: 'style_keep', pageId: 'pg_1' }, TAP);
    await kept.done;
    await ctx.settled();
    expect(session.doc.style.pilot?.verdict).toBe('kept');
    expect(session.doc.workPlan).toMatchObject({ id: offered.plan.id, status: 'done' });
    expect(drawnPages(session.doc)).toEqual(['pg_1', 'pg_2', 'pg_3']);
    expect(pageCalls(ctx)).toHaveLength(3);
  });
});

describe('Characters in your drawings: used exactly as drawn', () => {
  /** A synthetic drawing (a white sheet with one dark figure-shaped block), stored at SAMPLES[1]. */
  const sheet = async () => {
    const w = 400;
    const h = 300;
    const data = Buffer.alloc(w * h * 4, 255);
    for (let y = 60; y < 240; y += 1) for (let x = 100; x < 160; x += 1) data.set([30, 30, 30, 255], (y * w + x) * 4);
    const png = await sharp(data, { raw: { width: w, height: h, channels: 4 } }).png().toBuffer();
    return `data:image/png;base64,${png.toString('base64')}`;
  };
  const withFigures = (doc: ComicDoc): ComicDoc => ({ ...doc, style: { ...doc.style, profile: { ...PROFILE, figures: [{ sample: SAMPLES[1], box: [240, 190, 410, 810], kind: 'person' }, { sample: SAMPLES[1], box: [600, 100, 900, 600], kind: 'animal' }] } } });

  it('This is… a cast member: a crop of at least 512 px becomes their drawing, no sheet to draw; one commit, free', async () => {
    const doc = withFigures(ledDoc());
    doc.cast = doc.cast.map((c) => ({ ...c, artSource: undefined }));
    const session = newSession(doc);
    const ctx = testContext(session, { caps: PAUSE });
    ctx.assetsFake.files.set(SAMPLES[1], await sheet());
    const before = session.doc.cast.find((c) => c.id === 'c_maya')!;
    expect(before.sheet.status).not.toBe('ready');
    const started = await startAction(ctx, { type: 'adopt_figure', sample: SAMPLES[1], box: [241, 190, 410, 809], characterId: 'c_maya' }, TAP);
    await started.done;
    expect(started.outcome.status).toBe('done');
    const maya = session.doc.cast.find((c) => c.id === 'c_maya')!;
    expect(maya.artSource).toBe('artwork');
    expect(maya.sheet.status).toBe('ready');
    const ref = maya.refs[0];
    expect(ref).toMatchObject({ source: 'derived', derivedFrom: SAMPLES[1], subject: 'artwork', addedBy: 'import' });
    expect(Math.max(ref.w ?? 0, ref.h ?? 0)).toBeGreaterThanOrEqual(512);
    expect(maya.sheet.asset?.path).toBe(ref.path);
    expect(ctx.imagesFake.calls).toHaveLength(0);
    expect(ctx.billingFake.reserves).toHaveLength(0);
  });

  it('Someone new: a new character, named for the person to rename, drawn by them', async () => {
    const session = newSession(withFigures(ledDoc()));
    const ctx = testContext(session, { caps: PAUSE });
    ctx.assetsFake.files.set(SAMPLES[1], await sheet());
    const count = session.doc.cast.length;
    const started = await startAction(ctx, { type: 'adopt_figure', sample: SAMPLES[1], box: [600, 100, 900, 600] }, TAP);
    await started.done;
    expect(session.doc.cast).toHaveLength(count + 1);
    const added = session.doc.cast.at(-1)!;
    expect(added).toMatchObject({ name: 'Someone new', kind: 'animal', artSource: 'artwork' });
    expect(added.look.summary).toBe('Drawn by you: used exactly as drawn.');
    expect(started.outcome.message).toMatch(/used exactly as drawn\. Undo takes it back\.$/);
  });

  it('a box the read never found, or a drawing no longer in Style, is refused (400)', async () => {
    const session = newSession(withFigures(ledDoc()));
    const ctx = testContext(session, { caps: PAUSE });
    await expect(startAction(ctx, { type: 'adopt_figure', sample: SAMPLES[1], box: [0, 0, 1000, 1000] }, TAP)).rejects.toMatchObject({ status: 400 });
    await expect(startAction(ctx, { type: 'adopt_figure', sample: SAMPLES[0], box: [240, 190, 410, 810] }, TAP)).rejects.toMatchObject({ status: 400 });
    await expect(startAction(ctx, { type: 'adopt_figure', sample: SAMPLES[1], box: [240, 190, 410, 810], characterId: 'c_gone' }, TAP)).rejects.toMatchObject({ status: 400 });
  });
});

describe('the same-hand sheet: someone only in the words', () => {
  it('Exactly: a cast member with no photo is drawn in the same hand as the drawings (never who they are)', async () => {
    const { compileCharacterSheet } = await import('./prompts.js');
    const doc = ledDoc();
    doc.cast = doc.cast.map((c) => ({ ...c, artSource: undefined }));
    const sheet = compileCharacterSheet(doc, doc.cast[0], { styleSamples: true });
    expect(sheet.prompt).toMatch(/^Character drawing in the same hand as THE ARTIST'S OWN DRAWINGS/);
    expect(sheet.prompt).toMatch(/No turnaround/);
    const inspired = compileCharacterSheet(ledDoc('inspired'), { ...doc.cast[0] }, { styleSamples: true });
    expect(inspired.prompt).not.toMatch(/^Character drawing in the same hand/);
  });
});

// Keeps STYLE_PASS in view: the run's verdicts above use the one pass rule.
it('the fits above sit either side of the pass line', () => {
  expect(PASS.score).toBeGreaterThanOrEqual(STYLE_PASS.fit);
  expect(MISS.score).toBeLessThan(STYLE_PASS.fit);
});
