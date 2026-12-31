// The finish line (fn-premiere): the pure rules behind "While it draws", the Meet the cast page and the premiere.
//
// One home for each rule, so the studio, the exports, the server and the public snapshot agree:
// - titleIdeas: THE title-idea path (the Director's offer_finishing, and later the release copy, filter through it);
// - castPlateMembers / castCropBox / castPlateRole: who is on the Meet the cast page and which part of their sheet;
// - bookComplete / premiereDue: when "Your comic is ready" plays (progressState is the single "drawn" truth).
// Pure and dependency-light (doc types, safety and renderOutcome only).

import { bookOf, type AssetRef, type Box, type Character, type ComicDoc } from './doc.js';
import { progressState } from './renderOutcome.js';
import { canServeToOwner } from './safety.js';

// ── Title ideas ──────────────────────────────────────────────────────────────

/** At most this many title ideas on one card. */
export const TITLE_IDEAS_MAX = 3;
/** A title idea's longest form (characters). */
export const TITLE_IDEA_CHARS = 60;
/** Words per idea: at most 4 for young and simple voices (the kids card's labels), 8 otherwise. */
export const TITLE_IDEA_WORDS = { kids: 4, grownUp: 8 } as const;

const squash = (s: string): string => s.replace(/\s+/g, ' ').trim();
const foldTitle = (s: string): string => squash(s).toLowerCase().replace(/[^\p{L}\p{N} ]+/gu, '');

/**
 * Clean candidate titles into at most three distinct ideas: trimmed, wrapping quotes and trailing full stops dropped,
 * at most `words` words and 60 characters (an idea over either is dropped, never cut mid-thought), no duplicates
 * (case and punctuation folded), and never the comic's current title. Anything that is not a string is ignored.
 */
export function titleIdeas(raw: unknown, doc: Pick<ComicDoc, 'brief' | 'cover'>, opts: { kids?: boolean } = {}): string[] {
  const words = opts.kids ? TITLE_IDEA_WORDS.kids : TITLE_IDEA_WORDS.grownUp;
  const current = foldTitle(String(doc.cover?.title || doc.brief?.title || ''));
  const seen = new Set<string>(current ? [current] : []);
  const out: string[] = [];
  for (const item of Array.isArray(raw) ? raw : []) {
    if (typeof item !== 'string') continue;
    const t = squash(item)
      .replace(/^["'“”‘’«»]+|["'“”‘’«»]+$/g, '')
      .replace(/[.。]+$/u, '')
      .trim();
    if (!t || t.length > TITLE_IDEA_CHARS || t.split(' ').length > words) continue;
    const key = foldTitle(t);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(t);
    if (out.length >= TITLE_IDEAS_MAX) break;
  }
  return out;
}

// ── Meet the cast ────────────────────────────────────────────────────────────

/** The Meet the cast page holds at most this many cast members. */
export const CAST_PLATE_MAX = 6;

export interface CastPlateMember {
  id: string;
  name: string;
  /** The role word under the name (castPlateRole): never the creator's private role notes. */
  role: string;
  /** The ready sheet the figure is cut from (known size). */
  asset: AssetRef;
  /** The part of the sheet the figure shows, 0..1 of the image. */
  crop: Box;
}

/**
 * The role word under a name: Lead, Support, Companion (a support animal), Extra or Prop. Derived from the cast tier
 * and kind only, so nothing the creator typed as private planning notes reaches a page.
 */
export const castPlateRole = (c: Pick<Character, 'tier' | 'kind'>): string => {
  if (c.tier === 'lead') return 'Lead';
  if (c.tier === 'extra') return c.kind === 'object' || c.kind === 'vehicle' ? 'Prop' : 'Extra';
  return c.kind === 'animal' ? 'Companion' : 'Support';
};

/** A Meet the cast figure frame's width over its height (portrait 3:4): the plate's frames and the published crops. */
export const CAST_FIGURE_ASPECT = 3 / 4;

/**
 * The figure's part of a sheet (0..1 of the image), already the frame's 3:4 shape. A studio model sheet is a landscape
 * turnaround (front, three-quarter and side views left to right, close-ups bottom right): the figure is its front view,
 * the left third. A squarish sheet (a handmade book's drawing: one standing figure above its close-ups) shows its top
 * 60%; a portrait sheet shows all of it. That region is then trimmed to 3:4, centred across and kept to the top so
 * heads stay in. A sheet already 3:4 (a published crop) is used whole, so the public page shows the same figure.
 */
export const castCropBox = (asset: Pick<AssetRef, 'w' | 'h'>): Box => {
  const w = asset.w || 0;
  const h = asset.h || 0;
  if (!(w > 0 && h > 0)) return { x: 0, y: 0, w: 1, h: 1 };
  const r = w / h;
  const region: Box = r >= 1.2 ? { x: 0, y: 0, w: 1 / 3, h: 1 } : r > 0.85 ? { x: 0, y: 0, w: 1, h: 0.6 } : { x: 0, y: 0, w: 1, h: 1 };
  const shape = (region.w * w) / (region.h * h);
  // Already the frame's shape, give or take a rounded pixel: used whole.
  if (Math.abs(shape / CAST_FIGURE_ASPECT - 1) < 0.02) return region;
  if (shape > CAST_FIGURE_ASPECT) {
    const keep = region.w * (CAST_FIGURE_ASPECT / shape);
    return { x: region.x + (region.w - keep) / 2, y: region.y, w: keep, h: region.h };
  }
  return { ...region, h: region.h * (shape / CAST_FIGURE_ASPECT) };
};

const TIER_ORDER: Record<Character['tier'], number> = { lead: 0, support: 1, extra: 2 };

/** A sheet the page can show: drawn, its size known, and not blocked for the owner. */
const shownSheet = (c: Character): AssetRef | undefined => {
  const a = c.sheet?.status === 'ready' || c.sheet?.status === 'stale' ? c.sheet.asset : undefined;
  return a?.path && a.w && a.h && canServeToOwner(a) ? a : undefined;
};

/** Who is on the Meet the cast page: up to six with a shown sheet, leads first, then support, then extras (cast order within a tier). */
export function castPlateMembers(doc: Pick<ComicDoc, 'cast'>): CastPlateMember[] {
  const out: (CastPlateMember & { order: number; at: number })[] = [];
  (doc.cast || []).forEach((c, at) => {
    const asset = shownSheet(c);
    if (!asset) return;
    out.push({ id: c.id, name: squash(c.name || '') || 'Unnamed', role: castPlateRole(c), asset, crop: castCropBox(asset), order: TIER_ORDER[c.tier] ?? 3, at });
  });
  return out
    .sort((a, b) => a.order - b.order || a.at - b.at)
    .slice(0, CAST_PLATE_MAX)
    .map(({ order: _order, at: _at, ...m }) => m);
}

/** The Meet the cast page shows: the creator switched it on and at least one cast member has a sheet to show. */
export const castPageShown = (doc: Pick<ComicDoc, 'book' | 'cast'>): boolean => !!doc.book?.castPage && castPlateMembers(doc).length > 0;

// ── The premiere ─────────────────────────────────────────────────────────────

/**
 * The premiere's cutoff (2026-12-05 UTC, when it was built). A comic that was complete before it never premieres:
 * "Your comic is ready" is the moment a book is finished, not a surprise on a comic someone finished last year.
 */
export const PREMIERE_SINCE = Date.UTC(2026, 11, 5);

/** Every planned page is drawn (progressState's own "drawn": a withheld or failed page is not). At least one page. */
export const bookComplete = (doc: Pick<ComicDoc, 'pages'>): boolean =>
  (doc.pages || []).length > 0 && doc.pages.every((p) => progressState(p.render) === 'drawn');

const atOf = (a: { at?: unknown } | undefined | null): number => (typeof a?.at === 'number' && a.at > 0 ? a.at : Infinity);

/**
 * When the book became complete: the latest of each page's FIRST drawing (its earliest version: the current one, its
 * history, or one moved to the archive). A redraw of a page that was already drawn never moves it, so a comic
 * finished last year stays finished last year when someone redraws a page today. 0 when a page has no known time.
 */
export const completedAt = (doc: Pick<ComicDoc, 'pages' | 'archive'>): number => {
  const archived = new Map<string, number>();
  for (const v of doc.archive || []) {
    const at = atOf(v);
    if (typeof v.targetKey === 'string' && at < (archived.get(v.targetKey) ?? Infinity)) archived.set(v.targetKey, at);
  }
  let latest = 0;
  for (const p of doc.pages || []) {
    const first = Math.min(atOf(p.render.asset), ...(p.render.history || []).map(atOf), archived.get(`page:${p.id}`) ?? Infinity);
    if (first === Infinity) return 0;
    latest = Math.max(latest, first);
  }
  return latest;
};

const BUSY = new Set(['queued', 'drawing']);

/**
 * The offer on the comic's one card still waits for its Approve: an offered plan of work, except a book's once every
 * page is drawn. Such a book was drawn another way (a button on the board, an older card), so nothing it offered is left
 * but perhaps a cover, which has its own button: the strip, My comics and "Your comic is ready" (stage.ts, attention.ts
 * and finishInProgress all read this) stop waiting for a card that has nothing to say. A page that failed or is withheld
 * is not drawn, so a book with one still waits.
 */
export const bookOfferStands = (doc: Pick<ComicDoc, 'pages' | 'workPlan'>): boolean => {
  const plan = doc?.workPlan;
  return !!plan && plan.status === 'proposed' && !(plan.kind === 'book' && bookComplete({ pages: Array.isArray(doc.pages) ? doc.pages : [] }));
};

const inWork = (r: { status?: string } | undefined | null): boolean => r?.status === 'queued' || r?.status === 'rendering';
const sheetsInWork = (doc: ComicDoc): boolean => (doc.cast ?? []).some((c) => inWork(c?.sheet));

/** A picture the rest of a stopped book counts is being drawn: what is left is known when it is done, or has failed. */
export const picturesInWork = (doc: ComicDoc): boolean => sheetsInWork(doc) || inWork(doc.cover?.render) || (doc.pages ?? []).some((p) => inWork(p?.render));

/**
 * The offered card waits for pictures (workPlan.ts offerWaits): character pictures the rest is drawn from, or, beside what
 * is left of a stopped book, a page or the cover. Here, not there: My comics asks it and shows no prices.
 */
export const offerWaitsForPictures = (doc: ComicDoc): 'sheets' | 'drawing' | null => {
  const plan = doc.workPlan;
  if (plan?.status !== 'proposed') return null;
  if (sheetsInWork(doc)) return 'sheets';
  return plan.kind !== 'book' && picturesInWork(doc) ? 'drawing' : null;
};

/**
 * The finish is still being made: a plan of work is live (an offer that stands, running, or paused waiting on the person:
 * its cover or other steps may still come), or the cover or a page is queued or drawing. The premiere waits for it, so it
 * never plays on a book the plan is about to finish (and never offers a cover the plan will draw).
 */
export const finishInProgress = (doc: Pick<ComicDoc, 'pages' | 'cover' | 'workPlan'>): boolean =>
  bookOfferStands(doc) ||
  doc.workPlan?.status === 'running' ||
  doc.workPlan?.status === 'paused' ||
  BUSY.has(progressState(doc.cover?.render)) ||
  (doc.pages || []).some((p) => BUSY.has(progressState(p.render)));

/**
 * "Your comic is ready" plays now: the book is complete for the first time, it has not premiered on any device, it
 * is a studio comic (a handmade book has its own finale), nothing of its finish is still on the way (a live plan of
 * work, a cover or page drawing), and it became complete after the premiere's cutoff.
 */
export const premiereDue = (doc: Pick<ComicDoc, 'pages' | 'book' | 'handmade' | 'cover' | 'workPlan' | 'archive'>): boolean =>
  !bookOf(doc as ComicDoc).premieredAt &&
  !doc.handmade &&
  bookComplete(doc) &&
  !finishInProgress(doc) &&
  completedAt(doc) >= PREMIERE_SINCE;

// ── Dedication ───────────────────────────────────────────────────────────────

/** The inside-cover line is at most this long (ReaderSettings.dedication). */
export const DEDICATION_CHARS = 140;

/**
 * The kids card's "Who is this book for?": a name or a few words becomes "For Grandma"; a whole sentence the
 * creator wrote ("To my brave little brother") is kept as written. Trimmed to the dedication's 140 characters.
 */
export const dedicationFor = (who: string): string => {
  const t = squash(who);
  if (!t) return '';
  const line = /^(for|to)\b/i.test(t) || t.split(' ').length > 4 ? t : `For ${t}`;
  return line.slice(0, DEDICATION_CHARS);
};
