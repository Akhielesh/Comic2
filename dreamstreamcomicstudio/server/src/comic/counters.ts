// Simple creation's counters (docs/features/simple-creation.md § KID-5 counters): how many questions and taps it took
// to reach the first Approve, and which of the Director's picks people change. Enums and counts only: never a word the
// person or the Director wrote, never a name, an age, an id or a price. Each is one server log line (logger.info), so it
// adds no table, no request and no timer.
//
//  - comic_simple_questions {voice, n}: at the first Approve that starts a plan on a comic with no drawn page, how
//    many question cards (blocking options cards) the Director posted before it.
//  - comic_simple_taps {voice, n}: the same moment, the taps the studio counted on this visit (the client's tally,
//    sent with approve_work_plan as `taps`; a reload starts it again).
//  - comic_picked_change {about}: a Picked-for-you tile changed (pick_option), or a pick while a Book card is offered
//    (Look, Length, Friends: a save the studio marks as a named one-tap edit; typing, drags and Undo are not picks).
//  - comic_source_adopt {from, to} and comic_source_refusal {code} (STY-4, style-from-drawings.md § Reuse and refusals):
//    a picture adopted from the person's own comics or Image workspace, or refused, as enums only (never a path, an id,
//    a title or a caption).

import { SOURCE_CODES, type ComicDoc, type Msg } from '../../../shared/comic/doc.js';
import type { DocOp, StudioAction } from '../../../shared/comic/ops.js';
import { VOICES, type Voice } from '../../../shared/comic/voice.js';
import { logger } from '../lib/logger.js';

/** The most a count says (more reads as this many). */
export const COUNTER_MAX = 99;

/** What a changed pick was about. A Picked card's own `about` outside this list, and any other change, is `other`. */
export const PICKED_ABOUT = ['style', 'pages', 'layout', 'lettering', 'idea', 'drawing', 'look', 'friends', 'other'] as const;
export type PickedAbout = (typeof PICKED_ABOUT)[number];

/** A count as the counters carry it: a whole number 0..COUNTER_MAX, or null when it is not one (nothing is logged). */
export const counterCount = (n: unknown): number | null => {
  if (typeof n !== 'number' || !Number.isFinite(n) || n < 0) return null;
  return Math.min(COUNTER_MAX, Math.floor(n));
};

/** The voice as an enum (anything else reads as balanced, the voices-off wording). */
const voiceOf = (voice: unknown): Voice => (VOICES.includes(voice as Voice) ? (voice as Voice) : 'balanced');

/** A Picked card's `about` (the Director's own short word) as one of the enum values. */
export const pickedAboutOf = (about: unknown): PickedAbout => {
  const a = typeof about === 'string' ? about.trim().toLowerCase() : '';
  return (PICKED_ABOUT as readonly string[]).includes(a) ? (a as PickedAbout) : 'other';
};

/** What a free change while a Book card is offered was about, from its ops' kinds alone (never their values). */
export const bookChangeAbout = (ops: readonly DocOp[] | null | undefined): PickedAbout => {
  const list = Array.isArray(ops) ? ops : [];
  if (list.some((o) => o?.op === 'style')) return 'look';
  if (list.some((o) => o?.op === 'format' && !!o.patch && Object.prototype.hasOwnProperty.call(o.patch, 'pageCount'))) return 'pages';
  if (list.some((o) => o?.op === 'character' || o?.op === 'character_remove')) return 'friends';
  return 'other';
};

/**
 * Whether this action is a pick on an offered Book card: a patch the studio marked as a named one-tap edit (`pick`),
 * while the comic's work plan is a proposed book.
 */
export const pickedWhileBookOffered = (
  action: StudioAction,
  plan: Pick<NonNullable<ComicDoc['workPlan']>, 'kind' | 'status'> | null | undefined
): action is Extract<StudioAction, { type: 'patch' }> => action.type === 'patch' && action.pick === true && plan?.kind === 'book' && plan.status === 'proposed';

/** The question cards the Director posted so far: options cards that wait for an answer (a Picked card does not). */
export const questionCardsIn = (conversation: readonly Msg[] | null | undefined): number => {
  let n = 0;
  for (const m of Array.isArray(conversation) ? conversation : []) {
    if (!m || m.role !== 'assistant') continue;
    for (const c of Array.isArray(m.cards) ? m.cards : []) if (c && c.type === 'options' && c.blocking !== false) n += 1;
  }
  return n;
};

/**
 * Whether this Approve is the first that starts a plan on a comic with nothing drawn yet: no drawn page, and no plan
 * of work that ran before (a plan card closed as done or ended). `drawn` is the comic's drawn page count.
 */
export const isFirstStartApprove = (doc: Pick<ComicDoc, 'conversation'>, drawn: number): boolean => {
  if (drawn > 0) return false;
  for (const m of Array.isArray(doc.conversation) ? doc.conversation : []) {
    for (const c of Array.isArray(m?.cards) ? m.cards : []) if (c && c.type === 'work_plan' && (c.closed === 'done' || c.closed === 'ended')) return false;
  }
  return true;
};

/** The two payloads at the first Approve (pure: the tests read exactly what is logged). Taps only when the client sent a count. */
export const simpleStartCounters = (voice: unknown, questions: number, taps: unknown): Array<[string, { voice: Voice; n: number }]> => {
  const v = voiceOf(voice);
  const out: Array<[string, { voice: Voice; n: number }]> = [['comic_simple_questions', { voice: v, n: counterCount(questions) ?? 0 }]];
  const t = counterCount(taps);
  if (t !== null) out.push(['comic_simple_taps', { voice: v, n: t }]);
  return out;
};

/** Logs the first-Approve counters. Never throws (a counter never stops an Approve). */
export const logSimpleStart = (voice: unknown, questions: number, taps: unknown): void => {
  try {
    for (const [event, payload] of simpleStartCounters(voice, questions, taps)) logger.info(event, payload);
  } catch {
    /* a counter is never worth a failed Approve */
  }
};

/** Logs one changed pick. Never throws. */
export const logPickedChange = (about: PickedAbout): void => {
  try {
    logger.info('comic_picked_change', { about: pickedAboutOf(about) });
  } catch {
    /* as above */
  }
};

/** Where an adopted picture came from and what it became (STY-4; STY-5 adds a Studio Original's look and a preset's art). Enums only. */
export const SOURCE_FROM = ['comic', 'image', 'original', 'preset'] as const;
export const SOURCE_TO = ['style', 'character', 'place'] as const;
/** Why a picture was not adopted: the refusal codes (shared/comic/doc.ts SOURCE_CODES) plus the studio's own misses. */
export const SOURCE_REFUSALS = [...SOURCE_CODES, 'not_found', 'no_owner', 'full', 'unreadable', 'handmade'] as const;
export type SourceRefusal = (typeof SOURCE_REFUSALS)[number];

const oneOf = <T extends string>(list: readonly T[], v: unknown, fallback: T): T => (list.includes(v as T) ? (v as T) : fallback);

/** The adoption counter's payload (pure: the tests read exactly what is logged). */
export const sourceAdoptPayload = (from: unknown, to: unknown): { from: (typeof SOURCE_FROM)[number]; to: (typeof SOURCE_TO)[number] } => ({
  from: oneOf(SOURCE_FROM, from, 'comic'),
  to: oneOf(SOURCE_TO, to, 'style')
});

/** Logs one adopted picture. Never throws. */
export const logSourceAdopt = (from: unknown, to: unknown): void => {
  try {
    logger.info('comic_source_adopt', sourceAdoptPayload(from, to));
  } catch {
    /* a counter is never worth a failed adoption */
  }
};

/** Logs one refused picture by its code (anything unknown reads as not_found). Never throws. */
export const logSourceRefusal = (code: unknown): void => {
  try {
    logger.info('comic_source_refusal', { code: oneOf<SourceRefusal>(SOURCE_REFUSALS, code, 'not_found') });
  } catch {
    /* as above */
  }
};
