// "Make panels editable" (panelize_page; pro plan §4.3 B2; LAY-2 page-compositions.md § Make panels editable).
//
// Free (no AI, no new asset, no spend): a drawn page shown as one picture becomes its panels — each panel's frame cut
// from the drawing where it was drawn, so the page looks the same and every frame can then be moved, re-cropped or
// re-laid out (the Layout sheet re-crops it into another composition with the same panel count, free). The cut comes
// from, best first:
//   1. the drawing's own cuts (a detector's or a guide's that followed), when there is one per panel;
//   2. the page check's measured panel boxes (boxesFrom 'vision'), when there is one per panel;
//   3. the white gutters of the drawing itself (panelize/cells.ts gutterScan);
//   4. the layout the page was drawn from (drawnLayoutBoxes).
// One commit — server-stamped cuts on THIS drawing (path-guarded) and the page shown in its frames — so one Undo puts
// it back as one picture. It commits only while the page still shows that drawing. Refused while the page draws, on a
// handmade book (its pages stay the child's one picture), with no drawing yet, or when its panels are already editable.

import { artModeOf, findPage, newId, type Box, type Card, type ComicDoc, type Msg, type Page, type PanelCuts, type PanelCutsBy } from '../../../../shared/comic/doc.js';
import type { DocOp, StudioAction } from '../../../../shared/comic/ops.js';
import { drawnLayoutBoxes } from '../../../../shared/comic/pageGeometry.js';
import { canServeToOwner } from '../../../../shared/comic/safety.js';
import type { ActionHandler } from '../extensions.js';
import type { ActionOutcome, RunActionOptions, StartedAction } from '../jobs.js';
import { StudioError, type StudioContext } from '../types.js';
import { gutterScan } from '../panelize/cells.js';
import { logger } from '../../lib/logger.js';

/** Kept for the route tests' history: the stub's words (no longer said). */
export const PANELIZE_NOT_AVAILABLE = "Making a page's panels editable isn't available yet. Nothing was changed.";

type PanelizeAction = Extract<StudioAction, { type: 'panelize_page' }>;

const round4 = (n: number) => Math.round(n * 10000) / 10000;
const usable = (b: Box | undefined): b is Box =>
  !!b && [b.x, b.y, b.w, b.h].every((v) => typeof v === 'number' && Number.isFinite(v)) && b.w > 0.01 && b.h > 0.01 && b.x >= -1e-6 && b.y >= -1e-6 && b.x + b.w <= 1 + 1e-6 && b.y + b.h <= 1 + 1e-6;
const tidy = (b: Box): Box => {
  const x = round4(Math.max(0, b.x));
  const y = round4(Math.max(0, b.y));
  return { x, y, w: round4(Math.min(1 - x, b.w)), h: round4(Math.min(1 - y, b.h)) };
};

/** The boxes a page's panels were drawn at, without loading the drawing (sources 1, 2 and 4); null: scan the gutters. */
export const seedBoxes = (doc: ComicDoc, page: Page): { boxes: Box[]; by: PanelCutsBy; conf: number } | null => {
  const n = page.panels.length;
  const cuts = page.render.cuts;
  if (cuts && cuts.note !== 'off' && cuts.status !== 'mismatch' && cuts.cuts.length === n) {
    const byPanel = page.panels.map((p, i) => cuts.cuts.find((c) => c.panelId === p.id)?.box ?? cuts.cuts[i]?.box);
    if (byPanel.every(usable)) return { boxes: byPanel as Box[], by: cuts.by, conf: Math.min(...cuts.cuts.map((c) => c.conf)) };
  }
  const qc = page.render.qc;
  if (qc?.boxesFrom === 'vision' && qc.panelBoxes?.length === n && qc.panelBoxes.every(usable)) return { boxes: qc.panelBoxes, by: 'vision', conf: 0.8 };
  return null;
};

/** The one commit: the cuts on this drawing and the page shown in frames placed where each panel was drawn. */
export const panelizeOps = (page: Page, path: string, seed: { boxes: Box[]; by: PanelCutsBy; conf: number }, at: number): DocOp[] => {
  const boxes = seed.boxes.map(tidy);
  const cuts: PanelCuts = {
    status: 'ok',
    by: seed.by,
    at,
    cuts: page.panels.map((p, i) => ({ panelId: p.id, drawn: i + 1, box: { ...boxes[i] }, conf: round4(Math.max(0, Math.min(1, seed.conf))) }))
  };
  return [
    { op: 'page_cuts', pageId: page.id, path, keepBy: true, cuts },
    { op: 'page_frames', pageId: page.id, artMode: 'panels', frames: page.panels.map((p, i) => ({ panelId: p.id, frame: { ...(p.frame ?? {}), box: { ...boxes[i] } } })) }
  ];
};

const isBusy = (page: Page) => page.render.status === 'queued' || page.render.status === 'rendering';
const done = (outcome: ActionOutcome): StartedAction => ({ outcome, done: Promise.resolve() });

/** A notice into the director's message, or a new assistant message for a UI tap (free: never a price). */
function say(ctx: StudioContext, opts: RunActionOptions | undefined, tone: 'info' | 'warn' | 'success', text: string): void {
  const card: Card = { type: 'notice', id: newId('card'), tone, text };
  if (opts?.collectCard) {
    if (tone !== 'success') opts.collectCard(card);
    return;
  }
  const msg: Msg = { id: newId('msg'), role: 'assistant', text, at: Date.now(), cards: [card] };
  ctx.session.commit([{ op: 'message', msg }]);
}

export async function runPanelizePage(ctx: StudioContext, action: PanelizeAction, opts: RunActionOptions): Promise<StartedAction> {
  const before = ctx.session.doc;
  const page = typeof action?.pageId === 'string' ? findPage(before, action.pageId) : undefined;
  if (!page) throw new StudioError('BAD_REQUEST', 'That page is no longer in the book.', { status: 400 });
  const label = `Page ${page.n}`;
  if (before.handmade) {
    const message = `${label} stays one picture, as drawn: a handmade book's pages aren't cut into panels.`;
    say(ctx, opts, 'info', message);
    return done({ status: 'blocked', message, code: 'BAD_REQUEST' });
  }
  if (isBusy(page)) throw new StudioError('CONFLICT', `${label} is still drawing — make its panels editable when it's done.`, { status: 409 });
  const asset = page.render.asset;
  if (page.render.status !== 'ready' || !asset?.path) {
    const message = `${label} isn't drawn yet, so there are no panels to make editable.`;
    say(ctx, opts, 'info', message);
    return done({ status: 'blocked', message, code: 'NOT_READY' });
  }
  if (artModeOf(page) === 'panels') {
    const message = `${label}'s panels are already editable.`;
    say(ctx, opts, 'info', message);
    return done({ status: 'done', message });
  }
  if (!page.panels.length) {
    const message = `${label} has no panels in its plan to make editable.`;
    say(ctx, opts, 'info', message);
    return done({ status: 'blocked', message, code: 'BAD_REQUEST' });
  }
  if (!canServeToOwner(asset)) throw new StudioError('CONTENT_POLICY', "That image didn't pass the content check, so it can't be changed.", { status: 409 });

  let seed = seedBoxes(before, page);
  if (!seed) {
    // The drawing's own gutters (free, local); a drawing that can't be loaded or read falls back to its layout.
    const scanned = await ctx.assets
      .loadDataUrl(asset.path)
      .then((dataUrl) => gutterScan(dataUrl, page.panels.length, before.format.readingDirection === 'rtl'))
      .catch((err: unknown) => {
        logger.warn('comic_panelize_load_failed', { projectId: ctx.projectId, pageId: page.id, message: (err as Error)?.message });
        return null;
      });
    seed = scanned && scanned.length === page.panels.length && scanned.every(usable) ? { boxes: scanned, by: 'detect', conf: 0.7 } : { boxes: drawnLayoutBoxes(before, page), by: 'estimate', conf: 0.5 };
  }

  // The doc may have moved on while the drawing was read (a redraw landed, the page was deleted or already cut).
  const now = findPage(ctx.session.doc, page.id);
  if (!now || isBusy(now) || now.render.asset?.path !== asset.path || artModeOf(now) === 'panels' || now.panels.length !== page.panels.length) {
    const message = `${label} changed while I was reading it, so I left it as it is.`;
    say(ctx, opts, 'info', message);
    return done({ status: 'blocked', message, code: 'CONFLICT' });
  }
  ctx.session.commit(panelizeOps(now, asset.path, seed, Date.now()), { origin: opts?.origin ?? (opts?.collectCard ? 'director' : 'user'), label: `Make page ${page.n}'s panels editable` });
  logger.info('comic_panelize_page', { projectId: ctx.projectId, pageId: page.id, panels: page.panels.length, by: seed.by });
  const message = `${label}'s panels are editable now — free. It looks the same; Undo puts it back as one picture.`;
  say(ctx, opts, 'success', message);
  return done({ status: 'done', message });
}

/** panelize_page (free). */
export const panelizePageAction: ActionHandler<PanelizeAction> = {
  type: 'panelize_page',
  spend: false,
  run: runPanelizePage
};

export const PANELS_ACTIONS: ActionHandler[] = [panelizePageAction as unknown as ActionHandler];
