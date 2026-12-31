// Every slide, small: press one to see it, drag one to move it. With the keyboard, Alt and an arrow key move the slide.
import React, { memo, useEffect, useRef, useState } from 'react';
import type { DeckScenes, Scene } from '../../../../packages/platform-core/src/models/deck';
import { cn } from '../../../../lib/utils';
import { Icon } from '../../../icons';
import { FOCUS_RING, INK, MUTED, WIDGET_CAPTION_SIZE } from '../../studioDesign';
import { SlideView } from './SlideView';

interface DeckStripProps {
  deck: DeckScenes;
  at: number;
  /** Numbers of slides to point at (the ones that rest on a source). */
  lit: ReadonlySet<number> | null;
  onPick: (at: number) => void;
  /** Move the slide `of` to where the slide `over` is, before or after it. */
  onMove: (of: string, over: string, side: 'before' | 'after') => void;
  onStep: (of: string, by: -1 | 1) => void;
  onPictureMissing: (url: string) => void;
}

const Thumb = memo<{ scene: Scene; width: number; height: number; onPictureMissing: (url: string) => void }>(function Thumb({ scene, width, height, onPictureMissing }) {
  return <SlideView scene={scene} width={width} height={height} label="" small onPictureMissing={onPictureMissing} />;
});

export const DeckStrip: React.FC<DeckStripProps> = ({ deck, at, lit, onPick, onMove, onStep, onPictureMissing }) => {
  const list = useRef<HTMLOListElement>(null);
  const [drag, setDrag] = useState<{ of: string; over: string; side: 'before' | 'after' } | null>(null);
  // Keep the slide on show in the strip's view, without moving the page.
  useEffect(() => {
    const ol = list.current;
    const li = ol?.children[at] as HTMLElement | undefined;
    if (!ol || !li) return;
    const a = ol.getBoundingClientRect();
    const b = li.getBoundingClientRect();
    if (b.left < a.left) ol.scrollBy({ left: b.left - a.left - 8 });
    else if (b.right > a.right) ol.scrollBy({ left: b.right - a.right + 8 });
    if (b.top < a.top) ol.scrollBy({ top: b.top - a.top - 8 });
    else if (b.bottom > a.bottom) ol.scrollBy({ top: b.bottom - a.bottom + 8 });
  }, [at, deck.scenes.length]);
  return (
    <ol ref={list} aria-label="Slides" dir={deck.rtl ? 'rtl' : undefined} className="deck-strip">
      {deck.scenes.map((s, i) => (
        <li
          key={s.id}
          data-drop={drag && drag.over === s.of && drag.of !== s.of ? drag.side : undefined}
          draggable
          onDragStart={(e) => {
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', s.title);
            setDrag({ of: s.of, over: s.of, side: 'before' });
          }}
          onDragOver={(e) => {
            if (!drag) return;
            e.preventDefault();
            const box = e.currentTarget.getBoundingClientRect();
            // The strip lies down in a narrow card and stands up in a wide one.
            const stands = list.current ? getComputedStyle(list.current).flexDirection === 'column' : false;
            const early = stands ? e.clientY < box.top + box.height / 2 : (e.clientX < box.left + box.width / 2) !== deck.rtl;
            const side = early ? 'before' : 'after';
            if (drag.over !== s.of || drag.side !== side) setDrag({ ...drag, over: s.of, side });
          }}
          onDrop={(e) => {
            e.preventDefault();
            if (drag && drag.of !== drag.over) onMove(drag.of, drag.over, drag.side);
            setDrag(null);
          }}
          onDragEnd={() => setDrag(null)}
        >
          <button
            type="button"
            aria-current={i === at ? 'true' : undefined}
            aria-label={`Slide ${s.number}: ${s.title}${s.parts > 1 ? `, part ${s.part} of ${s.parts}` : ''}${s.hidden ? ', left out of the show' : ''}`}
            onClick={() => onPick(i)}
            onKeyDown={(e) => {
              if (!e.altKey || !/^Arrow/.test(e.key)) return;
              e.preventDefault();
              const ahead = e.key === 'ArrowDown' || e.key === (deck.rtl ? 'ArrowLeft' : 'ArrowRight');
              onStep(s.of, ahead ? 1 : -1);
            }}
            className={cn('deck-thumb block w-full cursor-pointer rounded-[var(--ds-radius-sm)] text-left', FOCUS_RING)}
          >
            <span className={cn('deck-frame block', (lit ? !lit.has(s.number) : s.hidden) && 'opacity-35')}><Thumb scene={s} width={deck.width} height={deck.height} onPictureMissing={onPictureMissing} /></span>
            <span className={cn('mt-1 flex items-center gap-1', WIDGET_CAPTION_SIZE, i === at ? cn(INK, 'font-semibold') : MUTED)}>
              {s.number}
              {s.hidden ? <Icon name="eye" off size={14} /> : null}
              {s.parts > 1 && s.part > 1 ? <span className="truncate">continued</span> : null}
            </span>
          </button>
        </li>
      ))}
    </ol>
  );
};
