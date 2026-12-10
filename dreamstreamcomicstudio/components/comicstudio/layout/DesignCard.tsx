// One card of the Page design sheet (LAY-4; docs/features/page-compositions.md § Page designs): a real mini-page of the
// person's own page 1 in that design (the same plate the board, the reader, print and downloads draw: paper, margins,
// running head, page number and the words band) and its name. A radio whose spoken name says what the design is
// ("Story text under, cream paper, book type"); the picture itself is decoration (aria-hidden).
//
// The band's words show even on a page not drawn yet, so a card says what the design does with the words before any
// drawing exists. Ink only: the card's edge and fill are the ink steps; the paper is the comic's own colour.

import React, { useMemo } from 'react';
import type { ComicDoc, Page } from '../../../shared/comic/doc';
import { withoutBandLines } from '../../../shared/comic/composition/plate';
import { cn } from '../../../lib/utils';
import { FOCUS_RING, MUTED, RADIUS_CONTROL, TRANSITION } from '../../chat/studioDesign';
import { ComicPageView } from '../board/ComicPageView';
import { pageAspectOf } from '../board/balloonGeometry';
import { PlateLayer, usePagePlate } from '../board/PagePlate';
import type { StudioController } from '../types';
import type { DesignChoice } from './designModel';

export interface DesignMiniPageProps {
  /** The comic in the design this card shows. */
  doc: ComicDoc;
  page: Page;
  urlFor: StudioController['urlFor'];
}

/** The page on its plate, small: paper, the page as drawn in the live rect, then the furniture and the words band. */
export const DesignMiniPage: React.FC<DesignMiniPageProps> = ({ doc, page, urlFor }) => {
  const inner = pageAspectOf(doc, page);
  const plate = usePagePlate(doc, page, inner, true);
  const shown = useMemo(() => (plate ? withoutBandLines(page, plate.routed) : page), [plate, page]);
  const view = (
    <ComicPageView
      doc={doc}
      page={shown}
      plain
      imageUrl={urlFor(page.render.asset, { width: 360 })}
      urlForPath={(path, widthPx) => urlFor(path, widthPx ? { width: widthPx } : undefined)}
      develop={false}
      loading="lazy"
      alt=""
      letteringAriaHidden
    />
  );
  if (!plate) {
    return (
      <span aria-hidden className="pointer-events-none block" data-testid="design-mini" data-design="classic">
        {view}
      </span>
    );
  }
  return (
    <span
      aria-hidden
      className="pointer-events-none relative block w-full overflow-hidden"
      style={{ aspectRatio: String(plate.aspect) }}
      data-testid="design-mini"
      data-design={plate.design.id}
    >
      <PlateLayer plate={plate} part="paper" />
      <span
        className="absolute block"
        style={{ left: `${plate.live.x * 100}%`, top: `${plate.live.y * 100}%`, width: `${plate.live.w * 100}%`, height: `${plate.live.h * 100}%` }}
      >
        {view}
      </span>
      <PlateLayer plate={plate} part="furniture" />
      <PlateLayer plate={plate} part="words" ariaHidden />
    </span>
  );
};

export interface DesignCardProps {
  choice: DesignChoice;
  /** The comic in this card's design (DesignMiniPage). */
  preview: ComicDoc;
  page: Page;
  urlFor: StudioController['urlFor'];
  kids?: boolean;
  /** Only the card in the tab order (the one on the pages, or the first). */
  tabbable: boolean;
  onPick: () => void;
}

export const DesignCard: React.FC<DesignCardProps> = ({ choice, preview, page, urlFor, kids, tabbable, onPick }) => (
  <button
    type="button"
    role="radio"
    aria-checked={choice.current}
    aria-label={choice.spoken}
    tabIndex={tabbable ? 0 : -1}
    data-design={choice.id}
    onClick={onPick}
    className={cn(
      'flex min-w-0 flex-col gap-1.5 border text-left',
      kids ? 'p-2.5' : 'p-2',
      RADIUS_CONTROL,
      TRANSITION,
      FOCUS_RING,
      choice.current ? 'border-[var(--ds-ink)] bg-[var(--ds-surface-strong)]' : 'border-[var(--ds-hairline)] bg-[var(--ds-surface)] hover:bg-[var(--ds-hover)]'
    )}
  >
    <span className="block overflow-hidden border border-[var(--ds-hairline-soft)]">
      <DesignMiniPage doc={preview} page={page} urlFor={urlFor} />
    </span>
    <span className={cn('block min-w-0 font-semibold text-[var(--ds-ink)]', kids ? 'text-[14px]' : 'text-[12.5px]')}>
      {choice.label}
      {choice.current && <span className={cn('font-normal', MUTED)}> · now</span>}
    </span>
    {!kids && <span className={cn('line-clamp-2 block text-[11px] leading-snug', MUTED)}>{choice.summary}</span>}
  </button>
);
