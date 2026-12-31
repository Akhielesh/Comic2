// The looks of a deck, each drawn as this deck's own opening slide. A choice dresses the whole deck at once.
import React, { useMemo, useRef, useState } from 'react';
import { LOOKS, LOOK_IDS, layoutStory, type DeckStory, type LookId } from '../../../../packages/platform-core/src/models/deck';
import { cn } from '../../../../lib/utils';
import { Button, Popover, PopoverContent, PopoverTrigger, Segmented } from '../../../ds';
import { isRtl, nextRovingIndex } from '../../../ds/roving';
import { Icon } from '../../../icons';
import { FOCUS_RING, INK, WIDGET_CAPTION, WIDGET_LABEL_SIZE } from '../../studioDesign';
import { loadLookFaces } from './faces';
import { SlideView } from './SlideView';

const Looks: React.FC<{ story: DeckStory; onLook: (look: LookId) => void; onSize: (size: DeckStory['size']) => void }> = ({ story, onLook, onSize }) => {
  const items = useRef<Array<HTMLButtonElement | null>>([]);
  const drawn = useMemo(
    () => LOOK_IDS.map((id) => {
      loadLookFaces(id);
      const deck = layoutStory({ ...story, look: id, slides: story.slides.slice(0, 2) });
      return { id, deck, scene: deck.scenes[0] };
    }),
    [story],
  );
  const onKeyDown = (e: React.KeyboardEvent, i: number): void => {
    const next = nextRovingIndex(e.key, i, LOOK_IDS.map(() => true), isRtl(e.currentTarget as HTMLElement));
    if (next === null) return;
    e.preventDefault();
    items.current[next]?.focus();
    onLook(LOOK_IDS[next]);
  };
  return (
    <>
      <div role="radiogroup" aria-label="Look" className="deck-looks">
        {drawn.map(({ id, deck, scene }, i) => (
          <button
            key={id}
            ref={(el) => { items.current[i] = el; }}
            type="button"
            role="radio"
            aria-checked={story.look === id}
            aria-label={`${LOOKS[id].name}. ${LOOKS[id].about}`}
            tabIndex={story.look === id ? 0 : -1}
            onClick={() => onLook(id)}
            onKeyDown={(e) => onKeyDown(e, i)}
            className={cn('deck-look block min-w-0 cursor-pointer rounded-[var(--ds-radius-sm)] text-left', FOCUS_RING)}
          >
            <span className="deck-frame block"><SlideView scene={scene} width={deck.width} height={deck.height} label="" small /></span>
            <span className={cn('mt-1.5 flex items-center gap-1 font-medium', WIDGET_LABEL_SIZE, INK)}>{LOOKS[id].name}{story.look === id ? <Icon name="check" size={14} /> : null}</span>
            <span className={cn('block', WIDGET_CAPTION)}>{LOOKS[id].about}</span>
          </button>
        ))}
      </div>
      <div className="mt-4 flex items-center justify-between gap-3 border-t border-[var(--ds-hairline-soft)] pt-3">
        <span className={cn(WIDGET_LABEL_SIZE, INK)}>Slide shape</span>
        <Segmented size="sm" label="Slide shape" value={story.size} onChange={onSize} options={[{ value: '16:9', label: '16:9' }, { value: '4:3', label: '4:3' }]} />
      </div>
    </>
  );
};

export const LookPicker: React.FC<{ story: DeckStory; onLook: (look: LookId) => void; onSize: (size: DeckStory['size']) => void }> = (props) => {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button size="sm" variant="ghost" aria-label={`Look: ${LOOKS[props.story.look].name}`}>
          <Icon name="palette" size={16} />
          <span className="deck-drop-first">Look</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" aria-label="Choose a look" className="w-[27rem]">{open ? <Looks {...props} /> : null}</PopoverContent>
    </Popover>
  );
};
