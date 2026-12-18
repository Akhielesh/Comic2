// Before/After for one changed panel (VIS-2; docs/features/direct.md § The Change card). The two takes are the page's
// drawings (the version it was made from and the new one), cropped to the panel's box, so the eye lands on what changed.
//
//   tablet and desktop   side by side, "Before" and "After" in words under each
//   phones               one frame with a reveal slider (a real range input: arrow keys, and aria-valuetext says how
//                        much of the earlier take shows)
//   Blink                one frame that swaps on a tap (manual, never on a timer, so reduced motion is never moved)
//   hold                 press and hold "Hold for before" (pointer, Space or Enter), or hold `\` on a keyboard: the
//                        earlier take fills the frame until you let go. Free: nothing is sent.
//
// Pictures only: no colour on the chrome, ink words beside every image, the comic's art is content.

import React, { useEffect, useId, useRef, useState } from 'react';
import { cn } from '../../../../lib/utils';
import type { Box } from '../../../../shared/comic/doc';
import { MUTED, OVERLINE, RADIUS_CONTROL } from '../../../chat/studioDesign';
import { GhostButton } from '../../board/ui';

const TYPING = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';
const typing = (t: EventTarget | null) => t instanceof Element && !!t.closest(TYPING);

/** The crop's width over its height: the box on an image of `imgAspect` (w/h). */
export const cropAspect = (box: Box | null | undefined, imgAspect: number): number => {
  const a = Number.isFinite(imgAspect) && imgAspect > 0 ? imgAspect : 2 / 3;
  if (!box || !(box.w > 0) || !(box.h > 0)) return a;
  return (box.w * a) / box.h;
};

/** One image, shown whole or cropped to a normalized box (the page's panel). */
export const PanelCrop: React.FC<{
  url?: string;
  box?: Box | null;
  imgAspect: number;
  alt: string;
  className?: string;
  style?: React.CSSProperties;
  /** The picture has loaded and decoded, with the crop's box (the Change card's `ready` moment plays from here, fn-feel). */
  onShown?: (box: HTMLDivElement) => void;
}> = ({ url, box, imgAspect, alt, className, style, onShown }) => {
  const ratio = cropAspect(box, imgAspect);
  const crop = box && box.w > 0 && box.h > 0 ? box : null;
  const boxRef = useRef<HTMLDivElement>(null);
  const onShownRef = useRef(onShown);
  onShownRef.current = onShown;
  // Only once the picture is really there (decoded), and only while this crop is still on the page.
  const loaded = (img: HTMLImageElement) => {
    const done = () => {
      const el = boxRef.current;
      if (el?.isConnected) onShownRef.current?.(el);
    };
    if (typeof img.decode === 'function') img.decode().then(done, done);
    else done();
  };
  return (
    <div ref={boxRef} className={cn('relative w-full min-w-0 overflow-hidden bg-[var(--ds-well)]', RADIUS_CONTROL, className)} style={{ aspectRatio: String(ratio), ...style }}>
      {url ? (
        <img
          src={url}
          alt={alt}
          draggable={false}
          onLoad={onShown ? (e) => loaded(e.currentTarget) : undefined}
          className="absolute block select-none"
          style={
            crop
              ? { width: `${100 / crop.w}%`, height: `${100 / crop.h}%`, left: `${(-crop.x / crop.w) * 100}%`, top: `${(-crop.y / crop.h) * 100}%`, maxWidth: 'none' }
              : { inset: 0, width: '100%', height: '100%', objectFit: 'contain' }
          }
        />
      ) : (
        <span className="sr-only">{alt}</span>
      )}
    </div>
  );
};

export interface BeforeAfterProps {
  beforeUrl?: string;
  afterUrl?: string;
  /** The panel's box on the page (both takes share the page's frames). */
  box?: Box | null;
  /** The page image's width over its height. */
  imgAspect: number;
  /** "Panel 2". */
  label: string;
  /** One frame with a slider (phones) instead of side by side. */
  phone: boolean;
  kid?: boolean;
  /**
   * The new take's picture has loaded and decoded (the Change card's `ready` glow plays then, fn-feel), with the surface
   * that shows it whole: the after crop, or on a phone the slider's frame (its left half is the earlier take).
   */
  onAfterShown?: (el: HTMLElement) => void;
}

export const BeforeAfter: React.FC<BeforeAfterProps> = ({ beforeUrl, afterUrl, box, imgAspect, label, phone, kid, onAfterShown }) => {
  const sliderId = useId();
  const [pct, setPct] = useState(50);
  const [blink, setBlink] = useState(false);
  const [blinkBefore, setBlinkBefore] = useState(false);
  const [holding, setHolding] = useState(false);
  const sliderFrame = useRef<HTMLDivElement>(null);

  // Hold `\` to see the earlier take (desktop keyboards; never while typing, never on a repeat).
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key !== '\\' || e.repeat || e.ctrlKey || e.metaKey || e.altKey || typing(e.target)) return;
      setHolding(true);
    };
    const up = (e: KeyboardEvent) => {
      if (e.key === '\\') setHolding(false);
    };
    const off = () => setHolding(false);
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', off);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', off);
    };
  }, []);

  const before = <PanelCrop url={beforeUrl} box={box} imgAspect={imgAspect} alt={`${label} before`} />;
  const after = (
    <PanelCrop
      url={afterUrl}
      box={box}
      imgAspect={imgAspect}
      alt={`${label} after`}
      onShown={onAfterShown ? (crop) => onAfterShown(sliderFrame.current ?? crop) : undefined}
    />
  );
  const single = (which: 'before' | 'after') => (
    <figure className="m-0 flex min-w-0 flex-col gap-1" data-testid={`before-after-${which}`}>
      {which === 'before' ? before : after}
      <figcaption className={cn('text-[11px]', MUTED)}>{which === 'before' ? (kid ? 'Before' : 'Before · the earlier take') : 'After'}</figcaption>
    </figure>
  );

  let body: React.ReactNode;
  if (holding) body = single('before');
  else if (blink) body = single(blinkBefore ? 'before' : 'after');
  else if (phone) {
    body = (
      <div className="flex min-w-0 flex-col gap-1.5" data-testid="before-after-slider">
        <div ref={sliderFrame} className={cn('relative min-w-0', RADIUS_CONTROL)} data-testid="before-after-frame">
          {after}
          <div className="pointer-events-none absolute inset-0" style={{ clipPath: `inset(0 ${100 - pct}% 0 0)` }} aria-hidden>
            <PanelCrop url={beforeUrl} box={box} imgAspect={imgAspect} alt="" />
          </div>
          <div className="pointer-events-none absolute inset-y-0 w-px bg-[var(--ds-ink)]" style={{ left: `${pct}%` }} aria-hidden />
        </div>
        <div className="flex min-w-0 items-center gap-2">
          <span className={cn('shrink-0 text-[11px]', MUTED)} aria-hidden>
            Before
          </span>
          <input
            id={sliderId}
            type="range"
            min={0}
            max={100}
            step={5}
            value={pct}
            onChange={(e) => setPct(Number(e.target.value))}
            aria-label={`${label}: before and after`}
            aria-valuetext={`${pct}% of the earlier take showing`}
            className="h-11 min-w-0 flex-1 accent-[var(--ds-ink)]"
          />
          <span className={cn('shrink-0 text-[11px]', MUTED)} aria-hidden>
            After
          </span>
        </div>
      </div>
    );
  } else {
    body = (
      <div className="grid min-w-0 grid-cols-2 gap-2" data-testid="before-after-side">
        {single('before')}
        {single('after')}
      </div>
    );
  }

  const holdProps = {
    onPointerDown: (e: React.PointerEvent) => {
      e.preventDefault();
      setHolding(true);
    },
    onPointerUp: () => setHolding(false),
    onPointerLeave: () => setHolding(false),
    onPointerCancel: () => setHolding(false),
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        if (!e.repeat) setHolding(true);
      }
    },
    onKeyUp: (e: React.KeyboardEvent) => {
      if (e.key === ' ' || e.key === 'Enter') setHolding(false);
    },
    onBlur: () => setHolding(false)
  };

  return (
    <div className="flex min-w-0 flex-col gap-2" data-testid="before-after" data-view={holding ? 'hold' : blink ? 'blink' : phone ? 'slider' : 'side'}>
      <p className={cn('m-0', OVERLINE)}>{kid ? 'Before and after' : `${label} · before and after`}</p>
      {body}
      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
        <GhostButton size="sm" className="coarse:min-h-11" aria-pressed={holding} data-testid="before-after-hold" {...holdProps}>
          Hold for before
        </GhostButton>
        <GhostButton
          size="sm"
          className="coarse:min-h-11"
          aria-pressed={blink}
          data-testid="before-after-blink"
          onClick={() => {
            if (!blink) {
              setBlink(true);
              setBlinkBefore(true);
            } else setBlinkBefore((b) => !b);
          }}
        >
          {blink ? (blinkBefore ? 'Show after' : 'Show before') : 'Blink'}
        </GhostButton>
        {blink && (
          <GhostButton size="sm" className="coarse:min-h-11" onClick={() => setBlink(false)}>
            {phone ? 'Slider' : 'Side by side'}
          </GhostButton>
        )}
        {!phone && <span className={cn('min-w-0 text-[11px] [overflow-wrap:anywhere]', MUTED)}>Hold \ on a keyboard to see the earlier take.</span>}
      </div>
    </div>
  );
};

export default BeforeAfter;
