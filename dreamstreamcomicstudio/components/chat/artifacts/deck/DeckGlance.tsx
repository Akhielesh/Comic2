// The deck at a glance: its opening slide, what it argues, how much there is. Moving over the slide or its marks looks
// through the whole deck without opening anything.
import React, { useState } from 'react';
import type { DeckStory } from '../../../../packages/platform-core/src/models/deck';
import { cn } from '../../../../lib/utils';
import { Button } from '../../../ds';
import { Icon } from '../../../icons';
import { FOCUS_RING, WIDGET_BODY, WIDGET_CAPTION } from '../../studioDesign';
import { Glance, Surface, SurfaceBody, SurfaceTitle, useCardFrame, useWidgetView } from '../kit';
import { PresentDeck } from './PresentDeck';
import { SlideView } from './SlideView';
import { DownloadMenu, FileNote, useDeckFiles } from './useDeckFiles';
import { useDrawnDeck } from './useDrawnDeck';
import { arguesWords, holdsWords } from './deckWords';

/** More marks than this and each would be too thin to see: then a mark stands for several slides. */
const MARKS = 40;

export const DeckGlance: React.FC<{ story: DeckStory }> = ({ story }) => {
  const { deck, onPictureMissing } = useDrawnDeck(story);
  const { showAll } = useCardFrame();
  const [, setOpenAt] = useWidgetView<number>('deck-at', 0);
  const [at, setAt] = useState(0);
  const [looking, setLooking] = useState(false);
  const [show, setShow] = useState(false);
  const files = useDeckFiles(story);
  const n = deck.scenes.length;
  const here = Math.min(at, n - 1);
  const scene = deck.scenes[here];
  const marks = Math.min(n, MARKS);
  const look = (e: React.PointerEvent): void => {
    const box = e.currentTarget.getBoundingClientRect();
    if (!box.width) return;
    const part = Math.max(0, Math.min(0.9999, (e.clientX - box.left) / box.width));
    setLooking(true);
    setAt(Math.floor((deck.rtl ? 1 - part : part) * n));
  };
  const leave = (): void => {
    setLooking(false);
    setAt(0);
  };
  const label = `Slide ${here + 1} of ${n}: ${scene.title}`;
  /** A later slide is being looked at. */
  const away = looking && here > 0;
  const sentence = arguesWords(story);
  const picture = <SlideView scene={scene} width={deck.width} height={deck.height} label={label} small={!!showAll} onPictureMissing={onPictureMissing} />;
  return (
    <Surface>
      <SurfaceBody className="pt-[var(--widget-pad)]">
        <Glance>
          <div className="deck-glance">
            <div className="min-w-0" onPointerLeave={(e) => { if (e.pointerType === 'mouse') leave(); }}>
              <div className="deck-frame" onPointerMove={(e) => { if (e.pointerType === 'mouse' && n > 1) look(e); }}>
                {showAll ? (
                  <button type="button" aria-label={`Open the deck. ${label}`} className={cn('block w-full cursor-pointer', FOCUS_RING, '-outline-offset-2')} onClick={() => { setOpenAt(here); showAll(); }}>{picture}</button>
                ) : picture}
              </div>
              {n > 1 && (
                <div
                  role="slider"
                  tabIndex={0}
                  dir={deck.rtl ? 'rtl' : undefined}
                  aria-label="Look through the slides"
                  aria-valuemin={1}
                  aria-valuemax={n}
                  aria-valuenow={here + 1}
                  aria-valuetext={label}
                  className={cn('deck-trail', FOCUS_RING)}
                  onPointerDown={(e) => { e.currentTarget.setPointerCapture?.(e.pointerId); look(e); }}
                  onPointerMove={(e) => { if (e.pointerType === 'mouse' || e.buttons) look(e); }}
                  onBlur={leave}
                  onKeyDown={(e) => {
                    const step = ({ ArrowRight: deck.rtl ? -1 : 1, ArrowLeft: deck.rtl ? 1 : -1, ArrowDown: -1, ArrowUp: 1 } as Record<string, number>)[e.key];
                    const to = e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : step ? here + step : null;
                    if (to === null) return;
                    e.preventDefault();
                    setLooking(true);
                    setAt(Math.max(0, Math.min(n - 1, to)));
                  }}
                >
                  {Array.from({ length: marks }, (_, i) => <span key={i} data-on={i <= Math.floor((here * marks) / n) || undefined} />)}
                </div>
              )}
            </div>
            <div className="min-w-0">
              <SurfaceTitle><bdi>{story.title}</bdi></SurfaceTitle>
              {/* A slide's name takes the place of the sentence while it is looked at, in the same room, so nothing moves. */}
              <div className={cn('relative mt-1 min-h-5', WIDGET_BODY)}>
                <p className={cn('m-0 line-clamp-3', away && 'invisible')}><bdi>{sentence}</bdi></p>
                {away && <p aria-hidden="true" className={cn('absolute inset-x-0 top-0 m-0', sentence.length < 40 ? 'truncate' : 'line-clamp-2 max-h-full overflow-hidden')}><bdi>{scene.title}</bdi></p>}
              </div>
              {files.note ? <FileNote files={files} className="mt-1.5" /> : (
                <p className={cn('relative mb-0 mt-1.5', WIDGET_CAPTION)}>
                  <span className={cn(away && 'invisible')}>{holdsWords(story, deck)}</span>
                  {away && <span className="absolute start-0 top-0">{`Slide ${here + 1} of ${n}`}</span>}
                </p>
              )}
              <div className="mt-2.5 flex flex-wrap items-center gap-2">
                <Button size="sm" variant="outline" disabled={!deck.scenes.some((s) => !s.hidden)} onClick={() => setShow(true)}><Icon name="presentation" size={16} />Present</Button>
                <DownloadMenu files={files} variant="ghost" />
              </div>
            </div>
          </div>
        </Glance>
      </SurfaceBody>
      {show && <PresentDeck deck={deck} start={here} onClose={() => setShow(false)} onPictureMissing={onPictureMissing} />}
    </Surface>
  );
};
