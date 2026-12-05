// A planned page in the reader's Storyboard mode (dr-storyboard): the page as it will be drawn, before it is drawn.
//
// Three layers on the reader's paper, all ink, never a colour:
//   1. the PageWireframe in its pencil tone, on the blueprint's boxes (the page is pageGeometry blueprintPage, so
//      panelBoxesFor gives the layout the image prompt draws);
//   2. the scripted lines, lettered by the real lettering engine (BalloonLayer → planLettering; the blueprint carries no
//      stored balloons, so every line takes the engine's own placement), as a drawn page letters them;
//   3. each panel's beat as a small pencil caption in its bottom corner (balloons favour a panel's top). A caption is a
//      button: it opens the panel's sheet ("Change this panel"). Only the caption takes the tap, so a swipe that starts
//      anywhere else on the page still turns it (the stages never start a turn on a button).
//
// The reader supplies the page's words to screen readers in reading order (its transcript), so the lettering stays
// hidden from them here as on a drawn page; the captions are real buttons named by their beat.

import React, { createContext, useContext, useMemo } from 'react';
import type { ComicDoc, Page } from '../../../shared/comic/doc';
import { panelBoxesFor } from '../../../shared/comic/pageGeometry';
import { BalloonLayer } from '../board/BalloonLayer';
import { PageWireframe } from '../breakdown/PageWireframe';
import { END_CARD_RECIPES } from '../immersive/EndCard';
import { cn } from '../../../lib/utils';
import { panelBeat, panelRefOf, type StoryboardPanelRef } from './storyboardModel';

/** What a tapped panel caption calls (the owner's StoryboardReader opens the panel's sheet). Null: captions are text. */
export interface StoryboardTap {
  onPanel(ref: StoryboardPanelRef, opener: HTMLElement): void;
}
export const StoryboardContext = createContext<StoryboardTap | null>(null);

export interface StoryboardPageProps {
  doc: ComicDoc;
  /** The blueprint page (the storyboard item's page). */
  page: Page;
  /** The page box on screen (CSS px). */
  width: number;
  height: number;
  /** Page aspect (w/h) of the box. */
  aspect: number;
  letteringAriaHidden: boolean;
  visibleLineIds?: ReadonlySet<string>;
}

/** Caption type that grows with the page and stays readable on a phone (px). */
const captionPx = (width: number) => Math.round(Math.max(10, Math.min(13, width * 0.026)));

export const StoryboardPage: React.FC<StoryboardPageProps> = ({ doc, page, width, height, aspect, letteringAriaHidden, visibleLineIds }) => {
  const tap = useContext(StoryboardContext);
  const boxes = useMemo(() => panelBoxesFor(doc, page), [doc, page]);
  const panels = useMemo(
    () =>
      page.panels.map((p, i) => ({
        n: panelRefOf(page, i).panelN,
        box: boxes[i] ?? { x: 0, y: 0, w: 0, h: 0 },
        shot: p.shot,
        speech: 0,
        captions: 0,
        sfx: 0
      })),
    [page, boxes]
  );
  const fontSize = captionPx(width);
  return (
    <div className="absolute inset-0 overflow-hidden" data-testid="storyboard-page" data-page-id={page.id}>
      <PageWireframe tone="pencil" panels={panels} aspect={`${aspect}:1`} fit={false} detail={width >= 160} />
      {width > 0 && height > 0 && (
        <BalloonLayer doc={doc} page={page} pageWidth={width} pageHeight={height} aspect={aspect} ariaHidden={letteringAriaHidden} visibleLineIds={visibleLineIds} />
      )}
      <div className="pointer-events-none absolute inset-0">
        {page.panels.map((panel, i) => {
          const box = boxes[i];
          if (!box || box.w <= 0 || box.h <= 0) return null;
          const ref = panelRefOf(page, i);
          const beat = panelBeat(panel);
          const style: React.CSSProperties = {
            left: `${(box.x + 0.012) * 100}%`,
            bottom: `${(1 - box.y - box.h + 0.01) * 100}%`,
            maxWidth: `${Math.max(0, box.w - 0.09) * 100}%`,
            fontSize
          };
          const text = (
            <span className="line-clamp-2 italic leading-snug [overflow-wrap:anywhere]">
              {beat}
              <span className="sr-only"> (page {ref.pageN}, panel {ref.panelN})</span>
            </span>
          );
          return tap ? (
            <button
              key={panel.id}
              type="button"
              data-storyboard-panel={`${ref.pageN}:${ref.panelN}`}
              onClick={(e) => tap.onPanel(ref, e.currentTarget)}
              className={cn(
                'pointer-events-auto absolute flex min-h-6 items-end px-1 py-0.5 text-start text-[var(--ds-reader-ink-soft)] transition-colors hover:bg-[var(--ds-reader-wash)] hover:text-[var(--ds-reader-ink)] coarse:min-h-11 coarse:min-w-11',
                'rounded-[var(--ds-radius-sm)]',
                END_CARD_RECIPES.focus
              )}
              style={style}
            >
              {text}
            </button>
          ) : (
            <p key={panel.id} className="absolute m-0 px-1 py-0.5 text-[var(--ds-reader-ink-soft)]" style={style}>
              {text}
            </p>
          );
        })}
      </div>
    </div>
  );
};

export default StoryboardPage;
