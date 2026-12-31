// Which pictures stop or start matching the comic (docs/features/comic-studio-v4.md § A change reaches its picture). Pure.
//
// A character's or a place's picture is marked at the moment of the change that makes it wrong: new clothes, a new look,
// another colour mode. The mark is what the next redraw reads (plan.ts missingSheetsFor), so it draws that picture first
// and every price on the way already has it in. Undo takes the mark off again. Never derived later from the hash alone:
// an older picture the person went back to does not match either, and it is never redrawn at their cost.
//
// The cover carries no mark. It is read against the comic (coverOutOfDate), and an earlier cover the person went back to
// stays theirs.

import { archiveOf, coverCastOf, coverSpecHash, getRender, specHashFor, type Character, type ComicDoc, type Place, type RenderState, type RenderTarget } from './doc.js';
import type { DocOp } from './ops.js';
import { canServeToOwner } from './safety.js';

type PictureTarget = Extract<RenderTarget, { kind: 'sheet' } | { kind: 'place' }>;

/** A picture the studio drew and knows what from. Never the person's own drawing or upload, nor one from before the stamp. */
const isOurs = (subject: Character | Place, r: RenderState): boolean =>
  !!r.asset?.path && !!r.specHash && r.asset.source !== 'upload' && (subject as Partial<Character>).artSource !== 'artwork';

/** null, never undefined, so the clear reaches the person's screen too (a dropped one makes it read the whole comic again). */
const CLEAR = null as unknown as undefined;

/** Its picture shows the character or place as the comic has it now. */
const matches = (doc: ComicDoc, target: PictureTarget, r: RenderState): boolean => specHashFor(doc, target) === r.specHash;

/** A picture of ours that is right for the comic as it is: what a change marks. */
export const pictureIsCurrent = (doc: ComicDoc, target: RenderTarget): boolean => {
  if (target.kind !== 'sheet' && target.kind !== 'place') return false;
  const subject = (target.kind === 'sheet' ? doc.cast : doc.places).find((s) => s.id === target.id);
  return !!subject && isOurs(subject, subject.sheet) && matches(doc, target, subject.sheet);
};

/**
 * Whether a change to this character's looks reaches their picture: the next redraw of their pages draws it first. Not an
 * extra's (it waits for its own button), nor a picture that stays whatever changes: their own drawing or upload, an older
 * one they went back to, one from before the stamp.
 */
export const changeReachesPicture = (doc: ComicDoc, c: Character): boolean =>
  c.tier !== 'extra' && c.artSource !== 'artwork' && (c.sheet.status !== 'ready' || pictureIsCurrent(doc, { kind: 'sheet', id: c.id }));

const markOf = (before: ComicDoc, after: ComicDoc, target: PictureTarget, subject: Character | Place): DocOp[] => {
  const r = subject.sheet;
  // Only a picture that was there before the change: one that lands with it is what its own ops say it is.
  if (!isOurs(subject, r) || getRender(before, target)?.asset?.path !== r.asset!.path) return [];
  const was = matches(before, target, r);
  const is = matches(after, target, r);
  if (r.status === 'ready' && was && !is) return [{ op: 'render', target, patch: { status: 'stale' } }];
  // Right again: also when its new drawing did not work out in between.
  if ((r.status === 'stale' || r.status === 'failed') && !was && is) return [{ op: 'render', target, patch: { status: 'ready', error: CLEAR } }];
  return [];
};

/**
 * The marks a change needs, in the same save: a picture that matched the comic before it and does not any more needs a
 * new one, and one that matches again (Undo, or the old words typed back) is current. Nothing for a picture that did
 * not match before either (the person chose it, or the comic is older than the stamp).
 */
export const pictureMarks = (before: ComicDoc, after: ComicDoc): DocOp[] =>
  before === after
    ? []
    : [
        ...after.cast.flatMap((c) => markOf(before, after, { kind: 'sheet', id: c.id }, c)),
        ...after.places.flatMap((p) => markOf(before, after, { kind: 'place', id: p.id }, p))
      ];

/**
 * Pictures of a run that no longer match, because the comic changed while it was drawing: those drawn since `since`, and
 * those in `kept`, which were current when it started and were put back (a Stop, a drawing that was refused).
 */
export const changedWhileDrawing = (doc: ComicDoc, targets: readonly RenderTarget[], since: number, kept: readonly RenderTarget[] = []): DocOp[] =>
  [...new Set([...targets, ...kept])].flatMap((target): DocOp[] => {
    if (target.kind !== 'sheet' && target.kind !== 'place') return [];
    const subject = (target.kind === 'sheet' ? doc.cast : doc.places).find((s) => s.id === target.id);
    const r = subject?.sheet;
    if (!subject || !r || r.status !== 'ready' || !isOurs(subject, r) || !(kept.includes(target) || r.asset!.at >= since)) return [];
    return matches(doc, target, r) ? [] : [{ op: 'render', target, patch: { status: 'stale' } }];
  });

/** Every order of a short list, one after the other. */
function* orders<T>(list: readonly T[]): Generator<T[]> {
  if (list.length < 2) yield [...list];
  else for (let i = 0; i < list.length; i += 1) for (const rest of orders([...list.slice(0, i), ...list.slice(i + 1)])) yield [list[i], ...rest];
}

/** Answers of coverMatches for a cover that is not the comic's own hash: six people stand in 720 orders, and one screen asks often. */
const sameInAnotherOrder = new Map<string, boolean>();

/**
 * The cover shows what the comic says. Its record lists the people by how often they are on the pages, so moving someone
 * in or out of a panel can turn that list round while nothing on the cover changed: any order of the same people is the
 * same cover, and it is never offered again at their cost.
 */
export const coverMatches = (doc: ComicDoc): boolean => {
  const { specHash } = doc.cover.render;
  const now = coverSpecHash(doc);
  if (!specHash || specHash === now) return specHash === now;
  const key = `${specHash} ${now}`;
  let same = sameInAnotherOrder.get(key);
  if (same === undefined) {
    same = false;
    for (const people of orders(coverCastOf(doc))) if ((same = coverSpecHash(doc, people) === specHash)) break;
    if (sameInAnotherOrder.size >= 200) sameInAnotherOrder.clear();
    sameInAnotherOrder.set(key, same);
  }
  return same;
};

/** When the drawing under a version was made: an edit or a fit is as old as the picture it was made from. */
const drawnAt = (at: number, parentPath: string | undefined, versions: readonly { path: string; at: number; parentPath?: string }[]): number => {
  let when = at;
  let parent = parentPath;
  for (let i = 0; parent && i < 40; i += 1) {
    const from = versions.find((v) => v.path === parent);
    if (!from) break;
    when = from.at;
    parent = from.parentPath;
  }
  return when;
};

/**
 * Whether the cover just put back (`doc` has it) is one the person keeps against what the comic says now: it shows other
 * words, another look or other people, and a later cover, drawn from something else, waits behind it. Not when it shows
 * the comic as it is, not between two takes of the same words, not for the newest cover (an Undo of a look at an older
 * one), and not when the later one is held back (the studio put this one back itself) or was only cut from a page.
 * Recorded at that moment (RenderState.kept), so a change made afterwards still counts. Read here only for a pick out of
 * the versions: an Undo puts back what stood, and the studio's own way back is never a choice (`kept` on the op).
 */
export const keptOnPurpose = (doc: ComicDoc): boolean => {
  const { render } = doc.cover;
  if (!render.asset?.path || !render.specHash || coverMatches(doc)) return false;
  const versions = [...(render.history ?? []), ...archiveOf(doc).filter((v) => v.targetKey === 'cover')];
  const mine = drawnAt(render.asset.at, render.parentPath, versions);
  return versions.some((v) => v.origin !== 'derived' && v.at > mine && !!v.specHash && v.specHash !== render.specHash && canServeToOwner(v));
};

/** The cover was drawn from other words, another look or other people than the comic has now, and not by choice. */
export const coverMoved = (doc: ComicDoc): boolean => !!doc.cover.render.specHash && !coverMatches(doc) && !doc.cover.render.kept;

/** The cover was drawn from an older title, look or character, and the person did not choose it that way. */
export const coverOutOfDate = (doc: ComicDoc): boolean => {
  const render = doc.cover?.render;
  if (doc.handmade || doc.book?.cover === 'none' || !render?.asset?.path) return false;
  if (render.status !== 'ready' && render.status !== 'stale') return false;
  return !render.specHash || coverMatches(doc) ? render.status === 'stale' : coverMoved(doc);
};
