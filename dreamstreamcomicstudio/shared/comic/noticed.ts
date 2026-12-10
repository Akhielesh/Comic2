// The Director's NOTICED line (dr-eye; docs/features/comic-studio-v4.md § The Director's eye). At most one thing the
// studio noticed in what it already stored (directorNotes.ts: a page check, a continuity slip, a cast card that
// contradicts itself, an edition that can't publish, words that overflow on every screen) goes at the tail of the
// Director's summary, so it can mention it in one short sentence at the end of a reply. The Director ends that sentence
// with NOTICED_MARK, which the studio removes (from the stream and the reply) and reads as the one sure sign the reply
// brought it up: then the reply records the note (msg.noticed, so it is not raised again for a few messages) and, when
// it asks nothing open, carries two free chips: "Not now" (quiet until what it is about changes) and "Don't mention
// again" (the free note_quiet action). No mark, no chips: words that merely name the same page never count.
//
// It follows KID-1's chip policy: never while an Approve is open, a plan of work waits for its Approve, or the last reply
// holds a card that waits for an answer. It is studio-only (the summary and the chat), so never in the reader or on a
// public page. Pure: the summary and the client read the same pick.

import { isBlockingCard } from './chipPolicy.js';
import type { ComicDoc, Msg, NextStep } from './doc.js';
import { directorNotes, type DirectorNote } from './directorNotes.js';
import { plainCopy, type Voice } from './voice.js';

/** A note mentioned within this many messages is not mentioned again (the person heard it and carried on). */
export const NOTICED_QUIET_MESSAGES = 6;

/** The mark the Director ends its NOTICED sentence with. The studio removes it and reads it as the mention. */
export const NOTICED_MARK = '[[noticed]]';
/** The mark as models write it (one or two brackets, a space inside). */
const MARK_RE = /\[\[?\s*noticed\s*\]\]?/i;
const MARK_ALL_RE = /[ \t]*\[\[?\s*noticed\s*\]\]?/gi;
/** A stream's tail that may still grow into the mark ("…cramped. [[not"). */
const MARK_TAIL_RE = /\[(?:\[\s*)?(?:n(?:o(?:t(?:i(?:c(?:e(?:d\s*\]?)?)?)?)?)?)?)?$/i;

/** The sources the Director may bring up on its own (the phone's small type is the Review screen's, never a mention). */
const MENTIONABLE: ReadonlySet<DirectorNote['source']> = new Set(['page_check', 'continuity', 'look', 'language', 'device']);

export interface Noticed {
  key: string;
  hash: string;
  note: DirectorNote;
  /** The summary tail line (model-facing). */
  line: string;
  /** "Not now" · "Don't mention again": free, no Director turn. */
  steps: NextStep[];
}

/** The note keys the conversation's last `window` messages brought up (msg.noticed) or carried chips for. */
export const recentlyNoticed = (conversation: readonly Msg[] | undefined, window = NOTICED_QUIET_MESSAGES): Set<string> => {
  const keys = new Set<string>();
  const recent = (conversation || []).slice(-window);
  for (const m of recent) {
    if (typeof m?.noticed === 'string') keys.add(m.noticed);
    for (const s of m?.nextSteps || []) {
      const a = s?.action as { type?: string; key?: unknown } | undefined;
      if (a?.type === 'note_quiet' && typeof a.key === 'string') keys.add(a.key);
    }
  }
  return keys;
};

/** An Approve, a plan of work waiting for its Approve, or an open card in the last reply: no NOTICED line. */
export const noticedBlocked = (doc: ComicDoc): boolean => {
  if (doc.gate?.status === 'open') return true;
  if (doc.workPlan?.status === 'proposed') return true;
  const last = [...(doc.conversation || [])].reverse().find((m) => m.role === 'assistant');
  return !!last?.cards?.some((c) => isBlockingCard(c, doc));
};

/** The chips that answer a NOTICED line. */
export const noticedSteps = (key: string, hash: string): NextStep[] => [
  { label: 'Not now', action: { type: 'note_quiet', key, hash, how: 'snooze' }, usd: 0 },
  { label: "Don't mention again", action: { type: 'note_quiet', key, how: 'mute' }, usd: 0 }
];

/**
 * The one note the Director may mention this turn, or null: a live major note that was not set aside, snoozed at the
 * same hash, muted, or mentioned in the last NOTICED_QUIET_MESSAGES messages; never while noticedBlocked. Young and
 * simple voices get everyday words (plainCopy).
 */
export function noticedOf(doc: ComicDoc, opts: { voice?: Voice; notes?: readonly DirectorNote[] } = {}): Noticed | null {
  if (!doc || noticedBlocked(doc)) return null;
  const quiet = doc.settings?.notes;
  const muted = new Set(quiet?.muted ?? []);
  const snoozed = quiet?.snoozed ?? {};
  const recent = recentlyNoticed(doc.conversation);
  const notes = opts.notes ?? directorNotes(doc);
  const note = notes.find(
    (n) =>
      !n.dismissed &&
      n.severity === 'major' &&
      MENTIONABLE.has(n.source) &&
      !n.readOnly &&
      !muted.has(n.key) &&
      snoozed[n.key] !== n.hash &&
      !recent.has(n.key)
  );
  if (!note) return null;
  const words = opts.voice ? plainCopy(note.text, opts.voice) : note.text;
  const line = `NOTICED (free, from the studio's own checks): ${words} Mention it in one short sentence at the very end of your reply only when this reply asks no question and quotes no spend; offer the fix in words, and end that sentence with ${NOTICED_MARK} (the studio removes the mark and adds "Not now" and "Don't mention again"). Never call it a problem with the person's work; never say it again once they answer.`;
  return { key: note.key, hash: note.hash, note, line, steps: noticedSteps(note.key, note.hash) };
}

/** Whether a reply brought the NOTICED note up: its sentence carries the mark (never a guess from the words). */
export const hasNoticedMark = (text: unknown): boolean => typeof text === 'string' && MARK_RE.test(text);

/** The reply without the mark (every copy of it, with the space before it). */
export const stripNoticedMark = (text: string): string => (typeof text === 'string' && /noticed/i.test(text) ? text.replace(MARK_ALL_RE, '') : text);

/** Where a streamed piece may end in the start of the mark: hold the text from there until the next piece arrives. */
export const noticedMarkTail = (text: string): number => {
  const m = MARK_TAIL_RE.exec(text);
  return m ? m.index : text.length;
};
