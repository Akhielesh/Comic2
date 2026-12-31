// The one line under a finished drawing in the chat (docs/features/comic-studio-v4.md § One calm reply): what the picked
// page asks for, and the one thing to do next.
//
//   Page 7: the map is missing.
//   [Fix something]  2 versions        Next page
//
// The words and the order come from shared/comic/pageStep.ts, read from the saved comic: no model, no request, no timer.
// A young creator reads them in everyday words (voice.ts plainCopy), as on the review card.
// Everything here is free. It opens the panel's fixes, the page, the reader or the page's versions, and names no price:
// a fix or a redraw is paid only inside what it opened, on a button that shows its price. The Panel sheet loads on the
// first tap (nothing of it is in the studio's first load); if it cannot load, the page opens instead.

import React, { useEffect, useRef, useState } from 'react';
import { kidsControlsOf } from '../../../../shared/comic/direct/profile';
import type { ComicDoc } from '../../../../shared/comic/doc';
import type { PageStep } from '../../../../shared/comic/pageStep';
import { plainCopy } from '../../../../shared/comic/voice';
import { cn } from '../../../../lib/utils';
import { INK } from '../../../chat/studioDesign';
import { VersionsButton } from '../../board/ImageFrame';
import { GhostButton } from '../../board/ui';
import type { PanelSheet } from '../../layout/direct/PanelSheet';
import type { ComicStudioController } from '../../useStudio';
import { useVoice } from '../../voice/useVoice';

/** "2 versions" and "Next page" stand back from the step the line leads with. */
const QUIET = 'border-transparent bg-transparent text-[var(--ds-muted)] hover:text-[var(--ds-ink)]';
/** Two lines of this line's text, kept while pages are picked so nothing below it moves. */
const TWO_LINES = '2.75em';
/** About what one line holds in the narrowest chat column. */
const ONE_LINE_CHARS = 40;

/** Whether one of these pages says more than a line: then every page's line keeps room for two. */
export const needsTwoLines = (steps: readonly Pick<PageStep, 'line'>[]): boolean => steps.length > 1 && steps.some((s) => s.line.length > ONE_LINE_CHARS);

/** Whether the line offers the page after this one. A page held back offers only its reason. */
export const offersNext = (step: PageStep, onCard: boolean): boolean => step.kind !== 'withheld' && (onCard || !!step.nextPageId);

export interface PageStepRowProps {
  studio: ComicStudioController;
  doc: ComicDoc;
  step: PageStep;
  /** Picks the next page on the card; without it "Next page" opens the comic's next page. */
  onNext?: () => void;
  /** The page `onNext` picks, for its name. */
  nextN?: number;
  /** Keep room for two lines (needsTwoLines). */
  twoLines?: boolean;
  /** The person acted on this page: the card stays on it. */
  onAct?: () => void;
}

export const PageStepRow: React.FC<PageStepRowProps> = ({ studio, doc, step, onNext, nextN, twoLines, onAct }) => {
  const { voice } = useVoice(studio);
  const words = plainCopy(step.line, voice);
  const [fix, setFix] = useState<{ Sheet: typeof PanelSheet; pageId: string; panelId: string; card: Element | null } | null>(null);
  const openFix = useRef(fix);
  openFix.current = fix;
  const mainRef = useRef<HTMLSpanElement>(null);
  // The page on the line now, and null once it is gone: a sheet that loads late never opens over another page.
  const pageNow = useRef<string | null>(null);
  useEffect(() => {
    pageNow.current = step.pageId;
    return () => {
      pageNow.current = null;
    };
  }, [step.pageId]);
  // A fix that starts drawing folds this card into its own (settle.ts), and the open sheet goes with it: the focus goes to
  // the card that stays in its place, never to the top of the page.
  useEffect(
    () => () => {
      const card = openFix.current?.card;
      if (!card) return;
      queueMicrotask(() => {
        const now = card.firstElementChild;
        if (!(now instanceof HTMLElement) || (document.activeElement && document.activeElement !== document.body)) return;
        if (!now.hasAttribute('tabindex')) now.tabIndex = -1;
        now.focus({ preventScroll: true });
      });
    },
    []
  );

  const { pageId, n } = step;
  const openPage = () => studio.openPage(pageId);
  const openFixes = async (panelId: string) => {
    try {
      const { PanelSheet: Sheet } = await import('../../layout/direct/PanelSheet');
      if (pageNow.current !== pageId) return;
      setFix({ Sheet, pageId, panelId, card: mainRef.current?.closest('[data-card-state]') ?? null });
    } catch {
      if (pageNow.current === pageId) openPage();
    }
  };
  const lead = () => {
    const does = step.step?.does;
    if (!does) return;
    onAct?.();
    if (does.type === 'read') studio.runClientAction({ type: 'open_reader', immersive: true, pageId });
    // The big-picture Panel sheet (young readers and makers) has no fixes of its own: the page does.
    else if (does.type === 'fix_panel' && !kidsControlsOf(doc, studio.caps)) void openFixes(does.panelId);
    else openPage();
  };
  const next = () => {
    if (onNext) onNext();
    else if (step.nextPageId) studio.openPage(step.nextPageId);
  };
  const closeFixes = () => {
    setFix(null);
    mainRef.current?.querySelector('button')?.focus({ preventScroll: true });
  };
  const Sheet = fix?.Sheet;

  return (
    <div data-page-step={step.kind} className="min-w-0 max-w-md space-y-1">
      <p
        aria-live="polite"
        aria-atomic="true"
        title={words}
        style={twoLines ? { minHeight: TWO_LINES } : undefined}
        className={cn('m-0 line-clamp-2 text-[13px] leading-snug [overflow-wrap:anywhere]', INK)}
      >
        {words}
      </p>
      <div role="group" aria-label={`Page ${n}`} className="flex min-w-0 flex-wrap items-center gap-1">
        {step.step && (
          <span ref={mainRef} className="inline-flex max-w-full">
            <GhostButton size="sm" onClick={lead} aria-label={`${step.step.label}: page ${n}`}>
              {step.step.label}
            </GhostButton>
          </span>
        )}
        {step.kind !== 'withheld' && <VersionsButton key={pageId} studio={studio} target={{ kind: 'page', id: pageId }} label={`Page ${n}`} className={QUIET} />}
        {offersNext(step, !!onNext) && (
          // At the end of the row, so it stays under the finger from one page to the next.
          <GhostButton size="xs" onClick={next} aria-label={onNext && nextN ? `Next page: page ${nextN}` : 'Next page: open it'} className={cn('ms-auto', QUIET)}>
            {/* A 320 px phone has no room for both words beside "See what changed" and "2 versions". */}
            <span>
              Next<span className="hidden sm:inline"> page</span>
            </span>
          </GhostButton>
        )}
      </div>
      {fix && Sheet && (
        <Sheet
          open
          onClose={closeFixes}
          studio={studio}
          pageId={fix.pageId}
          panelId={fix.panelId}
          anchorRef={mainRef}
          initialTab="fix"
          onOpenPage={() => {
            setFix(null);
            studio.openPage(fix.pageId);
          }}
        />
      )}
    </div>
  );
};

export default PageStepRow;
