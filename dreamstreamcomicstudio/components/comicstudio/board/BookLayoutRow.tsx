// The book's page layouts above its pages (docs/features/page-compositions.md § Page family, § The book strip).
//
//   • BookLayoutRow, one row: "Pages: Cinematic, varied · Change" on a book the Director lays out; on an older comic,
//     planned before page families, "Pages: plain rows · Design these pages". Both open the family sheet, which says
//     what changes and what stays before anything does.
//   • BookRhythm: every page in a row as a small picture of its layout (layout/RhythmStrip.tsx).
//
// Both load on demand (components/comicstudio/layout/ stays out of the board's chunk) and show only where page layouts
// are on for the person: with them off the server refuses every change, so the buttons would be dead.

import React, { Suspense, useRef, useState } from 'react';
import type { ComicDoc } from '../../../shared/comic/doc';
import type { PriceBook } from '../../../shared/comic/modelLock';
import { composedLayoutsOn, familyWords, isComposed } from '../../../shared/comic/composition/family';
import { cn } from '../../../lib/utils';
import { MUTED } from '../../chat/studioDesign';
import type { StudioController } from '../types';
import { GhostButton } from './ui';

const FamilySheet = React.lazy(() => import('../layout/FamilySheet'));
const RhythmStrip = React.lazy(() => import('../layout/RhythmStrip'));

/** An older comic whose pages can be laid out: it has pages with panels, no family yet, and is not a handmade book. */
export const canDesignPages = (doc: Pick<ComicDoc, 'format' | 'handmade' | 'pages'>): boolean =>
  !doc.format.layoutFamily && !doc.handmade && doc.pages.some((p) => p.panels.length > 0);

export const BookLayoutRow: React.FC<{ studio: StudioController; doc: ComicDoc; className?: string }> = ({ studio, doc, className }) => {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLSpanElement>(null);
  const on = composedLayoutsOn(studio.caps);
  const words = on && isComposed(doc) ? familyWords(doc.format) : undefined;
  const older = on && !words && canDesignPages(doc);
  if (!words && !older) return null;
  return (
    <div className={cn('flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px]', className)} data-testid="book-layout-row">
      <span className={MUTED}>
        Pages: <span className="text-[var(--ds-ink)]">{words ?? 'plain rows'}</span>
      </span>
      <span ref={anchor}>
        <GhostButton size="xs" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)} {...(older ? {} : { 'aria-label': 'Change the page family' })}>
          {older ? 'Design these pages' : 'Change'}
        </GhostButton>
      </span>
      {open && (
        <Suspense fallback={null}>
          <FamilySheet open onClose={() => setOpen(false)} anchorRef={anchor} studio={studio} />
        </Suspense>
      )}
    </div>
  );
};

export interface BookRhythmProps {
  studio: StudioController;
  doc: ComicDoc;
  byok: boolean;
  prices?: PriceBook;
  /** Pages in an open approval. */
  waiting?: ReadonlySet<string>;
}

/** The strip, once the book has pages the Director lays out (the strip itself hides for a single page). */
export const BookRhythm: React.FC<BookRhythmProps> = (props) => {
  if (!composedLayoutsOn(props.studio.caps) || !isComposed(props.doc) || !props.doc.pages.length) return null;
  return (
    <Suspense fallback={null}>
      <RhythmStrip {...props} />
    </Suspense>
  );
};
