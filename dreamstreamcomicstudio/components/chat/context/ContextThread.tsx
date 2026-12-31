// What the context shows in the thread itself: where the summary ends and the whole messages begin, and which messages
// are kept word for word. Both are quiet; the divider opens the summary.

import React from 'react';
import { FoldVertical, Pin, PinOff } from 'lucide-react';
import { cn } from '../../../lib/utils';
import { DENSITY, FOCUS_RING, MUTED, RADIUS_PILL, TRANSITION } from '../studioDesign';
import { announce } from '../../ds/announce';
import { MenuItem } from '../../ds/Menu';
import { REPLY_ACTION } from '../ReadReplyAloud';
import { useContextViewValue } from './useContextView';

export const SummedUpDivider: React.FC = () => {
  const view = useContextViewValue();
  if (!view) return null;
  return (
    <div data-context-divider="" className="flex items-center gap-1 sm:gap-2">
      <span aria-hidden className="h-px min-w-0 flex-1 bg-[var(--ds-hairline)]" />
      <button
        type="button"
        onClick={() => view.setOpen(true)}
        aria-haspopup="dialog"
        className={cn('inline-flex min-h-8 min-w-0 items-center gap-1.5 px-2.5 text-left text-[length:var(--ds-text-sm)] leading-5 hover:bg-[var(--ds-hover)] hover:text-[var(--ds-ink)]', MUTED, RADIUS_PILL, TRANSITION, DENSITY.coarse, FOCUS_RING)}
      >
        <FoldVertical aria-hidden className="size-3.5 shrink-0" />
        Earlier messages were summed up to make room
      </button>
      <span aria-hidden className="h-px min-w-0 flex-1 bg-[var(--ds-hairline)]" />
    </div>
  );
};

/** Above a message the person keeps whole. */
export const PinnedLine: React.FC = () => (
  <p data-kept="" className={cn('m-0 mb-1 flex items-center gap-1 text-[length:var(--ds-text-xs)]', MUTED)}>
    <Pin aria-hidden className="size-3 shrink-0" /> Kept word for word
  </p>
);

interface KeepProps {
  kept: boolean;
  onKeep: (on: boolean) => void;
}

const said = (on: boolean) => announce(on ? 'Kept word for word.' : 'No longer kept word for word.');

/** Beside Copy and Edit on the person's own message. */
export const KeepButton: React.FC<KeepProps> = ({ kept, onKeep }) => (
  <button
    type="button"
    aria-pressed={kept}
    aria-label="Keep word for word"
    title={kept ? 'Stop keeping it word for word' : 'Keep word for word when older messages are summed up'}
    onClick={() => { onKeep(!kept); said(!kept); }}
    className={REPLY_ACTION}
  >
    {kept ? <PinOff className="size-3.5" /> : <Pin className="size-3.5" />}
  </button>
);

/** In an answer's More menu. */
export const KeepItem: React.FC<KeepProps> = ({ kept, onKeep }) => (
  <MenuItem onSelect={() => { onKeep(!kept); said(!kept); }}>
    {kept ? <PinOff aria-hidden /> : <Pin aria-hidden />} {kept ? 'Stop keeping it word for word' : 'Keep word for word'}
  </MenuItem>
);
