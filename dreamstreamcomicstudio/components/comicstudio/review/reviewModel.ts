// Review my comic (dr-eye; docs/features/comic-studio-v4.md § Review my comic): what each note's buttons do, pure so
// the card, the screen, the QA scene and the tests share one answer. Nothing here spends: Dismiss is a free patch, a fix
// is a free studio action, free ops or a tab, and "Look closer" is a message the person sends (the Director states its
// small cost). The one paid way on, "Fix panel N", opens that panel's Panel sheet on its Fix tab (the board's own quick
// fixes and Redraw panel N): each shows its price and starts only on the person's tap.

import type { ClientAction, ComicDoc } from '../../../shared/comic/doc';
import type { DocOp, StudioAction } from '../../../shared/comic/ops';
import type { DirectorNote, DirectorNoteSource } from '../../../shared/comic/directorNotes';
import { withDismissed } from '../../../shared/comic/noteQuiet';

/** The words a note's source reads as (an eyebrow over the note). */
export const SOURCE_WORDS: Readonly<Record<DirectorNoteSource, string>> = {
  page_check: 'Page check',
  device: 'On screens',
  continuity: 'Continuity',
  look: 'Cast',
  language: 'Languages'
};

/**
 * The ops that set a note aside (or bring it back): a page check through the #311 `finding` op, tied to the drawing it
 * checked; anything else through settings.notes.dismissed at the note's hash. Empty when it can't be set aside.
 */
export const dismissOps = (doc: ComicDoc, note: DirectorNote, dismissed: boolean): DocOp[] => {
  if (note.readOnly) return [];
  if (note.finding) {
    const f = note.finding;
    return [{ op: 'finding', pageId: f.pageId, id: f.id, check: f.check, ...(f.issueIndex !== undefined ? { issueIndex: f.issueIndex } : {}), patch: { dismissed } }];
  }
  if (note.source === 'page_check') return [];
  return [{ op: 'settings', patch: { notes: withDismissed(doc.settings?.notes, note.key, dismissed ? note.hash : null) } }];
};

/** A note's one-tap free fix: a studio action (no Director turn, nothing spent) or a place in the studio. */
export type NoteFixRun = { kind: 'act'; action: StudioAction } | { kind: 'patch'; ops: DocOp[]; label: string } | { kind: 'client'; action: ClientAction };

export const fixRunOf = (note: DirectorNote): NoteFixRun | null => {
  const fix = note.fix;
  if (!fix) return null;
  if (fix.kind === 'relayout') return { kind: 'act', action: { type: 'relayout_balloons', pageId: fix.pageId } };
  if (fix.kind === 'languages') return { kind: 'client', action: { type: 'open_tab', tab: 'languages', review: { lang: fix.lang, ...(fix.lineId ? { lineId: fix.lineId } : {}) } } };
  if (fix.kind === 'ops') return fix.ops.length ? { kind: 'patch', ops: fix.ops, label: fix.label } : null;
  return { kind: 'client', action: { type: 'open_tab', tab: 'cast' } };
};

/** The calm line for a free change the studio could not save (nothing changed, and nothing says "Done"). */
export const REVIEW_FAILED = 'That could not be done just now. Nothing changed; try again in a moment.';

/** The message "Look closer at page N" sends: the Director's look gate reads it as a direct ask to look at that page. */
export const lookCloserText = (page: number): string => `Look closer at page ${page} and tell me what you see.`;

/** "3 notes · 1 set aside" for the screen's header (a live region reads it). */
export const notesSummary = (notes: readonly DirectorNote[]): string => {
  const live = notes.filter((n) => !n.dismissed).length;
  const aside = notes.length - live;
  if (!notes.length) return 'Nothing to look at: every check passed.';
  const head = live === 0 ? 'Nothing left to look at' : `${live} ${live === 1 ? 'note' : 'notes'}`;
  return aside ? `${head} · ${aside} set aside` : head;
};
