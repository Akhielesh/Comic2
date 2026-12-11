// VIS-2: the Redraw tray, light filters and the undo of what the server commits for the person (synthetic comic only).

import { describe, expect, it } from 'vitest';
import { createEmptyDoc, emptyRender, pageSpecHash, type Character, type ComicDoc, type Page } from '../doc';
import { applyOps, CLIENT_PATCHABLE_OPS, type DocOp } from '../ops';
import { partsOf } from '../parts';
import { staleReasons } from '../anchors';
import { estimateDocJobs, quoteRenderPages } from '../plan';
import { panelFixJobs } from '../panelFix';
import { inverseOps, undoOfCommit, PAID_TAKE_UNDO_NOTE } from '../undo';
import { directEdit, type DirectChange } from './ops';
import { LIGHT_FILTERS, isLightLayer, lightFilterOps, lightLandedOps, lightLayersOn } from './light';
import { MOODS } from './vocab';
import { itemAction, itemWhy, keepOldDrawingOps, panelJobUsd, redrawTray, trayApproveReason, trayLine, trayRunPlan, type RevertEntry } from './tray';
import { DIRECTED_CHECK_EXTRA_USD } from '../models';

const person = (id: string, name: string): Character => ({ id, name, tier: 'lead', look: { summary: `${name}, a test person.` }, refs: [], sheet: emptyRender() });
const BOX = (i: number) => ({ x: (i % 2) * 0.5 + 0.01, y: Math.floor(i / 2) * 0.5 + 0.01, w: 0.48, h: 0.48 });

/** One drawn page of four panels with checked edges, current (parts and spec hash stamped). */
const drawnDoc = (pages = 1): ComicDoc => {
  const doc = createEmptyDoc('proj_tray_test', 'Tray Test', 1_700_000_000_000);
  doc.cast = [person('c_a', 'Ada'), person('c_b', 'Bo')];
  doc.pages = Array.from({ length: pages }, (_, pi): Page => {
    const page: Page = {
      id: `pg_${pi + 1}`,
      n: pi + 1,
      summary: 'A test page.',
      layout: 'Two rows of two panels.',
      panels: [0, 1, 2, 3].map((i) => ({ id: `pn_${pi + 1}_${i + 1}`, n: i + 1, size: 'medium', shot: 'medium', action: `Moment ${i + 1}.`, castIds: ['c_a'], lines: [] })),
      render: emptyRender(),
      balloons: []
    };
    page.render = {
      ...emptyRender(),
      status: 'ready',
      asset: { path: `test/page-${pi + 1}.png`, source: 'generated', at: 1, w: 600, h: 900 },
      cuts: { status: 'ok', by: 'user', at: 1, cuts: page.panels.map((p, i) => ({ panelId: p.id, drawn: i + 1, box: BOX(i), conf: 1 })) }
    };
    return page;
  });
  for (const page of doc.pages) page.render = { ...page.render, parts: partsOf(doc, page), specHash: pageSpecHash(doc, page) };
  return doc;
};

/** Apply picks the way the Panel sheet does (one patch each), keeping each edit's forward and inverse. */
const pick = (doc: ComicDoc, pageId: string, panelId: string, changes: DirectChange[], log: RevertEntry[] = []): ComicDoc => {
  let cur = doc;
  for (const change of changes) {
    const edit = directEdit(cur, { pageId, panelId }, change);
    if (edit.ok === false) throw new Error(edit.reason);
    log.push({ forward: edit.ops, inverse: edit.undo });
    cur = applyOps(cur, edit.ops);
  }
  return cur;
};

const o = { byok: true };

describe('redrawTray (VIS-2)', () => {
  it('a current comic has nothing waiting', () => {
    const tray = redrawTray(drawnDoc(), o);
    expect(tray.items).toEqual([]);
    expect(tray.changes).toBe(0);
  });

  it('three changes on one panel are ONE panel job, quoted from the shared panel-fix list', () => {
    const doc = pick(drawnDoc(), 'pg_1', 'pn_1_2', [{ kind: 'shot', shot: 'close_up' }, { kind: 'mood', mood: 'night' }, { kind: 'face', castId: 'c_a', face: 'laughing' }]);
    const tray = redrawTray(doc, o);
    expect(tray.items).toHaveLength(1);
    const item = tray.items[0];
    expect(item.kind).toBe('panel');
    expect(item.changes).toBe(3);
    expect(item.reasons).toEqual(['Panel 2: the shot, the mood, the direction']);
    expect(item.action.type).toBe('fix_panel');
    if (item.action.type !== 'fix_panel') return;
    expect(item.action.mode).toBe('redraw');
    expect(item.action.picks).toEqual(expect.arrayContaining(['shot:close_up', 'mood:night', 'face:laughing']));
    const quote = estimateDocJobs(doc, panelFixJobs(), { byok: true, directedCheck: true }).usd;
    expect(item.usd).toBe(quote);
    expect(item.action.quotedUsd).toBe(quote);
    expect(tray.usd).toBe(quote);
    expect(trayLine(tray)).toBe('3 changes waiting · page 1');
  });

  it('three changed panels become one page job only when the page is cheaper', () => {
    let doc = drawnDoc();
    for (const id of ['pn_1_1', 'pn_1_2', 'pn_1_3']) doc = pick(doc, 'pg_1', id, [{ kind: 'shot', shot: 'wide' }]);
    const tray = redrawTray(doc, o);
    const panel = estimateDocJobs(doc, panelFixJobs(), { byok: true, directedCheck: true }).usd;
    const page = quoteRenderPages(doc, { pageIds: ['pg_1'], force: true, byok: true, tier: doc.settings.quality }).usd;
    if (page < 3 * panel) {
      expect(tray.items).toHaveLength(1);
      expect(tray.items[0]).toMatchObject({ kind: 'page', why: 'cheaper', usd: page, panelNs: [1, 2, 3] });
      expect(tray.items[0].action).toMatchObject({ type: 'render_pages', pageIds: ['pg_1'], force: true, quotedUsd: page });
      expect(itemAction(tray.items[0])).toBe('Redraw page 1');
    } else {
      expect(tray.items.map((i) => i.kind)).toEqual(['panel', 'panel', 'panel']);
    }
    // Two changed panels always stay two panel jobs.
    const two = redrawTray(pick(drawnDoc(), 'pg_1', 'pn_1_1', [{ kind: 'shot', shot: 'wide' }]), o);
    expect(two.items.every((i) => i.kind === 'panel')).toBe(true);
  });

  it('a changed panel without checked edges makes the page one job; a drawing page waits', () => {
    let doc = pick(drawnDoc(), 'pg_1', 'pn_1_2', [{ kind: 'shot', shot: 'close_up' }]);
    doc = { ...doc, pages: doc.pages.map((p) => ({ ...p, render: { ...p.render, cuts: undefined } })) };
    expect(redrawTray(doc, o).items[0]).toMatchObject({ kind: 'page', why: 'unchecked' });
    const busy = { ...doc, pages: doc.pages.map((p) => ({ ...p, render: { ...p.render, status: 'rendering' as const } })) };
    const tray = redrawTray(busy, o);
    expect(tray.items).toEqual([]);
    expect(tray.busy).toEqual([{ pageId: 'pg_1', n: 1 }]);
  });

  it('a page drawn before parts were recorded is one page job when out of date', () => {
    const doc = drawnDoc();
    const legacy = { ...doc, pages: doc.pages.map((p) => ({ ...p, render: { ...p.render, parts: undefined } })) };
    const changed = pick(legacy, 'pg_1', 'pn_1_2', [{ kind: 'shot', shot: 'close_up' }]);
    expect(redrawTray(changed, o).items[0]).toMatchObject({ kind: 'page', why: 'legacy', reasons: ['Page 1 changed since it was drawn'] });
  });

  it('a page drawn before the page-wide record (parts per panel, no `page`) gets its panel job, and says the page stays out of date', () => {
    const doc = drawnDoc();
    const older = { ...doc, pages: doc.pages.map((p) => { const { page: _p, sheets: _s, ...parts } = p.render.parts!; return { ...p, render: { ...p.render, parts } }; }) };
    const changed = pick(older, 'pg_1', 'pn_1_2', [{ kind: 'shot', shot: 'close_up' }]);
    const tray = redrawTray(changed, o);
    expect(tray.items).toHaveLength(1);
    const item = tray.items[0];
    expect(item).toMatchObject({ kind: 'panel', pageStays: true, reasons: ['Panel 2: the shot'] });
    expect(item.action).toMatchObject({ type: 'fix_panel', panelId: 'pn_1_2', mode: 'redraw', picks: expect.arrayContaining(['shot:close_up']) });
    expect(itemWhy(item)).toBe('Drawn before changes were recorded panel by panel, so page 1 stays out of date until it’s redrawn whole.');
    expect(itemAction(item)).toBe('Redraw panel 2');
    // A page with the page-wide record says nothing more.
    expect(itemWhy(redrawTray(pick(drawnDoc(), 'pg_1', 'pn_1_2', [{ kind: 'shot', shot: 'close_up' }]), o).items[0])).toBeNull();
  });

  it('a panel job that draws the picks is priced with the longer page check (owner decision 15), as the server re-quotes it', () => {
    const doc = pick(drawnDoc(), 'pg_1', 'pn_1_2', [{ kind: 'shot', shot: 'close_up' }]);
    const item = redrawTray(doc, o).items[0];
    const plain = estimateDocJobs(doc, panelFixJobs(), { byok: true }).usd;
    const directed = estimateDocJobs(doc, panelFixJobs(), { byok: true, directedCheck: true }).usd;
    expect(directed).toBeCloseTo(plain + DIRECTED_CHECK_EXTRA_USD, 4);
    expect(item.usd).toBe(directed);
    expect(panelJobUsd(doc, o, true)).toBe(directed);
    expect(panelJobUsd(doc, o)).toBe(plain);
  });

  it('counts pages and filters to one page for the editor', () => {
    let doc = drawnDoc(3);
    doc = pick(doc, 'pg_1', 'pn_1_1', [{ kind: 'shot', shot: 'wide' }]);
    doc = pick(doc, 'pg_3', 'pn_3_4', [{ kind: 'mood', mood: 'fog' }]);
    const tray = redrawTray(doc, o);
    expect(trayLine(tray)).toBe('2 changes waiting · pages 1 and 3');
    expect(redrawTray(doc, { ...o, pageIds: ['pg_3'] }).items.map((i) => i.pageId)).toEqual(['pg_3']);
  });

  it('a partial redraw leaves exactly the remaining reasons (the next tray is the rest)', () => {
    let doc = pick(drawnDoc(), 'pg_1', 'pn_1_1', [{ kind: 'shot', shot: 'wide' }]);
    doc = pick(doc, 'pg_1', 'pn_1_4', [{ kind: 'mood', mood: 'storm' }]);
    // Panel 1's redraw landed: only its entry of the parts is current again (VIS-1's panel-scoped record).
    const page = doc.pages[0];
    const now = partsOf(doc, page).panels!;
    const parts = { ...page.render.parts!, panels: { ...page.render.parts!.panels, pn_1_1: now.pn_1_1 } };
    const landed = { ...doc, pages: [{ ...page, render: { ...page.render, parts } }] };
    const tray = redrawTray(landed, o);
    expect(tray.items.map((i) => i.id)).toEqual(['pg_1:pn_1_4']);
    expect(tray.items[0].reasons).toEqual(['Panel 4: the mood']);
  });
});

describe('Redraw all approval (VIS-2)', () => {
  const doc = drawnDoc();
  it('two or more jobs, the big-spend line and confirm always each ask once', () => {
    expect(trayApproveReason(doc, [{ usd: 0.05 }], false)).toBeNull();
    expect(trayApproveReason(doc, [{ usd: 0.05 }, { usd: 0.05 }], false)).toBe('several');
    expect(trayApproveReason({ ...doc, settings: { ...doc.settings, confirm: 'always' } }, [{ usd: 0.05 }], false)).toBe('always');
    expect(trayApproveReason({ ...doc, settings: { ...doc.settings, bigSpendUsd: 0.04 } }, [{ usd: 0.05 }], false)).toBe('big');
    // A governed person's stored "never ask" reads as 'big' (never no approval at all).
    expect(trayApproveReason({ ...doc, settings: { ...doc.settings, confirm: 'never', bigSpendUsd: 0.04 } }, [{ usd: 0.05 }], true)).toBe('big');
    expect(trayApproveReason({ ...doc, settings: { ...doc.settings, confirm: 'never', bigSpendUsd: 0.04 } }, [{ usd: 0.05 }], false)).toBeNull();
  });

  it('the budget is the server’s gate: the tray approves only what fits, so no job is asked about twice', () => {
    const items = [{ id: 'a', usd: 0.05 }, { id: 'b', usd: 0.05 }, { id: 'c', usd: 0.05 }];
    const budgeted = (spent: number) => ({ ...doc, settings: { ...doc.settings, budgetUsd: 1 }, spend: { ...doc.spend, totalUsd: spent } });
    // Everything fits: one Approve for the run.
    expect(trayRunPlan(budgeted(0.5), items, false)).toEqual({ ids: ['a', 'b', 'c'], usd: 0.15, reason: 'several', overBudget: 0, budgetGate: false });
    // Two fit: the tray approves those two; the third waits (it would cross the budget).
    expect(trayRunPlan(budgeted(0.9), items, false)).toEqual({ ids: ['a', 'b'], usd: 0.1, reason: 'several', overBudget: 1, budgetGate: false });
    // One fits: it starts at once (a one-job run asks nothing more than a single tap).
    expect(trayRunPlan(budgeted(0.93), items, false)).toEqual({ ids: ['a'], usd: 0.05, reason: null, overBudget: 2, budgetGate: false });
    // None fits: the first goes alone, with no Approve in the tray; the server's budget gate asks once, in the chat.
    expect(trayRunPlan(budgeted(0.98), items, false)).toEqual({ ids: ['a'], usd: 0.05, reason: null, overBudget: 2, budgetGate: true });
    // No budget set: the whole run.
    expect(trayRunPlan(doc, items, false).ids).toEqual(['a', 'b', 'c']);
  });
});

describe('Keep the old drawing (VIS-2)', () => {
  it('reverts this visit’s picks on the panel exactly, and the page reads current again', () => {
    const log: RevertEntry[] = [];
    let doc = pick(drawnDoc(), 'pg_1', 'pn_1_2', [{ kind: 'shot', shot: 'close_up' }, { kind: 'mood', mood: 'night' }], log);
    doc = pick(doc, 'pg_1', 'pn_1_3', [{ kind: 'shot', shot: 'wide' }], log);
    const item = redrawTray(doc, o).items.find((i) => i.panelIds[0] === 'pn_1_2')!;
    const ops = keepOldDrawingOps(doc, item, log)!;
    expect(ops).not.toBeNull();
    expect(ops.every((op) => CLIENT_PATCHABLE_OPS.has(op.op))).toBe(true);
    const kept = applyOps(doc, ops);
    const reasons = staleReasons(kept, kept.pages[0]);
    expect(reasons.map((r) => r.panelId)).toEqual(['pn_1_3']);
    expect(lightLayersOn(kept.pages[0], 'pn_1_2')).toEqual([]);
  });

  it('is not offered for changes made before this visit', () => {
    const doc = pick(drawnDoc(), 'pg_1', 'pn_1_2', [{ kind: 'shot', shot: 'close_up' }]);
    const item = redrawTray(doc, o).items[0];
    expect(keepOldDrawingOps(doc, item, [])).toBeNull();
  });
});

describe('light filters (VIS-2)', () => {
  it('every vocabulary light has a recipe', () => {
    for (const m of MOODS) expect(LIGHT_FILTERS[m.id]).toBeTruthy();
  });

  it('a Mood pick on a drawn panel lays one named, clipped filter in the same edit, and Auto takes it away', () => {
    const doc = drawnDoc();
    const edit = directEdit(doc, { pageId: 'pg_1', panelId: 'pn_1_2' }, { kind: 'mood', mood: 'night' });
    if (edit.ok === false) throw new Error(edit.reason);
    const layerOps = edit.ops.filter((op) => op.op === 'layer');
    expect(layerOps).toHaveLength(1);
    const lit = applyOps(doc, edit.ops);
    const [layer] = lightLayersOn(lit.pages[0], 'pn_1_2');
    expect(layer).toMatchObject({ kind: 'shape', name: 'Light: Night', clip: 'pn_1_2', blend: LIGHT_FILTERS.night.blend, opacity: LIGHT_FILTERS.night.opacity });
    expect(isLightLayer(layer)).toBe(true);
    // One Undo puts the plan and the drawing's overlays back: no filter, nothing out of date.
    const undone = applyOps(lit, edit.undo);
    expect(partsOf(undone, undone.pages[0]).panels).toEqual(partsOf(doc, doc.pages[0]).panels);
    expect(undone.pages[0].panels.map((p) => p.userSet)).toEqual(doc.pages[0].panels.map((p) => p.userSet));
    expect(lightLayersOn(undone.pages[0])).toEqual([]);
    expect(staleReasons(undone, undone.pages[0])).toEqual([]);
    // A second light re-tints the same filter (one per panel).
    const again = directEdit(lit, { pageId: 'pg_1', panelId: 'pn_1_2' }, { kind: 'mood', mood: 'fog' });
    if (again.ok === false) throw new Error(again.reason);
    const fogged = applyOps(lit, again.ops);
    expect(lightLayersOn(fogged.pages[0], 'pn_1_2')).toEqual([expect.objectContaining({ id: layer.id, name: 'Light: Fog' })]);
    const auto = directEdit(fogged, { pageId: 'pg_1', panelId: 'pn_1_2' }, { kind: 'mood', mood: 'auto' });
    if (auto.ok === false) throw new Error(auto.reason);
    expect(lightLayersOn(applyOps(fogged, auto.ops).pages[0])).toEqual([]);
  });

  it('a page-wide light lays no filter on a panel the pick did not change (its drawing may already be in that light)', () => {
    // Panel 2 was set to Night and redrawn in it: its filter went on landing, its plan says night.
    const lit = pick(drawnDoc(), 'pg_1', 'pn_1_2', [{ kind: 'mood', mood: 'night' }]);
    const redrawn = applyOps(lit, lightLandedOps(lit.pages[0], ['pn_1_2']));
    expect(lightLayersOn(redrawn.pages[0])).toEqual([]);
    const edit = directEdit(redrawn, { pageId: 'pg_1', panelId: 'pn_1_1' }, { kind: 'mood', mood: 'night', scope: 'page' });
    if (edit.ok === false) throw new Error(edit.reason);
    const changed = edit.ops.filter((op) => op.op === 'panel').map((op) => (op as { id: string }).id);
    expect(changed).not.toContain('pn_1_2');
    const after = applyOps(redrawn, edit.ops);
    expect(lightLayersOn(after.pages[0], 'pn_1_2')).toEqual([]);
    expect(lightLayersOn(after.pages[0]).map((l) => l.clip).sort()).toEqual(['pn_1_1', 'pn_1_3', 'pn_1_4']);
  });

  it('a page not drawn yet takes no filter', () => {
    const doc = drawnDoc();
    const planned = { ...doc, pages: doc.pages.map((p) => ({ ...p, render: emptyRender() })) };
    expect(lightFilterOps(planned, planned.pages[0], ['pn_1_2'], 'night')).toEqual([]);
  });

  it('the tray says "Redraw in this light for real" and a landing takes the filter away', () => {
    const doc = pick(drawnDoc(), 'pg_1', 'pn_1_2', [{ kind: 'mood', mood: 'night' }]);
    const item = redrawTray(doc, o).items[0];
    expect(item.light).toBe(true);
    expect(itemAction(item)).toBe('Redraw in this light for real');
    expect(lightLandedOps(doc.pages[0], ['pn_1_3'])).toEqual([]);
    const ops = lightLandedOps(doc.pages[0], ['pn_1_2']);
    expect(ops).toHaveLength(1);
    expect(lightLayersOn(applyOps(doc, ops).pages[0])).toEqual([]);
    expect(lightLandedOps(doc.pages[0])).toEqual(ops);
  });
});

describe('undoOfCommit (VIS-2)', () => {
  const doc = drawnDoc();
  it('a free edit with bookkeeping undoes; a server-only content change does not', () => {
    const ops: DocOp[] = [{ op: 'style', patch: { name: 'Noir' } }, { op: 'message_patch', id: 'm1', patch: {} }];
    expect(undoOfCommit(doc, ops, true, 'Style: Noir')).toEqual({ label: 'Style: Noir' });
    expect(undoOfCommit(doc, [{ op: 'render', target: { kind: 'page', id: 'pg_1' }, patch: { note: 'x' } }], true, 'x')).toBeNull();
    expect(undoOfCommit(doc, ops, true, '')).toBeNull();
  });

  it('an explicit pair is sent only when every op is client-patchable', () => {
    const target = { kind: 'page' as const, id: 'pg_1' };
    const pair = { forward: [{ op: 'render_use', target, path: 'b.png', at: 1 } as DocOp], inverse: [{ op: 'render_use', target, path: 'a.png', at: 1 } as DocOp], note: PAID_TAKE_UNDO_NOTE };
    expect(undoOfCommit(doc, [], pair, 'redraw of panel 2 on page 1')).toEqual({ label: 'redraw of panel 2 on page 1', ...pair });
    expect(undoOfCommit(doc, [], { ...pair, inverse: [{ op: 'render', target, patch: {} } as DocOp] }, 'x')).toBeNull();
  });

  it('the light layers a landing removes come back from their inverse', () => {
    const lit = pick(drawnDoc(), 'pg_1', 'pn_1_2', [{ kind: 'mood', mood: 'night' }]);
    const removal = lightLandedOps(lit.pages[0], ['pn_1_2']);
    const back = inverseOps(lit, removal);
    expect(back.every((op) => op.op === 'layer')).toBe(true);
    expect(applyOps(applyOps(lit, removal), back).pages[0].layers).toEqual(lit.pages[0].layers);
  });
});
