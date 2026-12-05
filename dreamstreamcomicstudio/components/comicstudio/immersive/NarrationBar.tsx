// Read to me (fn-readaloud): the narration controls. One glass bar in the bottom thumb zone with one large Play/Pause
// in the middle, the previous and next line on either side, the speed, "Flag this line" in a Table read, and Stop.
// It stays while Read to me is on (the HUD fades on a turn; the play control must not). Every name speaks the reading
// language (readerStrings); the speed's visible "1.25×" is part of its name. Ink on the reader's glass: no colour.

import React from 'react';
import { Flag, Pause, Play, SkipBack, SkipForward, X } from 'lucide-react';
import { cn } from '../../../lib/utils';
import { Z } from '../../chat/studioDesign';
import type { ReaderT } from '../i18n/readerStrings';
import { glass, HudButton } from './ReaderHud';
import type { NarrationStatus } from './useNarration';

export interface NarrationBarProps {
  t: ReaderT;
  status: NarrationStatus;
  /** The reading direction: previous/next line icons point the way the book reads. */
  rtl: boolean;
  speed: 0.75 | 1 | 1.25;
  onToggle(): void;
  onPrev(): void;
  onNext(): void;
  onSpeed(next: 0.75 | 1 | 1.25): void;
  onClose(): void;
  /** Table read (the owner's studio reader only): flag the line being read. */
  flag?: { on: boolean; disabled: boolean; onToggle(): void };
}

/** The speed after this one: 1× → 1.25× → 0.75× → 1×. */
export const nextSpeed = (s: 0.75 | 1 | 1.25): 0.75 | 1 | 1.25 => (s === 1 ? 1.25 : s === 1.25 ? 0.75 : 1);

const speedText = (s: number) => `${s}×`;

export const NarrationBar: React.FC<NarrationBarProps> = ({ t, status, rtl, speed, onToggle, onPrev, onNext, onSpeed, onClose, flag }) => {
  const playing = status === 'playing';
  const Back = rtl ? SkipForward : SkipBack;
  const Ahead = rtl ? SkipBack : SkipForward;
  return (
    <div
      className={cn('pointer-events-none absolute inset-x-0 bottom-0 flex justify-center px-[max(12px,var(--sa-left))] pr-[max(12px,var(--sa-right))] pb-[max(10px,var(--sa-bottom))]', Z.chrome)}
      data-no-turn
    >
      <div
        role="group"
        aria-label={t('readToMe')}
        data-testid="narration-bar"
        data-status={status}
        className={cn(glass, 'pointer-events-auto flex max-w-full items-center gap-1 rounded-full p-1 shadow-[0_8px_30px_rgba(0,0,0,0.35)]')}
      >
        <HudButton label={t('previousLine')} onClick={onPrev}>
          <Back className="h-5 w-5" aria-hidden />
        </HudButton>
        <button
          type="button"
          onClick={onToggle}
          aria-label={playing ? t('pauseReading') : t('playReading')}
          title={playing ? t('pauseReading') : t('playReading')}
          data-testid="narration-play"
          className="press inline-flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-[var(--ds-reader-hud-active)] outline-none transition-colors hover:bg-[var(--ds-reader-hud-hover)] focus-visible:ring-2 focus-visible:ring-[var(--ds-reader-hud-focus)]"
        >
          {playing ? <Pause className="h-7 w-7" aria-hidden /> : <Play className="h-7 w-7 translate-x-[1px]" aria-hidden />}
        </button>
        <HudButton label={t('nextLine')} onClick={onNext}>
          <Ahead className="h-5 w-5" aria-hidden />
        </HudButton>
        <HudButton label={`${t('readingSpeed')} ${speedText(speed)}`} onClick={() => onSpeed(nextSpeed(speed))} data-testid="narration-speed" className="tabular-nums">
          <span aria-hidden>{speedText(speed)}</span>
        </HudButton>
        {flag && (
          <HudButton label={flag.on ? t('lineFlagged') : t('flagLine')} active={flag.on} disabled={flag.disabled} onClick={flag.onToggle} data-testid="narration-flag">
            <Flag className="h-5 w-5" aria-hidden fill={flag.on ? 'currentColor' : 'none'} />
          </HudButton>
        )}
        <HudButton label={t('stopReading')} onClick={onClose} data-testid="narration-stop">
          <X className="h-5 w-5" aria-hidden />
        </HudButton>
      </div>
    </div>
  );
};

export default NarrationBar;
