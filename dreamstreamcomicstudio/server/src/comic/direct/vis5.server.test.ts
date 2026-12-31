// @vitest-environment node
// VIS-5 (docs/features/direct.md § The Director in pictures): the Director's direct tools, end to end on the real job
// runner with fake image, vision and model clients. A direct ask redraws one panel at once and states its cost (an
// allowance share for governed people, never "$"); "try" stages; "redraw everything" with two jobs starts nothing and
// points at the tray's one Approve; an untargeted turn keeps what the person set; the inactive group changes nothing; a
// landed Director take posts the Change card. Picture questions read only the vocabulary. Synthetic docs; no paid call.

import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CAPS } from '../../../../shared/comic/capabilities.js';
import { normalizeDoc, normalizeChangeCard, pageSpecHash, type AssetRef, type Card, type ComicDoc, type PanelCuts } from '../../../../shared/comic/doc.js';
import { aspectRatioOf } from '../../../../shared/comic/models.js';
import { partsOf } from '../../../../shared/comic/parts.js';
import { directEdit } from '../../../../shared/comic/direct/ops.js';
import { changedPagesOffer } from '../../../../shared/comic/direct/tray.js';
import { asksAbout, asksRedrawNow, asksToStage, DIRECT_HINT_RE } from '../../../../shared/comic/direct/hint.js';
import { changeCardOf, pictureVisualOf } from '../../../../shared/comic/direct/pictures.js';
import { cardSettle } from '../../../../shared/comic/settle.js';
import { JOB_TIMINGS, priceBookFor } from '../jobs.js';
import { costFormatterFor } from '../costText.js';
import { newSession, plannedDoc, testContext } from '../orchestrator.fakes.js';
import { buildTurnToolset, createDirectorTurn, optionVisualOf } from '../tools.js';
import { toolGroups } from '../tools/index.js';
import { directPanelTool, directToolGroup, redrawChangesTool, DIRECT_RULE, HANDMADE_REFUSAL } from '../tools/direct.js';
import { checkRenderSafety, onRenderVerdict } from '../safety/index.js';
import { analyzePageRender } from '../vision.js';

vi.mock('../vision.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../vision.js')>();
  return { ...actual, analyzePageRender: vi.fn(actual.analyzePageRender) };
});
vi.mock('../safety/index.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../safety/index.js')>();
  return { ...actual, onRenderVerdict: vi.fn(actual.onRenderVerdict), checkRenderSafety: vi.fn(actual.checkRenderSafety) };
});

const W = 120;
const H = 180;
const own = (name: string) => `u/user-1/p/proj-1/img/${name}.webp`;
const drawn = (name: string): AssetRef => ({ path: own(name), source: 'generated', at: 1, w: W, h: H, safety: { assessed: 'G', at: 1 } });
const solid = async (w: number, h: number, rgb: readonly number[]) =>
  `data:image/png;base64,${(await sharp({ create: { width: w, height: h, channels: 3, background: { r: rgb[0], g: rgb[1], b: rgb[2] } } }).png().toBuffer()).toString('base64')}`;
const BOXES = [{ x: 0, y: 0, w: 1, h: 0.5 }, { x: 0, y: 0.5, w: 0.5, h: 0.5 }, { x: 0.5, y: 0.5, w: 0.5, h: 0.5 }];

/** plannedDoc with page 1 (or the first `pages` pages) drawn, frames confirmed, current (parts and spec hash), sheets
 *  drawn; confirm 'big'. */
const bookDoc = (pages = 1): ComicDoc => {
  const doc = plannedDoc();
  doc.planStatus = 'approved';
  doc.cast = doc.cast.map((c) => ({ ...c, sheet: { status: 'ready', asset: drawn(`sheet-${c.id}`), history: [] } }));
  for (let i = 0; i < pages; i++) {
    const page = doc.pages[i];
    const cuts: PanelCuts = { status: 'ok', by: 'user', at: 1, cuts: page.panels.map((p, k) => ({ panelId: p.id, drawn: k + 1, box: BOXES[k] ?? BOXES[0], conf: 1 })) };
    doc.pages[i] = { ...page, render: { status: 'ready', asset: drawn(`p${i + 1}`), history: [], cuts } };
    doc.pages[i].render = { ...doc.pages[i].render, parts: partsOf(doc, doc.pages[i]), specHash: pageSpecHash(doc, doc.pages[i]) };
  }
  doc.settings = { ...doc.settings, confirm: 'big', bigSpendUsd: 0.5 };
  return doc;
};
const handmade = (doc: ComicDoc): ComicDoc => ({ ...doc, handmade: { v: 1 } as unknown as ComicDoc['handmade'] });

const setup = async (doc: ComicDoc = bookDoc(), opts: Parameters<typeof testContext>[1] = {}) => {
  const session = newSession(doc);
  const ctx = testContext(session, opts);
  ctx.assetsFake.generatedSize = { w: W, h: H };
  ctx.assetsFake.files.set(own('p1'), await solid(W, H, [20, 80, 140]));
  ctx.assetsFake.files.set(own('p2'), await solid(W, H, [60, 120, 40]));
  ctx.imagesFake.behave = async (req) => {
    const w = 200;
    const h = Math.round(w / aspectRatioOf(req.aspect));
    return { dataUrl: await solid(w, h, [210, 110, 40]) };
  };
  return { session, ctx };
};

const P1 = (doc: ComicDoc) => doc.pages[0];

beforeEach(() => {
  JOB_TIMINGS.retryBackoffMs = 0;
  JOB_TIMINGS.saveRetryMs = 0;
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.mocked(analyzePageRender).mockResolvedValue({ qc: { score: 0.9, issues: [], checkedAt: 5 } } as never);
  vi.mocked(onRenderVerdict).mockResolvedValue(undefined);
  vi.mocked(checkRenderSafety).mockResolvedValue(undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.mocked(analyzePageRender).mockReset();
});

describe('when the direct group is offered', () => {
  it('directing a panel is there whenever the book has panels; redrawing what changed only on a turn about it', async () => {
    const { ctx } = await setup();
    const names = (userText: string, focus?: { pageId: string; panelN: number }) => directToolGroup.tools(ctx, createDirectorTurn({ userText, ...(focus ? { focus } : {}) })).map((t) => t.spec.function.name);
    const on = (userText: string, focus?: { pageId: string; panelN: number }) => names(userText, focus).includes('redraw_changes');
    expect(directToolGroup.when!(ctx, createDirectorTurn({ userText: 'draw page 2' }))).toBe(true);
    expect(names('draw page 2')).toEqual(['direct_panel']);
    for (const say of ['Make panel 2 a low-angle close-up at night', 'try a closer shot on page 1', 'have Maya smile in panel 1', 'make it moonlit', 'redraw everything I changed', 'zoom in on panel 3'])
      expect(on(say), say).toBe(true);
    for (const say of ['draw page 2', 'make it rain on page 1', 'add a page', 'publish it']) expect(on(say), say).toBe(false);
    // A panel in focus is enough ("this one, but scarier").
    expect(on('this one, but scarier', { pageId: 'pg_1', panelN: 2 })).toBe(true);
  });

  it('never on a handmade book (its pages are the child’s), and its tools refuse in words there', async () => {
    const { ctx } = await setup(handmade(bookDoc()));
    expect(directToolGroup.when!(ctx, createDirectorTurn({ userText: 'make page 2 panel 1 a close-up' }))).toBe(false);
    expect(directToolGroup.when!(ctx, createDirectorTurn({ userText: 'x', focus: { pageId: 'pg_1', panelN: 2 } }))).toBe(false);
    const turn = createDirectorTurn({ userText: 'Make page 1 panel 2 a close-up' });
    expect(await directPanelTool(ctx, turn).execute({ page: 1, panel: 2, shot: 'close_up', redraw: 'now' })).toBe(HANDMADE_REFUSAL);
    expect(await redrawChangesTool(ctx, turn).execute({})).toBe(HANDMADE_REFUSAL);
    expect(P1(ctx.session.doc).panels[1].shot).toBe('medium');
    expect(ctx.session.doc.gate).toBeNull();
  });

  it('inactive (a book with no panels): the toolset, rules and summary are byte for byte what they were without the group', async () => {
    const { ctx } = await setup({ ...bookDoc(), pages: [] });
    const turn = createDirectorTurn({ userText: 'draw page 2' });
    const withGroup = buildTurnToolset(ctx, turn, toolGroups());
    const without = buildTurnToolset(ctx, turn, toolGroups().filter((g) => g.id !== 'direct'));
    expect(JSON.stringify(withGroup.tools.map((t) => t.spec))).toBe(JSON.stringify(without.tools.map((t) => t.spec)));
    expect(withGroup.promptRules).toEqual(without.promptRules);
    expect(withGroup.summaryLines).toEqual(without.summaryLines);
    // Active: both tools and the one short rule.
    const { ctx: drawnCtx } = await setup();
    const active = buildTurnToolset(drawnCtx, createDirectorTurn({ userText: 'make panel 2 a close-up' }), toolGroups());
    expect(active.tools.map((t) => t.spec.function.name)).toEqual(expect.arrayContaining(['direct_panel', 'redraw_changes']));
    expect(active.promptRules).toContain(DIRECT_RULE);
  });

  it('reads asking now from the person’s words, never the model’s', () => {
    expect(asksRedrawNow('Make panel 2 a low-angle close-up at night')).toBe(true);
    expect(asksRedrawNow('Could you make panel 2 closer?')).toBe(true);
    expect(asksRedrawNow('Try a closer shot on page 3')).toBe(false);
    expect(asksToStage('Try a closer shot on page 3')).toBe(true);
    expect(asksRedrawNow('make it night but don’t redraw yet')).toBe(false);
    expect(asksRedrawNow('make it night, do not redraw yet')).toBe(false);
    expect(DIRECT_HINT_RE.test('give her a big smile')).toBe(true);
    // A price question, a "should I…?" or a "don't spend / never redraw" is never an ask to spend now.
    for (const say of [
      'How much would it cost to redraw my changes?',
      'What would it cost to redraw everything I changed?',
      'Should I redraw my changes?'
    ]) {
      expect(asksRedrawNow(say), say).toBe(false);
      expect(asksAbout(say), say).toBe(true);
    }
    for (const say of [
      "Don't spend anything yet, make page 1 panel 2 a close-up",
      'Don’t spend anything yet, make page 1 panel 2 a close-up',
      'Never redraw anything without asking me. Make page 1 panel 2 a close-up'
    ]) {
      expect(asksRedrawNow(say), say).toBe(false);
      expect(asksToStage(say), say).toBe(true);
    }
    // A polite ask is still an ask; a question beside it that names no change does not undo it.
    expect(asksRedrawNow('Can you make page 1 panel 2 a close-up?')).toBe(true);
    expect(asksRedrawNow('Is panel 2 too wide? Make page 1 panel 2 a close-up.')).toBe(true);
  });
});

describe('direct_panel', () => {
  it('a direct ask redraws ONE panel at once with its cost, saves the plan first, and lands with the Change card', async () => {
    const { session, ctx } = await setup();
    const turn = createDirectorTurn({ userText: 'Make page 1 panel 2 a low-angle close-up at night' });
    const out = String(await directPanelTool(ctx, turn).execute({ page: 1, panel: 2, shot: 'close_up', angle: 'low', mood: 'night', redraw: 'now' }));
    expect(out).toMatch(/^Started drawing .*panel 2 on page 1 \(≈ \$\d/);
    expect(out).toContain('Plan saved first: Close-up on panel 2; From below on panel 2; Night in panel 2.');
    expect(session.doc.gate).toBeNull();
    const panel = P1(session.doc).panels[1];
    expect(panel).toMatchObject({ shot: 'close_up', angle: 'low angle', mood: 'night', userSet: { camera: true, mood: true } });
    await ctx.settled();
    expect(ctx.imagesFake.calls).toHaveLength(1);
    const page = P1(session.doc);
    expect(page.render.change).toMatchObject({ kind: 'direct', panelIds: [panel.id] });
    // The run's own message leads with the chat's Change card for exactly that take.
    const cards = session.doc.conversation.flatMap((m) => m.cards ?? []) as Card[];
    const change = cards.find((c) => c.type === 'change');
    expect(change).toMatchObject({ type: 'change', pageId: page.id, panelIds: [panel.id], path: page.render.asset!.path, parentPath: own('p1') });
  });

  it('a page drawn before this release (parts per panel, no page-wide record) still gets its one-panel redraw, said with what it leaves', async () => {
    const doc = bookDoc();
    const { page: _page, sheets: _sheets, ...older } = doc.pages[0].render.parts!;
    doc.pages[0].render = { ...doc.pages[0].render, parts: older };
    const { session, ctx } = await setup(doc);
    const turn = createDirectorTurn({ userText: 'Make page 1 panel 2 a low-angle close-up' });
    const out = String(await directPanelTool(ctx, turn).execute({ page: 1, panel: 2, shot: 'close_up', angle: 'low', redraw: 'now' }));
    expect(out).toMatch(/^Started drawing .*panel 2 on page 1 \(≈ \$\d/);
    expect(out).toContain('Page 1 stays out of date until it’s redrawn whole: it was drawn before changes were recorded panel by panel.');
    expect(out).not.toMatch(/whole-page redraw/);
    await ctx.settled();
    expect(ctx.imagesFake.calls).toHaveLength(1);
    expect(P1(session.doc).render.change).toMatchObject({ kind: 'direct', panelIds: [P1(session.doc).panels[1].id] });
  });

  it('governed: the start states a share of the allowance, never "$"', async () => {
    const { ctx } = await setup(bookDoc(), { caps: { ...DEFAULT_CAPS } });
    const turn = createDirectorTurn({ userText: 'Make page 1 panel 2 a close-up' });
    const out = String(await directPanelTool(ctx, turn).execute({ page: 1, panel: 2, shot: 'close_up', redraw: 'now' }));
    expect(out).toMatch(/^Started drawing /);
    expect(out).not.toMatch(/\$|¢|cents?\b/);
    await ctx.settled();
  });

  it('"try" stages only: the plan changes for free, the tray item waits with its price, nothing is drawn', async () => {
    const { session, ctx } = await setup();
    const turn = createDirectorTurn({ userText: 'Try a closer shot on page 1 panel 2' });
    const out = String(await directPanelTool(ctx, turn).execute({ page: 1, panel: 2, shot: 'close_up', redraw: 'now' }));
    expect(out).toMatch(/^Close-up on panel 2\. Staged, free: it waits in the Redraw tray \(Redraw panel 2 · ≈ \$/);
    await ctx.settled();
    expect(ctx.imagesFake.calls).toHaveLength(0);
    expect(session.doc.spend.totalUsd).toBe(0);
    expect(P1(session.doc).panels[1].shot).toBe('close_up');
  });

  it('past the big-spend line (or under "always ask") the direct ask waits for one Approve', async () => {
    const doc = bookDoc();
    doc.settings = { ...doc.settings, confirm: 'always' };
    const { session, ctx } = await setup(doc);
    const turn = createDirectorTurn({ userText: 'Make page 1 panel 2 a close-up' });
    await directPanelTool(ctx, turn).execute({ page: 1, panel: 2, shot: 'close_up', redraw: 'now' });
    expect(session.doc.gate?.status).toBe('open');
    expect(session.doc.gate?.action.type).toBe('fix_panel');
    expect(turn.gated).toBe(true);
    expect(ctx.imagesFake.calls).toHaveLength(0);
  });

  it('an untargeted turn cannot change what the person set in the Panel sheet; naming the panel can', async () => {
    const base = bookDoc();
    const set = directEdit(base, { pageId: 'pg_1', panelId: base.pages[0].panels[1].id }, { kind: 'shot', shot: 'wide' });
    if (set.ok === false) throw new Error(set.reason);
    const { session, ctx } = await setup(base);
    session.commit(set.ops, { origin: 'user' });
    const untargeted = createDirectorTurn({ userText: 'make every shot closer' });
    session.directing = { text: untargeted.userText };
    const kept = String(await directPanelTool(ctx, untargeted).execute({ page: 1, panel: 2, shot: 'extreme_close_up' }));
    expect(kept).toMatch(/keeps the camera the person chose in the Panel sheet/);
    expect(P1(session.doc).panels[1].shot).toBe('wide');
    const named = createDirectorTurn({ userText: 'make page 1 panel 2 an extreme close-up' });
    // The turn the session's own guard reads (director.ts sets it per turn): it names the panel, so the change lands.
    session.directing = { text: named.userText };
    await directPanelTool(ctx, named).execute({ page: 1, panel: 2, shot: 'extreme_close_up', redraw: 'stage' });
    expect(P1(session.doc).panels[1].shot).toBe('extreme_close_up');
  });

  it('"don’t spend anything yet" with a change stages it, whatever the model passes', async () => {
    const { session, ctx } = await setup();
    const turn = createDirectorTurn({ userText: "Don't spend anything yet, make page 1 panel 2 a close-up" });
    const out = String(await directPanelTool(ctx, turn).execute({ page: 1, panel: 2, shot: 'close_up', redraw: 'now' }));
    expect(out).toMatch(/^Close-up on panel 2\. Staged, free: it waits in the Redraw tray/);
    expect(session.doc.gate).toBeNull();
    await ctx.settled();
    expect(ctx.imagesFake.calls).toHaveLength(0);
  });

  it('one turn starts ONE direct-ask redraw: a second panel on another page waits for Approve', async () => {
    const { session, ctx } = await setup(bookDoc(2));
    const turn = createDirectorTurn({ userText: 'Make page 1 panel 2 and page 2 panel 1 close-ups' });
    const first = String(await directPanelTool(ctx, turn).execute({ page: 1, panel: 2, shot: 'close_up', redraw: 'now' }));
    expect(first).toMatch(/^Started drawing /);
    const second = String(await directPanelTool(ctx, turn).execute({ page: 2, panel: 1, shot: 'close_up', redraw: 'now' }));
    expect(second).not.toMatch(/^Started drawing /);
    expect(session.doc.gate?.status).toBe('open');
    expect(session.doc.gate?.action.type).toBe('fix_panel');
    expect(turn.gated).toBe(true);
    await ctx.settled();
    expect(ctx.imagesFake.calls).toHaveLength(1);
    // Both plan changes were saved (free) either way.
    expect(P1(session.doc).panels[1].shot).toBe('close_up');
    expect(session.doc.pages[1].panels[0].shot).toBe('close_up');
  });

  it('"On page 1, make panel 2 a close-up" names the panel for the tool AND the session guard: a USER-SET camera changes', async () => {
    const base = bookDoc();
    const set = directEdit(base, { pageId: 'pg_1', panelId: base.pages[0].panels[1].id }, { kind: 'shot', shot: 'wide' });
    if (set.ok === false) throw new Error(set.reason);
    const { session, ctx } = await setup(base);
    session.commit(set.ops, { origin: 'user' });
    const turn = createDirectorTurn({ userText: 'On page 1, make panel 2 a close-up' });
    session.directing = { text: turn.userText };
    const out = String(await directPanelTool(ctx, turn).execute({ page: 1, panel: 2, shot: 'close_up', redraw: 'stage' }));
    expect(P1(session.doc).panels[1].shot).toBe('close_up');
    expect(out).toMatch(/^Close-up on panel 2\. Staged, free/);
  });

  it('the reply says only what the commit changed: a change the session guard kept back is never claimed', async () => {
    const base = bookDoc();
    const set = directEdit(base, { pageId: 'pg_1', panelId: base.pages[0].panels[1].id }, { kind: 'shot', shot: 'wide' });
    if (set.ok === false) throw new Error(set.reason);
    const { session, ctx } = await setup(base);
    session.commit(set.ops, { origin: 'user' });
    // The tool's turn names the panel, but the session's own turn (its last word on every Director commit) does not.
    const turn = createDirectorTurn({ userText: 'make page 1 panel 2 a close-up' });
    session.directing = { text: 'make every shot closer' };
    const out = String(await directPanelTool(ctx, turn).execute({ page: 1, panel: 2, shot: 'close_up', redraw: 'now' }));
    expect(P1(session.doc).panels[1].shot).toBe('wide');
    expect(out).toMatch(/^Nothing changed on panel 2\./);
    expect(out).not.toMatch(/Close-up on panel 2|Started drawing|Saved to the plan/);
    expect(session.doc.gate).toBeNull();
  });

  it('a page that is redrawing keeps its art: the change waits in the tray (never "isn’t drawn yet")', async () => {
    const doc = bookDoc();
    doc.pages[0] = { ...doc.pages[0], render: { ...doc.pages[0].render, status: 'rendering' } };
    const { session, ctx } = await setup(doc);
    const turn = createDirectorTurn({ userText: 'Make page 1 panel 2 a close-up' });
    const out = String(await directPanelTool(ctx, turn).execute({ page: 1, panel: 2, shot: 'close_up', redraw: 'now' }));
    expect(out).toMatch(/^Close-up on panel 2\. Saved to the plan \(free\)\. Page 1 is drawing now, so the change waits in the Redraw tray\./);
    expect(session.doc.gate).toBeNull();
    expect(ctx.imagesFake.calls).toHaveLength(0);
  });

  it('refuses ids outside the vocabulary with the list', async () => {
    const { ctx } = await setup();
    expect(String(await directPanelTool(ctx, createDirectorTurn({ userText: 'x' })).execute({ page: 1, panel: 2, shot: 'dolly_zoom' }))).toMatch(/shot is one of: auto, establishing/);
  });
});

describe('redraw_changes', () => {
  const twoChanges = async () => {
    const doc = bookDoc();
    const { session, ctx } = await setup(doc);
    for (const [panelId, change] of [
      [doc.pages[0].panels[0].id, { kind: 'shot', shot: 'close_up' }],
      [doc.pages[0].panels[1].id, { kind: 'mood', mood: 'night' }]
    ] as const) {
      const edit = directEdit(session.doc, { pageId: 'pg_1', panelId }, change);
      if (edit.ok === false) throw new Error(edit.reason);
      session.commit(edit.ops, { origin: 'user' });
    }
    return { session, ctx };
  };

  it('two jobs start nothing: the reply lists them with prices and a next step opens the tray (its one Approve)', async () => {
    const { session, ctx } = await twoChanges();
    const turn = createDirectorTurn({ userText: 'redraw everything I changed' });
    const out = String(await redrawChangesTool(ctx, turn).execute({}));
    expect(out).toMatch(/^Page 1 changed: panel 1 on page 1 .* · ≈ \$.*; panel 2 on page 1 .* Nothing started/);
    expect(turn.nextSteps).toEqual([{ label: 'See what changed', client: { type: 'open_tab', tab: 'pages' } }]);
    expect(session.doc.gate).toBeNull();
    await ctx.settled();
    expect(ctx.imagesFake.calls).toHaveLength(0);
  });

  it('whole pages changed: the price is the one job the board sells, and a page is never called a panel', async () => {
    const { session, ctx } = await setup(bookDoc(3));
    session.commit([{ op: 'character', id: 'c_maya', patch: { look: { summary: 'Young courier in a long green coat' } } }], { origin: 'user' });
    const offer = changedPagesOffer(session.doc, { byok: false, prices: await priceBookFor(ctx) });
    const turn = createDirectorTurn({ userText: 'redraw everything I changed' });
    const out = String(await redrawChangesTool(ctx, turn).execute({}));
    expect(offer, 'the board sells one job').not.toBeNull();
    expect(out).toContain(`Together ${costFormatterFor(ctx).approx(offer!.usd)}`);
    expect(out).toContain('"Redraw the changed pages" above the pages');
    expect(turn.nextSteps).toEqual([{ label: 'See what changed', client: { type: 'open_tab', tab: 'pages' } }]);
    await ctx.settled();
    expect(ctx.imagesFake.calls).toHaveLength(0);
  });

  it('one job asked for directly starts at once', async () => {
    const doc = bookDoc();
    const { session, ctx } = await setup(doc);
    const edit = directEdit(session.doc, { pageId: 'pg_1', panelId: doc.pages[0].panels[2].id }, { kind: 'shot', shot: 'wide' });
    if (edit.ok === false) throw new Error(edit.reason);
    session.commit(edit.ops, { origin: 'user' });
    const out = String(await redrawChangesTool(ctx, createDirectorTurn({ userText: 'redraw my changes' })).execute({}));
    expect(out).toMatch(/^Started drawing /);
    await ctx.settled();
    expect(ctx.imagesFake.calls).toHaveLength(1);
  });

  it('a price question or a "should I…?" about one job only quotes it: nothing starts and no approval opens', async () => {
    for (const userText of ['How much would it cost to redraw my changes?', 'Should I redraw my changes?']) {
      const doc = bookDoc();
      const { session, ctx } = await setup(doc);
      const edit = directEdit(session.doc, { pageId: 'pg_1', panelId: doc.pages[0].panels[2].id }, { kind: 'shot', shot: 'wide' });
      if (edit.ok === false) throw new Error(edit.reason);
      session.commit(edit.ops, { origin: 'user' });
      const turn = createDirectorTurn({ userText });
      const out = String(await redrawChangesTool(ctx, turn).execute({}));
      expect(out, userText).toMatch(/^1 change waiting: panel 3 on page 1 .* · ≈ \$.*Nothing started/);
      expect(session.doc.gate, userText).toBeNull();
      expect(turn.nextSteps).toEqual([{ label: 'See what changed', client: { type: 'open_tab', tab: 'pages' } }]);
      await ctx.settled();
      expect(ctx.imagesFake.calls, userText).toHaveLength(0);
      expect(session.doc.spend.totalUsd).toBe(0);
    }
  });

  it('nothing waiting says so', async () => {
    const { ctx } = await setup();
    expect(String(await redrawChangesTool(ctx, createDirectorTurn({ userText: 'redraw my changes' })).execute({}))).toMatch(/^Nothing is waiting/);
  });
});

describe('picture questions (ask_user visuals)', () => {
  it('reads shot, mood, pose and face against the vocabulary; an invalid one is dropped', () => {
    const doc = bookDoc();
    expect(optionVisualOf(doc, { kind: 'shot', id: 'close_up', angle: 'low' })).toEqual({ kind: 'shot', shot: 'close_up', angle: 'low' });
    expect(optionVisualOf(doc, { kind: 'shot', shot: 'wide', angle: 'sideways' })).toEqual({ kind: 'shot', shot: 'wide' });
    expect(optionVisualOf(doc, { kind: 'mood', mood: 'night' })).toEqual({ kind: 'mood', mood: 'night' });
    expect(optionVisualOf(doc, { kind: 'pose', id: 'run' })).toEqual({ kind: 'pose', pose: 'run' });
    expect(optionVisualOf(doc, { kind: 'face', face: 'Laughing' })).toEqual({ kind: 'face', face: 'laughing' });
    for (const bad of [{ kind: 'shot', id: 'dolly' }, { kind: 'mood' }, { kind: 'pose', pose: 3 }, { kind: 'face', id: 'smug' }, 'shot']) expect(optionVisualOf(doc, bad)).toBeUndefined();
    expect(pictureVisualOf({ kind: 'shot', id: 'extreme close up' })).toEqual({ kind: 'shot', shot: 'extreme_close_up' });
  });

  it('a stored option card keeps its direction pictures through load', () => {
    const doc = bookDoc();
    doc.conversation = [
      {
        id: 'm1', role: 'assistant', text: 'Closer or wider?', at: 1,
        cards: [{ type: 'options', id: 'c1', question: 'Closer or wider?', choices: [{ id: 'o1', label: 'Closer', visual: { kind: 'shot', shot: 'close_up' } }, { id: 'o2', label: 'Wider', visual: { kind: 'shot', shot: 'wide' } }] }]
      }
    ];
    const loaded = normalizeDoc(JSON.parse(JSON.stringify(doc)));
    const card = loaded.conversation[0].cards![0] as Extract<Card, { type: 'options' }>;
    expect(card.choices.map((c) => c.visual)).toEqual([{ kind: 'shot', shot: 'close_up' }, { kind: 'shot', shot: 'wide' }]);
  });
});

describe('the chat Change card', () => {
  it('is made only for a directed take on the page, normalizes, and settles once passed', () => {
    const doc = bookDoc();
    const page = doc.pages[0];
    expect(changeCardOf(doc, page.id, page.panels[1].id, 'card_1')).toBeUndefined();
    page.render = { ...page.render, asset: drawn('p1b'), parentPath: own('p1'), change: { kind: 'direct', panelIds: [page.panels[1].id], picks: ['shot:close_up'] } };
    const card = changeCardOf(doc, page.id, page.panels[1].id, 'card_1')!;
    expect(card).toEqual({ type: 'change', id: 'card_1', pageId: page.id, panelIds: [page.panels[1].id], path: own('p1b'), parentPath: own('p1') });
    expect(normalizeChangeCard(card)).toEqual(card);
    expect(normalizeChangeCard({ ...card, path: '' })).toBeUndefined();
    doc.conversation = [
      { id: 'm1', role: 'assistant', text: 'Panel 2 on page 1 is ready.', at: 1, cards: [card] },
      { id: 'm2', role: 'user', text: 'thanks', at: 2 }
    ];
    expect(cardSettle(doc, 0, card)).toMatchObject({ state: 'settled' });
  });
});
