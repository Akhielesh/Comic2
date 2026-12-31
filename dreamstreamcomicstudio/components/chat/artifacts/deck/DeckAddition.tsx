// Slides made for a deck that is already in the chat: they wear that deck's look, and one press puts them in it.
import React, { useMemo } from 'react';
import { layoutStory, placeSlides, type DeckStory, type StoryInto } from '../../../../packages/platform-core/src/models/deck';
import { cn } from '../../../../lib/utils';
import { announce, Button } from '../../../ds';
import { Icon } from '../../../icons';
import { WIDGET_BODY, WIDGET_LABEL } from '../../studioDesign';
import { Glance, Surface, SurfaceBody, SurfaceTitle } from '../kit';
import { SlideView } from './SlideView';
import { changeDeck, setPlaced, useDeckNamed, type DeckHandle } from './deckStore';
import { useDrawnDeck } from './useDrawnDeck';

export const DeckAddition: React.FC<{ handle: DeckHandle; into: StoryInto }> = ({ handle, into }) => {
  const target = useDeckNamed(into.deck, handle.key);
  const worn = useMemo<DeckStory>(() => (target ? { ...handle.story, title: target.story.title, look: target.story.look, size: target.story.size } : handle.story), [handle.story, target]);
  const { deck, onPictureMissing } = useDrawnDeck(worn);
  // The number the person saw, back to the slide it stands for.
  const place = useMemo(() => {
    if (!target) return null;
    const { scenes } = layoutStory(target.story);
    const scene = scenes[Math.max(0, Math.min(scenes.length - 1, into.slide - 1))];
    const index = target.story.slides.findIndex((s) => s.id === scene.of);
    return { index, title: target.story.slides[index].title };
  }, [target, into.slide]);
  // Its number in the deck is not known yet.
  const scenes = useMemo(() => deck.scenes.map((s) => ({ ...s, items: s.items.filter((i) => i.id !== 'number') })), [deck]);
  const isIn = !!target && !!handle.placed?.ids.some((id) => target.story.slides.some((s) => s.id === id));
  const n = handle.story.slides.length;
  const what = n === 1 ? 'slide' : 'slides';
  const put = (): void => {
    if (!target || !place) return;
    const had = new Set(target.story.slides.map((s) => s.id));
    const next = placeSlides(target.story, handle.story.slides, place.index, into.how);
    changeDeck(target.key, next);
    setPlaced(handle.key, { ids: next.slides.filter((s) => !had.has(s.id)).map((s) => s.id), ...(into.how === 'replace' ? { instead: target.story.slides[place.index] } : {}) });
    announce(n === 1 ? 'The slide is in the deck' : 'The slides are in the deck');
  };
  // Only these slides come out again: whatever else was changed in the deck since stays.
  const back = (): void => {
    if (!target || !handle.placed) return;
    const { ids, instead } = handle.placed;
    const { slides } = target.story;
    const first = slides.findIndex((s) => ids.includes(s.id));
    const rest = slides.filter((s) => !ids.includes(s.id));
    const next = instead ? [...rest.slice(0, first), instead, ...rest.slice(first)] : rest;
    if (next.length) changeDeck(target.key, { ...target.story, slides: next });
    setPlaced(handle.key, undefined);
    announce(instead ? 'The old slide is back' : n === 1 ? 'The slide is out of the deck' : 'The slides are out of the deck');
  };
  return (
    <Surface>
      <SurfaceBody className="pt-[var(--widget-pad)]">
        <Glance>
          <div className="deck-glance">
            <div className="grid min-w-0 gap-2">
              {scenes.map((s) => (
                <div key={s.id} className="deck-frame"><SlideView scene={s} width={deck.width} height={deck.height} label={s.title} plays onPictureMissing={onPictureMissing} /></div>
              ))}
            </div>
            <div className="min-w-0">
              <SurfaceTitle>{into.how === 'replace' ? `Slide ${into.slide}, made again` : n === 1 ? 'A new slide' : `${n} new slides`}</SurfaceTitle>
              <p className={cn('mb-0 mt-1', WIDGET_BODY)}>
                {!target
                  ? `This belongs to "${into.deck}", which is not in this chat any more.`
                  : isIn
                    ? `In "${target.story.title}" now.`
                    : into.how === 'replace'
                      ? `For "${target.story.title}", in place of slide ${into.slide}${place ? `, "${place.title}"` : ''}.`
                      : `For "${target.story.title}", after slide ${into.slide}${place ? `, "${place.title}"` : ''}.`}
              </p>
              {target && (
                <div className="mt-2.5">
                  {isIn ? (
                    <Button size="sm" variant="outline" onClick={back}><Icon name="undo" size={16} />{handle.placed?.instead ? 'Put the old one back' : 'Take it out again'}</Button>
                  ) : (
                    <Button size="sm" onClick={put}><Icon name={into.how === 'replace' ? 'swap' : 'plus'} size={16} />{into.how === 'replace' ? `Put ${n === 1 ? 'it' : 'them'} in the deck` : `Add ${n === 1 ? 'it' : 'them'} to the deck`}</Button>
                  )}
                </div>
              )}
              <p className={cn('mb-0 mt-2', WIDGET_LABEL)}>{target ? 'The deck changes at once, where it stands in this chat.' : `Ask for the whole deck again to have the ${what} in it.`}</p>
            </div>
          </div>
        </Glance>
      </SurfaceBody>
    </Surface>
  );
};
