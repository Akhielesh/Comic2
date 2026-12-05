// "Your comic is ready" (fn-premiere; docs/features/comic-reader.md § Premiere): the full-bleed moment the first time
// every planned page of a studio comic is drawn. The cover (or, before it is drawn, the first page) as a still, the
// title, ONE ink "Read it" (the ds default Button: ink under the skin, no spark, no colour, no price) and a quiet
// "Not now". Nothing here spends or writes: the host (PremiereHost) marks the comic premiered, the Read tab's
// "Replay premiere" shows it again.
//
// Motion is the ds recipes only: the layer fades in (FADE_IN) and its content rises (RISE_IN). Under reduced motion
// both are still (styles/ds-motion.css), so the layer comes in with a short opacity fade instead (--ds-motion-fast).
// A dialog: focus starts on Read it and stays inside, Escape (or the system Back) closes it, and focus goes back to
// where it was.

import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { BookOpen } from 'lucide-react';
import type { AssetRef, ComicDoc } from '../../../shared/comic/doc';
import { canServeToOwner } from '../../../shared/comic/safety';
import { cn } from '../../../lib/utils';
import { COMIC_STUDIO_SKIN } from '../../../services/productHost';
import { Button } from '../../ds/Button';
import { FADE_IN, HEADING, MUTED, RADIUS_CONTROL, RISE_IN, SHADOW_HERO, TEXT_3XL, WRAP_TEXT, Z } from '../../chat/studioDesign';
import { usePrefersReducedMotion } from '../../studio/kit/motion';
import { useBackLayer } from '../mobile/backStack';

/** The heading, in one place (tests and the Gallery read it). */
export const PREMIERE_HEADING = 'Your comic is ready';

/** The still: the drawn cover, else the first drawn page; only art the owner may be shown (never a veiled image). */
export const premiereStillOf = (doc: Pick<ComicDoc, 'cover' | 'pages'>): AssetRef | null => {
  const ok = (a: AssetRef | undefined | null): a is AssetRef => !!a?.path && canServeToOwner(a);
  if (ok(doc.cover?.render?.asset)) return doc.cover.render.asset;
  for (const p of doc.pages || []) if (ok(p.render?.asset)) return p.render.asset;
  return null;
};

export interface PremiereLayerProps {
  doc: ComicDoc;
  urlFor(asset?: AssetRef | string | null, opts?: { width?: number }): string | undefined;
  onRead(): void;
  onClose(): void;
  /** In place (the Gallery's still frame): no portal, no focus capture, no back-gesture layer. */
  inline?: boolean;
}

const FOCUSABLE = 'button:not([disabled]),a[href],[tabindex]:not([tabindex="-1"])';

export const PremiereLayer: React.FC<PremiereLayerProps> = ({ doc, urlFor, onRead, onClose, inline = false }) => {
  const reduced = usePrefersReducedMotion();
  const titleId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const readRef = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  // Reduced motion: drawn at opacity 0, then faded in over --ds-motion-fast on the next frame (a local UI frame only).
  const [shown, setShown] = useState(!reduced);
  useEffect(() => {
    if (!reduced || shown) return;
    const raf = typeof window.requestAnimationFrame === 'function' ? window.requestAnimationFrame(() => setShown(true)) : null;
    if (raf === null) setShown(true);
    return () => {
      if (raf !== null) window.cancelAnimationFrame(raf);
    };
  }, [reduced, shown]);

  useBackLayer(!inline, onClose, 'premiere');

  useLayoutEffect(() => {
    if (inline) return;
    returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    readRef.current?.focus();
    return () => {
      const back = returnFocus.current;
      if (back && back.isConnected) back.focus();
    };
  }, [inline]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (inline) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
      return;
    }
    if (e.key !== 'Tab') return;
    const items = Array.from(rootRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []);
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };

  const still = premiereStillOf(doc);
  const src = still ? urlFor(still, { width: 720 }) : undefined;
  const title = (doc.cover?.title || doc.brief?.title || '').trim();

  const layer = (
    <div
      ref={rootRef}
      role="dialog"
      aria-modal={inline ? undefined : true}
      aria-labelledby={titleId}
      onKeyDown={onKeyDown}
      data-premiere=""
      data-ds-skin={COMIC_STUDIO_SKIN}
      data-reduced-motion={reduced ? '' : undefined}
      // Safe centring: the content sits in the middle while it fits (my-auto) and starts at the top when it does not, so a
      // short screen (a phone on its side) scrolls to every part of it; justify-center would push its top out of reach.
      className={cn(
        'flex flex-col items-center overflow-y-auto overscroll-contain bg-[var(--ds-canvas)] px-4 py-8 text-[var(--ds-ink)]',
        inline ? 'relative min-h-[28rem] w-full' : cn('fixed inset-0', Z.reader),
        reduced ? cn('transition-opacity duration-[var(--ds-motion-fast)] ease-[var(--ds-ease)]', shown ? 'opacity-100' : 'opacity-0') : FADE_IN
      )}
      style={inline ? undefined : { paddingTop: 'max(2rem, var(--sa-top, 0px))', paddingBottom: 'max(2rem, var(--sa-bottom-eff, 0px))' }}
    >
      {/* A short screen (under 480 px tall: a phone on its side) lays the still beside the words, so it all fits. */}
      <div
        data-part="premiere-content"
        className={cn(
          'my-auto flex w-full max-w-md min-w-0 flex-col items-center gap-5 text-center compact-h:max-w-3xl compact-h:flex-row compact-h:justify-center compact-h:gap-8 compact-h:text-left',
          reduced ? undefined : RISE_IN
        )}
      >
        {src && (
          <img
            src={src}
            alt=""
            draggable={false}
            data-part="premiere-still"
            className={cn('max-h-[52vh] w-auto max-w-full min-w-0 shrink overflow-hidden object-contain compact-h:max-h-[72vh] compact-h:max-w-[45%]', RADIUS_CONTROL, SHADOW_HERO)}
          />
        )}
        <div className="flex min-w-0 flex-col items-center gap-5 compact-h:items-start">
          <div className="min-w-0 space-y-1.5">
            <h2 id={titleId} className={cn(HEADING, TEXT_3XL, WRAP_TEXT)}>
              {PREMIERE_HEADING}
            </h2>
            {title && <p className={cn('text-[15px] leading-snug', MUTED, WRAP_TEXT)}>{title}</p>}
          </div>
          <div className="flex flex-col items-center gap-2 compact-h:items-start">
            <Button ref={readRef} size="lg" onClick={onRead} data-action="premiere-read">
              <BookOpen aria-hidden /> Read it
            </Button>
            <Button variant="ghost" size="sm" onClick={onClose} className={MUTED}>
              Not now
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
  return inline || typeof document === 'undefined' ? layer : createPortal(layer, document.body);
};

export default PremiereLayer;
