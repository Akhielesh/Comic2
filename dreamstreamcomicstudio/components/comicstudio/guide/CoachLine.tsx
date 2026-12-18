// The first-comic coach on screen (docs/features/first-comic-coach.md; fn-coach): the trail line under the header and
// the one-time tip that is due.
//
// The trail line is one plain sentence for where the comic stands (guideModel.ts, from SH-A's stage facts; it never
// draws a strip of its own) and Skip, which turns the coach off for the account (the in-studio guide turns it back on).
// It sits under the stage strip from 768 px and right under the header on a phone (where the strip lives in the board),
// hides while the on-screen keyboard is up, and is ink only: no hue, no spark, no price.
//
// A tip is an Atlas popover (OVERLAY): on tablet and desktop it points at its control (Read, Share) when that control is
// on screen; on a phone, and for a tip with no control (the first page, the first balloon), it docks in this row, in
// flow, so it covers nothing: never the composer, never the board's Draw or Redraw. It never takes focus and never
// blocks input (the row's live region says it); Got it, its close mark or Esc dismisses it for good (seen on every
// device). Reduced motion: no rise.

import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { cn } from '../../../lib/utils';
import { FOCUS_RING, MUTED, OVERLAY, RISE_IN, Z } from '../../chat/studioDesign';
import { Button } from '../../ds/Button';
import type { Voice } from '../../../shared/comic/voice';
import { feel } from '../mobile/feedback';
import { ANCHOR_SELECTOR, COACH_TIPS, TIP_WIDTH, placeTip, tipText, type CoachStep, type CoachTipId, type TipPlacement } from './guideModel';

export interface CoachLineProps {
  step: CoachStep | null;
  sentence: string | null;
  tip: CoachTipId | null;
  voice: Voice;
  /** A phone (or any compact window): the tip docks in the row. */
  phone: boolean;
  reducedMotion?: boolean;
  onSkip(): void;
  onDismissTip(id: CoachTipId): void;
}

/** Where the tip is now: in the row, or fixed beside its control. */
function useTipPlacement(tip: CoachTipId | null, phone: boolean, card: React.RefObject<HTMLDivElement | null>): TipPlacement {
  const anchor = tip ? COACH_TIPS[tip].anchor : null;
  const [placement, setPlacement] = useState<TipPlacement>({ mode: 'inline' });
  const measure = useCallback(() => {
    if (typeof document === 'undefined' || typeof window === 'undefined') return;
    const el = !phone && anchor ? document.querySelector(ANCHOR_SELECTOR[anchor]) : null;
    const r = el?.getBoundingClientRect();
    // The card's own height once it sits beside its control (in the row it is wider, so its height says nothing yet).
    const fixed = card.current?.getAttribute('data-coach-placement') === 'anchored' ? card.current.getBoundingClientRect().height : 0;
    const next = placeTip({
      anchor: r ? { top: r.top, left: r.left, width: r.width, height: r.height } : null,
      viewport: { width: window.innerWidth, height: window.innerHeight },
      size: { width: TIP_WIDTH, height: fixed },
      phone
    });
    setPlacement((cur) => (JSON.stringify(cur) === JSON.stringify(next) ? cur : next));
  }, [anchor, phone, card]);
  // Every render (the studio re-renders whenever its layout changes: a pane shown or hidden, the header refitting), so a
  // tip never points at a control that has gone, and moves out of the row once its control appears. Cheap: one query and
  // a state change only when the placement does.
  useLayoutEffect(() => {
    if (tip) measure();
  });
  // Follow the control as the window changes or the page scrolls (events only: nothing runs on a timer).
  useEffect(() => {
    if (!tip || phone || !anchor || typeof window === 'undefined') return;
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [tip, phone, anchor, measure]);
  return placement;
}

interface TipCardProps {
  id: CoachTipId;
  voice: Voice;
  placement: TipPlacement;
  motion: boolean;
  onDismiss(): void;
}

const TipCard = React.forwardRef<HTMLDivElement, TipCardProps>(function TipCard({ id, voice, placement, motion, onDismiss }, ref) {
  const anchored = placement.mode === 'anchored';
  return (
    <div
      ref={ref}
      // The coach row's live region says the tip when it comes; nothing takes focus from the person's work.
      role="group"
      aria-label="Tip"
      data-coach-tip={id}
      data-coach-placement={placement.mode}
      className={cn(OVERLAY, 'p-3', anchored ? cn('fixed', Z.popover) : 'relative w-full', motion && RISE_IN)}
      style={anchored ? { top: placement.top, left: placement.left, width: TIP_WIDTH, maxWidth: 'calc(100vw - 16px)' } : undefined}
    >
      {anchored && (
        <span
          aria-hidden
          data-coach-arrow={placement.side}
          className={cn(
            'absolute h-2.5 w-2.5 rotate-45 border-[var(--ds-overlay-edge)] bg-[var(--ds-raised)]',
            placement.side === 'below' ? '-top-[6px] border-l border-t' : '-bottom-[6px] border-b border-r'
          )}
          style={{ left: placement.arrowX - 5 }}
        />
      )}
      <div className="flex items-start gap-2">
        <p className="m-0 min-w-0 flex-1 text-[13px] leading-5 text-[var(--ds-ink)] [overflow-wrap:anywhere]">{tipText(id, voice)}</p>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Close tip"
          className={cn('-mr-1 -mt-1 grid h-8 w-8 shrink-0 place-items-center rounded-[var(--ds-radius-control)] hover:bg-[var(--ds-hover)] coarse:h-11 coarse:w-11', MUTED, FOCUS_RING)}
        >
          <X className="h-4 w-4" aria-hidden />
        </button>
      </div>
      <div className="mt-2 flex justify-end">
        <Button type="button" variant="outline" size="sm" onClick={onDismiss}>
          Got it
        </Button>
      </div>
    </div>
  );
});

export function CoachLine({ step, sentence, tip, voice, phone, reducedMotion, onSkip, onDismissTip }: CoachLineProps) {
  const card = useRef<HTMLDivElement | null>(null);
  const skipRef = useRef<HTMLButtonElement | null>(null);
  const placement = useTipPlacement(sentence ? tip : null, phone, card);
  const shownTip = sentence ? tip : null;

  const dismiss = useCallback(() => {
    if (!shownTip) return;
    // Focus never falls to the page: a dismissed tip that held it hands it to Skip, the row's one control.
    const held = !!card.current && card.current.contains(document.activeElement);
    feel('commit');
    onDismissTip(shownTip);
    if (held) skipRef.current?.focus({ preventScroll: true });
  }, [shownTip, onDismissTip]);

  // Esc dismisses the tip, unless a sheet, a dialog or a menu has the keyboard (they take their own Esc, and they keep
  // focus inside themselves while open).
  useEffect(() => {
    if (!shownTip || typeof document === 'undefined') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      const from = e.target instanceof Element ? e.target : null;
      if (from?.closest('[role="dialog"], [role="alertdialog"], [role="menu"]')) return;
      dismiss();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [shownTip, dismiss]);

  if (!sentence) return null;
  const motion = !reducedMotion;
  const tipCard = shownTip ? <TipCard ref={card} id={shownTip} voice={voice} placement={placement} motion={motion} onDismiss={dismiss} /> : null;

  return (
    <section
      aria-label="First-comic coach"
      data-coach-line={step ?? ''}
      className="shrink-0 border-b border-[var(--ds-hairline-soft)] px-4 sm:px-3 [html.kb-open_&]:hidden"
    >
      <div className="flex min-h-9 min-w-0 items-center gap-2 coarse:min-h-11">
        <p className="m-0 min-w-0 flex-1 text-[12.5px] leading-5 text-[var(--ds-ink)] [overflow-wrap:anywhere]" data-coach-sentence>
          {sentence}
        </p>
        <button
          ref={skipRef}
          type="button"
          onClick={() => {
            feel('commit');
            onSkip();
          }}
          aria-label="Skip the first-comic coach"
          className={cn('inline-flex h-8 shrink-0 items-center rounded-[var(--ds-radius-control)] px-2 text-[12.5px] font-medium hover:bg-[var(--ds-hover)] hover:text-[var(--ds-ink)] coarse:h-11', MUTED, FOCUS_RING)}
        >
          Skip
        </button>
      </div>
      {/* Always in the row, so a screen reader hears a tip the moment it comes (a live region added with its words is not
          read out). */}
      <span className="sr-only" aria-live="polite">
        {shownTip ? `Tip: ${tipText(shownTip, voice)}` : ''}
      </span>
      {tipCard && placement.mode === 'inline' && <div className="pb-2">{tipCard}</div>}
      {tipCard && placement.mode === 'anchored' && typeof document !== 'undefined' && createPortal(tipCard, document.body)}
    </section>
  );
}
