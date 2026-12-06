// The one Style check card (style-from-drawings.md § Same hand): the person's own picture beside page 1, the check in
// words, and the caller's buttons. Two callers: the chat card for a comic its drawings lead ("Your drawings ↔ Page 1",
// StyleCheckChatCard) and the handmade book's bench ("Your cover" beside page 1, handmade/StyleCheckCard.tsx).
//
// Layout: side by side (`side`: a tablet, a desktop); on a phone (`phone`) one picture over the other with a wipe
// between them, moved by a swipe across the pictures or by a slider (a range with aria-valuetext saying how much of
// each shows). The divider goes where the finger or the slider's thumb goes, the first picture on its start side (the
// left, or the right in a right-to-left language, as the range itself mirrors). Under reduced motion the wipe is a
// cross-fade, so nothing slides. The check reads as a word plus an icon,
// never colour alone. Ink only: no hue sits near a price or a control that spends; the buttons are the caller's.

import React, { useId, useLayoutEffect, useRef, useState } from 'react';
import { CircleAlert, CircleCheck, Eye, Hourglass } from 'lucide-react';
import { cn } from '../../../lib/utils';
import { MUTED, OVERLINE, RADIUS_CONTROL, SECTION_CARD } from '../../chat/studioDesign';
import { isRtl } from '../../ds/roving';
import { Slider } from '../../ds/Slider';
import { usePrefersReducedMotion } from '../../studio/kit/motion';

export interface ComparePicture {
  /** "Your drawings", "Your cover", "Page 1". */
  label: string;
  src?: string;
  alt: string;
}

export type CheckTone = 'pass' | 'miss' | 'pending' | 'self';

export interface StyleCheckCardProps {
  title: string;
  subtitle?: string;
  /** The section's name for a screen reader ("Page 1 beside your cover"). */
  name: string;
  left: ComparePicture;
  right: ComparePicture;
  /** `side`: side by side; `phone`: a wipe moved by a swipe or a slider (a cross-fade under reduced motion). */
  layout: 'side' | 'phone';
  /** The check in words, with its icon (pass, miss, still checking, or "compare it yourself"). */
  check: { tone: CheckTone; text: string };
  /** A sentence that must be heard (a redraw that didn't finish, a tap that failed). */
  alert?: string | null;
  slot?: string;
  className?: string;
  /** The caller's buttons. */
  children?: React.ReactNode;
}

const ICONS: Record<CheckTone, typeof CircleCheck> = { pass: CircleCheck, miss: CircleAlert, pending: Hourglass, self: Eye };

const lower = (s: string) => (s ? s[0].toLowerCase() + s.slice(1) : s);

function Picture({ picture }: { picture: ComparePicture }) {
  return (
    <figure className="m-0 flex min-w-0 flex-col gap-1.5">
      <figcaption className={OVERLINE}>{picture.label}</figcaption>
      <div className={cn('relative aspect-[3/4] w-full overflow-hidden border border-[var(--ds-hairline)] bg-[var(--ds-well)]', RADIUS_CONTROL)}>
        {picture.src ? (
          <img src={picture.src} alt={picture.alt} className="absolute inset-0 size-full object-contain" draggable={false} />
        ) : (
          <span className={cn('absolute inset-0 grid place-items-center text-[13px]', MUTED)}>Loading…</span>
        )}
      </div>
    </figure>
  );
}

/**
 * How much of each picture shows, for a screen reader, where `v` is the divider's place from the start edge (the
 * slider's value): "Your drawings only" (100), "40% your drawings, 60% page 1" (40), "Page 1 only" (0).
 */
export const compareValueText = (left: string, right: string, v: number): string =>
  v >= 100 ? `${left} only` : v <= 0 ? `${right} only` : `${v}% ${lower(left)}, ${100 - v}% ${lower(right)}`;

/** Right to left here (the page's own `dir`, or what the browser computed). */
const rtlAt = (el: Element | null): boolean => !!el && (el.closest('[dir]')?.getAttribute('dir') === 'rtl' || isRtl(el));

/**
 * The phone's compare: one picture over the other. The slider's value is the divider's place from the start edge, so
 * the divider moves the way the thumb (or the finger) moves: start side the left picture, end side the right one.
 */
function Compare({ left, right }: { left: ComparePicture; right: ComparePicture }) {
  const [v, setV] = useState(50);
  const [rtl, setRtl] = useState(false);
  const reduced = usePrefersReducedMotion();
  const labelId = useId();
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => setRtl(rtlAt(box.current)), []);
  const swipe = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.type === 'pointermove' && e.buttons === 0 && e.pointerType === 'mouse') return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (!(rect.width > 0)) return;
    const x = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    // The divider follows the finger, measured from the start edge as the slider is.
    setV(Math.round((rtlAt(e.currentTarget) ? 1 - x : x) * 20) * 5);
  };
  // Where the divider sits from the left edge, and what of the right picture is cut away (its start side).
  const at = rtl ? 100 - v : v;
  const clip = rtl ? `inset(0 ${v}% 0 0)` : `inset(0 0 0 ${v}%)`;
  return (
    <div className="flex min-w-0 flex-col gap-2" role="group" aria-label={`Swipe between ${lower(left.label)} and ${lower(right.label)}`} data-slot="style-compare" data-mode={reduced ? 'fade' : 'wipe'}>
      <div
        ref={box}
        className={cn('relative aspect-[3/4] w-full touch-pan-y select-none overflow-hidden border border-[var(--ds-hairline)] bg-[var(--ds-well)]', RADIUS_CONTROL)}
        onPointerDown={swipe}
        onPointerMove={swipe}
        aria-hidden
      >
        {left.src && <img src={left.src} alt="" className="absolute inset-0 size-full object-contain" draggable={false} />}
        {right.src && (
          <img
            src={right.src}
            alt=""
            className="absolute inset-0 size-full bg-[var(--ds-well)] object-contain"
            draggable={false}
            style={reduced ? { opacity: (100 - v) / 100 } : { clipPath: clip }}
          />
        )}
        {!reduced && v > 0 && v < 100 && <span className="absolute inset-y-0 w-0.5 -translate-x-1/2 bg-[var(--ds-ink)]" style={{ left: `${at}%` }} data-slot="compare-divider" />}
        {!left.src && !right.src && <span className={cn('absolute inset-0 grid place-items-center text-[13px]', MUTED)}>Loading…</span>}
      </div>
      {/* The pictures' own words for a screen reader, since the stack above is drawn for the eye only. */}
      <p className="sr-only">
        {left.alt}. {right.alt}.
      </p>
      <div className="flex min-w-0 items-center gap-2">
        <span id={labelId} className={cn(OVERLINE, 'shrink-0')}>
          {left.label}
        </span>
        <Slider
          className="min-w-0 flex-1"
          value={v}
          min={0}
          max={100}
          step={5}
          onValueChange={setV}
          aria-label={`Compare ${lower(left.label)} and ${lower(right.label)}`}
          valueText={(value) => compareValueText(left.label, right.label, value)}
        />
        <span className={cn(OVERLINE, 'shrink-0')}>{right.label}</span>
      </div>
    </div>
  );
}

export function StyleCheckCard({ title, subtitle, name, left, right, layout, check, alert, slot = 'style-check', className, children }: StyleCheckCardProps) {
  const Icon = ICONS[check.tone];
  return (
    <section className={cn(SECTION_CARD, 'flex min-w-0 flex-col gap-4 p-4', className)} aria-label={name} data-slot={slot} data-layout={layout} data-tone={check.tone}>
      <div className="flex min-w-0 flex-col gap-1">
        <h3 className="m-0 text-[15px] font-semibold leading-5 text-[var(--ds-ink)] [overflow-wrap:anywhere]">{title}</h3>
        {subtitle && <p className={cn('m-0 text-[13px] leading-5', MUTED)}>{subtitle}</p>}
      </div>
      {layout === 'side' ? (
        <div className="grid grid-cols-2 gap-3">
          <Picture picture={left} />
          <Picture picture={right} />
        </div>
      ) : (
        <Compare left={left} right={right} />
      )}
      <p className="m-0 flex items-start gap-2 text-[14px] leading-5 text-[var(--ds-ink)]" role="status" aria-live="polite">
        <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
        <span className="min-w-0 [overflow-wrap:anywhere]">{check.text}</span>
      </p>
      {alert && (
        <p className="m-0 flex items-start gap-2 text-[13px] leading-5 text-[var(--ds-ink)]" role="alert">
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>{alert}</span>
        </p>
      )}
      {children}
    </section>
  );
}

export default StyleCheckCard;
