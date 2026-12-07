// The style read's action (style-from-drawings.md § What I learned from your drawings):
//
//   read_style {quotedUsd}   SPEND (text), a direct ask like handmade_read: "Read my drawings · ≈X" on the Look card, the
//                            Director's read_style tool, and a plan of work's first row (workPlan.ts). The quote is shared
//                            estimateStyleRead (style/readRun.ts quoteStyleRead), runFeatureAction gates it (the tap that
//                            states its price is the confirmation within the big-spend line; past it, confirm 'always' or
//                            a budget, the standard approval card), and the balance check always runs. The same drawings
//                            again cost nothing and call nothing.
//
// Same hand on every page (style-from-drawings.md § Same hand), both free:
//
//   style_keep {pageId}      "Keep going" on the Style check: page 1 is kept as it is (style.pilot 'kept', so no later
//                            run pauses on it; its drift finding set aside, so it is the next page's reference) and
//                            the rest of the run that page 1 stopped starts under the same approval: the plan's Resume
//                            when the card's run was a plan row (nothing once that plan ended), else the card's rest
//                            (pages, then the cover) at the price the card showed. After page 1 was drawn again closer
//                            and passed, it draws that rest with nothing to keep. A price that moved past it opens the
//                            normal Approve (the stale-quote rule), and the balance check always runs.
//   adopt_figure {sample, box, characterId?}
//                            "This is… ▸ name" / "Someone new" under Characters in your drawings: the figure the read
//                            found is cut from the drawing (its box plus 8 %, every mark as drawn, 3:4), upscaled with
//                            lanczos to at least 512 px and becomes that character's drawing: a photo (artwork, import)
//                            and their sheet as it is (render_use: no sheet is ever drawn or quoted for them; artSource
//                            'artwork'). Never for art that looks published (inspiration only) or a drawing that only
//                            inspires. One commit; the crop records which figure it is and what it replaced.
//   adopt_figure_undo {characterId, path}
//                            Its Undo: the character as it was (its picture, its earlier drawing, artSource), or gone
//                            when the adoption made it. One commit, refused when the character changed since.
//                            Software only: no model is called by either.

import { newId, VERSION_META_KEYS, type Character, type ComicDoc, type FigureUndo, type RefAsset, type RenderState, type StyleCheckCard, type StyleFigure } from '../../../../shared/comic/doc.js';
import type { DocOp, StudioAction } from '../../../../shared/comic/ops.js';
import { cropFigure } from '../../../../shared/comic/handmade/board.js';
import type { Box1000 } from '../../../../shared/comic/handmade/types.js';
import { styleKeepAction, styleKeptOps, styleRestWaiting } from '../../../../shared/comic/style/check.js';
import { inverseOps } from '../../../../shared/comic/undo.js';
import { logger } from '../../lib/logger.js';
import type { ActionHandler } from '../extensions.js';
import { ARTWORK_NOTE, encodeCrop } from '../handmade/build.js';
import { decodeRgba, FLAT_EDGE } from '../handmade/flatten.js';
import type { RunActionOptions, StartedAction } from '../jobs.js';
import { estimateStyleReadAction, runStyleRead, styleReadUnavailable } from '../style/readRun.js';
import { StudioError, type StudioContext } from '../types.js';

type ReadStyleAction = Extract<StudioAction, { type: 'read_style' }>;
type StyleKeepAction = Extract<StudioAction, { type: 'style_keep' }>;
type AdoptFigureAction = Extract<StudioAction, { type: 'adopt_figure' }>;
type AdoptFigureUndoAction = Extract<StudioAction, { type: 'adopt_figure_undo' }>;

const finished = (outcome: StartedAction['outcome']): StartedAction => ({ outcome, done: Promise.resolve() });
const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;
/** A figure box the client sent matches the read's own within this many per mille (it is the read's, not a new crop). */
const BOX_SLACK = 2;

const readStyleHandler: ActionHandler<ReadStyleAction> = {
  type: 'read_style',
  spend: true,
  directAsk: true,
  unavailable: (ctx) => styleReadUnavailable(ctx),
  estimate: (ctx, action) => estimateStyleReadAction(ctx, action),
  run: runStyleRead
};

// ── Keep going ───────────────────────────────────────────────────────────────

/** The newest Style check card for this page in the conversation (the one whose Keep going was tapped). */
const styleCheckCardFor = (doc: ComicDoc, pageId: string): StyleCheckCard | undefined => {
  for (let i = doc.conversation.length - 1; i >= 0; i -= 1) {
    const cards = doc.conversation[i].cards ?? [];
    for (let j = cards.length - 1; j >= 0; j -= 1) {
      const c = cards[j];
      if (c.type === 'style_check' && c.pageId === pageId) return c;
    }
  }
  return undefined;
};

export async function runStyleKeep(ctx: StudioContext, action: StyleKeepAction, opts: RunActionOptions): Promise<StartedAction> {
  const pageId = typeof action?.pageId === 'string' && SAFE_ID.test(action.pageId) ? action.pageId : null;
  if (!pageId) throw new StudioError('BAD_REQUEST', 'Which page?', { status: 400 });
  const doc = ctx.session.doc;
  const pilot = doc.style.pilot;
  if (!pilot || pilot.pageId !== pageId) return finished({ status: 'blocked', message: 'That Style check is no longer current. Nothing was started.', code: 'CONFLICT' });
  const card = styleCheckCardFor(doc, pageId);
  const plan = doc.workPlan;
  // The card's run was a plan row: Keep going IS that plan's Resume (workPlan.ts keeps page 1 in the same commit). Once
  // that plan ended (End plan, or another plan took its place) nothing more runs from the card.
  const planId = card?.planId ?? (!card && plan?.status === 'paused' && plan.stop?.reason === 'style_check' ? plan.id : undefined);
  if (planId) {
    if (plan?.id === planId && plan.status === 'paused') {
      const { resumeWorkPlan } = await import('../workPlan.js');
      logger.info('comic_style_keep', { projectId: ctx.projectId, via: 'plan' });
      return resumeWorkPlan(ctx, plan.id, opts);
    }
    if (plan?.id === planId && plan.status === 'running') return finished({ status: 'done', message: 'The plan of work is already running.' });
    logger.info('comic_style_keep', { projectId: ctx.projectId, via: 'plan_ended' });
    return finished({ status: 'blocked', message: 'That plan of work ended, so nothing more runs from this Style check. Nothing was started.', code: 'CONFLICT' });
  }
  // What was drawn since the run stopped (a second tap, or a page drawn on its own meanwhile) is not drawn again: a new
  // take stays one take.
  const rest = card ? styleKeepAction(styleRestWaiting(doc, card, pilot.at)) : null;
  // Page 1 drawn again closer and passing: nothing to keep, only the rest to draw.
  if (pilot.verdict === 'pass' && !rest) return finished({ status: 'nothing', message: 'Page 1 already matches your drawings.', nextSteps: [] });
  if (pilot.verdict === 'miss') ctx.session.commit(styleKeptOps(doc, pilot, Date.now()), { origin: opts.origin ?? 'user', label: 'Keep page 1' });
  logger.info('comic_style_keep', { projectId: ctx.projectId, via: rest ? 'rest' : 'none', verdict: pilot.verdict });
  if (!rest) return finished({ status: 'done', message: 'Page 1 is kept as it is. Nothing else was waiting on it.' });
  // The same approval: the tap starts the rest at the card's price; a price past it re-gates (the stale-quote rule).
  const jobs = await import('../jobs.js');
  return jobs.startAction(ctx, { ...rest, ...(typeof card?.restUsd === 'number' ? { quotedUsd: card.restUsd } : {}) }, { ...opts, confirmed: true });
}

// ── Characters in your drawings ─────────────────────────────────────────────

/** The read's figure the client named (same drawing, the same box within BOX_SLACK), or undefined. */
const figureOf = (doc: ComicDoc, sample: unknown, box: unknown): StyleFigure | undefined => {
  if (typeof sample !== 'string' || !Array.isArray(box) || box.length !== 4 || !box.every((n) => typeof n === 'number' && Number.isFinite(n))) return undefined;
  return (doc.style.profile?.figures ?? []).find((f) => f.sample === sample && f.box.every((n, i) => Math.abs(n - (box[i] as number)) <= BOX_SLACK));
};

/** [x0, y0, x1, y1] per mille → the handmade crop's [x, y, w, h] per mille. */
const box1000Of = (b: StyleFigure['box']): Box1000 => [b[0], b[1], Math.max(1, b[2] - b[0]), Math.max(1, b[3] - b[1])];

const bytesOf = (dataUrl: string): Buffer => {
  const m = /^data:[^;,]+;base64,(.*)$/s.exec(dataUrl || '');
  if (!m) throw new StudioError('NOT_FOUND', 'That drawing is missing from storage.', { status: 404 });
  return Buffer.from(m[1], 'base64');
};

/** A drawing an adoption gave a character (a crop "used exactly as drawn"). */
const isArtworkCrop = (r: RefAsset): boolean => r.addedBy === 'import' && r.subject === 'artwork' && r.note === ARTWORK_NOTE;

const isBusyRender = (r: Pick<RenderState, 'status'> | undefined): boolean => r?.status === 'queued' || r?.status === 'rendering';

/**
 * What Undo puts back for this adoption, read from the character as it is just before the commit: nothing to put back
 * for someone new; else its picture (or that it had none), artSource and the drawings of an earlier adoption this one
 * replaces (kept with their own figure box, never their own Undo: an Undo goes back one step).
 */
export const figureUndoOf = (doc: ComicDoc, characterId: string, isNew: boolean, cropPath: string): FigureUndo => {
  const c = isNew ? undefined : doc.cast.find((x) => x.id === characterId);
  if (!c) return { isNew: true };
  const refs = c.refs.flatMap((r, index) => {
    if (!isArtworkCrop(r) || r.path === cropPath) return [];
    const ref: RefAsset = { ...r };
    if (r.figure) ref.figure = { box: r.figure.box };
    return [{ ref, index }];
  });
  return {
    ...(c.sheet.asset ? { sheet: c.sheet.asset.path } : { sheetStatus: c.sheet.status }),
    ...(c.artSource ? { artSource: c.artSource } : {}),
    ...(refs.length ? { refs } : {})
  };
};

/** The ops that make a stored crop a character's drawing, used exactly as drawn (exported for tests). */
export const adoptFigureOps = (doc: ComicDoc, characterId: string, ref: RefAsset, figure: StyleFigure, isNew: boolean, at: number): DocOp[] => {
  const ops: DocOp[] = [];
  const c: Character | undefined = doc.cast.find((x) => x.id === characterId);
  if (isNew) {
    ops.push({
      op: 'character',
      id: characterId,
      patch: { name: 'Someone new', tier: 'support', ...(figure.kind !== 'person' ? { kind: figure.kind } : {}), look: { summary: 'Drawn by you: used exactly as drawn.' }, refs: [] }
    });
  }
  // The drawing this character had from an earlier adoption goes (the new one replaces it).
  for (const r of c?.refs ?? []) if (isArtworkCrop(r) && r.path !== ref.path) ops.push({ op: 'ref_remove', owner: { kind: 'character', id: characterId }, path: r.path });
  if (!c?.refs.some((r) => r.path === ref.path)) ops.push({ op: 'ref_add', owner: { kind: 'character', id: characterId }, ref, index: 0 });
  ops.push({ op: 'render_use', target: { kind: 'sheet', id: characterId }, path: ref.path, at });
  ops.push({ op: 'character', id: characterId, patch: { artSource: 'artwork' } });
  return ops;
};

/** Published-looking art leads only as an inspiration (owner decision 10): its figures are never used as drawn. */
const PUBLISHED_FIGURES = 'These look like published art, so I can only use them as inspiration, not as your characters exactly as drawn. Nothing was changed.';

export async function runAdoptFigure(ctx: StudioContext, action: AdoptFigureAction, opts: RunActionOptions): Promise<StartedAction> {
  const doc = ctx.session.doc;
  if (doc.style.lead !== 'samples') return finished({ status: 'blocked', message: 'Your drawings don’t lead this comic’s look any more. Nothing was changed.', code: 'CONFLICT' });
  if (doc.style.profile?.published) return finished({ status: 'blocked', message: PUBLISHED_FIGURES, code: 'CONFLICT' });
  const figure = figureOf(doc, action?.sample, action?.box);
  if (!figure) throw new StudioError('BAD_REQUEST', 'That figure isn’t in your drawings any more.', { status: 400 });
  const sample = doc.style.refs.find((r) => r.path === figure.sample);
  if (!sample) throw new StudioError('BAD_REQUEST', 'That drawing isn’t in Style any more.', { status: 400 });
  // A drawing that only inspires (or is set aside) lends its medium, never its characters.
  if (sample.role === 'inspiration' || sample.hidden) return finished({ status: 'blocked', message: 'That drawing only inspires the look now, so its characters aren’t used exactly as drawn. Nothing was changed.', code: 'CONFLICT' });
  const wanted = action.characterId;
  if (wanted !== undefined && (typeof wanted !== 'string' || !SAFE_ID.test(wanted) || !doc.cast.some((c) => c.id === wanted))) {
    throw new StudioError('BAD_REQUEST', 'That character isn’t in the cast any more.', { status: 400 });
  }
  const started = Date.now();
  const img = await decodeRgba(bytesOf(await ctx.assets.loadDataUrl(sample.path)), FLAT_EDGE);
  // Exactly as drawn: every mark kept (light pencil too), never whitened.
  const enc = await encodeCrop(cropFigure(img, box1000Of(figure.box), { asDrawn: true }));
  const stored = await ctx.assets.saveRef({ userId: ctx.userId, projectId: ctx.projectId, encoded: { buffer: enc.buffer, mime: 'image/webp', w: enc.w, h: enc.h, bytes: enc.buffer.byteLength } });
  // The cast as it is now (the crop took a moment): a character removed meanwhile is not brought back, and a picture
  // being drawn for them is not swapped underneath it.
  const live = ctx.session.doc;
  const target = wanted ? live.cast.find((c) => c.id === wanted) : undefined;
  if (wanted && !target) return finished({ status: 'blocked', message: 'That character left the cast meanwhile. Nothing was changed.', code: 'CONFLICT' });
  if (target && isBusyRender(target.sheet)) return finished({ status: 'blocked', message: `${target.name || 'That character'}’s picture is being drawn right now. Try again when it’s done. Nothing was changed.`, code: 'CONFLICT' });
  const characterId = wanted ?? newId('ch');
  const at = Date.now();
  const ref: RefAsset = {
    path: stored.path,
    w: enc.w,
    h: enc.h,
    source: 'derived',
    at,
    derivedFrom: sample.path,
    ...(stored.variants?.length ? { variants: stored.variants } : {}),
    ...(sample.safety ? { safety: sample.safety } : {}),
    label: 'full_body',
    subject: 'artwork',
    addedBy: 'import',
    note: ARTWORK_NOTE,
    figure: { box: [...figure.box] as StyleFigure['box'], undo: figureUndoOf(live, characterId, !wanted, stored.path) }
  };
  ctx.session.commit(adoptFigureOps(live, characterId, ref, figure, !wanted, at), { origin: opts.origin ?? 'user', label: 'Use my drawing as is' });
  // Enums and counts only.
  logger.info('comic_style_figure_adopted', { projectId: ctx.projectId, kind: figure.kind, isNew: !wanted, ms: Date.now() - started });
  return finished({ status: 'done', message: `${target?.name || 'Your new character'} is drawn by you now: used exactly as drawn. Undo takes it back.` });
}

/** The character as it was before the adoption the crop at `path` records, as one commit's ops (exported for tests). */
export const adoptUndoOps = (doc: ComicDoc, characterId: string, path: string, at: number): DocOp[] | null => {
  const c = doc.cast.find((x) => x.id === characterId);
  const crop = c?.refs.find((r) => r.path === path && isArtworkCrop(r));
  const undo = crop?.figure?.undo;
  // Changed since: the crop gone, another picture on the sheet, or one being drawn.
  if (!c || !undo || c.sheet.asset?.path !== path || isBusyRender(c.sheet)) return null;
  if (undo.isNew) return [{ op: 'character_remove', id: characterId }];
  const owner = { kind: 'character' as const, id: characterId };
  const back = (undo.refs ?? []).filter((e) => typeof e?.ref?.path === 'string' && !c.refs.some((r) => r.path === e.ref.path)).sort((a, b) => a.index - b.index);
  if (undo.sheet) {
    // The picture before waits in the sheet's history (or the archive): render_use brings it back.
    const kept = c.sheet.history.some((v) => v.path === undo.sheet) || (doc.archive ?? []).some((a) => a.path === undo.sheet && a.targetKey === `sheet:${characterId}`);
    if (!kept) return null;
    return [
      { op: 'ref_remove', owner, path },
      ...back.map((e): DocOp => ({ op: 'ref_add', owner, ref: e.ref, index: e.index })),
      { op: 'render_use', target: { kind: 'sheet', id: characterId }, path: undo.sheet, at },
      { op: 'character', id: characterId, patch: { artSource: (undo.artSource ?? null) as Character['artSource'] } }
    ];
  }
  // No picture before. A patch can't take a sheet's picture away, so the character comes back whole, exactly as it is
  // now but for the adoption: the crop out, the earlier drawings back, a sheet with no picture, artSource as it was.
  const refs = c.refs.filter((r) => r.path !== path);
  for (const e of back) refs.splice(Math.min(Math.max(0, e.index), refs.length), 0, e.ref);
  const { asset: _asset, ...rest } = c.sheet;
  const sheet = { ...rest, status: undo.sheetStatus && !isBusyRender({ status: undo.sheetStatus }) ? undo.sheetStatus : 'none' } as RenderState;
  for (const k of VERSION_META_KEYS) delete (sheet as unknown as Record<string, unknown>)[k];
  const restored: Character = { ...c, refs, sheet };
  delete restored.artSource;
  if (undo.artSource) restored.artSource = undo.artSource;
  const remove: DocOp = { op: 'character_remove', id: characterId };
  const [readd, ...panels] = inverseOps(doc, [remove]);
  if (!readd || readd.op !== 'character') return null;
  return [remove, { ...readd, patch: restored }, ...panels];
};

export async function runAdoptFigureUndo(ctx: StudioContext, action: AdoptFigureUndoAction, opts: RunActionOptions): Promise<StartedAction> {
  const characterId = typeof action?.characterId === 'string' && SAFE_ID.test(action.characterId) ? action.characterId : null;
  const path = typeof action?.path === 'string' && action.path.length <= 400 ? action.path : null;
  if (!characterId || !path) throw new StudioError('BAD_REQUEST', 'Which drawing?', { status: 400 });
  const doc = ctx.session.doc;
  const ops = adoptUndoOps(doc, characterId, path, Date.now());
  const isNew = doc.cast.find((c) => c.id === characterId)?.refs.find((r) => r.path === path)?.figure?.undo?.isNew === true;
  // Enums only.
  logger.info('comic_style_figure_undo', { projectId: ctx.projectId, undone: !!ops, isNew });
  if (!ops) return finished({ status: 'blocked', message: 'That character changed since, so Undo left it as it is.', code: 'CONFLICT' });
  ctx.session.commit(ops, { origin: opts.origin ?? 'user', label: 'Undo: use my drawing as is' });
  return finished({ status: 'done', message: 'Back as it was.' });
}

const styleKeepHandler: ActionHandler<StyleKeepAction> = { type: 'style_keep', spend: false, run: runStyleKeep };
const adoptFigureHandler: ActionHandler<AdoptFigureAction> = { type: 'adopt_figure', spend: false, run: runAdoptFigure };
const adoptFigureUndoHandler: ActionHandler<AdoptFigureUndoAction> = { type: 'adopt_figure_undo', spend: false, run: runAdoptFigureUndo };

export const STYLE_ACTIONS: ActionHandler[] = [readStyleHandler, styleKeepHandler, adoptFigureHandler, adoptFigureUndoHandler] as unknown as ActionHandler[];
