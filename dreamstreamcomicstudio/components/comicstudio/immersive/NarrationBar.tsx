// Read to me (fn-readaloud): the narration controls. One glass bar in the bottom thumb zone with one large Play/Pause
// in the middle, the previous and next line on either side, the speed, "Flag this line" in a Table read, and Stop.
// It stays while Read to me reads or waits paused (the HUD fades on a turn; the play control must not). Before the first
// Play (a storybook opens with Read to me ready) and after the last line, it is one small "Read to me" pill beside the
// page scrubber instead (NarrationReady), and fades with the HUD.
//
// The row runs the way the book reads (a right-to-left manga has its previous line on the right), whatever the edition's
// direction, and every name is in the app's language (readerStrings `appT`: English, owner decision 24) while the voice
// reads the edition; the speed's visible "1.25×" is part of its name. Every control is a fixed 44 px circle (the Play 56 px) with no text that can grow, so the whole Table read
// row is 4 + 5 × 44 + 56 + 5 × 2 = 290 px and fits a 320 px phone inside its 12 px gutters. Ink on the reader's glass:
// no colour.

import React from 'react';
import { Flag, Pause, Play, SkipBack, SkipForward, X } from 'lucide-react';
import { cn } from '../../../lib/utils';
import { Z } from '../../chat/studioDesign';
import { appT } from '../i18n/readerStrings';
import { glass, HudButton } from './ReaderHud';
import type { NarrationStatus } from './useNarration';

/** The bar's words: the app's, never the edition's. */
const t = appT;

export interface NarrationBarProps {
  status: NarrationStatus;
  /** The book reads right to left: the row runs that way, previous line on the right. */
  rtl: boolean;
  speed: 0.75 | 1 | 1.25;
  onToggle(): void;
  onPrev(): void;
  onNext(): void;
  onSpeed(next: 0.75 | 1 | 1.25): void;
  onClose(): void;
  /** Table read (the owner's studio reader only): flag the line being read. */
  flag?: { on: boolean; disabled: boolean; onToggle(): void };
  /**
   * The line the person stepped to by hand, for a screen reader (polite; empty while the voice reads, which says the
   * line itself). `lang` when the line is in another language than the edition.
   */
  announce?: { text: string; lang?: string };
}

/** The speed after this one: 1× → 1.25× → 0.75× → 1×. */
export const nextSpeed = (s: 0.75 | 1 | 1.25): 0.75 | 1 | 1.25 => (s === 1 ? 1.25 : s === 1.25 ? 0.75 : 1);

const speedText = (s: number) => `${s}×`;

/** A bar control: a 44 px circle whatever it holds (HudButton grows with text; nothing here may). */
const ROUND = 'w-11 px-0';

export const NarrationBar: React.FC<NarrationBarProps> = ({ status, rtl, speed, onToggle, onPrev, onNext, onSpeed, onClose, flag, announce }) => {
  const playing = status === 'playing';
  // The row is laid out in the book's direction (dir below), so "previous" sits where the book came from; the icons
  // point that way too (an SVG does not mirror with dir).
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
        dir={rtl ? 'rtl' : 'ltr'}
        className={cn(glass, 'pointer-events-auto flex max-w-full items-center gap-0.5 rounded-full p-0.5 shadow-[0_8px_30px_rgba(0,0,0,0.35)]')}
      >
        <HudButton label={t('previousLine')} onClick={onPrev} className={ROUND} data-testid="narration-prev">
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
        <HudButton label={t('nextLine')} onClick={onNext} className={ROUND} data-testid="narration-next">
          <Ahead className="h-5 w-5" aria-hidden />
        </HudButton>
        <HudButton label={`${t('readingSpeed')} ${speedText(speed)}`} onClick={() => onSpeed(nextSpeed(speed))} data-testid="narration-speed" className={cn(ROUND, 'text-[12px] tabular-nums')}>
          <span aria-hidden dir="ltr">
            {speedText(speed)}
          </span>
        </HudButton>
        {flag && (
          <HudButton label={flag.on ? t('lineFlagged') : t('flagLine')} active={flag.on} disabled={flag.disabled} onClick={flag.onToggle} className={ROUND} data-testid="narration-flag">
            <Flag className="h-5 w-5" aria-hidden fill={flag.on ? 'currentColor' : 'none'} />
          </HudButton>
        )}
        <HudButton label={t('stopReading')} onClick={onClose} className={ROUND} data-testid="narration-stop">
          <X className="h-5 w-5" aria-hidden />
        </HudButton>
        <p className="sr-only" aria-live="polite" data-testid="narration-live" lang={announce?.lang}>
          {announce?.text ?? ''}
        </p>
      </div>
    </div>
  );
};

/**
 * Read to me, ready (a storybook opens with it; the book has been read to the end): one Play pill that sits beside the
 * page scrubber in the HUD's bottom row and fades with it. The first Play opens the full bar.
 */
export const NarrationReady: React.FC<{ compact: boolean; onPlay(): void }> = ({ compact, onPlay }) => (
  <div className={cn(glass, 'pointer-events-auto shrink-0 rounded-full p-1 shadow-[0_8px_30px_rgba(0,0,0,0.35)]')} data-no-turn>
    <HudButton label={t('readToMe')} onClick={onPlay} data-testid="narration-ready" className={compact ? ROUND : 'pe-3.5'}>
      <Play className="h-5 w-5 shrink-0 translate-x-[1px]" aria-hidden />
      {!compact && (
        <span aria-hidden className="max-w-[9rem] truncate">
          {t('readToMe')}
        </span>
      )}
    </HudButton>
  </div>
);

export default NarrationBar;
