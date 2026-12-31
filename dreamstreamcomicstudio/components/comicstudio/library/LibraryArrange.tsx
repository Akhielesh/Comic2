// "Arrange this page" (docs/features/public-library.md § Arrange): a panel beside the Library on a desktop, a sheet over
// its lower half on a phone. Every change shows on the page at once and is kept on this device for the account that is
// signed in (services/libraryLayout.ts). Loaded on the first tap, so the Library's own first load carries none of it.
import React, { useId, useLayoutEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, GripVertical, X } from 'lucide-react';
import {
  COVER_SIZES, DEFAULT_LAYOUT, isAlwaysShown, isDefaultLayout, isShown, moveSection, moveSectionTo, sectionName, setShown, toggleStyle,
  type CoverSize, type FeaturedMode, type LibraryLayout, type LibrarySectionId
} from '../../../services/libraryLayout';
import type { ShelfComic } from '../../../services/libraryShelves';
import { cn } from '../../../lib/utils';
import { FOCUS_RING, INK, MUTED, RADIUS_CONTROL } from '../../chat/studioDesign';
import { announce } from '../../ds/announce';
import { Button } from '../../ds/Button';
import { FILTER_CHIP, FILTER_CHIP_ON } from '../../ds/FilterChips';
import { IconButton } from '../../ds/IconButton';
import { CHIP_VARIANT } from '../../ds/recipes';
import { Segmented } from '../../ds/Segmented';
import { Switch } from '../../ds/Switch';
import { AdaptiveSheet } from '../mobile/sheets/AdaptiveSheet';
import type { ResolvedPresentation } from '../mobile/sheets/snap';
import { useComicTheme } from '../useComicTheme';
import { LibraryArt } from './LibraryArt';
import { coversOf, isLandscape, type LibraryCard } from './libraryCards';
import { isLargeText } from './shelfLook';
import { ReadingProgressControls, type ReadingProgressProps } from './ReadingProgress';
import { useRowDrag } from './useRowDrag';

/** Every word the panel says. */
export const ARRANGE_COPY = {
  title: 'Arrange this page',
  sections: 'Sections',
  sectionsHint: 'Drag a section, or use the arrows. Switch off what you do not want to see.',
  always: 'Always shown',
  nothing: 'Nothing to show right now',
  styleShelves: 'And a shelf for each larger style',
  up: (name: string) => `Move ${name} up`,
  down: (name: string) => `Move ${name} down`,
  show: (name: string) => `Show ${name}`,
  moved: (name: string, at: number, of: number) => `${name} is now ${at} of ${of}`,
  covers: 'Cover size',
  size: { small: 'Small', medium: 'Medium', large: 'Large' } satisfies Record<CoverSize, string>,
  featured: 'Featured comic',
  mode: { today: 'Today’s pick', mine: 'My choice', off: 'Off' } satisfies Record<FeaturedMode, string>,
  choose: 'Choose your featured comic',
  styles: 'Styles I like',
  stylesHint: 'Comics in these styles come first.',
  finished: 'Hide comics I have finished',
  kids: 'Kids-friendly only',
  kidsHint: 'Comics rated G or PG, each time you open the Library.',
  progress: 'Reading progress',
  saved: 'Saved on this device.',
  notSaved: 'This device does not keep changes, so they last until you leave.',
  back: 'Put everything back',
  isBack: 'Everything is back as it was.',
  undo: 'Undo'
} as const;

export interface LibraryArrangeProps {
  open: boolean;
  onClose: () => void;
  anchorRef: React.RefObject<HTMLElement | null>;
  layout: LibraryLayout;
  /** False when this device would not keep the last change. */
  kept: boolean;
  onChange: (next: LibraryLayout) => void;
  /** A change made from the sheet of a phone, which covers half of the page: the section it shows in, or none for all of it. */
  onTouched?: (id?: LibrarySectionId) => void;
  /** Sections that are switched on and have nothing to show at the moment. */
  empty: ReadonlySet<LibrarySectionId>;
  /** The comics "My choice" offers, and the one featured now (what "My choice" starts from). */
  choices: readonly ShelfComic<LibraryCard>[];
  featuredSlug?: string;
  /** The styles on the page. */
  styles: readonly string[];
  /** The reading progress controls, while Continue reading (their usual place) is not on the page. */
  progress?: ReadingProgressProps | null;
}

const GROUP_TITLE = cn('m-0 text-[0.875rem] font-semibold leading-snug', INK);
const HINT = cn('m-0 text-[0.8125rem] leading-[1.45]', MUTED);

/** The height the app's own bar takes at the top of the page. */
const APP_BAR_PX = 60;
/** The panel hangs from its button; once the page behind it scrolls the button away, from the app's bar instead. */
function heldAnchor(button: React.RefObject<HTMLElement | null>): React.RefObject<HTMLElement | null> {
  const stand = {
    contains: (node: Node | null) => !!button.current?.contains(node),
    getBoundingClientRect: () => {
      const { left, right, top, bottom, width, height } = button.current!.getBoundingClientRect();
      return { left, right, width, height, top: Math.max(top, APP_BAR_PX - height), bottom: Math.max(bottom, APP_BAR_PX) };
    }
  } as unknown as HTMLElement;
  return { get current() { return button.current && stand; } };
}

/** A switch with its words beside it; the words switch it too. */
const Setting: React.FC<{ label: string; hint?: string; on: boolean; onChange: (on: boolean) => void }> = ({ label, hint, on, onChange }) => {
  const id = useId();
  return (
    <div className="flex min-h-11 items-center justify-between gap-3">
      <div className="min-w-0">
        <label htmlFor={id} className={cn(GROUP_TITLE, 'block cursor-pointer')}>{label}</label>
        {hint && <p id={`${id}-hint`} className={HINT}>{hint}</p>}
      </div>
      <Switch id={id} aria-describedby={hint ? `${id}-hint` : undefined} checked={on} onCheckedChange={onChange} />
    </div>
  );
};

type Change = (next: LibraryLayout, touched?: LibrarySectionId) => void;

const Sections: React.FC<Pick<LibraryArrangeProps, 'layout' | 'empty'> & { onChange: Change }> = ({ layout, onChange, empty }) => {
  const { order } = layout;
  const say = (id: LibrarySectionId, next: LibraryLayout) => {
    onChange(next, id);
    announce(ARRANGE_COPY.moved(sectionName(id), next.order.indexOf(id) + 1, next.order.length));
  };
  const { list, dragging, start, styleOf } = useRowDrag(order, (id, to) => say(id as LibrarySectionId, moveSectionTo(layout, id as LibrarySectionId, to)));
  // A step moves its row, and with it the button that was pressed: the focus goes along (to the other arrow at an end).
  const pressed = useRef<{ id: LibrarySectionId; by: -1 | 1 } | null>(null);
  useLayoutEffect(() => {
    const step = pressed.current;
    pressed.current = null;
    if (!step) return;
    const row = list.current?.querySelector<HTMLElement>(`[data-section-row="${step.id}"]`);
    const buttons = Array.from(row?.querySelectorAll<HTMLButtonElement>('button[data-move]') ?? []);
    const same = buttons.find((button) => button.dataset.move === String(step.by));
    (same?.disabled ? buttons.find((button) => !button.disabled) : same)?.focus({ preventScroll: true });
    row?.scrollIntoView?.({ block: 'nearest' });
  }, [order, list]);
  const step = (id: LibrarySectionId, by: -1 | 1) => {
    pressed.current = { id, by };
    say(id, moveSection(layout, id, by));
  };
  return (
    <ul ref={list} className="relative m-0 list-none p-0" aria-label={ARRANGE_COPY.sections}>
      {order.map((id, i) => {
        const name = sectionName(id);
        const on = isShown(layout, id);
        const note = isAlwaysShown(id) ? ARRANGE_COPY.always : on && empty.has(id) ? ARRANGE_COPY.nothing : id === 'styles' ? ARRANGE_COPY.styleShelves : undefined;
        return (
          <li
            key={id}
            data-section-row={id}
            data-dragging={dragging === id ? '' : undefined}
            style={styleOf(id, i)}
            className={cn('flex min-h-11 items-center gap-1 border-b border-[var(--ds-hairline-soft)] last:border-b-0', dragging === id && cn('border-transparent bg-[var(--ds-well)]', RADIUS_CONTROL), dragging && dragging !== id && 'transition-transform duration-[var(--ds-motion-medium)] motion-reduce:transition-none')}
          >
            {/* For a pointer alone: the two arrows do the same with a keyboard or a screen reader. */}
            <span data-row-handle="" aria-hidden="true" title="Drag to move" onPointerDown={start(id)} className={cn('flex h-11 w-7 shrink-0 cursor-grab touch-none select-none items-center justify-center active:cursor-grabbing', MUTED)}>
              <GripVertical className="size-4" />
            </span>
            {/* With larger text the arrows and the switch go under the name, which then has the row to itself. */}
            <span className="flex min-w-0 flex-1 flex-wrap items-center justify-end gap-x-1">
              <span className="min-w-0 flex-[1_1_5.5rem] py-1.5 [overflow-wrap:anywhere]">
                <span className={cn('block text-[0.875rem] leading-snug', on ? INK : MUTED)}>{name}</span>
                {note && <span className={cn('block text-[0.75rem] leading-snug', MUTED)}>{note}</span>}
              </span>
              <span className="flex shrink-0 items-center gap-1">
                <IconButton label={ARRANGE_COPY.up(name)} size="sm" data-move="-1" disabled={i === 0} onClick={() => step(id, -1)}><ChevronUp /></IconButton>
                <IconButton label={ARRANGE_COPY.down(name)} size="sm" data-move="1" disabled={i === order.length - 1} onClick={() => step(id, 1)}><ChevronDown /></IconButton>
                <span className="flex w-10 shrink-0 justify-end coarse:w-11 coarse:justify-center">
                  {!isAlwaysShown(id) && <Switch aria-label={ARRANGE_COPY.show(name)} checked={on} onCheckedChange={(next) => onChange(setShown(layout, id, next), id)} />}
                </span>
              </span>
            </span>
          </li>
        );
      })}
    </ul>
  );
};

/** "My choice": the comics on offer as small covers, one of them chosen (native radio buttons, so every key works). */
const Choices: React.FC<{ choices: readonly ShelfComic<LibraryCard>[]; chosen: string | null; onChoose: (slug: string) => void }> = ({ choices, chosen, onChoose }) => {
  const name = useId();
  const row = useRef<HTMLDivElement>(null);
  // The chosen one is in view when the row appears.
  useLayoutEffect(() => {
    const label = row.current?.querySelector('input:checked')?.closest('label');
    if (label && row.current && label.offsetLeft + label.offsetWidth > row.current.clientWidth) row.current.scrollLeft = label.offsetLeft - row.current.clientWidth / 2;
  }, []);
  return (
    <div ref={row} role="radiogroup" aria-label={ARRANGE_COPY.choose} className="library-choices">
      {choices.map(({ slug, card }) => (
        <label key={slug} className="library-choice" title={card.name}>
          <input type="radio" name={name} value={slug} checked={slug === chosen} onChange={() => onChoose(slug!)} aria-label={card.name} />
          <span className="library-choice-cover"><LibraryArt sources={coversOf(card)} whole={isLandscape(card)} /></span>
          <span className="library-choice-name" aria-hidden="true" dir="auto">{card.name}</span>
        </label>
      ))}
    </div>
  );
};

export const LibraryArrange: React.FC<LibraryArrangeProps> = ({ open, onClose, anchorRef, layout, kept, onChange, onTouched, empty, choices, featuredSlug, styles, progress }) => {
  const { theme } = useComicTheme();
  const [presentation, setPresentation] = useState<ResolvedPresentation>('popover');
  /** The arrangement "Put everything back" replaced, while Undo can still bring it back. */
  const [before, setBefore] = useState<LibraryLayout | null>(null);
  const undo = useRef<HTMLButtonElement>(null);
  const putBack = useRef<HTMLButtonElement>(null);
  const [anchor] = useState(() => heldAnchor(anchorRef));
  // Beside a desktop's page every change is in sight already.
  const touched = (id?: LibrarySectionId) => { if (presentation !== 'popover') onTouched?.(id); };
  const change: Change = (next, id) => {
    setBefore(null);
    onChange(next);
    touched(id);
  };
  useLayoutEffect(() => {
    if (before) undo.current?.focus({ preventScroll: true });
  }, [before]);
  const { mode, slug } = layout.featured;
  const setMode = (next: FeaturedMode) => {
    const mine = slug && choices.some((choice) => choice.slug === slug) ? slug : (featuredSlug ?? choices[0]?.slug ?? null);
    change({ ...layout, featured: next === 'mine' ? { mode: mine ? 'mine' : 'today', slug: mine } : { mode: next, slug } }, 'featured');
  };
  /** Where a cover size shows first. */
  const firstShelf = layout.order.find((id) => id !== 'featured' && id !== 'samples' && isShown(layout, id) && !empty.has(id));
  // A liked style that is not on the page today stays on the list, so it can be taken off.
  const chips = [...styles, ...layout.styles.filter((style) => !styles.includes(style))].sort((a, b) => (a < b ? -1 : 1));

  return (
    <AdaptiveSheet
      open={open}
      onClose={onClose}
      anchorRef={anchor}
      label={ARRANGE_COPY.title}
      title={ARRANGE_COPY.title}
      placement="below"
      align="end"
      detents={['half', 'full']}
      className="w-[25rem]"
      onPresentation={setPresentation}
    >
      <div className="library-arrange" data-library-panel="" data-comic-theme={theme} data-large-text={isLargeText() ? '' : undefined}>
        {presentation === 'popover' && (
          <div className="library-arrange-head">
            <h2 className={cn('m-0 text-[1rem] font-semibold leading-snug', INK)}>{ARRANGE_COPY.title}</h2>
            <IconButton label="Close" size="sm" onClick={onClose}><X /></IconButton>
          </div>
        )}
        <div>
          <p className={cn(HINT, 'mb-2')}>{ARRANGE_COPY.sectionsHint}</p>
          <Sections layout={layout} onChange={change} empty={empty} />
        </div>
        <div className="grid gap-2">
          <h3 className={GROUP_TITLE}>{ARRANGE_COPY.covers}</h3>
          <Segmented<CoverSize> label={ARRANGE_COPY.covers} fullWidth value={layout.covers} onChange={(covers) => change({ ...layout, covers }, firstShelf)} options={COVER_SIZES.map((value) => ({ value, label: ARRANGE_COPY.size[value] }))} />
        </div>
        <div className="grid min-w-0 gap-2">
          <h3 className={GROUP_TITLE}>{ARRANGE_COPY.featured}</h3>
          <Segmented<FeaturedMode> label={ARRANGE_COPY.featured} fullWidth value={mode} onChange={setMode} options={(['today', 'mine', 'off'] as const).map((value) => ({ value, label: ARRANGE_COPY.mode[value], disabled: value === 'mine' && !choices.length }))} />
          {mode === 'mine' && choices.length > 0 && <Choices choices={choices} chosen={slug} onChoose={(chosen) => change({ ...layout, featured: { mode: 'mine', slug: chosen } }, 'featured')} />}
        </div>
        {chips.length > 0 && (
          <div className="grid gap-2" role="group" aria-label={ARRANGE_COPY.styles}>
            <div>
              <h3 className={GROUP_TITLE}>{ARRANGE_COPY.styles}</h3>
              <p className={HINT}>{ARRANGE_COPY.stylesHint}</p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {chips.map((style) => {
                const on = layout.styles.includes(style);
                return <button key={style} type="button" aria-pressed={on} onClick={() => change(toggleStyle(layout, style), 'styles')} className={cn(FILTER_CHIP, on ? FILTER_CHIP_ON : CHIP_VARIANT.outline, FOCUS_RING)}>{style}</button>;
              })}
            </div>
          </div>
        )}
        <div className="grid gap-1">
          <Setting label={ARRANGE_COPY.finished} on={layout.hideFinished} onChange={(hideFinished) => change({ ...layout, hideFinished }, 'all')} />
          <Setting label={ARRANGE_COPY.kids} hint={ARRANGE_COPY.kidsHint} on={layout.kids} onChange={(kids) => change({ ...layout, kids }, 'all')} />
        </div>
        {progress && (
          <div>
            <h3 className={GROUP_TITLE}>{ARRANGE_COPY.progress}</h3>
            <ReadingProgressControls {...progress} />
          </div>
        )}
        <div className="library-arrange-foot">
          <p role="status" className={HINT}>{before ? ARRANGE_COPY.isBack : kept ? ARRANGE_COPY.saved : ARRANGE_COPY.notSaved}</p>
          {before
            ? <Button ref={undo} variant="outline" size="sm" onClick={() => { onChange(before); touched(); setBefore(null); requestAnimationFrame(() => putBack.current?.focus({ preventScroll: true })); }}>{ARRANGE_COPY.undo}</Button>
            : <Button ref={putBack} variant="outline" size="sm" disabled={isDefaultLayout(layout)} onClick={() => { setBefore(layout); onChange(DEFAULT_LAYOUT); touched(); }}>{ARRANGE_COPY.back}</Button>}
        </div>
      </div>
    </AdaptiveSheet>
  );
};

export default LibraryArrange;
