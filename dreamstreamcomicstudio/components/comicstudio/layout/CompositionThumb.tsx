// A page layout as a small drawing (LAY-1): the frames of a composition at the book's page shape, in currentColor, so
// it takes the ink of whatever holds it (never a hue: a layout card can sit beside a Redraw and its price). It draws
// what the page will really look like: slanted and round panels keep their outline, a bleed runs to the page's edge
// with no border, an open panel has none either, an inset sits on top in a ring of paper, and a book with offset
// shadows shows them. The star picture is shaded; a numbered thumb shows the reading order. Decorative unless it is
// given a label.
//
// `morph`: when the layout changes, its frames glide from their old places to the new ones (transform and opacity only;
// a different panel count cross-fades). Under reduced motion they swap at once.

import React, { useId, useLayoutEffect, useMemo, useRef } from 'react';
import type { Box, CellShadow } from '../../../shared/comic/doc';
import { cn } from '../../../lib/utils';
import { motionEase, motionMs, playEntrance, revealTokenFallbacks } from '../../ds/useImageReveal';
import { prefersReducedMotion } from '../../ds/useReducedMotion';
import { bleedBox, drawOrderOf, insetHostsOf, outlineD, type ThumbCell } from './thumbShapes';

export type { ThumbCell } from './thumbShapes';

export interface CompositionThumbProps {
  /** The page's cells in reading order, as page fractions. */
  cells: readonly ThumbCell[];
  /** The book's offset shadow under every framed picture. */
  shadow?: Pick<CellShadow, 'dx' | 'dy'>;
  /** Page width / height (2:3 by default). */
  aspect?: number;
  /** 1-based panel shaded as the star picture. */
  star?: number;
  /** Number the panels in reading order (the bigger preview). */
  numbered?: boolean;
  /** Glide from one layout to the next when `cells` changes. */
  morph?: boolean;
  /** The page's own drawing, cut to each panel in reading order: a drawn page is shown in the layout, not as frames. */
  art?: ThumbArt;
  /** An accessible name (otherwise the drawing is decorative). */
  label?: string;
  className?: string;
}

/** A page's drawing and where each panel sits on it (page fractions, reading order). */
export interface ThumbArt {
  url: string;
  cuts: readonly (Box | undefined)[];
}

const W = 100;
/** Half the paper left between two pictures, in the drawing's units. */
const GAP = 0.6;
/** The paper ring around an inset. */
const RING = 1.6;

const place = (b: Box, h: number, bleed: boolean, by = GAP): Box => {
  const pad = bleed ? 0 : by;
  return { x: b.x * W + pad, y: b.y * h + pad, w: Math.max(0.5, b.w * W - pad * 2), h: Math.max(0.5, b.h * h - pad * 2) };
};

/** The transform that puts a frame drawn at `to` back where it was. */
const fromPlace = (from: Box, to: Box): string => {
  const sx = from.w / to.w;
  const sy = from.h / to.h;
  return `translate(${from.x - to.x * sx}px, ${from.y - to.y * sy}px) scale(${sx}, ${sy})`;
};

export const CompositionThumb: React.FC<CompositionThumbProps> = ({ cells, shadow, aspect = 2 / 3, star, numbered = false, morph = false, art, label, className }) => {
  const h = Math.round((W / Math.max(0.2, aspect)) * 100) / 100;
  const id = useId();
  const svg = useRef<SVGSVGElement>(null);
  // Callers build `cells` as they render: the drawing (and a glide under way) changes only when the layout does.
  const key = JSON.stringify(cells);

  const drawn = useMemo(() => {
    const over = insetHostsOf(cells);
    return drawOrderOf(cells).map((i) => {
      const c = cells[i];
      const bleed = c.edge === 'bleed';
      const at = place(bleed ? bleedBox(c.box) : c.box, h, bleed);
      return {
        i,
        at,
        d: outlineD(at, c.shape),
        open: c.edge === 'open',
        bleed,
        // The pictures drawn on top of this one: paper shows around each of them.
        over: over[i].map((k) => outlineD(place(cells[k].box, h, false, GAP - RING), cells[k].shape))
      };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, h]);

  const places = useMemo(() => [...drawn].sort((a, b) => a.i - b.i).map((c) => c.at), [drawn]);
  const last = useRef<{ places: Box[]; h: number } | null>(null);
  useLayoutEffect(() => {
    const before = last.current;
    last.current = { places, h };
    const el = svg.current;
    if (!morph || !before || !el || prefersReducedMotion()) return;
    const moved = before.h !== h || before.places.length !== places.length || places.some((p, i) => fromPlace(before.places[i], p) !== fromPlace(p, p));
    if (!moved) return;
    const timing: KeyframeAnimationOptions = {
      duration: motionMs(el, '--ds-motion-enter', revealTokenFallbacks['--ds-motion-enter']),
      easing: motionEase(el, '--ds-ease-enter', revealTokenFallbacks['--ds-ease-enter'])
    };
    const running: (Animation | null)[] = [];
    if (before.h !== h || before.places.length !== places.length) running.push(playEntrance(el, [{ opacity: 0 }, { opacity: 1 }], timing));
    else
      places.forEach((to, i) => {
        const from = before.places[i];
        for (const g of Array.from(el.querySelectorAll(`[data-frame="${i}"]`))) running.push(playEntrance(g, [{ transform: fromPlace(from, to) }, { transform: 'none' }], timing));
        const n = el.querySelector(`[data-n="${i}"]`);
        if (n) running.push(playEntrance(n, [{ transform: `translate(${from.x + from.w / 2 - to.x - to.w / 2}px, ${from.y + from.h / 2 - to.y - to.h / 2}px)` }, { transform: 'none' }], timing));
      });
    return () => running.forEach((a) => a?.cancel());
  }, [places, h, morph]);

  return (
    <svg
      ref={svg}
      viewBox={`0 0 ${W} ${h}`}
      className={cn('block h-auto w-full text-[var(--ds-ink)]', className)}
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true, focusable: 'false' })}
      data-testid="composition-thumb"
    >
      <rect x={0.5} y={0.5} width={W - 1} height={h - 1} rx={1} fill="none" stroke="currentColor" strokeOpacity={0.18} strokeWidth={1} />
      {drawn.map((c) => {
        const mask = c.over.length ? `${id}m${c.i}` : undefined;
        const cast = shadow && !c.open && !c.bleed ? `${id}s${c.i}` : undefined;
        const cut = art?.cuts[c.i];
        const clip = cut ? `${id}c${c.i}` : undefined;
        const fill = cut ? 0 : star === c.i + 1 ? 0.24 : c.bleed ? 0.14 : 0.07;
        return (
          <React.Fragment key={c.i}>
            {cast && shadow && (
              <>
                <mask id={cast} maskUnits="userSpaceOnUse" x={-W} y={-h} width={W * 3} height={h * 3}>
                  <rect x={-W} y={-h} width={W * 3} height={h * 3} fill="white" />
                  <path d={c.d} fill="black" />
                </mask>
                <g mask={`url(#${cast})`}>
                  <path d={c.d} transform={`translate(${shadow.dx * W} ${shadow.dy * h})`} fill="currentColor" fillOpacity={0.45} />
                </g>
              </>
            )}
            {mask && (
              <mask id={mask} maskUnits="userSpaceOnUse" x={0} y={0} width={W} height={h}>
                <rect width={W} height={h} fill="white" />
                {c.over.map((d, k) => (
                  <path key={k} d={d} fill="black" />
                ))}
              </mask>
            )}
            <g {...(mask ? { mask: `url(#${mask})` } : {})}>
              <g data-frame={c.i} data-edge={c.bleed ? 'bleed' : c.open ? 'open' : undefined}>
                {art && cut && clip && (
                  <>
                    <clipPath id={clip}>
                      <path d={c.d} />
                    </clipPath>
                    <g clipPath={`url(#${clip})`}>
                      <svg x={c.at.x} y={c.at.y} width={c.at.w} height={c.at.h} viewBox={`${cut.x * W} ${cut.y * h} ${Math.max(1, cut.w * W)} ${Math.max(1, cut.h * h)}`} preserveAspectRatio="xMidYMid slice">
                        <image href={art.url} x={0} y={0} width={W} height={h} preserveAspectRatio="none" />
                      </svg>
                    </g>
                  </>
                )}
                <path
                  d={c.d}
                  fill="currentColor"
                  fillOpacity={fill}
                  {...(c.open || c.bleed ? {} : { stroke: 'currentColor', strokeOpacity: 0.7, strokeWidth: 1.2, strokeLinejoin: 'round' as const })}
                />
              </g>
            </g>
          </React.Fragment>
        );
      })}
      {numbered && !art &&
        drawn.map((c) => {
          // A picture under an inset keeps its number out from under it.
          const low = c.over.length > 0;
          return (
            <g key={c.i} data-n={c.i}>
              <text
                x={c.at.x + c.at.w / 2}
                y={c.at.y + (low ? c.at.h - 8 : c.at.h / 2)}
                textAnchor="middle"
                dominantBaseline="central"
                fontSize={Math.min(12, Math.max(6, Math.min(c.at.w, c.at.h) / 3))}
                fill="currentColor"
                fillOpacity={0.6}
              >
                {c.i + 1}
              </text>
            </g>
          );
        })}
    </svg>
  );
};

export default CompositionThumb;
