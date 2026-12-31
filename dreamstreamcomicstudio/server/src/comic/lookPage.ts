// "Page 1 in 4 looks" on the server (docs/features/comic-studio-v4.md § Choosing a look): the ops a chosen look commits,
// the comic as it would be in a look (each picture is compiled and hashed against it), whether a look's picture becomes
// its page, the re-stamp that keeps that page current when the characters' pictures land, the one for a page drawn while a
// character's picture waited for a new one, and the marks a changed look leaves on the pictures drawn in the old one
// (markPictures commits them; the rest is pure, and jobs.ts commits).

import {
  findPage,
  isPageStale,
  pageFrameOf,
  pageSpecHash,
  stableStringify,
  type AssetRef,
  type ComicDoc,
  type ImageModelLock,
  type RenderState,
  type Resolution,
  type StyleBible,
  type StyleOption
} from '../../../shared/comic/doc.js';
import { isKeptLook, pageSigOf } from '../../../shared/comic/keptLook.js';
import { deriveLock, lockedSpecId } from '../../../shared/comic/modelLock.js';
import { applyOps, type DocOp } from '../../../shared/comic/ops.js';
import { partsOf } from '../../../shared/comic/parts.js';
import { pictureMarks } from '../../../shared/comic/pictureFreshness.js';
import { canServeToOwner } from '../../../shared/comic/safety.js';
import { getStylePreset } from '../../../shared/comic/stylePresets.js';
import { inverseOps, sendableOps } from '../../../shared/comic/undo.js';
import type { StudioSessionApi } from './types.js';

type StylePatch = Partial<Omit<StyleBible, 'options'>>;

/**
 * After a look changed: the characters' and places' pictures in the old one need new ones, and those that match again are
 * current (shared/comic/pictureFreshness.ts). A commit of its own, so the look keeps its exact Undo, whose patch clears
 * the marks again (jobs.ts applyPatch). Free; nothing is drawn.
 */
export const markPictures = (session: Pick<StudioSessionApi, 'doc' | 'commit'>, before: ComicDoc): void => {
  const marks = pictureMarks(before, session.doc);
  if (marks.length) session.commit(marks, { origin: 'job' });
};

/** What the person said the art must avoid: the list without the words the old ready-made look brought with it. */
export const ownAvoid = (doc: Pick<ComicDoc, 'style'>): string[] => {
  const brought = new Set((getStylePreset(doc.style.presetId ?? undefined)?.avoid ?? []).map((a) => a.toLowerCase()));
  return (doc.style.avoid ?? []).filter((a) => !brought.has(a.toLowerCase()));
};

/**
 * What choosing a look commits: its name and words, its picture (when it has one the person may see), its colours, and
 * nothing left of the look before it (the old look's own "never draw" words would fight the new one; the person's own
 * stay). null, never undefined, so every clear reaches the person's screen too.
 */
export const lookOps = (doc: ComicDoc, option: Pick<StyleOption, 'name' | 'spec' | 'colorMode'>, picture?: AssetRef): DocOp[] => {
  const cleared = { presetId: null, palette: null, linework: null } as unknown as StylePatch;
  const patch: StylePatch = { status: 'locked', name: option.name, spec: option.spec, ...cleared, avoid: ownAvoid(doc), chosen: true, board: (picture ?? null) as AssetRef | undefined };
  return [
    { op: 'style', patch },
    ...(option.colorMode && option.colorMode !== doc.format.colorMode ? [{ op: 'format', patch: { colorMode: option.colorMode } } satisfies DocOp] : []),
    // The person's drawings stay in Style; they no longer lead (Undo brings the lead back).
    ...(doc.style.lead === 'samples' ? [{ op: 'style_lead', lead: null } satisfies DocOp] : [])
  ];
};

/** The comic as it would be in this look, without a look picture: what a page is drawn from when it shows the look. */
export const lookDoc = (doc: ComicDoc, option: Pick<StyleOption, 'name' | 'spec' | 'colorMode'>): ComicDoc => applyOps(doc, lookOps(doc, option));

/** Why a look's picture did not become its page: the look is used all the same, and the page is drawn with the book. */
export type NotKept = 'no_page' | 'page_changed' | 'not_ready' | 'blocked';
export type KeepResult = { kept: true; pageId: string; path: string; ops: DocOp[] } | { kept: false; why: NotKept };

const busy = (status: string): boolean => status === 'queued' || status === 'rendering';

/**
 * Whether a look's picture becomes the page it draws, with the ops that do it (after lookOps, in the same commit, so the
 * page is never seen in between): the picture as the page's drawing, stamped as drawn from the comic as it is now, and
 * the comic's model set by its first page. Never when the page changed since, or would now be drawn on another model or
 * size: then it is drawn with the book, in the look, like every other page.
 */
export const keepLookAsPage = (doc: ComicDoc, option: StyleOption, page: { modelId: string; resolution: Resolution }): KeepResult => {
  const target = option.pageId ? findPage(doc, option.pageId) : undefined;
  if (!target) return { kept: false, why: 'no_page' };
  const { render } = option;
  const picture = render.asset;
  if (render.status !== 'ready' || !picture?.path || picture.safety?.pending || busy(target.render.status)) return { kept: false, why: 'not_ready' };
  if (!canServeToOwner(picture)) return { kept: false, why: 'blocked' };
  const model = render.model ?? picture.model;
  if (!option.pageSig || option.pageSig !== pageSigOf(doc, target) || !model || lockedSpecId(model) !== page.modelId || (render.resolution && render.resolution !== page.resolution)) {
    return { kept: false, why: 'page_changed' };
  }
  const at = Date.now();
  const use: DocOp = { op: 'render_use', target: { kind: 'page', id: target.id }, path: picture.path, at };
  const after = applyOps(doc, [...lookOps(doc, option, picture), use]);
  const now = findPage(after, target.id);
  if (!now || now.render.asset?.path !== picture.path) return { kept: false, why: 'not_ready' };
  const today = partsOf(after, now);
  const stamp: DocOp = {
    op: 'render',
    target: { kind: 'page', id: target.id },
    patch: {
      status: 'ready',
      error: undefined,
      specHash: pageSpecHash(after, now),
      // The panels as the picture really had them (a pose sent as words only stays so); the rest as the comic is now.
      parts: render.parts ? { ...today, ...(render.parts.panels ? { panels: render.parts.panels } : {}) } : today,
      ...(render.qc ? { qc: render.qc } : {}),
      model,
      ...(render.resolution ? { resolution: render.resolution } : {}),
      ...(render.aspect ? { aspect: render.aspect } : {}),
      ...(render.jobHash ? { jobHash: render.jobHash } : {}),
      ...(render.refPaths ? { refPaths: render.refPaths } : {}),
      origin: 'render',
      updatedAt: at
    }
  };
  const lock = lockFor(doc, page.modelId, at);
  return { kept: true, pageId: target.id, path: picture.path, ops: [use, stamp, ...(lock ? [{ op: 'image_model', lock } satisfies DocOp] : [])] };
};

/** The comic's model, set by its first page (a comic drawn before the lock existed keeps the one it was drawn on). */
const lockFor = (doc: ComicDoc, modelId: string, at: number): ImageModelLock | null => {
  if (doc.imageModel) return null;
  const derived = deriveLock(doc);
  return derived ? { ...derived, modelId } : { modelId, lockedAt: at, origin: 'first_render' };
};

/**
 * The Undo of a chosen look: the look before it comes back (its colours and the lead of the person's drawings too), and
 * so does the page's earlier drawing when it had one. A page that had none keeps the look's picture, reads out of date
 * in the old look and is drawn with the book: the note says so.
 */
export const lookUndo = (doc: ComicDoc, ops: readonly DocOp[], keptPageId?: string): { forward: DocOp[]; inverse: DocOp[]; note?: string } => {
  const forward = sendableOps(ops.filter((op) => op.op !== 'render'));
  const page = keptPageId ? findPage(doc, keptPageId) : undefined;
  return {
    forward,
    inverse: sendableOps(inverseOps(doc, forward)),
    ...(page && !page.render.asset?.path ? { note: `Page ${page.n} will be drawn with the book.` } : {})
  };
};

/**
 * The kept page when character pictures land: it was chosen before they were drawn, and they are drawn to match it, so
 * it stays current. Only then: nothing else about the page may have moved, and each character on it either kept their
 * picture, got their first, or got the new one their old picture was marked for (`renewed`: it showed the look or the
 * clothes from before). A picture replaced for any other reason makes the page out of date, like any page.
 */
export const restampKeptPage = (before: ComicDoc, after: ComicDoc, pageId: string, renewed: readonly string[] = []): DocOp[] => {
  const was = findPage(before, pageId);
  const now = findPage(after, pageId);
  if (!was || !now || was.render.status !== 'ready' || was.render.asset?.path !== now.render.asset?.path) return [];
  if (!isKeptLook(before, was) || !was.render.specHash || isPageStale(before, was)) return [];
  const old = pageFrameOf(before, was);
  const fresh = pageFrameOf(after, now);
  if (stableStringify(old.rest) !== stableStringify(fresh.rest)) return [];
  const ids = Object.keys(fresh.sheets);
  const landed = ids.filter((id) => old.sheets[id] !== fresh.sheets[id]);
  if (!landed.length || ids.length !== Object.keys(old.sheets).length || landed.some((id) => (old.sheets[id] !== '' && !renewed.includes(id)) || !fresh.sheets[id])) return [];
  // The people and the panels, with the pictures that landed taken out again: exactly what the page was drawn from.
  const without: ComicDoc = { ...after, cast: after.cast.map((c) => (landed.includes(c.id) ? { ...c, sheet: before.cast.find((b) => b.id === c.id)?.sheet ?? c.sheet } : c)) };
  if (pageSpecHash(without, now) !== was.render.specHash) return [];
  const { sheets } = partsOf(after, now);
  return [
    {
      op: 'render',
      target: { kind: 'page', id: pageId },
      patch: { specHash: pageSpecHash(after, now), ...(was.render.parts ? { parts: { ...was.render.parts, ...(sheets ? { sheets } : {}) } } : {}) }
    }
  ];
};

/**
 * A page drawn while a character on it was waiting for a new picture (their clothes changed during the run): it was drawn
 * without one, so its record says so and it reads as changed with the pages from before. "Redraw the changed pages" then
 * names every page and the picture in one price, instead of a second one once the picture lands. Nothing is drawn.
 */
export const drawnWithoutPicture = (doc: ComicDoc, pageId: string): DocOp[] => {
  const page = findPage(doc, pageId);
  if (!page || page.render.status !== 'ready' || !page.render.specHash || isPageStale(doc, page)) return [];
  const onPage = new Set(page.panels.flatMap((p) => p.castIds));
  const waiting = new Set(doc.cast.filter((c) => onPage.has(c.id) && c.tier !== 'extra' && c.artSource !== 'artwork' && c.sheet.status === 'stale').map((c) => c.id));
  if (!waiting.size) return [];
  const as: ComicDoc = { ...doc, cast: doc.cast.map((c) => (waiting.has(c.id) ? { ...c, sheet: { ...c.sheet, asset: undefined } } : c)) };
  const { sheets } = partsOf(as, page);
  const patch: Partial<RenderState> = { specHash: pageSpecHash(as, page), ...(page.render.parts ? { parts: { ...page.render.parts, ...(sheets ? { sheets } : {}) } } : {}) };
  return [{ op: 'render', target: { kind: 'page', id: pageId }, patch }];
};
