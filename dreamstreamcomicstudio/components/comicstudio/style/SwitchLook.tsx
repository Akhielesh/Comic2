// "Switch to Noir ink?": asked once, calmly, when pages are already drawn, because the drawings stay as they are and only
// read as out of date. It says what stays, what changes and that nothing is redrawn until it is asked for. With nothing
// drawn there is nothing to ask, also when a look was chosen before: the new one applies at once, with Undo. `words`: a
// drawn look says its own (style/lookPick.ts: the page its picture becomes isn't one that stays).

import React, { useEffect, useId, useRef } from 'react';
import type { ComicDoc } from '../../../shared/comic/doc';
import { cn } from '../../../lib/utils';
import { INK, MUTED, OVERLAY, RADIUS_PANEL } from '../../chat/studioDesign';
import { Button } from '../../ds/Button';
import { drawnWords } from './comicArt';

/** What switching the look does to the pictures already drawn, in words; '' when there are none (nothing to ask). */
export const switchWords = (doc: ComicDoc): string => {
  const drawn = drawnWords(doc);
  if (!drawn) return '';
  const one = drawn === 'the cover' || drawn === '1 page';
  const kept = `${drawn.charAt(0).toUpperCase()}${drawn.slice(1)} ${one ? 'stays' : 'stay'} exactly as drawn and ${one ? 'is' : 'are'} marked out of date. Nothing is redrawn until you ask.`;
  return doc.style.status === 'locked' ? `${kept} It replaces the look you chose.` : kept;
};

export interface SwitchLookProps {
  doc: ComicDoc;
  to: { id: string; name: string };
  words?: string;
  onSwitch(): void;
  onKeep(): void;
  className?: string;
  /** Where the focus goes after the answer when what was pressed is gone (the large picture it was asked from closed). */
  returnFocus?(): HTMLElement | null | undefined;
}

export const SwitchLook: React.FC<SwitchLookProps> = ({ doc, to, words, onSwitch, onKeep, className, returnFocus }) => {
  const root = useRef<HTMLDivElement>(null);
  const primary = useRef<HTMLButtonElement>(null);
  const back = useRef(returnFocus);
  back.current = returnFocus;
  const wordsId = useId();
  const from = doc.style.name?.trim();
  // The question takes the focus, and it goes back to the look that was pressed when the answer is no.
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    primary.current?.focus({ preventScroll: true });
    const el = root.current;
    return () => {
      if (!el?.contains(document.activeElement) && document.activeElement !== document.body) return;
      const pressed = before && before !== document.body && before.isConnected ? before : back.current?.();
      pressed?.focus({ preventScroll: true });
    };
  }, [to.id]);
  return (
    <div
      ref={root}
      role="alertdialog"
      aria-label={`Switch to ${to.name}?`}
      aria-describedby={wordsId}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.preventDefault();
        e.stopPropagation();
        onKeep();
      }}
      className={cn('flex min-w-0 flex-wrap items-center gap-x-5 gap-y-3 p-4', OVERLAY, RADIUS_PANEL, className)}
    >
      <div className="min-w-0 flex-1 basis-[18rem]">
        <p className={cn('m-0 text-[15px] font-semibold leading-snug', INK)}>Switch to {to.name}?</p>
        <p id={wordsId} className={cn('m-0 mt-1 text-[13px] leading-snug', MUTED)}>
          {words ?? switchWords(doc)}
        </p>
      </div>
      <div className="flex min-w-0 flex-wrap gap-2">
        <Button ref={primary} onClick={onSwitch}>
          Switch look
        </Button>
        <Button variant="ghost" onClick={onKeep} className="min-w-0">
          <span className="min-w-0 truncate">{from ? `Keep ${from}` : 'Keep my look'}</span>
        </Button>
      </div>
    </div>
  );
};
