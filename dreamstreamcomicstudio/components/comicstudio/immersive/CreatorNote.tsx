// "Behind the pages" in the reader (PUB-4; docs/features/comic-reader.md § Extras): the creator's note under the page on
// screen, shown only when the reader switched "Show the creator's notes" on. It sits in a strip of its own at the bottom
// of the reading room: the stage is given that much less height (ImmersiveReader), so the note is never drawn over the
// art. A quiet card in the reader's own HUD inks; English chrome ("Page 3"), the note in the creator's words.

import React from 'react';
import { RADIUS_PANEL } from '../../chat/studioDesign';

/** The strip's height in px (three lines of a note and its page label). */
export const CREATOR_NOTE_STRIP = 96;

/**
 * The strip the stage gives up while the reader shows the notes: the same on every page of the book (a page without a
 * note leaves it empty), so turning a page never resizes the art. None while the notes are off or the book has none.
 */
export const noteStripHeight = (shown: boolean, notesInBook: number): number => (shown && notesInBook > 0 ? CREATOR_NOTE_STRIP : 0);

export interface ShownNote {
  pageId: string;
  n: number;
  text: string;
}

/** The notes of the pages on screen (a spread shows both), in reading order. */
export function notesForItems(notes: readonly ShownNote[], items: readonly ({ page?: { id: string } } | undefined)[]): ShownNote[] {
  const byId = new Map(notes.map((n) => [n.pageId, n]));
  return items.flatMap((it) => (it?.page && byId.has(it.page.id) ? [byId.get(it.page.id)!] : []));
}

/**
 * `lang` is the comic's own language (the notes are the creator's words, never translated): the reader's root is in the
 * app's language (English chrome), so the note says its own for screen readers, like a chapter's name.
 */
export const CreatorNote: React.FC<{ notes: readonly ShownNote[]; height: number; lang?: string }> = ({ notes, height, lang }) => (
  <aside
    aria-label="The creator’s note"
    data-part="creator-note"
    data-no-turn
    className="pointer-events-auto absolute flex items-center justify-center px-3"
    style={{ left: 'var(--sa-left)', right: 'var(--sa-right)', bottom: 'var(--sa-bottom)', height }}
  >
    <div className={`flex max-h-full w-full max-w-[720px] flex-col gap-1 overflow-y-auto ${RADIUS_PANEL} bg-[var(--ds-reader-panel)] px-4 py-2.5 text-[var(--ds-reader-hud-ink)]`}>
      {notes.map((n) => (
        <p key={n.pageId} className="m-0 text-[13px] leading-snug">
          <span lang="en" className="mr-1.5 text-[12px] font-semibold text-[var(--ds-reader-hud-muted)]">
            Page {n.n}
          </span>
          <span lang={lang} dir="auto">
            {n.text}
          </span>
        </p>
      ))}
    </div>
  </aside>
);

export default CreatorNote;
