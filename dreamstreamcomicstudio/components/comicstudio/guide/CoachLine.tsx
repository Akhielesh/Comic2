// The first-comic coach on screen (docs/features/first-comic-coach.md; fn-coach): one slim line, under the stage strip
// from 768 px and right under the header on a phone (where the strip lives in the board), and only while the board has the
// screen to itself (guideModel.ts coachView).
//
// One line says one thing: the one-time tip that is due, with Got it, or else the sentence for where the comic stands,
// with Skip (the coach is then off for the account; the in-studio guide turns it back on). It is in flow, so it covers
// nothing: never the board's Draw or Redraw. It wraps instead of cutting its words, hides while the on-screen keyboard is
// up, and is ink only: no hue, no spark, no price.
//
// A tip never takes focus and never blocks input (the live region says it). Got it or Esc dismisses it for good (seen on
// every device), and so does using what it is about (useCoach). Reduced motion: no rise.

import React, { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { cn } from '../../../lib/utils';
import { FOCUS_RING, MUTED, RISE_IN } from '../../chat/studioDesign';
import { Button } from '../../ds/Button';
import type { Voice } from '../../../shared/comic/voice';
import { feel } from '../mobile/feedback';
import { tipText, type CoachStep, type CoachTipId } from './guideModel';

export interface CoachLineProps {
  step: CoachStep | null;
  sentence: string | null;
  tip: CoachTipId | null;
  voice: Voice;
  reducedMotion?: boolean;
  onSkip(): void;
  onDismissTip(id: CoachTipId): void;
}

/**
 * Where focus goes when Skip takes the coach row (and Skip with it) away: the studio's main region, made focusable for
 * that one moment only (a tabindex left on it would take focus on every click inside it), so the next Tab carries on
 * from the work instead of the top of the page.
 */
const handFocusToMain = (): void => {
  if (typeof document === 'undefined') return;
  const main = document.getElementById('studio-main');
  if (!main) return;
  if (!main.hasAttribute('tabindex')) {
    main.setAttribute('tabindex', '-1');
    main.addEventListener('blur', () => main.removeAttribute('tabindex'), { once: true });
  }
  main.focus({ preventScroll: true });
};

/** Esc that only cancels an input method's composition (Japanese, Chinese, Korean…) is the editor's, never the tip's. */
const composing = (e: KeyboardEvent): boolean => e.isComposing || e.keyCode === 229;

const WORDS = 'm-0 min-w-0 flex-1 py-1 text-[12.5px] leading-5 text-[var(--ds-ink)] [overflow-wrap:anywhere]';

export function CoachLine({ step, sentence, tip, voice, reducedMotion, onSkip, onDismissTip }: CoachLineProps) {
  const row = useRef<HTMLDivElement | null>(null);
  /** The row's one button: Got it, or Skip. */
  const control = useRef<HTMLButtonElement | null>(null);
  const refocus = useRef(false);
  const shownTip = sentence ? tip : null;

  const dismiss = useCallback(() => {
    if (!shownTip) return;
    // Focus never falls to the page: a dismissed tip that held it hands it to the button that takes its place.
    refocus.current = !!row.current && row.current.contains(document.activeElement);
    feel('commit');
    onDismissTip(shownTip);
  }, [shownTip, onDismissTip]);
  useLayoutEffect(() => {
    if (!refocus.current) return;
    refocus.current = false;
    control.current?.focus({ preventScroll: true });
  }, [shownTip]);

  // Esc dismisses the tip, unless a sheet, a dialog or a menu has the keyboard (they take their own Esc, and they keep
  // focus inside themselves while open).
  useEffect(() => {
    if (!shownTip || typeof document === 'undefined') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || composing(e)) return;
      const from = e.target instanceof Element ? e.target : null;
      if (from?.closest('[role="dialog"], [role="alertdialog"], [role="menu"]')) return;
      dismiss();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [shownTip, dismiss]);

  if (!sentence) return null;

  return (
    <section
      aria-label="First-comic coach"
      data-coach-line={step ?? ''}
      className="shrink-0 border-b border-[var(--ds-hairline-soft)] px-4 sm:px-3 [html.kb-open_&]:hidden"
    >
      <div ref={row} className="flex min-h-9 min-w-0 items-center gap-2 coarse:min-h-11">
        {shownTip ? (
          <div key={shownTip} role="group" aria-label="Tip" data-coach-tip={shownTip} className={cn('flex min-w-0 flex-1 items-center gap-2', !reducedMotion && RISE_IN)}>
            <p className={WORDS}>
              <span className={MUTED}>Tip · </span>
              {tipText(shownTip, voice)}
            </p>
            <Button ref={control} type="button" variant="outline" size="sm" onClick={dismiss}>
              Got it
            </Button>
          </div>
        ) : (
          <>
            <p className={WORDS} data-coach-sentence>
              {sentence}
            </p>
            <button
              ref={control}
              type="button"
              onClick={() => {
                feel('commit');
                // Skip takes this row away, and the focused Skip with it: focus goes on to the studio's work, never the page.
                const held = control.current === document.activeElement;
                onSkip();
                if (held) handFocusToMain();
              }}
              aria-label="Skip the first-comic coach"
              className={cn('inline-flex h-8 shrink-0 items-center justify-center rounded-[var(--ds-radius-control)] px-2 text-[12.5px] font-medium hover:bg-[var(--ds-hover)] hover:text-[var(--ds-ink)] coarse:h-11 coarse:min-w-11', MUTED, FOCUS_RING)}
            >
              Skip
            </button>
          </>
        )}
      </div>
      {/* Always in the row, so a screen reader hears a tip the moment it comes (a live region added with its words is not
          read out). */}
      <span className="sr-only" aria-live="polite">
        {shownTip ? `Tip: ${tipText(shownTip, voice)}` : ''}
      </span>
    </section>
  );
}
