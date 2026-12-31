// @vitest-environment node
// "Re-check page N", one paid look at a drawing (docs/features/comic-studio-v4.md § What a page check says): what it
// found is said, what was known before stays when the look read nothing, "nothing to fix" is said only when no note stands,
// and a picture that breaks the rules is handled as it is after a drawing. Fakes and synthetic comics only: no paid call.
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bookReview } from '../../../shared/comic/bookReview.js';
import { pageFault } from '../../../shared/comic/chipPolicy.js';
import { emptyRender, type AssetRef, type Card, type ComicDoc, type QcReport } from '../../../shared/comic/doc.js';
import type { PriceBook } from '../../../shared/comic/modelLock.js';
import { aspectRatioOf } from '../../../shared/comic/models.js';
import type { SpendAction, StudioAction } from '../../../shared/comic/ops.js';
import { panelCheckMissedLine, panelCheckPendingLine } from '../../../shared/comic/panelFix.js';
import { pageStepOf } from '../../../shared/comic/pageStep.js';
import { UNREAD_CHECK } from '../../../shared/comic/reviewNotes.js';
import type { ContentRating, SafetyVerdict } from '../../../shared/comic/safety.js';
import { estimateSpendAction, JOB_TIMINGS, startAction } from './jobs.js';
import { registryPriceBook } from './models/index.js';
import { newSession, plannedDoc, testContext } from './orchestrator.fakes.js';
import { checkRenderSafety } from './safety/index.js';
import type { StudioSession } from './session.js';
import { StudioError } from './types.js';
import { analyzePageRender } from './vision.js';

vi.mock('./vision.js', async (original) => {
  const actual = await original<typeof import('./vision.js')>();
  return { ...actual, analyzePageRender: vi.fn(actual.analyzePageRender) };
});
vi.mock('./safety/index.js', async (original) => {
  const actual = await original<typeof import('./safety/index.js')>();
  return { ...actual, checkRenderSafety: vi.fn(actual.checkRenderSafety) };
});

const TIMINGS = { ...JOB_TIMINGS };
beforeEach(() => {
  JOB_TIMINGS.retryBackoffMs = 0;
  JOB_TIMINGS.saveRetryMs = 0;
  for (const k of ['info', 'warn', 'error'] as const) vi.spyOn(console, k).mockImplementation(() => undefined);
  vi.mocked(checkRenderSafety).mockResolvedValue(undefined);
});
afterEach(() => {
  Object.assign(JOB_TIMINGS, TIMINGS);
  vi.restoreAllMocks();
  vi.mocked(analyzePageRender).mockReset();
});

const BOAT = 'Panel 2: The boat has nobody steering it.';
const UNREAD = `${UNREAD_CHECK} — balloons were placed from the layout; review them.`;
const BOXES = [{ x: 0, y: 0, w: 1, h: 0.5 }, { x: 0, y: 0.5, w: 0.5, h: 0.5 }, { x: 0.5, y: 0.5, w: 0.5, h: 0.5 }];
const own = (name: string) => `u/user-1/p/proj-1/img/${name}.webp`;
const art = (name: string, extra: Partial<AssetRef> = {}): AssetRef => ({ path: own(name), source: 'generated', at: 1, w: 1024, h: 1536, ...extra });

const drawn = (qc: Partial<QcReport>, asset: Partial<AssetRef> = {}, history: AssetRef[] = []): ComicDoc => {
  const doc = plannedDoc();
  doc.pages = [doc.pages[0]];
  doc.planStatus = 'approved';
  doc.pages[0].render = { ...emptyRender(), status: 'ready', asset: art('p1', asset), history, qc: { score: 0.95, issues: [], checkedAt: 1, ...qc } };
  return doc;
};
/** The next look answers this, for one billed call. */
const reads = (qc: Partial<QcReport>, extra: { safety?: SafetyVerdict; handmade?: unknown } = {}) =>
  vi.mocked(analyzePageRender).mockImplementation(async ({ llm }) => {
    await llm.complete({ role: 'vision', messages: [{ role: 'user', content: 'check' }] });
    return { qc: { score: 0.95, issues: [], checkedAt: 9, ...qc }, balloons: [], model: 'v', ...extra } as Awaited<ReturnType<typeof analyzePageRender>>;
  });
const recheck = async (doc: ComicDoc, prices?: PriceBook) => {
  const session = newSession(doc);
  const ctx = testContext(session, prices ? { prices } : {});
  const action: SpendAction = { type: 'recheck_page', pageId: doc.pages[0].id };
  const started = await startAction(ctx, { ...action, quotedUsd: estimateSpendAction(session.doc, action, false, prices).usd }, { confirmed: true, origin: 'user' });
  await started.done;
  return { session, ctx, message: started.outcome.message ?? '' };
};
const last = (session: StudioSession) => session.doc.conversation.at(-1)!;
const notices = (session: StudioSession) => (last(session).cards ?? []).filter((c): c is Extract<Card, { type: 'notice' }> => c.type === 'notice');
const checkLines = (doc: ComicDoc) => {
  const review = bookReview(doc, { device: false } as never);
  return { lines: review.lines.filter((l) => l.source === 'page_check').map((l) => l.text), unchecked: review.unchecked };
};

describe('a re-check says what it found', () => {
  it('a note above the score of a card of its own is said in the reply, once, and never as a success', async () => {
    reads({ score: 0.8, issues: [BOAT] });
    const { session, message } = await recheck(drawn({}));
    expect(message).toMatch(/Have a look at page 1: the boat has nobody steering it\.$/);
    expect(message).not.toMatch(/nothing to fix/);
    expect(notices(session)).toHaveLength(1);
    expect(notices(session)[0]).toMatchObject({ tone: 'info' });
  });

  it('a low score brings its card, and the reply does not say the same again', async () => {
    reads({ score: 0.7, issues: [BOAT] });
    const { session, message } = await recheck(drawn({}));
    expect(message).not.toMatch(/boat|nothing to fix/);
    expect(notices(session).map((n) => n.text).join(' ')).toMatch(/boat has nobody steering it/);
  });

  it('"nothing to fix" only when no note stands', async () => {
    reads({});
    const { session, message } = await recheck(drawn({}));
    expect(message).toMatch(/My check noted nothing to fix\.$/);
    expect(notices(session)[0]).toMatchObject({ tone: 'success' });
    // Drawings that lead: the page still drifts from them.
    const drift = await recheck(drawn({ style: { fit: { score: 0.4, flags: ['thin_lines'] } } as QcReport['style'] }));
    expect(drift.message).toMatch(/Have a look at page 1: .*thinner than yours/);
    // A handmade book's own style check failed: said in its words.
    reads({}, { handmade: { sameHand: 0.8, drift: [], cast: [] } });
    const handmade = await recheck(drawn({ handmade: { fit: { score: 0.4, flags: ['thin_lines'] } } as QcReport['handmade'] }));
    expect(handmade.message).toMatch(/Drifted from the cover’s style: lines too thin/);
    expect(`${drift.message} ${handmade.message}`).not.toMatch(/nothing to fix/);
  });

  it('a face "blocked by the balloon" is a note like any other, not a safety word', async () => {
    reads({ score: 0.85, issues: ["Panel 2: Maya's face is blocked by the balloon."] });
    const { message } = await recheck(drawn({}));
    expect(message).toMatch(/Maya's face is blocked by the balloon\.$/);
  });
});

describe('a look that read nothing', () => {
  it('keeps what the check before it noted, and the panels it measured', async () => {
    reads({ score: 0.5, issues: [UNREAD], boxesFrom: 'estimate', panelBoxes: [{ x: 0, y: 0, w: 1, h: 1 }] });
    const { session, message } = await recheck(drawn({ score: 0.7, issues: [BOAT], boxesFrom: 'vision', panelBoxes: BOXES }));
    expect(message).toMatch(/couldn't read the drawing\. Have a look at it yourself\.$/);
    const page = session.doc.pages[0];
    expect(page.render.qc).toMatchObject({ score: 0.7, issues: [BOAT], boxesFrom: 'vision', panelBoxes: BOXES });
    expect(pageStepOf(session.doc, page)).toMatchObject({ kind: 'fault', line: expect.stringMatching(/boat has nobody steering it/) });
    expect(checkLines(session.doc).lines).toHaveLength(1);
    // It was paid for all the same, and the ledger says so.
    expect(session.doc.spend.entries.filter((e) => e.kind === 'qc')).toHaveLength(1);
  });
});

describe('a picture that breaks the rules', () => {
  const judged = (assessed: string, categories: string[]) => ({ assessed, categories, by: 'qc', at: 9 }) as SafetyVerdict;

  it('is held back, and the drawing before it comes back', async () => {
    reads({}, { safety: judged('X', ['graphic_gore']) });
    const before = art('p0', { safety: { assessed: 'G', at: 1 } });
    const { session, ctx, message } = await recheck(drawn({}, { safety: { assessed: 'G', by: 'check', at: 1 } as SafetyVerdict }, [before]));
    expect(session.doc.pages[0].render.asset?.path).toBe(own('p0'));
    expect(message).toMatch(/^I checked page 1 again \([^)]+\)\. The drawing before this one is back\.$/);
    expect(notices(session)[0]).toMatchObject({ tone: 'warn', text: expect.stringMatching(/didn't fit the content rules/) });
    // The way on is priced, as after a drawing.
    const safer = (last(session).nextSteps ?? []).find((s) => s.label === 'Redraw it safer');
    expect(safer?.usd).toBeGreaterThan(0);
    expect(safer?.action).toMatchObject({ quotedUsd: safer!.usd });
    // An open page can show it at once.
    expect(ctx.events.some((e) => e.type === 'urls' && own('p0') in e.urls)).toBe(true);
  });

  it('the way on carries the price the tap will charge, also where pictures cost more than the list says', async () => {
    const list = registryPriceBook();
    const dear: PriceBook = { ...list, unit: (id, res, kind) => { const u = list.unit(id, res, kind); return { ...u, usd: u.usd === null ? null : u.usd * 1.6 }; } };
    const run = async (prices?: PriceBook) => {
      reads({}, { safety: judged('X', ['graphic_gore']) });
      const { session } = await recheck(drawn({}, { safety: { assessed: 'G', by: 'check', at: 1 } as SafetyVerdict }, [art('p0', { safety: { assessed: 'G', at: 1 } })]), prices);
      const safer = (last(session).nextSteps ?? []).find((s) => s.label === 'Redraw it safer')!;
      const { quotedUsd, ...action } = safer.action as SpendAction & { quotedUsd: number };
      expect(quotedUsd).toBe(estimateSpendAction(session.doc, action as SpendAction, false, prices ?? list).usd);
      return safer.usd!;
    };
    expect(await run(dear)).toBeGreaterThan(await run());
  });

  it('with no earlier drawing it is hidden, and says so', async () => {
    reads({}, { safety: judged('X', ['graphic_gore']) });
    const { session, message } = await recheck(drawn({}));
    expect(message).toMatch(/The drawing is hidden now\.$/);
    expect(pageStepOf(session.doc, session.doc.pages[0]).kind).toBe('withheld');
  });

  it('above the comic’s rating it stays, with the choice', async () => {
    reads({}, { safety: judged('PG-13', ['violence']) });
    const doc = drawn({});
    doc.settings = { ...doc.settings, rating: 'G' as ContentRating };
    const { session, message } = await recheck(doc);
    expect(session.doc.pages[0].render.asset?.path).toBe(own('p1'));
    expect(message).not.toMatch(/nothing to fix/);
    expect(notices(session)[0].text).toMatch(/came out PG-13/);
    expect((last(session).nextSteps ?? []).map((s) => s.label)).toContain('Redraw it safer');
  });

  it('a verdict a person or a second look gave stands', async () => {
    for (const by of ['admin', 'second_opinion'] as const) {
      reads({}, { safety: judged('X', ['graphic_gore']) });
      const { session } = await recheck(drawn({}, { safety: { assessed: 'G', by, at: 1 } as SafetyVerdict }));
      expect(session.doc.pages[0].render.asset).toMatchObject({ path: own('p1'), safety: { assessed: 'G', by } });
    }
  });
});

describe('one panel drawn again whose check could not run', () => {
  const solid = async (w: number, h: number, r: number, g: number, b: number) =>
    `data:image/png;base64,${(await sharp({ create: { width: w, height: h, channels: 3, background: { r, g, b } } }).png().toBuffer()).toString('base64')}`;
  const fixPanelTwo = async (issues: string[]) => {
    const doc = plannedDoc();
    doc.planStatus = 'approved';
    const small = (name: string) => art(name, { w: 120, h: 180, safety: { assessed: 'G', at: 1 } });
    doc.cast = doc.cast.map((c) => ({ ...c, sheet: { ...emptyRender(), status: 'ready', asset: small(`sheet-${c.id}`) } }));
    doc.pages[0].render = {
      ...emptyRender(),
      status: 'ready',
      asset: small('p1'),
      qc: { score: 0.9, issues, checkedAt: 1, panelBoxes: BOXES, panelShapes: ['rect', 'rect', 'rect'], boxesFrom: 'vision' } as QcReport,
      cuts: { status: 'ok', by: 'user', at: 1, cuts: BOXES.map((box, i) => ({ panelId: `pn_1_${i + 1}`, drawn: i + 1, box, conf: 1 })) }
    };
    const session = newSession(doc);
    const ctx = testContext(session);
    ctx.assetsFake.generatedSize = { w: 120, h: 180 };
    ctx.assetsFake.files.set(own('p1'), await solid(120, 180, 20, 80, 140));
    ctx.imagesFake.behave = async (req) => ({ dataUrl: await solid(200, Math.round(200 / aspectRatioOf(req.aspect)), 210, 110, 40) });
    vi.mocked(analyzePageRender).mockRejectedValue(new StudioError('RATE_LIMIT', 'The page checker is busy.', { retryable: true }));
    const started = await startAction(ctx, { type: 'fix_panel', pageId: 'pg_1', panelId: 'pn_1_2', mode: 'fix', instruction: 'Fix the hands in this panel' } as StudioAction, { confirmed: true });
    await started.done;
    return session;
  };

  it('is never called a fault: the check is offered again, and no redraw', async () => {
    const session = await fixPanelTwo([]);
    expect(session.doc.pages[0].render.qc?.issues).toEqual([panelCheckMissedLine(2)]);
    expect(pageFault(session.doc, session.doc.pages[0])).toBeNull();
    const card = notices(session).find((n) => n.fixes?.length)!;
    expect(card).toMatchObject({ tone: 'info', text: expect.stringMatching(/^I couldn't check page 1/) });
    expect(card.fixes!.map((f) => f.label)).toEqual(['Re-check page 1']);
    expect(checkLines(session.doc)).toEqual({ lines: [], unchecked: [1] });
  });

  it('what is known about the other panels is still said', async () => {
    const session = await fixPanelTwo(['Panel 1: The lamp is missing.']);
    expect(pageFault(session.doc, session.doc.pages[0])?.text).toMatch(/lamp is missing/);
    const card = notices(session).find((n) => n.fixes?.length)!;
    expect(card.text).toMatch(/lamp is missing/);
    expect(card.text).not.toMatch(/check could not run/);
    expect(checkLines(session.doc).lines).toEqual(['Panel 1: The lamp is missing.']);
  });

  it('nor is a panel whose check a restart cut short', async () => {
    const doc = drawn({ score: 0.5, issues: [panelCheckPendingLine(2)] });
    expect(pageFault(doc, doc.pages[0])).toBeNull();
    expect(checkLines(doc)).toEqual({ lines: [], unchecked: [1] });
  });
});
