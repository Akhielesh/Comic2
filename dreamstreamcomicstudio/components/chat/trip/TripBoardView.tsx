// The Trip Board: everything the helpers found about one trip, seen from the dates on the slider. On its own board it is
// a page in the order a person decides (when, how to get there, where to sleep, what to eat and see, day by day); in a
// chat answer the same board is a digest that opens in place (TripDigest).
//
// The slider moves with the finger. The sections follow a moment later when they have to (useDeferredValue), and the
// ones out of sight when it rests (pace.ts), so a slow phone never holds the finger back.
import React, { memo, useCallback, useDeferredValue, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import type { TripBoardData, TripSectionKey, TripWhen } from '../../../shared/trip/types';
import { firstWhen, tripView, type TripView } from '../../../shared/trip/when';
import { cn } from '../../../lib/utils';
import { Button, Collapse, LiveDot, Popover, PopoverContent, PopoverTrigger, prefersReducedMotion } from '../../ds';
import { useMeasure, useWidgetView } from '../artifacts/kit';
import { WidgetViewProvider } from '../artifacts/kit/viewState';
import { DENSITY, FOCUS_RING, RADIUS_CONTROL, WRAP_TEXT } from '../studioDesign';
import { AboutTrip } from './AboutTrip';
import { checkingWords, partState } from './boardFacts';
import { otherPhotos } from './boardPhotos';
import { BudgetSection } from './BudgetSection';
import { ClimateSection } from './ClimateSection';
import { ClockSection } from './ClockSection';
import { CompareStrip } from './CompareStrip';
import type { Reading, TripEdits, TripSectionProps } from './contract';
import { DatesSection } from './DatesSection';
import { DaySection } from './DaySection';
import { FoodSection } from './FoodSection';
import { GapsSection } from './GapsSection';
import { LegSection } from './LegSection';
import { gapsAtEnd } from './listModel';
import { BODY } from './listParts';
import { LookAgain, StillOut } from './LookAgain';
import { NewsSection } from './NewsSection';
import { TripTooShort } from './NoNight';
import { NotesSection } from './NotesSection';
import { useNear, useRested } from './pace';
import { PhotoSection } from './PhotoSection';
import { PhraseSection } from './PhraseSection';
import { PriceSection } from './PriceSection';
import { scrollerOf } from './scroller';
import { CUT_NOTE, seekOf } from './seek';
import { SightSection } from './SightSection';
import { SlimRail } from './SlimRail';
import { StaySection } from './StaySection';
import { StopStrip } from './StopStrip';
import { TimeRail } from './TimeRail';
import { TripDigest } from './TripDigest';
import { TripHero } from './TripHero';
import { TripMap } from './TripMap';
import './print.css';
import { usePrint } from './usePrint';

export interface TripBoardViewProps {
  board: TripBoardData;
  when: TripWhen;
  onWhen(when: TripWhen): void;
  edits: TripEdits;
  mode: 'card' | 'page';
  /** Chat card only: open the saved board. */
  onOpenBoard?(): void;
}

type Part = React.FC<TripSectionProps>;

/** One part of the page: what it is called while it is empty, whose work it waits for, and when there is something in it. */
export interface BoardPart {
  name: string;
  title: string;
  /** The helpers it comes from. None: it is worked out from the plan itself and is there at once. */
  from: readonly TripSectionKey[];
  has(board: TripBoardData): boolean;
  Show: Part;
  /** Stands beside it when there is room, and under it when there is not. It never waits for the part it stands by. */
  beside?: {
    Show: Part;
    /** The helpers it waits for itself. Without them it is there at once. */
    from?: readonly TripSectionKey[];
    name?: string;
    title?: string;
    has?(board: TripBoardData): boolean;
    cols: string;
    /** Stays in sight while the longer part scrolls. */
    follows?: true;
  };
}

/** Two parts share a row only while both of them have something to say: one alone takes the whole of it. */
const PAIR = '[@container(min-width:66rem)]:[&:has(>:first-child_[data-trip-section]):has(>:last-child_[data-trip-section])]:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]';

/** In the order a person decides: how to get there, where to sleep, what it comes to, what the days hold. What is good to know follows. */
export const BOARD_PARTS: readonly BoardPart[] = [
  { name: 'legs', title: 'Getting there', from: ['flights', 'ground'], has: (b) => b.legs.length > 0, Show: memo(LegSection) },
  { name: 'stays', title: 'Where to stay', from: ['stays'], has: (b) => b.stays.length > 0, Show: memo(StaySection) },
  {
    name: 'budget', title: 'Budget', from: ['money'], has: (b) => !!b.budget?.lines.length, Show: memo(BudgetSection),
    beside: { name: 'prices', title: 'Prices by month', from: ['flights'], has: (b) => b.monthPrices.length > 0, Show: memo(PriceSection), cols: PAIR }
  },
  { name: 'days', title: 'Day by day', from: ['days'], has: (b) => b.days.length > 0, Show: memo(DaySection), beside: { Show: memo(TripMap), cols: '[@container(min-width:66rem)]:has-[[data-trip-section=map]]:grid-cols-[minmax(0,1fr)_minmax(24rem,30rem)] [@container(min-width:90rem)]:has-[[data-trip-section=map]]:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]', follows: true } },
  { name: 'food', title: 'Where to eat', from: ['food'], has: (b) => b.food.length > 0, Show: memo(FoodSection), beside: { Show: memo(PhraseSection), cols: '[@container(min-width:66rem)]:has-[[data-trip-section=phrase]]:grid-cols-[minmax(0,1fr)_minmax(17rem,20rem)]', follows: true } },
  { name: 'sights', title: 'What to see', from: ['sights'], has: (b) => b.sights.length > 0, Show: memo(SightSection) },
  { name: 'climate', title: 'Weather', from: ['climate'], has: (b) => b.climate.length + b.forecast.length > 0, Show: memo(ClimateSection) },
  { name: 'dates', title: 'On your dates', from: ['calendar'], has: (b) => b.events.length > 0, Show: memo(DatesSection), beside: { Show: memo(ClockSection), cols: '[@container(min-width:66rem)]:[&:has([data-trip-section=dates]):has([data-trip-section=clock])]:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)]' } },
  {
    name: 'notes', title: 'Before you go', from: ['entry'], has: (b) => b.notes.length > 0, Show: memo(NotesSection),
    beside: { name: 'news', title: 'In the news', from: ['news'], has: (b) => b.news.length > 0, Show: memo(NewsSection), cols: '[@container(min-width:66rem)]:[&:has([data-trip-section=notes]):has([data-trip-section=news])]:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]' }
  },
  { name: 'photos', title: 'More pictures', from: ['photos'], has: (b) => otherPhotos(b).length > 0, Show: memo(PhotoSection) },
  { name: 'gaps', title: 'What we could not find', from: [], has: (b) => gapsAtEnd(b).length > 0, Show: memo(GapsSection) }
];

/** What a person decides the trip on gets more room around it than what is only good to know. */
const WEIGHTY = new Set(['legs', 'stays', 'food', 'sights', 'days']);

type Waiting = Required<Pick<BoardPart, 'name' | 'title' | 'from'>>;

/**
 * A part nobody has finished yet: its name and what is being checked, on one line, so the page already has its shape. When
 * the answer ended before it was looked at, the same line says that, with a press that asks for it.
 */
const Coming: React.FC<{ part: Waiting; board: TripBoardData; state: 'waiting' | 'working' | 'cut' }> = ({ part, board, state }) => {
  const id = useId();
  const key = part.from.find((k) => board.status.some((s) => s.key === k && s.state === state)) ?? part.from[0];
  return (
    <section data-trip-section={part.name} aria-labelledby={id} className="grid min-w-0 items-baseline gap-x-6 gap-y-0.5 [@container(min-width:40rem)]:grid-cols-[11rem_minmax(0,1fr)]">
      <h3 id={id} className={cn(BODY, WRAP_TEXT, 'm-0 font-semibold', state !== 'working' && 'text-[var(--ds-muted)]')}>{part.title}</h3>
      {state === 'cut' ? (
        <div className={cn(BODY, 'flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1')}>
          <p className={cn(WRAP_TEXT, 'm-0 min-w-0')}>{CUT_NOTE}</p>
          <LookAgain board={board} keys={part.from.filter((k) => board.status.some((s) => s.key === k && s.cut))} />
        </div>
      ) : (
        <p className={cn(BODY, WRAP_TEXT, 'm-0 flex items-start gap-2 text-[var(--ds-muted)]')}>
          {state === 'working' ? <LiveDot className="mt-1.5 shrink-0 text-[var(--ds-ink)]" /> : null}
          <span className="min-w-0">{`${checkingWords(key, board.brief)}.`}</span>
        </p>
      )}
    </section>
  );
};

/** What stands in the place of a part: the part, or the line that says where the search for it is. */
const waitOf = (part: { from?: readonly TripSectionKey[]; has?(board: TripBoardData): boolean }, board: TripBoardData): 'waiting' | 'working' | 'cut' | null => {
  if (!part.from?.length || part.has?.(board)) return null;
  const state = partState(board, part.from);
  return state !== 'done' ? state : seekOf(board, part.from) === 'cut' ? 'cut' : null;
};

const Half: React.FC<{ part: { Show: Part; name?: string; title?: string; from?: readonly TripSectionKey[]; has?(board: TripBoardData): boolean }; props: TripSectionProps }> = ({ part, props }) => {
  const { board } = props;
  const { Show, name = '', title = '', from = [] } = part;
  const wait = waitOf(part, board);
  // What the line says while it closes over the part that took its place.
  const said = useRef(wait);
  if (wait) said.current = wait;
  return (
    <>
      {/* The line grows into the section, so what is under it glides down instead of jumping. */}
      <Collapse open={!!wait}>{wait || said.current ? <Coming part={{ name, title, from }} board={board} state={wait ?? said.current!} /> : null}</Collapse>
      <Collapse open={!wait}><Show {...props} />{wait ? null : <StillOut board={board} from={from} className="mt-4" />}</Collapse>
    </>
  );
};

/** Beside the day plan there is room for the map; under it the map is out of sight while the days are read. */
const BESIDE_FROM = 66 * 16;

const PartBlock: React.FC<TripSectionProps & { part: BoardPart; /** What it shows while it is far away. */ rested: TripView }> = ({ part, rested, ...given }) => {
  const box = useRef<HTMLDivElement | null>(null);
  const props = { ...given, view: useNear(box) ? given.view : rested };
  const { board } = props;
  const { beside } = part;
  const coming = waitOf(part, board);
  const [measure, { width }] = useMeasure<HTMLDivElement>();
  const attach = useCallback((el: HTMLDivElement | null) => { box.current = el; measure(el); }, [measure]);
  const [reading, setReading] = useState<Reading | null>(null);
  const reads = part.name === 'days' && width >= BESIDE_FROM ? { reading, onRead: setReading } : {};
  const own = <div className="hidden min-w-0 has-[[data-trip-section]]:block"><Half part={part} props={{ ...props, ...reads }} /></div>;
  return (
    // A part with nothing to say leaves no gap and no line.
    <div
      ref={attach}
      data-trip-part={part.name}
      className={cn(
        'hidden border-t border-[var(--ds-hairline)] transition-[padding] duration-[var(--ds-motion-panel)] ease-[var(--ds-ease)] has-[[data-trip-section]]:block motion-reduce:transition-none',
        coming && !beside ? 'py-2.5' : WEIGHTY.has(part.name) ? 'py-8 [@container(min-width:48rem)]:py-11' : 'py-7'
      )}
    >
      {beside ? (
        <div className={cn('grid min-w-0 gap-x-12 gap-y-7', !(coming && beside.follows) && beside.cols)}>
          {own}
          {/* What stays beside the days is never taller than the window: its end could not be scrolled to. */}
          <div className={cn('hidden min-w-0 has-[[data-trip-section]]:block', beside.follows && '[@container(min-width:66rem)]:sticky [@container(min-width:66rem)]:top-[calc(var(--trip-top,0px)+4.5rem)] [@container(min-width:66rem)]:self-start [@container(min-width:66rem)]:-mx-1 [@container(min-width:66rem)]:px-1 [@container(min-width:66rem)]:max-h-[calc(var(--app-h,100dvh)-var(--trip-top,0px)-9rem)] [@container(min-width:66rem)]:overflow-y-auto')}>
            <Half part={beside} props={{ ...props, ...reads }} />
          </div>
        </div>
      ) : own}
    </div>
  );
};

const Parts = memo<Omit<TripSectionProps, 'focused' | 'onFocusItem'>>(function Parts(props) {
  // The item the pointer or the keyboard is on, shared by the lists, the day plan, the map and the budget.
  const [focused, setFocused] = useState<string | null>(null);
  const rested = useRested(props.view, props.board, props.edits);
  return (
    <>
      {BOARD_PARTS.map((part) => <PartBlock key={part.name} part={part} {...props} rested={rested} focused={focused} onFocusItem={setFocused} />)}
    </>
  );
});

// ----------------------------------------------------------------- index ------

interface Entry { name: string; title: string }

/** The sections that are really on the page, read from the page: a part decides itself whether it has something to say. */
const useEntries = (root: React.RefObject<HTMLElement | null>): Entry[] => {
  const [entries, setEntries] = useState<Entry[]>([]);
  // After every draw, because a section comes and goes with the board, the dates and the marks. Cheap: a dozen elements.
  useEffect(() => {
    const next = [...(root.current?.querySelectorAll<HTMLElement>('[data-trip-part] [data-trip-section]') ?? [])]
      .filter((el) => !el.closest('[data-slot="collapse"][data-state="closed"]') && !el.parentElement?.closest('[data-trip-section]'))
      .map((el) => ({ name: el.dataset.tripSection ?? '', title: el.querySelector('h3')?.textContent ?? '' }))
      .filter((e, i, all) => e.name && e.title && all.findIndex((x) => x.name === e.name) === i);
    setEntries((was) => (was.length === next.length && was.every((e, i) => e.name === next[i].name && e.title === next[i].title) ? was : next));
  });
  return entries;
};

const sectionOf = (root: HTMLElement | null, name: string): HTMLElement | null => root?.querySelector<HTMLElement>(`[data-trip-section="${name}"]`) ?? null;

/** The section under the top third of what they look at. */
const useCurrent = (root: React.RefObject<HTMLElement | null>, entries: readonly Entry[]): string | null => {
  const [current, setCurrent] = useState<string | null>(null);
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined' || !entries.length) return;
    const seen = new Map<Element, string>();
    const inside = new Set<string>();
    const box = scrollerOf(root.current);
    const watch = new IntersectionObserver(
      (list) => {
        for (const e of list) {
          const name = seen.get(e.target);
          if (name && e.isIntersecting) inside.add(name);
          else if (name) inside.delete(name);
        }
        const first = entries.find((e) => inside.has(e.name));
        if (first) return setCurrent(first.name);
        // Back at the top of the page they are not at a part, however they came there.
        const from = box?.getBoundingClientRect().top ?? 0;
        const top = (sectionOf(root.current, entries[0].name)?.getBoundingClientRect().top ?? 0) - from;
        if (top > (box?.clientHeight ?? window.innerHeight) * 0.15) setCurrent(null);
      },
      { root: box, rootMargin: '-15% 0px -70% 0px' }
    );
    for (const e of entries) {
      const el = sectionOf(root.current, e.name);
      if (!el) continue;
      seen.set(el, e.name);
      watch.observe(el);
    }
    return () => watch.disconnect();
  }, [root, entries]);
  return current;
};

const COUNTS: Partial<Record<string, (b: TripBoardData) => number>> = {
  stays: (b) => b.stays.length, food: (b) => b.food.length, sights: (b) => b.sights.length, days: (b) => b.days.length, news: (b) => b.news.length, gaps: (b) => gapsAtEnd(b).length
};

const goTo = (root: HTMLElement | null, name: string): void => {
  const el = sectionOf(root, name);
  if (!el) return;
  el.scrollIntoView({ block: 'start', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
  // The keyboard goes on from there, not from the list it was picked in.
  el.tabIndex = -1;
  el.focus({ preventScroll: true });
};

/** The same list behind one press, in the bar that stays: on a phone and a small window nothing else says where one is. */
const PartPicker: React.FC<{ board: TripBoardData; root: React.RefObject<HTMLElement | null> }> = ({ board, root }) => {
  const entries = useEntries(root);
  const current = useCurrent(root, entries);
  const [open, setOpen] = useState(false);
  const going = useRef<string | null>(null);
  if (entries.length < 2) return null;
  const here = entries.find((e) => e.name === current);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="sm" data-trip-parts="" aria-label={here ? `Parts of the board. You are at ${here.title}` : 'Parts of the board'} className="max-w-full">
          <span className="min-w-0 truncate">{here?.title ?? 'All parts'}</span>
          <ChevronDown aria-hidden="true" className={cn('transition-transform duration-[var(--ds-motion-medium)] motion-reduce:transition-none', open && 'rotate-180')} />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        aria-label="Parts of the board"
        className="w-64 p-1.5"
        onCloseAutoFocus={(e) => {
          if (!going.current) return;
          // The reader goes to the part, and the keyboard with them.
          e.preventDefault();
          goTo(root.current, going.current);
          going.current = null;
        }}
      >
        <ul className="m-0 list-none p-0">
          {entries.map((e) => {
            const count = COUNTS[e.name]?.(board);
            const on = e.name === current;
            return (
              <li key={e.name}>
                <button
                  type="button"
                  aria-current={on ? 'location' : undefined}
                  onClick={() => {
                    going.current = e.name;
                    setOpen(false);
                  }}
                  className={`${cn('flex w-full items-center gap-2 px-2 py-1.5 text-start text-[14px] leading-5 text-[var(--ds-ink)] transition-colors duration-[var(--ds-motion-medium)] hover:bg-[var(--ds-hover)]', RADIUS_CONTROL, DENSITY.coarse, on && 'font-semibold')} ${FOCUS_RING}`}
                >
                  <Check aria-hidden="true" className={cn('size-4 shrink-0', !on && 'opacity-0')} />
                  <span className={cn('min-w-0 flex-1', WRAP_TEXT)}>{e.title}</span>
                  {count ? <span className="shrink-0 text-[12px] font-normal tabular-nums text-[var(--ds-muted)]">{count}</span> : null}
                </button>
              </li>
            );
          })}
        </ul>
      </PopoverContent>
    </Popover>
  );
};

const Index: React.FC<{ board: TripBoardData; root: React.RefObject<HTMLElement | null> }> = ({ board, root }) => {
  const entries = useEntries(root);
  const current = useCurrent(root, entries);
  return (
    <nav aria-label="On this board" className="hidden [@container(min-width:80rem)]:block">
      <ul className="sticky top-[calc(var(--trip-top,0px)+4.5rem)] m-0 list-none space-y-px p-0 pt-7">
        {entries.map((e) => {
          const on = current === e.name;
          const count = COUNTS[e.name]?.(board);
          return (
            <li key={e.name}>
              <button
                type="button"
                aria-current={on ? 'location' : undefined}
                onClick={() => goTo(root.current, e.name)}
                className={`${cn('-ms-2 flex w-full items-baseline justify-between gap-2 px-2 py-1 text-start text-[13px] leading-5 transition-colors duration-[var(--ds-motion-medium)] hover:bg-[var(--ds-hover)] hover:text-[var(--ds-ink)]', RADIUS_CONTROL, DENSITY.coarse, on ? 'font-semibold text-[var(--ds-ink)]' : 'text-[var(--ds-muted)]')} ${FOCUS_RING}`}
              >
                <span className={cn('min-w-0', WRAP_TEXT)}>{e.title}</span>
                {count ? <span className="shrink-0 text-[12px] font-normal tabular-nums text-[var(--ds-muted)]">{count}</span> : null}
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
};

// ------------------------------------------------------------------ page ------

/** True once the time slider has scrolled away over the top of what they scroll: the window, or the board's own box. */
const useGone = (target: React.RefObject<HTMLElement | null>): boolean => {
  const [gone, setGone] = useState(false);
  useEffect(() => {
    const el = target.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const watch = new IntersectionObserver((list) => {
      const e = list[list.length - 1];
      setGone(!e.isIntersecting && e.boundingClientRect.bottom <= (e.rootBounds?.top ?? 0) + 1);
      // Whatever is still below counts as in sight, so a jump right past the slider is seen as well: on a phone held
      // sideways it starts below the screen, and would be out of sight both before and after.
    }, { root: scrollerOf(el), rootMargin: '0px 0px 1000000px 0px' });
    watch.observe(el);
    return () => watch.disconnect();
  }, [target]);
  return gone;
};

/** The whole board as a page. It needs a WidgetViewProvider around it (TripBoardView and a card's frame bring one). */
export const TripBoardPage: React.FC<Pick<TripBoardViewProps, 'board' | 'when' | 'onWhen' | 'edits'>> = ({ board, when, onWhen, edits }) => {
  const mode = 'page';
  const root = useRef<HTMLDivElement>(null);
  const rail = useRef<HTMLDivElement>(null);
  const [compare, setCompare] = useWidgetView<TripWhen | null>('trip-compare', null);
  const { picked, hidden } = edits;
  const view = useMemo(() => tripView(board, when, picked, hidden), [board, when, picked, hidden]);
  const kept = useMemo<TripView | null>(() => (compare ? tripView(board, compare, picked, hidden) : null), [board, compare, picked, hidden]);
  // Without a pin every move is measured against the dates the board opened with.
  const opened = useMemo(() => tripView(board, firstWhen(board.brief), picked, hidden), [board, picked, hidden]);
  // What the strip shows while it closes.
  const last = useRef<TripView | null>(null);
  if (kept) last.current = kept;
  const lazy = useDeferredValue(view);
  const gone = useGone(rail);
  usePrint(root);
  const clear = useCallback(() => setCompare(null), [setCompare]);
  const strip = kept ?? last.current;

  return (
    // A part that is jumped to stands clear of the dates at the top, and takes the focus without a frame around all of it.
    <div ref={root} data-trip-board="page" className="relative min-w-0 text-[var(--ds-ink)] [container-type:inline-size] [&_[data-trip-section]]:scroll-mt-[calc(var(--trip-top,0px)+6rem)] [&_[data-trip-section]]:outline-none">
      <TripHero board={board} when={view.when} mode={mode} />
      <StopStrip board={board} view={view} className="mt-5" />
      <div ref={rail} className="mt-7">
        <TimeRail board={board} view={view} then={kept ?? opened} onWhen={onWhen} compare={compare} onCompare={setCompare} mode={mode} />
        <TripTooShort brief={board.brief} view={view} onWhen={onWhen} className="mt-2" />
      </div>
      <Collapse open={!!kept}>
        <div className="mt-4 border-t border-[var(--ds-hairline)] pt-4 [container-type:inline-size]">{strip ? <CompareStrip board={board} from={strip} to={view} onClear={clear} /> : null}</div>
      </Collapse>
      <SlimRail board={board} view={view} then={kept ?? opened} shown={gone} onWhen={onWhen} parts={<PartPicker board={board} root={root} />} />
      <div className="mt-7 grid min-w-0 gap-x-10 [@container(min-width:80rem)]:grid-cols-[10rem_minmax(0,1fr)]">
        <Index board={board} root={root} />
        <div className={cn(BODY, 'min-w-0 [container-type:inline-size]')}>
          <Parts board={board} view={lazy} edits={edits} mode={mode} onWhen={onWhen} />
        </div>
      </div>
    </div>
  );
};

export const TripBoardView: React.FC<TripBoardViewProps> = (props) => (
  <AboutTrip board={props.board} when={props.when} edits={props.edits}>
    {/* A chat card stands in a frame that already keeps its view. A page keeps its own, shared by all its sections. */}
    {props.mode === 'card' ? <TripDigest {...props} /> : <WidgetViewProvider><TripBoardPage {...props} /></WidgetViewProvider>}
  </AboutTrip>
);
