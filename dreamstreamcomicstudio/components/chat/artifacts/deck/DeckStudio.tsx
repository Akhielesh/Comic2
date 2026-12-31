// The whole deck: a large slide with keys and swipes, every slide small beside it, the words changed where they stand,
// notes, looks, the show and the files. Every change is made here at once and can be undone; only "Redo this slide" and
// "Add a slide" ask in the chat.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { copySlide, editSlide, hideSlide, moveSlide, removeSlide, writeField, type DeckStory } from '../../../../packages/platform-core/src/models/deck';
import { cn } from '../../../../lib/utils';
import { announce, Button, IconButton, Input, Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger, SWIPE_MIN_PX } from '../../../ds';
import { Icon } from '../../../icons';
import { useAskChat } from '../../trip/askChat';
import { FOCUS_RING, INK, WIDGET_BODY, WIDGET_CAPTION, WIDGET_LABEL } from '../../studioDesign';
import { Surface, SurfaceBody, SurfaceTitle, safeHref, useWidgetView } from '../kit';
import { DeckStrip } from './DeckStrip';
import { LookPicker } from './LookPicker';
import { OpenDeck } from './OpenDeck';
import { PresentDeck } from './PresentDeck';
import { SlideView } from './SlideView';
import type { DeckHandle } from './deckStore';
import { addAsk, deckSources, holdsWords, minutesToSay, pictureWords, redoAsk, redoWishes, unsourcedSlides, unsourcedWords } from './deckWords';
import { DownloadMenu, FileNote, useDeckFiles } from './useDeckFiles';
import { useDrawnDeck } from './useDrawnDeck';

interface DeckStudioProps {
  handle: DeckHandle;
  draftId: string;
  /** Slides whose picture could not be found, by id. */
  noPicture?: readonly string[];
  /** Saved before slides had layouts of their own. */
  older?: boolean;
}

/** What the speaker says on a slide. Kept while it is typed, so a pause or a press elsewhere never loses a word. */
const Notes: React.FC<{ value: string; onChange: (value: string) => void }> = ({ value, onChange }) => {
  const [text, setText] = useState(value);
  const timer = useRef(0);
  const latest = useRef({ text, value, onChange });
  latest.current = { text, value, onChange };
  useEffect(() => setText(value), [value]);
  const save = (): void => {
    window.clearTimeout(timer.current);
    const { text: now, value: was, onChange: put } = latest.current;
    if (now.trim() !== was) put(now);
  };
  useEffect(() => () => save(), []);
  return (
    <textarea
      value={text}
      dir="auto"
      rows={Math.min(6, Math.max(1, Math.ceil(text.length / 90)))}
      aria-label="Notes for this slide"
      placeholder="What do you want to say here?"
      onChange={(e) => {
        setText(e.target.value);
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(save, 700);
      }}
      onBlur={save}
      className={cn('deck-notes -mx-2 block w-[calc(100%+1rem)] resize-none rounded-[var(--ds-radius-control)] border-0 bg-transparent px-2 py-1.5 placeholder:text-[var(--ds-muted)] can-hover:hover:bg-[var(--ds-hover)] coarse:text-base', WIDGET_BODY, FOCUS_RING)}
    />
  );
};

type Asking = 'redo' | 'add' | null;

export const DeckStudio: React.FC<DeckStudioProps> = ({ handle, draftId, noPicture, older }) => {
  const { story, change, undo, redo, canUndo, canRedo, changed } = handle;
  const { deck, lost, onPictureMissing } = useDrawnDeck(story);
  const [at, setAt] = useWidgetView<number>('deck-at', 0);
  const [editing, setEditing] = useState(false);
  const [show, setShow] = useState(false);
  const [asking, setAsking] = useState<Asking>(null);
  const [wish, setWish] = useState('');
  const [lit, setLit] = useState<ReadonlySet<number> | null>(null);
  const files = useDeckFiles(story);
  const { ask, said } = useAskChat();
  const stage = useRef<HTMLDivElement>(null);
  const touch = useRef<{ x: number; y: number } | null>(null);
  /** After a slide moved or was copied, stay with it. */
  const follow = useRef<string | null>(null);

  const n = deck.scenes.length;
  const here = Math.max(0, Math.min(at, n - 1));
  const scene = deck.scenes[here];
  const index = story.slides.findIndex((s) => s.id === scene.of);
  const slide = story.slides[index];
  const go = (to: number, say = true): void => {
    const next = Math.max(0, Math.min(n - 1, to));
    if (next === here) return;
    setAt(next);
    setWish('');
    if (say) announce(`Slide ${next + 1} of ${n}: ${deck.scenes[next].title}`);
  };
  useEffect(() => {
    const id = follow.current;
    if (!id) return;
    follow.current = null;
    const to = deck.scenes.findIndex((s) => s.of === id);
    if (to !== -1) setAt(to);
  }, [deck, setAt]);

  const make = (next: DeckStory, stay: string | null, words: string): void => {
    if (next === story) return;
    follow.current = stay;
    change(next);
    announce(words);
  };
  const move = (of: string, to: number): void => make(moveSlide(story, of, to), of, `Slide moved to place ${Math.max(0, Math.min(story.slides.length - 1, to)) + 1}`);
  const step = (of: string, by: -1 | 1): void => move(of, story.slides.findIndex((s) => s.id === of) + by);
  const copy = (): void => {
    const made = copySlide(story, slide.id);
    make(made.story, made.id, 'Slide copied');
  };
  const hide = (): void => make(hideSlide(story, slide.id, !slide.hidden), slide.id, slide.hidden ? 'Slide back in the show' : 'Slide left out of the show');
  const remove = (): void => make(removeSlide(story, slide.id), null, 'Slide deleted. You can undo it.');

  const sources = useMemo(() => deckSources(story, deck), [story, deck]);
  const bare = useMemo(() => unsourcedSlides(story, deck), [story, deck]);
  const numbersOf = (want: (id: string) => boolean): number[] => deck.scenes.filter((s) => s.part === 1 && want(s.of)).map((s) => s.number);
  const withUrl = (id: string): string | undefined => story.slides.find((s) => s.id === id)?.picture?.url;
  const missing = pictureWords(
    numbersOf((id) => !!noPicture?.includes(id) && !withUrl(id)),
    numbersOf((id) => lost.has(withUrl(id) ?? '')),
  );
  const minutes = minutesToSay(story);
  const lastShown = !slide.hidden && story.slides.filter((s) => !s.hidden).length < 2;

  const send = (text: string): void => {
    if (asking === 'add') {
      if (!text.trim()) return;
      ask(addAsk(story, slide, scene.number, text));
    } else ask(redoAsk(story, slide, scene.number, text));
    setAsking(null);
    setWish('');
  };

  const keys = (e: React.KeyboardEvent): void => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
      // Words being typed keep the browser's own undo.
      if ((e.target as HTMLElement).closest('input, textarea, [contenteditable]')) return;
      e.preventDefault();
      if (e.shiftKey) redo();
      else undo();
    }
  };
  const stageKeys = (e: React.KeyboardEvent): void => {
    if (e.target !== e.currentTarget || e.altKey || e.metaKey || e.ctrlKey) return;
    const to = ({ ArrowRight: here + (deck.rtl ? -1 : 1), ArrowLeft: here + (deck.rtl ? 1 : -1), PageDown: here + 1, PageUp: here - 1, Home: 0, End: n - 1 } as Record<string, number>)[e.key];
    if (to !== undefined) {
      e.preventDefault();
      go(to);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      setShow(true);
    }
  };

  return (
    <Surface>
      <SurfaceBody className="pt-[var(--widget-pad)]">
        <div className="deck-room" onKeyDown={keys}>
          <div className="deck-head">
            <SurfaceTitle><bdi>{story.title}</bdi></SurfaceTitle>
            {files.note ? <FileNote files={files} className="deck-holds mt-0.5" /> : <p className={cn('deck-holds mb-0 mt-0.5', WIDGET_LABEL)}>{holdsWords(story, deck)}</p>}
            <div className="deck-actions flex shrink-0 items-center gap-2">
              <Button size="sm" disabled={!deck.scenes.some((s) => !s.hidden)} onClick={() => setShow(true)}><Icon name="presentation" size={16} />Present</Button>
              <OpenDeck story={story} draftId={draftId} />
              <DownloadMenu files={files} short />
            </div>
          </div>
          <div className="deck-desk">
            <div className="deck-main min-w-0">
              <div
                ref={stage}
                tabIndex={0}
                role="group"
                aria-roledescription="carousel"
                aria-label={`${story.title}. Arrow keys move through the slides, Enter starts the show.`}
                className={cn('deck-stage deck-frame', FOCUS_RING)}
                onKeyDown={stageKeys}
                onDoubleClick={() => setEditing(true)}
                onPointerDown={(e) => { touch.current = e.pointerType === 'mouse' || editing ? null : { x: e.clientX, y: e.clientY }; }}
                onPointerUp={(e) => {
                  const was = touch.current;
                  touch.current = null;
                  if (!was) return;
                  const dx = e.clientX - was.x;
                  if (Math.abs(dx) >= SWIPE_MIN_PX && Math.abs(dx) > Math.abs(e.clientY - was.y)) go(here + ((dx < 0) !== deck.rtl ? 1 : -1));
                }}
              >
                <SlideView
                  key={editing ? 'edit' : scene.id}
                  scene={scene}
                  width={deck.width}
                  height={deck.height}
                  label={`Slide ${scene.number} of ${n}: ${scene.title}`}
                  plays={!editing}
                  className={editing ? undefined : 'deck-turn'}
                  edit={editing ? { onChange: (field, value) => change(editSlide(story, slide.id, (s) => writeField(s, field, value))) } : undefined}
                  onPictureMissing={onPictureMissing}
                />
              </div>
              <div className="mt-1.5 flex items-center gap-1">
                {/* In a deck that reads from the right, "next" is on the left. */}
                <span dir={deck.rtl ? 'rtl' : undefined} className="flex shrink-0 items-center gap-1">
                  <IconButton label="Previous slide" disabled={here === 0} onClick={() => go(here - 1)} className={deck.rtl ? undefined : '-ms-1.5'}><Icon name={deck.rtl ? 'chevron-right' : 'chevron-left'} size={20} /></IconButton>
                  <bdi dir="ltr" className={cn('min-w-14 shrink-0 text-center', WIDGET_LABEL, 'tabular-nums')}>{scene.number} of {n}</bdi>
                  <IconButton label="Next slide" disabled={here === n - 1} onClick={() => go(here + 1)}><Icon name={deck.rtl ? 'chevron-left' : 'chevron-right'} size={20} /></IconButton>
                </span>
                <span className="ms-auto flex items-center gap-0.5">
                  <span className="deck-only-wide">
                    <IconButton label="Undo" disabled={!canUndo} onClick={undo}><Icon name="undo" size={18} /></IconButton>
                    <IconButton label="Redo" disabled={!canRedo} onClick={redo}><Icon name="redo" size={18} /></IconButton>
                  </span>
                  <Button size="sm" variant={editing ? 'secondary' : 'ghost'} aria-pressed={editing} aria-label={editing ? 'Done' : 'Edit'} onClick={() => setEditing((v) => !v)}><Icon name={editing ? 'check' : 'pencil'} size={16} /><span className="deck-drop-first">{editing ? 'Done' : 'Edit'}</span></Button>
                  <LookPicker story={story} onLook={(look) => change({ ...story, look }, 'look')} onSize={(size) => change({ ...story, size }, 'size')} />
                  <Menu>
                    <MenuTrigger asChild><IconButton label={`More for slide ${scene.number}`} className="-me-1.5"><Icon name="more" size={20} /></IconButton></MenuTrigger>
                    <MenuContent align="end">
                      <MenuItem disabled={index === 0} onSelect={() => step(slide.id, -1)}><Icon name="arrow-left" size={16} />Move earlier</MenuItem>
                      <MenuItem disabled={index === story.slides.length - 1} onSelect={() => step(slide.id, 1)}><Icon name="arrow-right" size={16} />Move later</MenuItem>
                      <MenuItem onSelect={copy}><Icon name="copy" size={16} />Duplicate</MenuItem>
                      <MenuItem disabled={lastShown} onSelect={hide}><Icon name="eye" size={16} off={!slide.hidden} />{slide.hidden ? 'Put back in the show' : 'Leave out of the show'}</MenuItem>
                      <MenuItem disabled={story.slides.length < 2} onSelect={remove}><Icon name="trash" size={16} />Delete slide</MenuItem>
                      <MenuSeparator />
                      <MenuItem disabled={!canUndo} onSelect={undo}><Icon name="undo" size={16} />Undo</MenuItem>
                      <MenuItem disabled={!canRedo} onSelect={redo}><Icon name="redo" size={16} />Redo</MenuItem>
                    </MenuContent>
                  </Menu>
                </span>
              </div>
              {editing && <p className={cn('mb-0 mt-1', WIDGET_LABEL)}>Press any words on the slide to change them. Text that gets longer is set smaller or moves to a second slide.</p>}
            </div>
            {n > 1 && (
              <div className="deck-strip-cell min-w-0">
                <DeckStrip
                  deck={deck}
                  at={here}
                  lit={lit}
                  onPick={(i) => go(i)}
                  onStep={step}
                  onMove={(of, over, side) => {
                    const from = story.slides.findIndex((s) => s.id === of);
                    const onto = story.slides.findIndex((s) => s.id === over) + (side === 'after' ? 1 : 0);
                    move(of, onto > from ? onto - 1 : onto);
                  }}
                  onPictureMissing={onPictureMissing}
                />
              </div>
            )}
          </div>

          <div className="mt-3 border-t border-[var(--ds-hairline-soft)] pt-2.5">
            <h4 className={cn('m-0', WIDGET_LABEL)}>Notes for slide {scene.number}{minutes ? `. All notes together take about ${minutes} minute${minutes === 1 ? '' : 's'} to say.` : ''}</h4>
            <Notes key={slide.id} value={slide.notes ?? ''} onChange={(text) => change(editSlide(story, slide.id, (s) => writeField(s, 'notes', text)), `notes ${slide.id}`)} />
          </div>

          <div className="mt-2">
            <div className="-ms-2.5 flex flex-wrap items-center gap-1">
              <Button size="sm" variant={asking === 'redo' ? 'secondary' : 'ghost'} aria-expanded={asking === 'redo'} onClick={() => setAsking(asking === 'redo' ? null : 'redo')}><Icon name="refresh" size={16} />Redo this slide</Button>
              <Button size="sm" variant={asking === 'add' ? 'secondary' : 'ghost'} aria-expanded={asking === 'add'} onClick={() => setAsking(asking === 'add' ? null : 'add')}><Icon name="plus" size={16} />Add a slide</Button>
              {said && <span className={cn('px-1.5', WIDGET_LABEL)}>{said}</span>}
            </div>
            {asking && (
              <form
                className="mt-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  send(wish);
                }}
              >
                <div className="flex items-center gap-2">
                  <Input
                    autoFocus
                    value={wish}
                    onChange={(e) => setWish(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key !== 'Escape') return;
                      e.stopPropagation();
                      setAsking(null);
                    }}
                    maxLength={300}
                    aria-label={asking === 'redo' ? `What to change on slide ${scene.number}` : `What the slide after slide ${scene.number} is about`}
                    placeholder={asking === 'redo' ? 'What should change?' : 'What is it about?'}
                    className="h-9"
                  />
                  <Button type="submit" size="sm" variant="outline" className="h-9" disabled={!wish.trim()}><Icon name="chat" size={16} />Ask</Button>
                </div>
                {asking === 'redo' && (
                  <div className="-ms-2.5 mt-1 flex flex-wrap items-center">
                    {redoWishes(slide).map((w) => <Button key={w} size="sm" variant="ghost" className="font-normal text-[var(--ds-muted)]" onClick={() => send(w)}>{w}</Button>)}
                  </div>
                )}
              </form>
            )}
          </div>

          <div className={cn('mt-2.5 space-y-1', WIDGET_CAPTION)}>
            {sources.length > 0 && (
              <p className="m-0">
                Sources:{' '}
                {sources.map((s, i) => {
                  const href = s.url ? safeHref(s.url) : undefined;
                  const point = { onPointerEnter: () => setLit(new Set(s.on)), onPointerLeave: () => setLit(null), onFocus: () => setLit(new Set(s.on)), onBlur: () => setLit(null) };
                  return (
                    <React.Fragment key={`${s.name}${s.url ?? ''}`}>
                      {i > 0 ? '; ' : ''}
                      {href ? <a href={href} target="_blank" rel="noopener noreferrer" {...point} className={cn(INK, 'underline decoration-[color:var(--ds-faint)] underline-offset-2', FOCUS_RING)}>{s.name}</a> : <span {...point}>{s.name}</span>}
                      {` (slide${s.on.length === 1 ? '' : 's'} ${s.on.join(', ')})`}
                    </React.Fragment>
                  );
                })}
              </p>
            )}
            {bare.length > 0 && <p className="m-0">{unsourcedWords(bare)}</p>}
            {missing.map((w) => <p key={w} className="m-0">{w}</p>)}
            {older && <p className="m-0">This deck was made before slides had these layouts, so it looks different now. Its words and figures are the same.</p>}
            <p className="m-0">Included in this chat's usage. The files are made on your device.{changed ? ' Your changes are kept in this browser.' : ''}</p>
          </div>
        </div>
      </SurfaceBody>
      {show && <PresentDeck deck={deck} start={here} onClose={(end) => { setShow(false); setAt(end); }} onPictureMissing={onPictureMissing} />}
    </Surface>
  );
};
