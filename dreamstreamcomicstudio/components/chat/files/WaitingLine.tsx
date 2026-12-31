// A message that goes by itself in a moment: when the answer before it is done, or when its files are read.
import React from 'react';
import { Clock, X } from 'lucide-react';
import { cn } from '../../../lib/utils';
import { Button } from '../../ds/Button';
import { IconButton } from '../../ds/IconButton';
import { draftFile, useDraftChanges } from '../../../services/chatFiles/drafts';
import { INK, MUTED, RADIUS_CONTROL, RISE_IN } from '../studioDesign';

/** With a way to send without the files a phone needs two rows: what it waits for, then the message and that way. */
export const WaitingLine: React.FC<{ until: string; text: string; reading?: readonly string[]; without?: { label: string; go(): void }; onTakeBack(): void }> = ({ until, text, reading = [], without, onTakeBack }) => {
  useDraftChanges();
  /** How far the slowest of them is; nothing for files that are read in a moment. */
  const done = Math.min(...reading.map((id) => draftFile(id)?.done ?? 0));
  return (
    <div className={cn('mb-1 flex min-w-0 items-center gap-x-2 bg-[var(--ds-well)] px-2 py-1 text-[length:var(--ds-text-sm)]', without && 'flex-wrap sm:flex-nowrap', RADIUS_CONTROL, RISE_IN)}>
      <Clock aria-hidden className={cn('size-3.5 shrink-0', MUTED)} />
      <span role="status" className={cn(without ? 'min-w-0' : 'shrink-0', MUTED)}>{until}</span>
      {reading.length && done > 0 ? <span aria-hidden className={cn('shrink-0 tabular-nums', MUTED)}>{done}%</span> : null}
      {without ? <span aria-hidden className="flex-1 sm:hidden" /> : null}
      {without ? <span aria-hidden className="order-2 h-0 basis-full sm:hidden" /> : null}
      <span dir="auto" className={cn('min-w-0 flex-1 truncate', without && 'order-3 sm:order-none', INK)}>{text}</span>
      {without ? <Button type="button" variant="link" size="sm" onClick={without.go} className="order-3 shrink-0 px-0 sm:order-none">{without.label}</Button> : null}
      <IconButton label="Put the waiting message back in the box" size="sm" onClick={onTakeBack} className={cn(without && 'order-1 sm:order-none')}>
        <X className="size-3.5" />
      </IconButton>
    </div>
  );
};
