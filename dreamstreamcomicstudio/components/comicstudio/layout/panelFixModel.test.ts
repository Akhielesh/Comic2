// Fix one panel, the client's reading (docs/features/pro-edit.md § Fix one panel): what a panel's quick fixes show
// from the doc and the one fix in hand, how a run follows the doc (landed, seen drawing, an Approve declined), and
// what an act outcome does to it. Pure; synthetic docs only.
import { afterEach, describe, expect, it } from 'vitest';
import type { ComicDoc, Gate, Page } from '../../../shared/comic/doc';
import type { StudioActOutcome } from '../types';
import { makeSampleDoc } from '../board/__fixtures__/sampleDoc';
import {
  __resetPanelFixRuns,
  advancePanelFixRun,
  offersChips,
  panelFixBlocker,
  panelFixKey,
  panelFixRunOf,
  panelFixView,
  rememberPanelFixRun,
  settlePanelFixRun,
  type PanelFixRun
} from './panelFixModel';

const BOXES = [
  { x: 0, y: 0, w: 1, h: 0.5 },
  { x: 0, y: 0.5, w: 0.5, h: 0.5 },
  { x: 0.5, y: 0.5, w: 0.5, h: 0.5 }
];
const FROM = 'u/proj/pages/p1.png';
const NEW = 'u/proj/pages/p1-fix.png';
const PAGE = 'pg_1';
const PANEL = 'pg_1_p2';

/** Page 1 drawn, its three panels confirmed by the person (user cuts): every panel has checked edges. */
const drawnDoc = (mutate?: (page: Page, doc: ComicDoc) => void): ComicDoc =>
  makeSampleDoc((d) => {
    const p = d.pages[0];
    p.render = { ...p.render, cuts: { status: 'ok', by: 'user', at: 1, cuts: p.panels.map((panel, i) => ({ panelId: panel.id, drawn: i + 1, box: BOXES[i], conf: 1 })) } };
    mutate?.(p, d);
  });

const sent = (extra: Partial<PanelFixRun> = {}): PanelFixRun => ({ fixId: 'hands', from: FROM, usd: 0.04, errorBefore: undefined, updatedBefore: drawnDoc().pages[0].render.updatedAt, ...extra });
const outcome = (o: Partial<StudioActOutcome>): StudioActOutcome => ({ ok: true, aborted: false, retryable: false, gated: false, ...o });
const fixGate = (status: Gate['status'] = 'open'): Gate => ({
  id: 'g1',
  action: { type: 'fix_panel', pageId: PAGE, panelId: PANEL, mode: 'fix', instruction: 'Fix the hands', quotedUsd: 0.04 },
  title: 'Fix panel 2 on page 1?',
  summary: '',
  estimateUsd: 0.05,
  imageCount: 1,
  model: 'm',
  createdAt: 1,
  status,
  reason: 'redraw'
});

afterEach(() => __resetPanelFixRuns());

describe('panelFixView with nothing in hand', () => {
  it('a drawn panel with checked edges offers the chips', () => {
    const view = panelFixView(drawnDoc(), PAGE, PANEL, null);
    expect(view).toEqual({ kind: 'ready' });
    expect(offersChips(view)).toBe(true);
  });

  it('one quiet line, never chips: no checked edges (the editor’s own reason), not drawn, drawing, a blocked take, gone', () => {
    const noEdges = makeSampleDoc();
    expect(panelFixView(noEdges, PAGE, PANEL, null)).toEqual({ kind: 'unavailable', line: 'This panel has no verified rectangular boundary yet. Mark an area inside the panel to edit it safely.' });
    expect(panelFixView(drawnDoc(), 'pg_2', 'pg_2_p2', null)).toEqual({ kind: 'unavailable', line: "Page 2 isn't drawn yet. Draw it first, then fix a panel." });
    const busy = drawnDoc((p) => (p.render = { ...p.render, status: 'rendering' }));
    expect(panelFixView(busy, PAGE, PANEL, null)).toEqual({ kind: 'unavailable', line: "Page 1 is being drawn. Fix a panel when it's done." });
    const blocked = drawnDoc((p) => (p.render = { ...p.render, asset: { ...p.render.asset!, safety: { assessed: 'X', at: 1 } } }));
    expect(panelFixView(blocked, PAGE, PANEL, null)).toEqual({ kind: 'unavailable', line: "Page 1's current take didn't pass the content check, so a panel can't be fixed. Redraw the page safer instead." });
    expect(panelFixView(drawnDoc(), PAGE, 'nope', null)).toEqual({ kind: 'unavailable', line: 'That panel is no longer on the page.' });
    expect(offersChips({ kind: 'unavailable', line: 'x' })).toBe(false);
  });

  it('panelFixBlocker speaks the server’s words (actions/panelFix.ts fixPanelProblem)', () => {
    const doc = drawnDoc((p) => (p.panels[1] = { ...p.panels[1], frame: { locked: true } as never }));
    expect(panelFixBlocker(doc.pages[0], doc.pages[0].panels[1])).toBe('Panel 2 is locked. Unlock it before editing its art.');
  });
});

describe('a fix in hand follows the doc', () => {
  it('sent → fixing; drawing → fixing (seen); a new version made from the start → landed', () => {
    const doc = drawnDoc();
    let run: PanelFixRun | null = sent();
    expect(panelFixView(doc, PAGE, PANEL, run)).toEqual({ kind: 'fixing' });

    const drawing = drawnDoc((p) => (p.render = { ...p.render, status: 'rendering' }));
    run = advancePanelFixRun(drawing, PAGE, PANEL, run);
    expect(run).toMatchObject({ sawBusy: true });
    expect(panelFixView(drawing, PAGE, PANEL, run)).toEqual({ kind: 'fixing' });

    const landed = drawnDoc((p) => (p.render = { ...p.render, status: 'ready', asset: { ...p.render.asset!, path: NEW }, origin: 'edit', parentPath: FROM }));
    expect(panelFixView(landed, PAGE, PANEL, run)).toEqual({ kind: 'landed' });
    run = advancePanelFixRun(landed, PAGE, PANEL, run);
    expect(run).toMatchObject({ landed: NEW });
    // Nothing changed: the same object (no state update).
    expect(advancePanelFixRun(landed, PAGE, PANEL, run)).toBe(run);
  });

  it('Undo: the earlier take back reads "undone" (chips again); the page moving on drops the run', () => {
    const run: PanelFixRun = sent({ landed: NEW, undone: true });
    const back = drawnDoc();
    expect(panelFixView(back, PAGE, PANEL, run)).toEqual({ kind: 'undone' });
    expect(offersChips({ kind: 'undone' })).toBe(true);
    expect(advancePanelFixRun(back, PAGE, PANEL, run)).toBe(run);
    // Undo still on its way: the fix is still current.
    const stillNew = drawnDoc((p) => (p.render = { ...p.render, asset: { ...p.render.asset!, path: NEW }, parentPath: FROM }));
    expect(panelFixView(stillNew, PAGE, PANEL, run)).toEqual({ kind: 'landed' });
    // Something else replaced the drawing: the run no longer speaks for the page.
    const other = drawnDoc((p) => (p.render = { ...p.render, asset: { ...p.render.asset!, path: 'u/proj/pages/p1-other.png' } }));
    expect(advancePanelFixRun(other, PAGE, PANEL, run)).toBeNull();
    expect(panelFixView(other, PAGE, PANEL, run)).toEqual({ kind: 'ready' });
  });

  it('a failure is the page’s new error; seen drawing and done with nothing new says so; an old error is not a failure', () => {
    const failed = drawnDoc((p) => (p.render = { ...p.render, error: 'Panel 2 on page 1 was drawn but couldn’t be put into the page. Nothing on the page changed — please try again.', updatedAt: 99 }));
    expect(panelFixView(failed, PAGE, PANEL, sent())).toEqual({ kind: 'failed', line: 'Panel 2 on page 1 was drawn but couldn’t be put into the page. Nothing on the page changed — please try again.' });
    expect(offersChips({ kind: 'failed', line: '' })).toBe(true);
    expect(panelFixView(drawnDoc(), PAGE, PANEL, sent({ sawBusy: true }))).toEqual({ kind: 'failed', line: "Panel 2 didn't change. Nothing on the page moved; you can try again." });
    const old = drawnDoc((p) => (p.render = { ...p.render, error: 'An older failure.' }));
    expect(panelFixView(old, PAGE, PANEL, sent({ errorBefore: 'An older failure.', updatedBefore: old.pages[0].render.updatedAt }))).toEqual({ kind: 'fixing' });
  });

  it('its Approve open → gated; declined with nothing drawn → the run is dropped and the chips come back; approved → it draws', () => {
    const gated = sent({ gated: true });
    const open = drawnDoc((_p, d) => (d.gate = fixGate('open')));
    expect(panelFixView(open, PAGE, PANEL, gated)).toEqual({ kind: 'gated' });
    expect(advancePanelFixRun(open, PAGE, PANEL, gated)).toBe(gated);
    const declined = drawnDoc((_p, d) => (d.gate = fixGate('declined')));
    expect(panelFixView(declined, PAGE, PANEL, gated)).toEqual({ kind: 'ready' });
    expect(advancePanelFixRun(declined, PAGE, PANEL, gated)).toBeNull();
    // Approved: kept (the page goes busy next, and "Panel 2 fixed" with Undo follows); the chips meanwhile, so a refusal
    // at Approve never leaves them stuck.
    const approvedIdle = drawnDoc((_p, d) => (d.gate = fixGate('approved')));
    expect(advancePanelFixRun(approvedIdle, PAGE, PANEL, gated)).toBe(gated);
    expect(panelFixView(approvedIdle, PAGE, PANEL, gated)).toEqual({ kind: 'ready' });
    const approved = drawnDoc((p, d) => {
      d.gate = fixGate('approved');
      p.render = { ...p.render, status: 'queued' };
    });
    expect(panelFixView(approved, PAGE, PANEL, gated)).toEqual({ kind: 'fixing' });
    const drew = advancePanelFixRun(approved, PAGE, PANEL, gated);
    expect(drew).toMatchObject({ sawBusy: true });
    const landed = drawnDoc((p, d) => {
      d.gate = fixGate('approved');
      p.render = { ...p.render, asset: { ...p.render.asset!, path: NEW }, parentPath: FROM, origin: 'edit' };
    });
    expect(advancePanelFixRun(landed, PAGE, PANEL, drew)).toMatchObject({ landed: NEW, gated: false });
    // Another panel's Approve is not ours.
    const otherGate = drawnDoc((_p, d) => (d.gate = { ...fixGate('open'), action: { ...(fixGate().action as object), panelId: 'pg_1_p3' } as Gate['action'] }));
    expect(panelFixView(otherGate, PAGE, PANEL, sent())).toEqual({ kind: 'fixing' });
  });

  it('landed, then the page draws something else (panel 3’s fix): the one busy line, no chips and no Undo until it is done', () => {
    const run = sent({ landed: NEW });
    const drawingAgain = drawnDoc((p) => (p.render = { ...p.render, status: 'rendering', asset: { ...p.render.asset!, path: NEW }, parentPath: FROM }));
    const view = panelFixView(drawingAgain, PAGE, PANEL, run);
    expect(view).toEqual({ kind: 'unavailable', line: "Page 1 is being drawn. Fix a panel when it's done." });
    expect(offersChips(view)).toBe(false);
    // The run is kept while its drawing is still the page's: "Panel 2 fixed" with Undo comes back once the page is idle.
    expect(advancePanelFixRun(drawingAgain, PAGE, PANEL, run)).toBe(run);
    const idle = drawnDoc((p) => (p.render = { ...p.render, asset: { ...p.render.asset!, path: NEW }, parentPath: FROM }));
    expect(panelFixView(idle, PAGE, PANEL, run)).toEqual({ kind: 'landed' });
  });

  it('stopped while nobody watched (the sheet closed): the page is back on its drawing with a new time, so "didn’t change", not "fixing" for good', () => {
    const run = sent();
    // Never seen drawing (the component was unmounted), no error: the Stop put the earlier render back with a new time.
    const restored = drawnDoc((p) => (p.render = { ...p.render, updatedAt: (p.render.updatedAt ?? 0) + 5000 }));
    const line = "Panel 2 didn't change. Nothing on the page moved; you can try again.";
    expect(panelFixView(restored, PAGE, PANEL, run)).toEqual({ kind: 'failed', line });
    expect(advancePanelFixRun(restored, PAGE, PANEL, run)).toMatchObject({ error: line, over: true });
    // Untouched since it was sent (on its way to the queue): still fixing.
    expect(panelFixView(drawnDoc(), PAGE, PANEL, run)).toEqual({ kind: 'fixing' });
    expect(advancePanelFixRun(drawnDoc(), PAGE, PANEL, run)).toBe(run);
  });

  it('a fix that is over never reads a later drawing as its own; a connection error still lets the doc say it landed', () => {
    const over = sent({ error: 'Your balance is too low for this fix.', over: true });
    expect(panelFixView(drawnDoc(), PAGE, PANEL, over)).toEqual({ kind: 'failed', line: 'Your balance is too low for this fix.' });
    expect(advancePanelFixRun(drawnDoc(), PAGE, PANEL, over)).toBe(over);
    // Panel 3's fix draws from the same start, then lands with the same parent: not panel 2's.
    const busy = drawnDoc((p) => (p.render = { ...p.render, status: 'rendering', updatedAt: 7 }));
    expect(panelFixView(busy, PAGE, PANEL, over)).toEqual({ kind: 'unavailable', line: "Page 1 is being drawn. Fix a panel when it's done." });
    expect(advancePanelFixRun(busy, PAGE, PANEL, over)).toBe(over);
    const other = drawnDoc((p) => (p.render = { ...p.render, asset: { ...p.render.asset!, path: NEW }, parentPath: FROM, origin: 'edit', updatedAt: 8 }));
    expect(panelFixView(other, PAGE, PANEL, over)).toEqual({ kind: 'ready' });
    expect(advancePanelFixRun(other, PAGE, PANEL, over)).toBeNull();
    // A lost connection (retryable, not over): its words, and the fix it may still have started can still land as ours.
    const lost = sent({ error: 'The connection dropped.' });
    expect(panelFixView(drawnDoc(), PAGE, PANEL, lost)).toEqual({ kind: 'failed', line: 'The connection dropped.' });
    expect(advancePanelFixRun(busy, PAGE, PANEL, lost)).toMatchObject({ sawBusy: true, error: undefined });
    expect(panelFixView(other, PAGE, PANEL, lost)).toEqual({ kind: 'landed' });
  });
});

describe('settlePanelFixRun: what the act said', () => {
  it('skipped drops it; gated marks it; refused keeps the words; started (or a void controller) keeps it', () => {
    const run = sent();
    expect(settlePanelFixRun(run, outcome({ skipped: true }))).toBeNull();
    expect(settlePanelFixRun(run, outcome({ gated: true }))).toMatchObject({ gated: true });
    expect(settlePanelFixRun(run, outcome({ ok: false, error: 'Your balance is too low for this fix.' }))).toMatchObject({ error: 'Your balance is too low for this fix.' });
    expect(settlePanelFixRun(run, outcome({ ok: false }))).toMatchObject({ error: 'That fix didn’t start. Nothing was drawn.' });
    // The route's refusal (fix_panel's done carries `refused`) or an error a retry would not change: over for sure.
    expect(settlePanelFixRun(run, outcome({ ok: false, error: 'Your balance is too low for this fix.', code: 'BILLING_DENIED', refused: true }))).toMatchObject({ over: true });
    expect(settlePanelFixRun(run, outcome({ ok: false, error: 'Not allowed.', retryable: false }))).toMatchObject({ over: true });
    // A dropped connection: its words, not over (the doc may still show it drawing and landing).
    expect(settlePanelFixRun(run, outcome({ ok: false, error: 'The connection dropped.', retryable: true }))).not.toHaveProperty('over');
    expect(settlePanelFixRun(run, outcome({ ok: false, aborted: true }))).toBe(run);
    expect(settlePanelFixRun(run, outcome({}))).toBe(run);
    expect(settlePanelFixRun(run, null)).toBe(run);
  });
});

describe('the fix in hand is remembered per comic, page and panel', () => {
  it('remember, read, forget', () => {
    const key = panelFixKey('proj', PAGE, PANEL);
    expect(panelFixRunOf(key)).toBeNull();
    rememberPanelFixRun(key, sent());
    expect(panelFixRunOf(key)).toMatchObject({ from: FROM });
    expect(panelFixRunOf(panelFixKey('proj', PAGE, 'pg_1_p3'))).toBeNull();
    rememberPanelFixRun(key, null);
    expect(panelFixRunOf(key)).toBeNull();
  });
});
