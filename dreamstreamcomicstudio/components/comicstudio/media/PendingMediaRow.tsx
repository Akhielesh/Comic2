// "Add the 12 photos you picked?" (Studio bridge v2, docs/features/ios-app-bridge.md § 7; EXPERIENCE.md § 6.7).
//
// Inside the iPhone app, photos the app handed over (or was about to) are kept by the app until the studio no longer
// needs them (`media.ack`). After a quiet reload the app's hello says how many it still holds (`pendingMedia`), and the
// studio offers them once, in its own row, back where they were going: the message box or New comic's drawing tray
// (this tab remembers which, pendingMediaPlace; when it cannot tell, the first of the two on screen offers them, in
// neutral words). One row at a time. Add receives them through the same hand-back as the photo picker (`media.pick`
// with `source: "pending"`, no picker), and they go the way picked photos go. Not now hides the row for this visit.
// Nothing is uploaded or spent without Add. With a v1 app or outside the app it never shows.
//
// The row says itself once to a screen reader when it appears (the one polite announcer), and when it goes while the
// focus is in it (Not now, or Add that brought the last ones), the focus moves to the place's own control, never the page.

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ImagePlus } from 'lucide-react';
import { Button } from '../../ds/Button';
import { announce } from '../../ds/announce';
import { cn } from '../../../lib/utils';
import { HAIRLINE, INK, MUTED, RADIUS_CONTROL, WRAP_TEXT } from '../../chat/studioDesign';
import {
  claimPendingMedia,
  dismissPendingMedia,
  onPendingMediaFree,
  pendingMediaCount,
  pendingMediaPlace,
  releasePendingMedia,
  takePendingMedia,
  useAppBridge,
  type AppPickPlace,
  type PickOutcome
} from '../../../services/appBridge';

/** Whose words the row speaks: the message box's (`young`: a young creator's), or the drawing tray's. */
export type PendingMediaWords = 'photos' | 'young' | 'drawings';

/** The row's question for `count` held items, reading naturally for one and for many. */
export const pendingMediaLine = (count: number, words: PendingMediaWords): string => {
  const one = count === 1;
  if (words === 'drawings') return one ? 'Add your drawing?' : `Add your ${count} drawings?`;
  if (words === 'young') return one ? 'Add your picture?' : `Add your ${count} pictures?`;
  return one ? 'Add the photo you picked?' : `Add the ${count} photos you picked?`;
};

/** Said when the app could not hand them over after all. */
export const PENDING_MEDIA_GONE = 'Those photos couldn’t come across. Add them again.';

export interface PendingMediaRowProps {
  /** Where this row is: the message box or New comic's drawing tray. Held photos picked for the other place never show here. */
  place: AppPickPlace;
  words: PendingMediaWords;
  /** How many more this place can take now (0 hides the row: it has no room). */
  room: number;
  /** The photos that came, and the line for any it refused (as a picked photo's). */
  onPicked: (outcome: Extract<PickOutcome, { status: 'picked' }>) => void;
  /** A line for the place's own notice (the app could not hand them over). */
  onNotice?: (line: string) => void;
  /** Where the focus goes when the row goes while it holds the focus (the message box, Add my drawings). */
  returnFocusRef?: React.RefObject<HTMLElement | null>;
  disabled?: boolean;
  className?: string;
}

export const PendingMediaRow: React.FC<PendingMediaRowProps> = ({ place, words, room, onPicked, onNotice, returnFocusRef, disabled, className }) => {
  // Re-renders when the bridge changes (hello, Not now, a take that changed the count).
  const bridge = useAppBridge();
  const owner = useRef({});
  const rowRef = useRef<HTMLDivElement>(null);
  const [mine, setMine] = useState(false);
  const [busy, setBusy] = useState(false);
  // Held photos picked for the other place wait for that place.
  const origin = bridge.inApp ? pendingMediaPlace() : null;
  const count = bridge.inApp && (!origin || origin === place) ? pendingMediaCount() : 0;

  // One place at a time: the first to claim the offer shows it; another waits and takes it when that one goes.
  const offered = count > 0;
  useEffect(() => {
    if (!offered || mine) return;
    const me = owner.current;
    if (claimPendingMedia(me)) {
      setMine(true);
      return;
    }
    return onPendingMediaFree(() => {
      if (claimPendingMedia(me)) setMine(true);
    });
  }, [offered, mine]);
  useEffect(() => {
    if (!mine) return;
    const me = owner.current;
    claimPendingMedia(me);
    return () => releasePendingMedia(me);
  }, [mine]);

  const shown = count > 0 && mine && room > 0;
  const line = pendingMediaLine(count, words);

  // Said once, politely, when it first appears (someone typing in the box would not see it otherwise).
  const announced = useRef(false);
  useEffect(() => {
    if (!shown || announced.current) return;
    announced.current = true;
    announce(line);
  }, [shown, line]);

  // The row goes while it holds the focus: the focus moves to the place's own control, never the page. Only when a
  // button of the row had the focus when it was used (a keyboard or a screen reader; a tap on a phone focuses nothing,
  // so no keyboard opens) and the focus fell to the page with it.
  const hadFocus = useRef(false);
  const noteFocus = () => {
    hadFocus.current = !!rowRef.current && rowRef.current.contains(document.activeElement);
  };
  useLayoutEffect(() => {
    if (shown || !hadFocus.current) return;
    hadFocus.current = false;
    const active = document.activeElement;
    if (!active || active === document.body || !active.isConnected) returnFocusRef?.current?.focus();
  }, [shown, returnFocusRef]);

  if (!shown) return null;

  const add = () => {
    if (busy) return;
    noteFocus();
    setBusy(true);
    void takePendingMedia(Math.min(room, 20)).then((outcome) => {
      setBusy(false);
      if (outcome.status === 'picked') onPicked(outcome);
      else if (outcome.status === 'fallback') onNotice?.(PENDING_MEDIA_GONE);
    });
  };

  return (
    <div
      ref={rowRef}
      role="group"
      aria-label={line}
      data-pending-media={count}
      className={cn('flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 px-2.5 py-1.5', HAIRLINE, RADIUS_CONTROL, 'bg-[var(--ds-surface-soft)]', className)}
    >
      <ImagePlus className={cn('h-4 w-4 shrink-0', MUTED)} aria-hidden />
      <p className={cn('min-w-0 flex-1 text-[13px]', INK, WRAP_TEXT)}>{line}</p>
      <span className="flex shrink-0 items-center gap-1.5">
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className={cn(MUTED, 'coarse:min-h-11')}
          disabled={busy}
          onClick={() => {
            noteFocus();
            dismissPendingMedia();
          }}
        >
          Not now
        </Button>
        <Button type="button" size="sm" variant="outline" className="coarse:min-h-11" loading={busy} disabled={disabled || busy} onClick={add}>
          Add
        </Button>
      </span>
    </div>
  );
};

export default PendingMediaRow;
