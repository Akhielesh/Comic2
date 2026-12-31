// VIS-2: the Redraw tray, light filters and the undo of what the server commits for the person (synthetic comic only).

import { describe, expect, it } from 'vitest';
import { createEmptyDoc, emptyRender, isPageStale, pageSpecHash, type Character, type ComicDoc, type Page } from '../doc';
import { applyOps, CLIENT_PATCHABLE_OPS, type DocOp } from '../ops';
import { partsOf } from '../parts';
import { staleReasons } from '../anchors';
import { estimateDocJobs, quoteRenderPages } from '../plan';
import { panelFixJobs } from '../panelFix';
import { inverseOps, undoOfCommit, PAID_TAKE_UNDO_NOTE } from '../undo';
import { directEdit, type DirectChange } from './ops';
import { LIGHT_FILTERS, isLightLayer, lightFilterOps, lightLandedOps, lightLayersOn } from './light';
import { MOODS } from './vocab';
import { boardTray, changedLine, changedPagesLabel, changedPagesOffer, itemAction, itemWhy, keepOldDrawingOps, panelJobUsd, redrawTray, trayApproveReason, trayLine, trayRunPlan, type RevertEntry } from './tray';
import { everyPageHasPicture } from './pictured';
import type { PriceBook } from '../modelLock';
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
    expect(trayLine(tray)).toBe('Page 1 changed');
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
    expect(trayLine(tray)).toBe('Pages 1 and 3 changed');
    expect(trayLine(tray, 3)).toBe('Pages 1 and 3 changed');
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

describe('the board: one job for the changed pages', () => {
  /** Ada wears something else: every panel of every page has her. */
  const newClothes = (doc: ComicDoc): ComicDoc => ({ ...doc, cast: doc.cast.map((c) => (c.id === 'c_a' ? { ...c, look: { ...c.look, summary: 'Ada in a long red coat.' } } : c)) });
  /** Another look: no panel changed, every page is out of date. */
  const newLook = (doc: ComicDoc): ComicDoc => ({ ...doc, style: { ...doc.style, spec: 'Loose ink lines on warm paper.' } });
  const onPage = (doc: ComicDoc, n: number, patch: (p: Page) => Page): ComicDoc => ({ ...doc, pages: doc.pages.map((p) => (p.n === n ? patch(p) : p)) });
  const withRender = (doc: ComicDoc, n: number, render: Partial<Page['render']>): ComicDoc => onPage(doc, n, (p) => ({ ...p, render: { ...p.render, ...render } }));
  /** "Draw all pages", as the board and the server quote it. */
  const quoteOf = (doc: ComicDoc, byok: boolean, prices?: PriceBook) =>
    quoteRenderPages(doc, { byok, tier: doc.settings.quality, modelOverride: doc.settings.imageModelOverride, holdBack: {}, ...(prices ? { prices } : {}) });
  /** Every panel far too full of words for its size: the plan check holds the page back. */
  const overfull = (page: Page): Page => ({
    ...page,
    layout: 'Row 1: four small panels.',
    panels: page.panels.map((p) => ({ ...p, size: 'small', lines: [{ id: `ln_${p.id}`, kind: 'speech', speakerId: 'c_a', text: Array.from({ length: 60 }, () => 'something').join(' ') }] }))
  });

  it.each([true, false])('twelve changed pages are one action at the price of one run (own key: %s)', (byok) => {
    const doc = newClothes(drawnDoc(12));
    const offer = changedPagesOffer(doc, { byok })!;
    const quote = quoteOf(doc, byok);
    expect(offer).toMatchObject({ usd: quote.usd, action: { type: 'render_pages', quotedUsd: quote.usd }, sheets: quote.sheetIds.length });
    // Nothing else in the action: the server draws what is out of date, never a chosen list and never the cover.
    expect(Object.keys(offer.action).sort()).toEqual(['quotedUsd', 'type']);
    expect(offer.pageNs).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect(offer.pageIds).toEqual(quote.pageIds);
    expect(changedPagesLabel(offer)).toBe('Redraw the changed pages');
    expect(changedLine(offer.changedNs, doc.pages.length)).toBe('12 pages changed');
    // Page by page the shared character picture is counted twelve times: that sum is never the price of the run.
    expect(boardTray(doc, { byok }).usd).toBeGreaterThan(offer.usd);
  });

  it('it is priced from the person’s own price book', () => {
    const prices: PriceBook = { unit: () => ({ usd: 0.4, basis: 'observed' }), qcUsd: 0.01 };
    const doc = newClothes(drawnDoc(3));
    const offer = changedPagesOffer(doc, { byok: true, prices })!;
    expect(offer.usd).toBe(quoteOf(doc, true, prices).usd);
    expect(offer.usd).not.toBe(changedPagesOffer(doc, o)!.usd);
  });

  it('another look puts every page out of date with nothing to name: the board still lists and sells them', () => {
    const doc = newLook(drawnDoc(3));
    // The tray the page editor and the Director read stays as it is.
    expect(redrawTray(doc, o).items).toEqual([]);
    const tray = boardTray(doc, o);
    expect(tray.items.map((i) => [i.id, i.kind, i.why, i.action.type])).toEqual([1, 2, 3].map((n) => [`pg_${n}:page`, 'page', 'page', 'render_pages']));
    expect(tray.pageNs).toEqual([1, 2, 3]);
    expect(trayLine(tray, 3)).toBe('3 pages changed');
    expect(changedPagesOffer(doc, o)).toMatchObject({ usd: quoteOf(doc, true).usd, pageNs: [1, 2, 3] });
  });

  it('one changed page, and panels that can be drawn on their own, keep their own smaller jobs', () => {
    const one = newLook(drawnDoc(1));
    expect(boardTray(one, o).items).toHaveLength(1);
    expect(changedPagesOffer(one, o)).toBeNull();
    let panels = pick(drawnDoc(3), 'pg_1', 'pn_1_1', [{ kind: 'shot', shot: 'wide' }]);
    panels = pick(panels, 'pg_3', 'pn_3_4', [{ kind: 'mood', mood: 'fog' }]);
    expect(boardTray(panels, o)).toEqual(redrawTray(panels, o));
    expect(changedPagesOffer(panels, o)).toBeNull();
    // Mixed: two whole pages and one panel.
    let mixed = pick(drawnDoc(3), 'pg_3', 'pn_3_4', [{ kind: 'mood', mood: 'fog' }]);
    for (const n of [1, 2]) mixed = onPage(mixed, n, (p) => ({ ...p, layout: 'One wide panel over three.' }));
    expect(boardTray(mixed, o).items.map((i) => i.kind)).toEqual(['page', 'page', 'panel']);
    expect(changedPagesOffer(mixed, o)).toBeNull();
  });

  it('a page that is being drawn is left out, and one whose last drawing failed comes along, counted', () => {
    const doc = newClothes(drawnDoc(4));
    const busy = withRender(doc, 2, { status: 'rendering' });
    const without = changedPagesOffer(busy, o)!;
    expect(without.pageNs).toEqual([1, 3, 4]);
    expect(without.usd).toBe(quoteOf(busy, true).usd);
    expect(changedPagesLabel(without)).toBe('Redraw the changed pages');
    const failed = withRender(doc, 2, { status: 'failed', error: 'It did not work.' });
    const along = changedPagesOffer(failed, o)!;
    expect(along).toMatchObject({ pageNs: [1, 2, 3, 4], changedNs: [1, 3, 4], againNs: [2], usd: quoteOf(failed, true).usd });
    expect(changedPagesLabel(along)).toBe('Redraw 4 pages');
    expect(trayLine(boardTray(failed, o), 4, along.againNs)).toBe('Pages 1, 3 and 4 changed · page 2 to try again');
    // One changed and one that failed are two pages: still one job.
    const pair = withRender(newLook(drawnDoc(2)), 2, { status: 'failed', error: 'It did not work.' });
    expect(changedPagesOffer(pair, o)).toMatchObject({ pageNs: [1, 2], changedNs: [1], againNs: [2], usd: quoteOf(pair, true).usd });
  });

  it('a picture the safety check holds back is drawn again with the rest, and the line names its page', () => {
    const doc = newLook(drawnDoc(4));
    const second = doc.pages.find((p) => p.n === 2)!;
    const blocked = withRender(doc, 2, { asset: { ...second.render.asset!, safety: { assessed: 'X', at: 1 } } });
    const offer = changedPagesOffer(blocked, o)!;
    expect(offer).toMatchObject({ pageNs: [1, 2, 3, 4], changedNs: [1, 3, 4], againNs: [2], usd: quoteOf(blocked, true).usd });
    expect(changedPagesLabel(offer)).toBe('Redraw 4 pages');
    expect(trayLine(boardTray(blocked, o), 4, offer.againNs)).toBe('Pages 1, 3 and 4 changed · page 2 to try again');
  });

  it('a page whose words do not fit is held back, and the button says how many it draws', () => {
    const doc = onPage(newClothes(drawnDoc(4)), 4, overfull);
    const quote = quoteOf(doc, true);
    expect(quote.heldBackIds).toEqual(['pg_4']);
    const offer = changedPagesOffer(doc, o)!;
    expect(offer).toMatchObject({ pageNs: [1, 2, 3], changedNs: [1, 2, 3, 4], usd: quote.usd });
    expect(changedPagesLabel(offer)).toBe('Redraw 3 pages');
  });

  it('while a page has no picture yet, the drawing of the rest is the one offer', () => {
    const doc = withRender(newClothes(drawnDoc(4)), 4, { status: 'none', asset: undefined, parts: undefined, specHash: undefined });
    expect(everyPageHasPicture(doc)).toBe(false);
    expect(changedPagesOffer(doc, o)).toBeNull();
    // An empty page has nothing to draw, and does not stand in the way.
    const blank = onPage(doc, 4, (p) => ({ ...p, panels: [] }));
    expect(everyPageHasPicture(blank)).toBe(true);
    expect(changedPagesOffer(blank, o)?.pageNs).toEqual([1, 2, 3]);
    expect(everyPageHasPicture({ pages: [] })).toBe(false);
  });

  it('pinned spots are no change of the plan: alone they never make the one job, and they never stand in its way', () => {
    const pinned = (doc: ComicDoc, n: number): ComicDoc =>
      onPage(doc, n, (p) => ({ ...p, pins: [{ id: `pin_${n}`, x: 0.2, y: 0.2, text: 'make the hat red', at: 1 }] }));
    const only = pinned(pinned(drawnDoc(3), 1), 3);
    const tray = boardTray(only, o);
    expect(tray.items.every((i) => i.pinsOnly)).toBe(true);
    expect(trayLine(tray, 3)).toBe('2 spots to fix on pages 1 and 3');
    expect(changedPagesOffer(only, o)).toBeNull();
    // The pin on a page that is drawn again whole waits for its new picture.
    const both = newLook(only);
    expect(boardTray(both, o).items.map((i) => [i.id, i.pinsWait])).toEqual([['pg_1:page', 1], ['pg_2:page', undefined], ['pg_3:page', 1]]);
    expect(changedPagesOffer(both, o)?.pageNs).toEqual([1, 2, 3]);
  });

  it('a cover the person went back to is never in it, nor any other', () => {
    const base = newLook(drawnDoc(2));
    const doc: ComicDoc = { ...base, cover: { ...base.cover, render: { ...emptyRender(), status: 'ready', asset: { path: 'test/cover-old.png', source: 'generated', at: 1 }, specHash: 'older', kept: true } } };
    const offer = changedPagesOffer(doc, o)!;
    expect(offer.action).not.toHaveProperty('includeCover');
    expect(offer.usd).toBe(quoteOf(base, true).usd);
  });

  it('the line counts pages: numbers only while some of them did not change', () => {
    expect(changedLine([4], 12)).toBe('Page 4 changed');
    expect(changedLine([1], 1)).toBe('Page 1 changed');
    expect(changedLine([3, 5], 12)).toBe('Pages 3 and 5 changed');
    expect(changedLine([1, 2, 3, 4, 5, 6, 8, 9, 10, 11, 12], 12)).toBe('Pages 1 to 6 and 8 to 12 changed');
    expect(changedLine([1, 2, 3], 3)).toBe('3 pages changed');
    // Three changes to one page are one page.
    const doc = pick(drawnDoc(2), 'pg_1', 'pn_1_2', [{ kind: 'shot', shot: 'close_up' }, { kind: 'mood', mood: 'night' }, { kind: 'face', castId: 'c_a', face: 'laughing' }]);
    expect(redrawTray(doc, o).changes).toBe(3);
    expect(trayLine(redrawTray(doc, o), 2)).toBe('Page 1 changed');
    expect(isPageStale(doc, doc.pages[1])).toBe(false);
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
