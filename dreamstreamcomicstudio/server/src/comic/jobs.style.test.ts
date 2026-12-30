// Same hand on every page (style-from-drawings.md § Same hand) on a real render run with fakes (no network, nothing
// spent, synthetic docs, never a person's drawing): page 1 of a run the drawings lead draws first; a measured miss in
// Exactly stops the rest before it starts (nothing more reserved, the run's hold given back) and posts one Style check
// card; a pass, Inspired and the kill switch never stop; later pages say Same hand or Drifting, and Exactly offers an
// ink, priced Redraw closer (never automatic); Keep going carries on under the same approval; a plan of work pauses on
// it; Redraw closer's note is validated and compiled; a figure from the drawings is used exactly as drawn.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import sharp from 'sharp';
import { DEFAULT_CAPS, type StudioCaps } from '../../../shared/comic/capabilities.js';
import { asset, readyRender } from '../../../shared/comic/__fixtures__/consistencyBooks.js';
import type { Card, ComicDoc, RefAsset, StyleCheckCard, StyleFit, StyleProfile } from '../../../shared/comic/doc.js';

type NoticeCard = Extract<Card, { type: 'notice' }>;
import { STYLE_PASS } from '../../../shared/comic/style/thresholds.js';
import { styleNoteLine } from '../../../shared/comic/style/check.js';
import { planTotalUsd } from '../../../shared/comic/workPlan.js';
import { cardSettle } from '../../../shared/comic/settle.js';
import { visualReferenceQcAllows } from '../../../shared/comic/visualReferenceQc.js';
import { HANDMADE_QC_EXTRA_USD } from '../../../shared/comic/models.js';
import { recheckQuoteUsd } from '../../../shared/comic/priceBook.js';
import { JOB_TIMINGS, STYLE_STOP_REASON, estimateSpendAction, runAction, startAction, type RunActionOptions } from './jobs.js';
import { newSession, plannedDoc, testContext, type TestContext } from './orchestrator.fakes.js';
import { checkRenderSafety, onRenderVerdict } from './safety/index.js';
import { measurePageFit, pilotDecision, styleCheckOn } from './style/pageCheck.js';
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
/** The Style check card and its message's index (for cardSettle). */
const styleCheckAt = (doc: ComicDoc): { card: StyleCheckCard; msgIndex: number } => {
  const msgIndex = doc.conversation.findIndex((m) => m.cards?.some((c) => c.type === 'style_check'));
  const card = doc.conversation[msgIndex].cards!.find((c): c is StyleCheckCard => c.type === 'style_check')!;
  return { card, msgIndex };
};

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

describe('Redraw page 1 closer: page 1 is judged again', () => {
  const REDRAW: Parameters<typeof runAction>[1] = { type: 'render_pages', pageIds: ['pg_1'], force: true, includeCover: false, styleNote: ['too_polished', 'shading'] };

  it('a redraw that passes records the pass; the card stays open and Keep going draws the rest under the same approval', async () => {
    fits(MISS);
    const session = newSession(ledDoc());
    const ctx = testContext(session, { caps: PAUSE });
    await drawAll(ctx);
    expect(typeof styleCheckAt(session.doc).card.at).toBe('number');
    fits(PASS);
    await drawAll(ctx, REDRAW);
    expect(session.doc.style.pilot).toMatchObject({ pageId: 'pg_1', verdict: 'pass', key: PROFILE.key });
    // No second card, and nothing else drew: the rest still waits on the person.
    expect(styleChecks(session.doc)).toHaveLength(1);
    expect(drawnPages(session.doc)).toEqual(['pg_1']);
    expect(cardSettle(session.doc, styleCheckAt(session.doc).msgIndex, styleCheckAt(session.doc).card).state).toBe('open');

    const kept = await startAction(ctx, { type: 'style_keep', pageId: 'pg_1' }, TAP);
    await kept.done;
    await ctx.settled();
    expect(drawnPages(session.doc)).toEqual(['pg_1', 'pg_2', 'pg_3']);
    expect(session.doc.cover.render.status).toBe('ready');
    // Page 1 twice (the run, the redraw), then pages 2 and 3 once each.
    expect(pageCalls(ctx)).toHaveLength(4);
    expect(session.doc.style.pilot?.verdict).toBe('pass');
    const { card, msgIndex } = styleCheckAt(session.doc);
    expect(cardSettle(session.doc, msgIndex, card)).toMatchObject({ state: 'settled', outcome: 'done' });
  });

  it('a redraw that still misses records the new miss; no second card and nothing else starts', async () => {
    fits(MISS);
    const session = newSession(ledDoc());
    const ctx = testContext(session, { caps: PAUSE });
    await drawAll(ctx);
    const first = session.doc.style.pilot!.at;
    fits(MISS);
    await drawAll(ctx, REDRAW);
    expect(session.doc.style.pilot).toMatchObject({ pageId: 'pg_1', verdict: 'miss' });
    expect(session.doc.style.pilot!.at).toBeGreaterThanOrEqual(first);
    expect(styleChecks(session.doc)).toHaveLength(1);
    expect(drawnPages(session.doc)).toEqual(['pg_1']);
    expect(pageCalls(ctx)).toHaveLength(2);
    const { card, msgIndex } = styleCheckAt(session.doc);
    expect(cardSettle(session.doc, msgIndex, card).state).toBe('open');
  });
});

describe('a fail-open timeout never pauses', () => {
  it('the fit alone: a miss is a note, a pass a pass (Exactly, the kill switch on)', () => {
    const miss = { fit: MISS, sameHand: 0.9, drift: [] };
    expect(pilotDecision({ caps: PAUSE }, ledDoc(), miss, { failedOpen: true })).toBe('note');
    expect(pilotDecision({ caps: PAUSE }, ledDoc(), { fit: MISS }, { failedOpen: false })).toBe('pause');
    expect(pilotDecision({ caps: PAUSE }, ledDoc(), { fit: PASS }, { failedOpen: true })).toBe('pass');
  });

  it('page 1’s check after the fail-open timer: every page drawn, no Style check, page 1’s drift said in a note', async () => {
    fits(MISS);
    JOB_TIMINGS.safetyFailOpenMs = 10;
    vi.mocked(onRenderVerdict).mockImplementation(() => new Promise((r) => setTimeout(r, 60)));
    const session = newSession(ledDoc());
    const ctx = testContext(session, { caps: PAUSE });
    await drawAll(ctx);
    expect(drawnPages(session.doc)).toEqual(['pg_1', 'pg_2', 'pg_3']);
    expect(styleChecks(session.doc)).toHaveLength(0);
    expect(session.doc.style.pilot).toBeUndefined();
    expect(driftNotes(session.doc).map((n) => n.text)).toEqual([expect.stringMatching(/^Page 1 is drifting/)]);
  });
});

describe('Keep going sets page 1’s drift aside as a reference', () => {
  it('the kept page 1 is no longer kept out as the next page’s reference', async () => {
    fits(MISS);
    const session = newSession(ledDoc());
    const ctx = testContext(session, { caps: PAUSE });
    await drawAll(ctx);
    expect(visualReferenceQcAllows(session.doc.pages[0].render.qc)).toBe(false);
    fits(PASS);
    const kept = await startAction(ctx, { type: 'style_keep', pageId: 'pg_1' }, TAP);
    await kept.done;
    await ctx.settled();
    const qc = session.doc.pages[0].render.qc;
    expect(qc?.findings?.filter((f) => f.kind === 'style').every((f) => f.dismissed)).toBe(true);
    expect(visualReferenceQcAllows(qc)).toBe(true);
    // The tile still reads what the check found.
    expect(qc?.style?.fit?.score).toBe(MISS.score);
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
    expect(session.doc.conversation.at(-1)!.text).toMatch(/I stopped after page 1: it missed your drawings/);

    fits(PASS);
    const kept = await startAction(ctx, { type: 'style_keep', pageId: 'pg_1' }, TAP);
    await kept.done;
    await ctx.settled();
    expect(session.doc.style.pilot?.verdict).toBe('kept');
    expect(session.doc.workPlan).toMatchObject({ id: offered.plan.id, status: 'done' });
    expect(drawnPages(session.doc)).toEqual(['pg_1', 'pg_2', 'pg_3']);
    expect(pageCalls(ctx)).toHaveLength(3);
  });

  it('End plan closes the Style check: Keep going afterwards starts nothing and reserves nothing', async () => {
    fits(MISS);
    const session = newSession(ledDoc());
    const ctx = testContext(session, { caps: PAUSE });
    const offered = await proposeWorkPlan(ctx, 'run', { origin: 'job' });
    if (!offered.ok) throw new Error(offered.reason);
    const started = await startAction(ctx, { type: 'approve_work_plan', planId: offered.plan.id, quotedUsd: planTotalUsd(offered.plan.steps) }, USER);
    await started.done;
    await ctx.settled();
    expect(styleCheckAt(session.doc).card.planId).toBe(offered.plan.id);

    // The paused card's End plan.
    const ended = await startAction(ctx, { type: 'decline_work_plan', planId: offered.plan.id }, TAP);
    await ended.done;
    expect(session.doc.workPlan).toMatchObject({ id: offered.plan.id, status: 'declined' });
    const { card, msgIndex } = styleCheckAt(session.doc);
    expect(cardSettle(session.doc, msgIndex, card)).toMatchObject({ state: 'settled', outcome: 'closed' });

    const calls = ctx.imagesFake.calls.length;
    const reserves = ctx.billingFake.reserves.length;
    const kept = await startAction(ctx, { type: 'style_keep', pageId: 'pg_1' }, TAP);
    await kept.done;
    await ctx.settled();
    expect(kept.outcome).toMatchObject({ status: 'blocked', code: 'CONFLICT' });
    expect(kept.outcome.message).toMatch(/plan of work ended/);
    expect(ctx.imagesFake.calls.length).toBe(calls);
    expect(ctx.billingFake.reserves.length).toBe(reserves);
    expect(drawnPages(session.doc)).toEqual(['pg_1']);
    expect(session.doc.style.pilot?.verdict).toBe('miss');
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

  const MAYA = { sample: SAMPLES[1], box: [240, 190, 410, 810] as [number, number, number, number], characterId: 'c_maya' };
  const PET = { sample: SAMPLES[1], box: [600, 100, 900, 600] as [number, number, number, number] };
  const adopt = async (ctx: TestContext, a: { sample: string; box: [number, number, number, number]; characterId?: string }) => {
    const started = await startAction(ctx, { type: 'adopt_figure', ...a }, TAP);
    await started.done;
    return started.outcome;
  };
  const undo = async (ctx: TestContext, characterId: string, path: string) => {
    const started = await startAction(ctx, { type: 'adopt_figure_undo', characterId, path }, TAP);
    await started.done;
    return started.outcome;
  };
  const maya = (doc: ComicDoc) => doc.cast.find((c) => c.id === 'c_maya');

  it('each crop records its own figure: two figures from one drawing are two adoptions', async () => {
    const session = newSession(withFigures(ledDoc()));
    const ctx = testContext(session, { caps: PAUSE });
    ctx.assetsFake.files.set(SAMPLES[1], await sheet());
    expect((await adopt(ctx, MAYA)).status).toBe('done');
    expect((await adopt(ctx, PET)).status).toBe('done');
    expect(maya(session.doc)!.refs[0].figure?.box).toEqual(MAYA.box);
    const added = session.doc.cast.at(-1)!;
    expect(added.refs[0].figure?.box).toEqual(PET.box);
    expect(added.refs[0].figure?.undo).toEqual({ isNew: true });
  });

  it('art that looks published, or a drawing that only inspires, is never used exactly as drawn', async () => {
    const doc = withFigures(ledDoc());
    doc.style = { ...doc.style, profile: { ...doc.style.profile!, published: true } };
    const session = newSession(doc);
    const ctx = testContext(session, { caps: PAUSE });
    ctx.assetsFake.files.set(SAMPLES[1], await sheet());
    const cast = session.doc.cast;
    const out = await adopt(ctx, PET);
    expect(out).toMatchObject({ status: 'blocked', code: 'CONFLICT' });
    expect(out.message).toMatch(/published art/);
    expect(session.doc.cast).toBe(cast);

    const inspiring = withFigures(ledDoc());
    inspiring.style = { ...inspiring.style, refs: inspiring.style.refs.map((r) => (r.path === SAMPLES[1] ? { ...r, role: 'inspiration' as const } : r)) };
    const s2 = newSession(inspiring);
    const c2 = testContext(s2, { caps: PAUSE });
    c2.assetsFake.files.set(SAMPLES[1], await sheet());
    const files = c2.assetsFake.files.size;
    expect(await adopt(c2, PET)).toMatchObject({ status: 'blocked', code: 'CONFLICT' });
    expect(s2.doc.cast).toHaveLength(inspiring.cast.length);
    // Nothing was cut or stored.
    expect(c2.assetsFake.files.size).toBe(files);
  });

  it('Undo of Someone new takes the new character away', async () => {
    const session = newSession(withFigures(ledDoc()));
    const ctx = testContext(session, { caps: PAUSE });
    ctx.assetsFake.files.set(SAMPLES[1], await sheet());
    const count = session.doc.cast.length;
    await adopt(ctx, PET);
    const added = session.doc.cast.at(-1)!;
    expect(await undo(ctx, added.id, added.refs[0].path)).toMatchObject({ status: 'done', message: 'Back as it was.' });
    expect(session.doc.cast).toHaveLength(count);
  });

  it('Undo on a character with a picture: that picture, its artSource and its earlier drawing come back; nothing is deleted', async () => {
    const doc = withFigures(ledDoc());
    doc.cast = doc.cast.map((c) => (c.id === 'c_maya' ? { ...c, artSource: undefined, sheet: readyRender('u/x/p/proj-1/img/maya-sheet.png') } : c));
    const session = newSession(doc);
    const ctx = testContext(session, { caps: PAUSE });
    ctx.assetsFake.files.set(SAMPLES[1], await sheet());
    await adopt(ctx, MAYA);
    const crop = maya(session.doc)!.sheet.asset!.path;
    expect(await undo(ctx, 'c_maya', crop)).toMatchObject({ status: 'done' });
    const back = maya(session.doc)!;
    expect(back.sheet.asset?.path).toBe('u/x/p/proj-1/img/maya-sheet.png');
    expect(back.artSource).toBeUndefined();
    expect(back.refs.some((r) => r.path === crop)).toBe(false);
    // Still in Maya's page.
    expect(session.doc.pages[0].panels.some((p) => p.castIds.includes('c_maya'))).toBe(true);

    // Two adoptions in a row: Undo goes back one step, to the first drawing (as drawn by the person).
    await adopt(ctx, MAYA);
    const first = maya(session.doc)!.sheet.asset!.path;
    await adopt(ctx, { ...MAYA, box: [600, 100, 900, 600] });
    const second = maya(session.doc)!.sheet.asset!.path;
    expect(second).not.toBe(first);
    expect(await undo(ctx, 'c_maya', second)).toMatchObject({ status: 'done' });
    const one = maya(session.doc)!;
    expect(one.sheet.asset?.path).toBe(first);
    expect(one.artSource).toBe('artwork');
    expect(one.refs.map((r) => r.path)).toEqual([first]);
    expect(one.refs[0].figure?.box).toEqual(MAYA.box);
  });

  it('Undo on a character with no picture: the character stays, with no picture and its artSource as it was', async () => {
    const doc = withFigures(ledDoc());
    doc.cast = doc.cast.map((c) => (c.id === 'c_maya' ? { ...c, artSource: undefined } : c));
    const session = newSession(doc);
    const ctx = testContext(session, { caps: PAUSE });
    ctx.assetsFake.files.set(SAMPLES[1], await sheet());
    await adopt(ctx, MAYA);
    expect(await undo(ctx, 'c_maya', maya(session.doc)!.sheet.asset!.path)).toMatchObject({ status: 'done' });
    const back = maya(session.doc)!;
    expect(back).toBeDefined();
    expect(back.name).toBe('Maya');
    expect(back.sheet.asset).toBeUndefined();
    expect(back.sheet.status).toBe('none');
    expect(back.artSource).toBeUndefined();
    expect(back.refs).toEqual([]);
    expect(session.doc.pages[0].panels.some((p) => p.castIds.includes('c_maya'))).toBe(true);
  });

  it('Undo after the character changed since is refused and changes nothing', async () => {
    const session = newSession(withFigures(ledDoc()));
    const ctx = testContext(session, { caps: PAUSE });
    ctx.assetsFake.files.set(SAMPLES[1], await sheet());
    await adopt(ctx, MAYA);
    const first = maya(session.doc)!.sheet.asset!.path;
    await adopt(ctx, { ...MAYA, box: [600, 100, 900, 600] });
    const now = maya(session.doc);
    expect(await undo(ctx, 'c_maya', first)).toMatchObject({ status: 'blocked', code: 'CONFLICT' });
    expect(maya(session.doc)).toBe(now);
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

describe('Check again quotes what it reads', () => {
  it('a comic the drawings lead: the quote includes reading the best drawing (as the check does)', () => {
    const plain = estimateSpendAction(plannedDoc(), { type: 'recheck_page', pageId: 'pg_1' }, false);
    const led = estimateSpendAction(ledDoc(), { type: 'recheck_page', pageId: 'pg_1' }, false);
    expect(plain.usd).toBe(recheckQuoteUsd(false, undefined, 0));
    expect(led.usd).toBe(recheckQuoteUsd(false, undefined, HANDMADE_QC_EXTRA_USD));
    expect(led.usd).toBeGreaterThan(plain.usd);
  });
});

// Keeps STYLE_PASS in view: the run's verdicts above use the one pass rule.
it('the fits above sit either side of the pass line', () => {
  expect(PASS.score).toBeGreaterThanOrEqual(STYLE_PASS.fit);
  expect(MISS.score).toBeLessThan(STYLE_PASS.fit);
});
