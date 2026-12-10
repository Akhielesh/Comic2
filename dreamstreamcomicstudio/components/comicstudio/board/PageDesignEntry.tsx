// The ways into the Page design sheet (LAY-4; docs/features/page-compositions.md § Page designs). The sheet loads on
// demand (components/comicstudio/layout/ stays out of the board's chunk); these are thin:
//
//   • PageDesignRow: "Page design: Studio · Change" in the Style tab and under the Pages tab header.
//   • PageDesignButton: "Page design" beside Layout in the page editor's page actions.
//
// Offered for a comic that can wear a design (not handmade, not a webtoon) when composed pages are on for this person,
// or when the comic already wears one (so it can always be changed or taken off). Older comics read exactly as before.

import React, { Suspense, useRef, useState } from 'react';
import { BookOpen } from 'lucide-react';
import type { ComicDoc } from '../../../shared/comic/doc';
import { designable, designEntry, designOf } from '../../../shared/comic/composition/designs';
import { composedPagesOn } from '../../../shared/comic/composition/family';
import { cn } from '../../../lib/utils';
import { MUTED } from '../../chat/studioDesign';
import type { StudioController } from '../types';
import { GhostButton } from './ui';

const PageDesignSheet = React.lazy(() => import('../layout/PageDesignSheet'));

/** Whether this comic's pages can take a design here. */
export const pageDesignOffered = (doc: ComicDoc | null | undefined, caps: StudioController['caps'] | undefined): boolean =>
  !!doc && designable(doc) && (composedPagesOn(caps) || !!doc.pageDesign);

/** The design's name for the row ("Classic" when the pages are as drawn). */
export const pageDesignWords = (doc: ComicDoc): string => (designOf(doc) ?? designEntry('classic')).label;

const useSheet = (openFirst = false) => {
  const [open, setOpen] = useState(openFirst);
  const anchor = useRef<HTMLSpanElement>(null);
  return { open, setOpen, anchor };
};

export const PageDesignRow: React.FC<{ studio: StudioController; doc: ComicDoc; className?: string; /** Open the sheet on mount (the QA scene). */ defaultOpen?: boolean }> = ({
  studio,
  doc,
  className,
  defaultOpen
}) => {
  const { open, setOpen, anchor } = useSheet(defaultOpen);
  if (!pageDesignOffered(doc, studio.caps)) return null;
  return (
    <div className={cn('flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px]', className)} data-testid="page-design-row">
      <span className={MUTED}>
        Page design: <span className="text-[var(--ds-ink)]">{pageDesignWords(doc)}</span>
      </span>
      <span ref={anchor}>
        <GhostButton size="xs" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)} aria-label="Change the page design" data-testid="page-design-change">
          Change
        </GhostButton>
      </span>
      {open && (
        <Suspense fallback={null}>
          <PageDesignSheet open onClose={() => setOpen(false)} anchorRef={anchor} studio={studio} />
        </Suspense>
      )}
    </div>
  );
};

export const PageDesignButton: React.FC<{ studio: StudioController; doc: ComicDoc; className?: string }> = ({ studio, doc, className }) => {
  const { open, setOpen, anchor } = useSheet();
  if (!pageDesignOffered(doc, studio.caps)) return null;
  return (
    <>
      <span ref={anchor} className={cn('inline-flex min-w-0', className)}>
        <GhostButton size="sm" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)} className="min-w-0" data-testid="editor-page-design">
          <BookOpen className="h-3.5 w-3.5 shrink-0" aria-hidden /> <span className="truncate">Page design</span>
        </GhostButton>
      </span>
      {open && (
        <Suspense fallback={null}>
          <PageDesignSheet open onClose={() => setOpen(false)} anchorRef={anchor} studio={studio} />
        </Suspense>
      )}
    </>
  );
};
