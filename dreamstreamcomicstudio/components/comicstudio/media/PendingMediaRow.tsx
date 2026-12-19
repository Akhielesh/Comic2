// "Add the 12 photos you picked?" (Studio bridge v2, docs/features/ios-app-bridge.md § 7; EXPERIENCE.md § 6.7).
//
// Inside the iPhone app, photos the app handed over (or was about to) are kept by the app until the studio has stored
// them (`media.ack`). After a quiet reload the app's hello says how many it still holds (`pendingMedia`), and the
// studio offers them once, in its own row, where photos come in: the message box, or New comic's drawing tray,
// whichever is on screen first (one at a time). Add receives them through the same hand-back as the photo picker
// (`media.pick` with `source: "pending"`, no picker), and they go the way picked photos go. Not now hides the row for
// this visit. Nothing is uploaded or spent without Add. With a v1 app or outside the app it never shows.

import React, { useEffect, useRef, useState } from 'react';
import { ImagePlus } from 'lucide-react';
import { Button } from '../../ds/Button';
import { cn } from '../../../lib/utils';
import { HAIRLINE, INK, MUTED, RADIUS_CONTROL, WRAP_TEXT } from '../../chat/studioDesign';
import {
  claimPendingMedia,
  dismissPendingMedia,
  onPendingMediaFree,
  pendingMediaCount,
  releasePendingMedia,
  takePendingMedia,
  useAppBridge,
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
  words: PendingMediaWords;
  /** How many more this place can take now (0 hides the row: it has no room). */
  room: number;
  /** The photos that came, and the line for any it refused (as a picked photo's). */
  onPicked: (outcome: Extract<PickOutcome, { status: 'picked' }>) => void;
  /** A line for the place's own notice (the app could not hand them over). */
  onNotice?: (line: string) => void;
  disabled?: boolean;
  className?: string;
}

export const PendingMediaRow: React.FC<PendingMediaRowProps> = ({ words, room, onPicked, onNotice, disabled, className }) => {
  // Re-renders when the bridge changes (hello, Not now, a take that changed the count).
  const bridge = useAppBridge();
  const owner = useRef({});
  const [mine, setMine] = useState(false);
  const [busy, setBusy] = useState(false);
  const count = bridge.inApp ? pendingMediaCount() : 0;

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

  if (!count || !mine || room <= 0) return null;

  const add = () => {
    if (busy) return;
    setBusy(true);
    void takePendingMedia(Math.min(room, 20)).then((outcome) => {
      setBusy(false);
      if (outcome.status === 'picked') onPicked(outcome);
      else if (outcome.status === 'fallback') onNotice?.(PENDING_MEDIA_GONE);
    });
  };

  const line = pendingMediaLine(count, words);
  return (
    <div
      role="group"
      aria-label={line}
      data-pending-media={count}
      className={cn('flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 px-2.5 py-1.5', HAIRLINE, RADIUS_CONTROL, 'bg-[var(--ds-surface-soft)]', className)}
    >
      <ImagePlus className={cn('h-4 w-4 shrink-0', MUTED)} aria-hidden />
      <p className={cn('min-w-0 flex-1 text-[13px]', INK, WRAP_TEXT)}>{line}</p>
      <span className="flex shrink-0 items-center gap-1.5">
        <Button type="button" size="sm" variant="ghost" className={cn(MUTED, 'coarse:min-h-11')} disabled={busy} onClick={() => dismissPendingMedia()}>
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
