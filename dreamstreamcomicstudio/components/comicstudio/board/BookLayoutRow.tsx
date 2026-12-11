// The book's page family in one row (LAY-1; docs/features/page-compositions.md § Page family): "Pages: Cinematic, varied
// · Change". Change opens the family sheet, which loads on demand (components/comicstudio/layout/ stays out of the
// board's chunk). Shown only for a composed book (a page family and not handmade) with composed pages on: older books
// read exactly as before, and with the switch off the server refuses every family change, so Change would be dead.

import React, { Suspense, useRef, useState } from 'react';
import type { ComicDoc } from '../../../shared/comic/doc';
import { composedPagesOn, familyWords, isComposed } from '../../../shared/comic/composition/family';
import { cn } from '../../../lib/utils';
import { MUTED } from '../../chat/studioDesign';
import type { StudioController } from '../types';
import { GhostButton } from './ui';

const FamilySheet = React.lazy(() => import('../layout/FamilySheet'));

export const BookLayoutRow: React.FC<{ studio: StudioController; doc: ComicDoc; className?: string }> = ({ studio, doc, className }) => {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLSpanElement>(null);
  const words = composedPagesOn(studio.caps) && isComposed(doc) ? familyWords(doc.format) : undefined;
  if (!words) return null;
  return (
    <div className={cn('flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px]', className)} data-testid="book-layout-row">
      <span className={MUTED}>
        Pages: <span className="text-[var(--ds-ink)]">{words}</span>
      </span>
      <span ref={anchor}>
        <GhostButton size="xs" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)} aria-label="Change the page family">
          Change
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
