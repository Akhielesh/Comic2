// Share button (contract §13.3): the studio header's Share slot (opens the Share sheet; a status
// dot shows green = Library + link, blue = Link only, amber = changes since publishing), and the reader's
// share action when given a `target`: that is ReaderShare (Web Share, else a small menu with Copy link,
// the channel intents and LinkedIn), which carries none of the Share sheet's code. ReaderShare and the ds Menu
// under it load on demand, so the studio, which imports this button for its header, never downloads them;
// until they arrive the same button stands in, and a tap on it opens the menu once they have. A load that
// fails never reaches the page: the stand-in stays and the next tap tries again.
// Icon + label from 768 px, icon-only when compact; 44 px targets. The sheet can also be opened
// from anywhere with `openShareSheet()` (a window event the mounted button listens for).

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Share2 } from 'lucide-react';
import type { ComicDoc } from '../../../shared/comic/doc';
import type { StudioController } from '../types';
import { cx } from '../conversation/ui';
import type { ReaderShareProps } from './ReaderShare';
import { readerShareTriggerClass } from './readerShareTrigger';
import { ShareSheet } from './ShareSheet';
import { OPEN_SHARE_EVENT, shareSectionOf, type ShareSheetSection } from './openShare';

import { FOCUS_RING, STATUS_DOT, TONE_FILL } from '../../chat/studioDesign';
export interface ShareTarget {
  url: string;
  title: string;
  text?: string;
  coverUrl?: string;
  onShared?: ReaderShareProps['onShared'];
}

export interface ShareButtonProps {
  studio?: StudioController;
  target?: ShareTarget;
  compact?: boolean;
  /** The studio header has moved Share into ⋯: render the sheet only (it still answers openShareSheet()). */
  inMenu?: boolean;
}

export { OPEN_SHARE_EVENT, openShareSheet } from './openShare';

/**
 * Where a comic is shared, in the words the header's Share button and the phone ⋯ menu's Share row both use: the state
 * ("private", "paused", "Library + link" or "Link only") and, when the owner should act, a note ("changes not
 * published" while the link is behind, "the link isn’t active" while review has paused it). The ⋯ row shows the state
 * on its right and the note on its own line, so a narrow menu never cuts the note off.
 */
export const shareStatus = (publication: ComicDoc['publication'] | undefined, behind: boolean): { state: string; note?: string } => {
  if (!publication) return { state: 'private' };
  if (publication.status === 'suspended') return { state: 'paused', note: 'the link isn’t active' };
  return { state: publication.visibility === 'public' ? 'Library + link' : 'Link only', note: behind ? 'changes not published' : undefined };
};

/** The Share button's status in one phrase: "private", "Library + link", "Link only, changes not published"… */
export const shareStatusWords = (publication: ComicDoc['publication'] | undefined, behind: boolean): string => {
  const { state, note } = shareStatus(publication, behind);
  return note ? `${state}, ${note}` : state;
};

const buttonCls = (compact?: boolean) =>
  cx(
    `relative inline-flex h-11 items-center justify-center gap-1.5 rounded-xl text-[13px] font-medium text-[var(--ds-ink)] hover:bg-[var(--ds-hover)] ${FOCUS_RING} touch-manipulation`,
    compact ? 'w-11' : 'px-3'
  );

type ReaderShareView = React.ComponentType<ReaderShareProps>;
let readerShareView: ReaderShareView | null = null;
let readerShareLoad: Promise<ReaderShareView> | null = null;

/**
 * ReaderShare's chunk, fetched once. Not React.lazy: a failed fetch (offline, or a deploy that replaced the chunk; the
 * boot's preload handler may reload the page first) would throw into the app's error boundary and take the reader
 * with it. Here it only clears the cache, so the next tap fetches again.
 */
const loadReaderShare = (): Promise<ReaderShareView> =>
  (readerShareLoad ??= import('./ReaderShare')
    .then((m) => {
      if (!m?.ReaderShare) throw new Error('ReaderShare did not load');
      return (readerShareView = m.ReaderShare);
    })
    .catch((err: unknown) => {
      readerShareLoad = null;
      throw err;
    }));

/** The reader's Share: ReaderShare, with the same button standing in until it has loaded (a tap there is remembered). */
const ReaderShareTarget: React.FC<{ target: ShareTarget; compact?: boolean }> = ({ target, compact }) => {
  const [View, setView] = useState<ReaderShareView | null>(() => readerShareView);
  const [tapped, setTapped] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (View) return;
    let live = true;
    loadReaderShare().then(
      (loaded) => live && setView(() => loaded),
      () => undefined // the stand-in stays; a tap tries again
    );
    return () => {
      live = false;
    };
  }, [View, attempt]);
  if (View) return <View url={target.url} title={target.title} text={target.text} onShared={target.onShared} compact={compact} defaultOpen={tapped} />;
  return (
    <button
      type="button"
      data-loading=""
      aria-label={compact ? 'Share' : undefined}
      aria-haspopup="menu"
      aria-expanded={false}
      className={readerShareTriggerClass(compact)}
      onClick={() => {
        setTapped(true);
        setAttempt((n) => n + 1);
      }}
    >
      <Share2 className="size-[18px]" aria-hidden />
      {!compact && <span className="truncate">Share</span>}
    </button>
  );
};

export const ShareButton: React.FC<ShareButtonProps> = ({ studio, target, compact, inMenu }) => {
  const [open, setOpen] = useState(false);
  // The section an open request asked for (a board's Extras clip opens the sheet on its Extras row).
  const [section, setSection] = useState<ShareSheetSection | undefined>();
  const close = useCallback(() => {
    setOpen(false);
    setSection(undefined);
  }, []);
  // Only a button that renders its sheet (the comic has loaded) answers an open request.
  const canOpen = useRef(false);
  canOpen.current = !!studio?.doc;
  useEffect(() => {
    if (!studio) return;
    const onOpen = (event: Event) => {
      if (!canOpen.current) return;
      setSection(shareSectionOf(event));
      setOpen(true);
      // Answered: useStudio's open_share then leaves the board where it is and asks the Read tab for no second sheet.
      event.preventDefault();
    };
    window.addEventListener(OPEN_SHARE_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_SHARE_EVENT, onOpen);
  }, [studio]);

  if (!studio && target) return <ReaderShareTarget target={target} compact={compact} />;
  if (!studio || !studio.doc) return null;
  const m = studio.doc.publication;
  const behind = !!studio.publication?.behind;
  const dot = !m ? null : m.status === 'suspended' || behind ? STATUS_DOT.attention : m.visibility === 'public' ? STATUS_DOT.healthy : TONE_FILL.info;
  const label = `Share (${shareStatusWords(m, behind)})`;
  return (
    <>
      {/* On a narrow phone header Share sits in ⋯ (mobile/shell/headerFit.ts): the slot keeps only the sheet, which the ⋯
          row opens. The sheet stays the same element either way, so a turn of the phone never closes it. */}
      {!inMenu && (
        // data-coach-anchor: using it settles the first-comic coach's Share tip (guide/useCoach.ts SHARE_CONTROL).
        <button type="button" onClick={() => setOpen(true)} aria-haspopup="dialog" aria-label={label} title={label} className={buttonCls(compact)} data-coach-anchor="share">
          <Share2 className="h-[18px] w-[18px]" aria-hidden />
          {!compact && <span className="hidden md:inline">Share</span>}
          {dot && <span aria-hidden className={cx('absolute right-1.5 top-1.5 h-2 w-2 rounded-full ring-2 ring-[var(--ds-surface)]', dot)} />}
        </button>
      )}
      <ShareSheet studio={studio} open={open} onClose={close} {...(section ? { start: section } : {})} />
    </>
  );
};

export default ShareButton;
