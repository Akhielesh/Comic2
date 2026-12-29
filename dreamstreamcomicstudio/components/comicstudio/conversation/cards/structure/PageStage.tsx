// The pages of a structure change, drawn (docs/features/comic-studio-v4.md § Change the structure): the pages before, an
// arrow, the pages after. Every picture keeps the number it had, and once, as the card lands, each one travels from its
// old place to its new one, so what moved is seen, not read. A drawn page shows its real pictures in their new places.
//
// One SVG in the ink of whatever holds it: no hue, because a price can sit beside it. Reduced motion: the pictures are in
// place from the start.

import React, { useEffect, useMemo, useState } from 'react';
import type { PageView, PictureView } from '../../../../../shared/comic/structure/card';
import { listWords } from '../../../../../shared/comic/structure/card';
import { cn } from '../../../../../lib/utils';
import { useReducedMotion } from '../../../../ds/useReducedMotion';

/** A page's own drawing, cut to one picture. */
export interface PageArt {
  url: string;
}

export interface PageStageProps {
  before: readonly PageView[];
  after: readonly PageView[];
  /** Page width / height. */
  aspect: number;
  /** The drawing a page has now (a proposal on a drawn page). */
  artOf?: (pageId: string) => string | undefined;
  /** The page as it is, when it isn't shown beside the new one: where a drawn page's pictures are cut from. */
  was?: PageView;
  /** The pictures travel once when it appears (default true). */
  play?: boolean;
  /** "Page 3" under each page (default true): off where the card has already said which page. */
  labels?: boolean;
  className?: string;
}

/** A page's drawing here is about 116 px wide: its thumbnail is plenty, even on a sharp screen. */
export const STAGE_ART_WIDTH = 240;

const W = 100;
const GAP = 12;
const ARROW = 30;
const FOOT = 15;
/** Pages on one row before the two sides stack (a phone still reads the numbers). */
const ROW_MAX = 4;
/** Pages shown per side. */
export const STAGE_PAGES = 4;

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const sideWidth = (n: number): number => (n ? n * W + (n - 1) * GAP : 0);

/** "Page 2: pictures 1, 2 and 3. Page 3: …": what a screen reader hears for one side. */
const sideWords = (views: readonly PageView[]): string =>
  views.map((v) => `page ${v.n}, ${v.pictures.length === 1 ? 'picture' : 'pictures'} ${listWords(v.pictures.map((p) => (p.tag === '+' ? 'a new one' : p.tag.replace('+', ' with '))))}`).join('; ');
export const stageLabel = (before: readonly PageView[], after: readonly PageView[]): string => `Before: ${sideWords(before) || 'nothing'}. After: ${sideWords(after)}.`;

const Tag: React.FC<{ rect: Rect; text: string; onArt?: boolean; faint?: boolean }> = ({ rect, text, onArt, faint }) => {
  const size = Math.min(13, Math.max(7, Math.min(rect.w / Math.max(1.4, text.length * 0.72), rect.h * 0.62)));
  if (!onArt) {
    return (
      <text x={rect.x + rect.w / 2} y={rect.y + rect.h / 2} textAnchor="middle" dominantBaseline="central" fontSize={size} fontWeight={600} fill="currentColor" fillOpacity={faint ? 0.4 : 0.85}>
        {text}
      </text>
    );
  }
  // On a drawing the number sits on a small tab, so it reads over any art.
  const w = Math.max(11, text.length * 5.4 + 5);
  return (
    <g>
      <rect x={rect.x + 2} y={rect.y + 2} width={w} height={11} rx={3} fill="var(--ds-surface)" stroke="currentColor" strokeOpacity={0.25} strokeWidth={0.6} />
      <text x={rect.x + 2 + w / 2} y={rect.y + 7.9} textAnchor="middle" dominantBaseline="central" fontSize={8} fontWeight={600} fill="currentColor">
        {text}
      </text>
    </g>
  );
};

export const PageStage: React.FC<PageStageProps> = ({ before, after, aspect, artOf, was, play = true, labels = true, className }) => {
  const reduced = useReducedMotion();
  const still = reduced || !play;
  const [landed, setLanded] = useState(still);
  useEffect(() => {
    if (landed) return;
    // Two frames: the first paints every picture in its old place.
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => setLanded(true));
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
    };
  }, [landed]);

  const H = W / Math.max(0.2, aspect);
  const from = before.slice(0, STAGE_PAGES);
  const to = after.slice(0, STAGE_PAGES);
  const one = from.length + to.length <= ROW_MAX;
  const width = one ? sideWidth(from.length) + (from.length ? ARROW : 0) + sideWidth(to.length) : Math.max(sideWidth(from.length), sideWidth(to.length));
  const foot = labels ? FOOT : 1;
  const rowH = H + foot;
  const height = one ? rowH : rowH * 2 + ARROW;
  const at = (side: 'before' | 'after', i: number): { x: number; y: number } => {
    const n = side === 'before' ? from.length : to.length;
    const start = one ? (side === 'before' || !from.length ? 0 : sideWidth(from.length) + ARROW) : (width - sideWidth(n)) / 2;
    return { x: start + i * (W + GAP), y: one || side === 'before' ? 0 : rowH + ARROW };
  };
  const rectOf = (p: PictureView, o: { x: number; y: number }): Rect => ({
    x: o.x + p.box[0] * W + 0.9,
    y: o.y + p.box[1] * H + 0.9,
    w: Math.max(2, p.box[2] * W - 1.8),
    h: Math.max(2, p.box[3] * H - 1.8)
  });

  /** Where each old number was, and the page it was on. */
  const homes = useMemo(() => {
    const m = new Map<string, { page: PageView; picture: PictureView; i: number }>();
    (was ? [was] : from).forEach((page, i) => page.pictures.forEach((picture) => m.set(picture.tag, { page, picture, i })));
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [before, was]);

  const pageFrame = (v: PageView, o: { x: number; y: number }, side: 'before' | 'after') => (
    <g key={`${side}-${v.id}`}>
      <rect x={o.x} y={o.y} width={W} height={H} rx={2.5} fill="var(--ds-surface)" stroke="currentColor" strokeOpacity={0.28} strokeWidth={0.8} />
      {labels && (
        <text x={o.x + W / 2} y={o.y + H + FOOT - 4} textAnchor="middle" fontSize={8.5} fill="currentColor" fillOpacity={0.72}>
          {v.fresh ? `New page ${v.n}` : `Page ${v.n}`}
        </text>
      )}
    </g>
  );

  /** One old picture of a drawn page, shown in `rect`. */
  const art = (tag: string, rect: Rect, opacity: number) => {
    const home = homes.get(tag);
    const url = home ? artOf?.(home.page.id) : undefined;
    if (!home || !url) return null;
    const [bx, by, bw, bh] = home.picture.box;
    return (
      <svg x={rect.x} y={rect.y} width={rect.w} height={rect.h} viewBox={`${bx * W} ${by * H} ${Math.max(1, bw * W)} ${Math.max(1, bh * H)}`} preserveAspectRatio="xMidYMid slice" opacity={opacity}>
        <image href={url} x={0} y={0} width={W} height={H} preserveAspectRatio="xMidYMid slice" />
      </svg>
    );
  };

  const arrow = one
    ? { x: sideWidth(from.length) + ARROW / 2, y: H / 2, turn: 0 }
    : { x: width / 2, y: rowH + ARROW / 2 - 3, turn: 90 };

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={stageLabel(before, after)}
      // Pages about 116 px wide at most, so the card stays a card; on a phone they shrink to fit.
      style={{ maxWidth: `${Math.round(width * 1.16)}px` }}
      className={cn('block h-auto w-full overflow-visible text-[var(--ds-ink)]', className)}
      data-testid="page-stage"
      data-landed={landed || undefined}
    >
      {from.map((v, i) => {
        const o = at('before', i);
        return (
          <g key={v.id}>
            {pageFrame(v, o, 'before')}
            {v.pictures.map((p) => {
              const rect = rectOf(p, o);
              const drawing = art(p.tag, rect, p.mark === 'gone' ? 0.35 : 0.9);
              const gone = p.mark === 'gone';
              return (
                <g key={p.id} data-mark={p.mark}>
                  {drawing}
                  <rect
                    {...{ x: rect.x, y: rect.y, width: rect.w, height: rect.h }}
                    rx={1.2}
                    fill="currentColor"
                    fillOpacity={drawing ? 0 : 0.05}
                    stroke="currentColor"
                    strokeOpacity={gone ? 0.5 : 0.4}
                    strokeWidth={0.9}
                    {...(gone ? { strokeDasharray: '3 2.4' } : {})}
                  />
                  {gone && <line x1={rect.x + 2} y1={rect.y + rect.h - 2} x2={rect.x + rect.w - 2} y2={rect.y + 2} stroke="currentColor" strokeOpacity={0.35} strokeWidth={0.8} />}
                  <Tag rect={rect} text={p.tag} onArt={!!drawing} faint={gone} />
                </g>
              );
            })}
          </g>
        );
      })}
      {from.length > 0 && to.length > 0 && (
        <g transform={`translate(${arrow.x} ${arrow.y}) rotate(${arrow.turn})`} fill="none" stroke="currentColor" strokeOpacity={0.6} strokeWidth={1.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M-7 0H7M3 -4L7 0L3 4" />
        </g>
      )}
      {to.map((v, i) => pageFrame(v, at('after', i), 'after'))}
      {to.flatMap((v, i) => {
        const o = at('after', i);
        return v.pictures.map((p, k) => {
          const rect = rectOf(p, o);
          const sources = p.tag === '+' ? [] : p.tag.split('+');
          const home = homes.get(sources[0] ?? '');
          const start = home && from.length ? rectOf(home.picture, at('before', home.i)) : null;
          const here: Rect = { x: 0, y: 0, w: rect.w, h: rect.h };
          const away = start ? `translate(${start.x}px, ${start.y}px) scale(${start.w / rect.w}, ${start.h / rect.h})` : `translate(${rect.x + rect.w / 2}px, ${rect.y + rect.h / 2}px) scale(0.6) translate(${-rect.w / 2}px, ${-rect.h / 2}px)`;
          const drawing = sources.length ? art(sources[0], here, 0.9) : null;
          const marked = !!p.mark;
          return (
            <g
              key={`${v.id}-${p.id}`}
              data-mark={p.mark}
              style={{
                transform: landed ? `translate(${rect.x}px, ${rect.y}px) scale(1, 1)` : away,
                opacity: landed || start ? 1 : 0,
                ...(still ? {} : { transition: `transform var(--ds-motion-enter-slow) var(--ds-ease-enter), opacity var(--ds-motion-enter-slow) var(--ds-ease-enter)`, transitionDelay: `calc(${Math.min(8, i * 2 + k)} * var(--ds-motion-stagger))` })
              }}
            >
              <rect x={0} y={0} width={rect.w} height={rect.h} rx={1.2} fill="var(--ds-surface)" />
              {drawing}
              <rect
                x={0}
                y={0}
                width={rect.w}
                height={rect.h}
                rx={1.2}
                fill="currentColor"
                fillOpacity={drawing ? 0 : marked ? 0.2 : 0.05}
                stroke="currentColor"
                strokeOpacity={marked ? 0.95 : 0.4}
                strokeWidth={marked ? 1.5 : 0.9}
                {...(p.mark === 'new' ? { strokeDasharray: '3.4 2.2' } : {})}
              />
              <Tag rect={here} text={p.tag} onArt={!!drawing} />
            </g>
          );
        });
      })}
    </svg>
  );
};

export default PageStage;
