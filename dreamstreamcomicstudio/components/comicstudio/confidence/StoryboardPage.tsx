// A planned page in the reader's Storyboard mode (dr-storyboard): the page as it will be drawn, before it is drawn.
//
// Three layers on the reader's paper, all ink, never a colour:
//   1. the PageWireframe in its pencil tone, on the blueprint's boxes (the page is pageGeometry blueprintPage, so
//      panelBoxesFor gives the layout the image prompt draws);
//   2. the scripted lines, lettered by the real lettering engine (BalloonLayer → planLettering; the blueprint carries no
//      stored balloons, so every line takes the engine's own placement), as a drawn page letters them;
//   3. each panel's bottom strip (balloons favour a panel's top): its beat as a small pencil caption on the left, and its
//      number and shot glyph ("2 · M") on the right, side by side in one row so the caption wraps before it reaches the
//      number. Both are sized in screen pixels (a phone-readable 10-13 px), not in page units, so the number stays a small
//      pencil mark on a page of any size. A caption is a button: it opens the panel's sheet ("Change this panel"). Only
//      the caption takes the tap, so a swipe that starts anywhere else on the page still turns it (the stages never
//      start a turn on a button).
//
// The reader supplies the page's words to screen readers in reading order (its transcript), so the lettering stays
// hidden from them here as on a drawn page; the captions are real buttons named by their beat.
//
// Only the owner's StoryboardReader loads this file: it hands it to the reader through StoryboardContext (`Page`), so
// the shared, public and embedded readers never download it.

import React, { useContext, useMemo } from 'react';
import { panelBoxesFor } from '../../../shared/comic/pageGeometry';
import { BalloonLayer } from '../board/BalloonLayer';
import { PageWireframe, SHOT_GLYPH } from '../breakdown/PageWireframe';
import { END_CARD_RECIPES } from '../immersive/EndCard';
import { cn } from '../../../lib/utils';
import { StoryboardContext, type StoryboardPageProps } from './storyboardContext';
import { panelBeat, panelRefOf } from './storyboardModel';

export type { StoryboardPageProps };

/** Caption type that grows with the page and stays readable on a phone (px). */
const captionPx = (width: number) => Math.round(Math.max(10, Math.min(13, width * 0.026)));

/** The strip's inset from its panel's frame (page fractions). */
const STRIP_INSET_X = 0.012;
const STRIP_INSET_Y = 0.01;

/** Whether a panel shows its number: a page big enough for marks (160 px) and a panel big enough to hold one. */
const showsNumber = (pageWidth: number, box: { w: number; h: number }) => pageWidth >= 160 && box.w > 0.14 && box.h > 0.1;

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
      <PageWireframe tone="pencil" panels={panels} aspect={`${aspect}:1`} fit={false} />
      {width > 0 && height > 0 && (
        <BalloonLayer doc={doc} page={page} pageWidth={width} pageHeight={height} aspect={aspect} ariaHidden={letteringAriaHidden} visibleLineIds={visibleLineIds} />
      )}
      <div className="pointer-events-none absolute inset-0">
        {page.panels.map((panel, i) => {
          const box = boxes[i];
          if (!box || box.w <= 0 || box.h <= 0) return null;
          const ref = panelRefOf(page, i);
          const beat = panelBeat(panel);
          // The panel's bottom strip, inset from its frame: the caption shrinks and wraps; the number never moves.
          const strip: React.CSSProperties = {
            left: `${(box.x + STRIP_INSET_X) * 100}%`,
            width: `${Math.max(0, box.w - 2 * STRIP_INSET_X) * 100}%`,
            bottom: `${(1 - box.y - box.h + STRIP_INSET_Y) * 100}%`,
            fontSize
          };
          const text = (
            <span className="line-clamp-2 italic leading-snug [overflow-wrap:anywhere]">
              {beat}
              <span className="sr-only"> (page {ref.pageN}, panel {ref.panelN})</span>
            </span>
          );
          const glyph = SHOT_GLYPH[panel.shot] ?? '';
          return (
            <div key={panel.id} className="absolute flex items-end justify-between gap-1" style={strip} data-storyboard-strip="">
              {tap ? (
                <button
                  type="button"
                  data-storyboard-panel={`${ref.pageN}:${ref.panelN}`}
                  onClick={(e) => tap.onPanel(ref, e.currentTarget)}
                  className={cn(
                    'pointer-events-auto flex min-h-6 min-w-0 items-end px-1 py-0.5 text-start text-[var(--ds-reader-ink-soft)] transition-colors hover:bg-[var(--ds-reader-wash)] hover:text-[var(--ds-reader-ink)] coarse:min-h-11 coarse:min-w-11',
                    'rounded-[var(--ds-radius-sm)]',
                    END_CARD_RECIPES.focus
                  )}
                >
                  {text}
                </button>
              ) : (
                <p className="m-0 min-w-0 px-1 py-0.5 text-[var(--ds-reader-ink-soft)]">{text}</p>
              )}
              {showsNumber(width, box) && (
                // The caption's button already names its page and panel; the mark is for the eye. It never shrinks, and
                // its no-break spaces keep "2 · M" one short mark.
                <span aria-hidden className="shrink-0 px-0.5 py-0.5 leading-snug tabular-nums text-[var(--ds-reader-ink-faint)]" data-storyboard-number="">
                  {ref.panelN}
                  {glyph ? ` · ${glyph}` : ''}
                </span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default StoryboardPage;
