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
//                            run pauses on it) and the rest of the run that page 1 stopped starts under the same
//                            approval: the plan's Resume when a plan paused on it, else the card's rest (pages, then
//                            the cover) at the price the card showed. A price that moved past it opens the normal
//                            Approve (the stale-quote rule), and the balance check always runs.
//   adopt_figure {sample, box, characterId?}
//                            "This is… ▸ name" / "Someone new" under Characters in your drawings: the figure the read
//                            found is cut from the drawing (its box plus 8 %, on white, 3:4), upscaled with lanczos to
//                            at least 512 px and becomes that character's drawing: a photo (artwork, import) and their
//                            sheet as it is (render_use: no sheet is ever drawn or quoted for them; artSource
//                            'artwork'). One commit, so Undo takes it all back. Software only: no model is called.

import { findPage, getRender, newId, type Character, type ComicDoc, type RefAsset, type StyleCheckCard, type StyleFigure } from '../../../../shared/comic/doc.js';
import type { DocOp, StudioAction } from '../../../../shared/comic/ops.js';
import { cropFigure } from '../../../../shared/comic/handmade/board.js';
import type { Box1000 } from '../../../../shared/comic/handmade/types.js';
import { styleKeepAction } from '../../../../shared/comic/style/check.js';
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

/** The card's rest less what was drawn at or after `since` (the first Keep going's run already drew it). */
const stillWaiting = (doc: ComicDoc, card: StyleCheckCard, since: number): StyleCheckCard => {
  const drawnSince = (at?: number) => typeof at === 'number' && at >= since;
  return {
    ...card,
    rest: (card.rest ?? []).filter((id) => !drawnSince(findPage(doc, id)?.render.asset?.at)),
    cover: card.cover === true && !drawnSince(getRender(doc, { kind: 'cover' })?.asset?.at)
  };
};

export async function runStyleKeep(ctx: StudioContext, action: StyleKeepAction, opts: RunActionOptions): Promise<StartedAction> {
  const pageId = typeof action?.pageId === 'string' && SAFE_ID.test(action.pageId) ? action.pageId : null;
  if (!pageId) throw new StudioError('BAD_REQUEST', 'Which page?', { status: 400 });
  const doc = ctx.session.doc;
  const pilot = doc.style.pilot;
  if (!pilot || pilot.pageId !== pageId) return finished({ status: 'blocked', message: 'That Style check is no longer current. Nothing was started.', code: 'CONFLICT' });
  if (pilot.verdict === 'pass') return finished({ status: 'nothing', message: 'Page 1 already matches your drawings.', nextSteps: [] });
  const plan = doc.workPlan;
  // A plan that paused on page 1's miss: Keep going IS its Resume (workPlan.ts keeps page 1 in the same commit).
  if (plan?.status === 'paused' && plan.stop?.reason === 'style_check') {
    const { resumeWorkPlan } = await import('../workPlan.js');
    logger.info('comic_style_keep', { projectId: ctx.projectId, via: 'plan' });
    return resumeWorkPlan(ctx, plan.id, opts);
  }
  // What was drawn since the verdict (a second tap, or a page drawn on its own meanwhile) is not drawn again: a new take
  // stays one take.
  const since = pilot.at;
  if (pilot.verdict === 'miss') ctx.session.commit([{ op: 'style_pilot', pilot: { ...pilot, verdict: 'kept', at: Date.now() } }], { origin: opts.origin ?? 'user', label: 'Keep page 1' });
  const card = styleCheckCardFor(ctx.session.doc, pageId);
  const rest = card ? styleKeepAction(stillWaiting(ctx.session.doc, card, since)) : null;
  logger.info('comic_style_keep', { projectId: ctx.projectId, via: rest ? 'rest' : 'none' });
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
  for (const r of c?.refs ?? []) if (r.addedBy === 'import' && r.subject === 'artwork' && r.note === ARTWORK_NOTE && r.path !== ref.path) ops.push({ op: 'ref_remove', owner: { kind: 'character', id: characterId }, path: r.path });
  if (!c?.refs.some((r) => r.path === ref.path)) ops.push({ op: 'ref_add', owner: { kind: 'character', id: characterId }, ref, index: 0 });
  ops.push({ op: 'render_use', target: { kind: 'sheet', id: characterId }, path: ref.path, at });
  ops.push({ op: 'character', id: characterId, patch: { artSource: 'artwork' } });
  return ops;
};

export async function runAdoptFigure(ctx: StudioContext, action: AdoptFigureAction, opts: RunActionOptions): Promise<StartedAction> {
  const doc = ctx.session.doc;
  if (doc.style.lead !== 'samples') return finished({ status: 'blocked', message: 'Your drawings don’t lead this comic’s look any more. Nothing was changed.', code: 'CONFLICT' });
  const figure = figureOf(doc, action?.sample, action?.box);
  if (!figure) throw new StudioError('BAD_REQUEST', 'That figure isn’t in your drawings any more.', { status: 400 });
  const sample = doc.style.refs.find((r) => r.path === figure.sample);
  if (!sample) throw new StudioError('BAD_REQUEST', 'That drawing isn’t in Style any more.', { status: 400 });
  const wanted = action.characterId;
  if (wanted !== undefined && (typeof wanted !== 'string' || !SAFE_ID.test(wanted) || !doc.cast.some((c) => c.id === wanted))) {
    throw new StudioError('BAD_REQUEST', 'That character isn’t in the cast any more.', { status: 400 });
  }
  const started = Date.now();
  const img = await decodeRgba(bytesOf(await ctx.assets.loadDataUrl(sample.path)), FLAT_EDGE);
  const enc = await encodeCrop(cropFigure(img, box1000Of(figure.box)));
  const stored = await ctx.assets.saveRef({ userId: ctx.userId, projectId: ctx.projectId, encoded: { buffer: enc.buffer, mime: 'image/webp', w: enc.w, h: enc.h, bytes: enc.buffer.byteLength } });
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
    note: ARTWORK_NOTE
  };
  // The cast as it is now (the crop took a moment): a character removed meanwhile is not brought back.
  const live = ctx.session.doc;
  if (wanted && !live.cast.some((c) => c.id === wanted)) return finished({ status: 'blocked', message: 'That character left the cast meanwhile. Nothing was changed.', code: 'CONFLICT' });
  const characterId = wanted ?? newId('ch');
  ctx.session.commit(adoptFigureOps(live, characterId, ref, figure, !wanted, at), { origin: opts.origin ?? 'user', label: 'Use my drawing as is' });
  // Enums and counts only.
  logger.info('comic_style_figure_adopted', { projectId: ctx.projectId, kind: figure.kind, isNew: !wanted, ms: Date.now() - started });
  const name = live.cast.find((c) => c.id === characterId)?.name;
  return finished({ status: 'done', message: `${wanted && name ? name : 'Your new character'} is drawn by you now: used exactly as drawn. Undo takes it back.` });
}

const styleKeepHandler: ActionHandler<StyleKeepAction> = { type: 'style_keep', spend: false, run: runStyleKeep };
const adoptFigureHandler: ActionHandler<AdoptFigureAction> = { type: 'adopt_figure', spend: false, run: runAdoptFigure };

export const STYLE_ACTIONS: ActionHandler[] = [readStyleHandler, styleKeepHandler, adoptFigureHandler] as unknown as ActionHandler[];
