// Beside the page: the contents, the pages in small, what was found and what was marked. One list at a time.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { cn } from '../../lib/utils';
import { atToPlace, comparePlaces } from '../../services/reader/place';
import type { FindHit, OutlineItem, ReaderCapabilities, ReaderHandle, ReaderPlace, ReaderPosition } from '../../services/reader/types';
import type { LibraryHighlight } from '../../shared/library/types';
import { ACTIVE_ROW, FOCUS_ITEM, INK, MUTED, RADIUS_CONTROL, RADIUS_ROUND, WIDGET_CAPTION, WRAP_TEXT } from '../chat/studioDesign';
import { Button } from '../ds/Button';
import { IconButton } from '../ds/IconButton';
import { Menu, MenuContent, MenuItem, MenuRadioGroup, MenuRadioItem, MenuTrigger } from '../ds/Menu';
import { Segmented } from '../ds/Segmented';
import { Skeleton } from '../ds/Skeleton';
import { Icon } from '../icons';
import { colourOf } from './marks';

export type RailTab = 'contents' | 'pages' | 'highlights' | 'found';

/** Rows drawn before "Show more": a book has thousands. */
const FIRST = 300;
const ROW = cn('flex w-full min-w-0 items-baseline gap-2 px-2 py-1.5 text-start text-[length:var(--ds-text-sm)] leading-5 hover:bg-[var(--ds-hover)] coarse:min-h-11 coarse:items-center', RADIUS_CONTROL, FOCUS_ITEM);

const Quiet: React.FC<{ children: React.ReactNode }> = ({ children }) => <p className={cn('m-0 px-2 py-3 text-[length:var(--ds-text-sm)] leading-5', MUTED)}>{children}</p>;

const useMore = (count: number, now = -1): [number, React.ReactNode] => {
  const [asked, setMost] = useState(FIRST);
  // The one the reader stands on is always in the list, with some after it.
  const most = Math.max(asked, now + 20);
  return [most, count > most ? <Button size="sm" variant="ghost" className="mt-1" onClick={() => setMost(most + FIRST)}>Show more</Button> : null];
};

// ── Contents ─────────────────────────────────────────────────────────────────────────────────────────────────────────

/** How far under the upper edge of the view a heading may stand, as a part of the page. */
const UNDER = 0.2;
/** The last heading at or before the place in view. Headings of a flowing text have no order of their own, so there the label decides. */
export const headingAt = (items: readonly OutlineItem[], position: ReaderPosition | null): number => {
  if (!position) return -1;
  const { place } = position;
  // A page is known by its upper edge: a heading a little under it is what is read. At the end nothing can go further up.
  const at: ReaderPlace = place.in === 'page' ? { ...place, down: position.percent > 99 ? 1 : (place.down ?? 0) + UNDER } : place;
  if (place.in !== 'block') {
    let found = -1;
    items.forEach((item, i) => {
      if (item.place.in !== place.in) return;
      // Sheets have no order in which one is read after another.
      if (item.place.in === 'cells' && place.in === 'cells' && item.place.sheet !== place.sheet) return;
      const here = comparePlaces(item.place, at) <= 0;
      if (here) found = i;
    });
    return found;
  }
  // Two chapters may both be called "Notes": of those, the last one that is not further on.
  const same = items.flatMap((item, i) => (item.title === position.label ? [i] : []));
  return same.filter((i) => comparePlaces(items[i].place, place) <= 0).pop() ?? same[0] ?? -1;
};

const Contents: React.FC<{ handle: ReaderHandle; position: ReaderPosition | null; onGo: (place: ReaderPlace) => void }> = ({ handle, position, onGo }) => {
  const [items, setItems] = useState<readonly OutlineItem[] | null>(null);
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    let gone = false;
    setItems(null);
    handle.outline().then((found) => !gone && setItems(found)).catch(() => !gone && setItems([]));
    return () => {
      gone = true;
    };
  }, [handle]);
  const now = useMemo(() => headingAt(items ?? [], position), [items, position]);
  const [most, more] = useMore(items?.length ?? 0, now);
  useEffect(() => {
    list.current?.querySelector('[aria-current]')?.scrollIntoView?.({ block: 'nearest' });
  }, [now, items]);
  if (!items) return <div className="space-y-2.5 p-2">{[80, 64, 72, 50, 68].map((w, i) => <Skeleton key={i} shape="text" style={{ width: `${w}%` }} />)}</div>;
  if (!items.length) return <Quiet>This file has no contents list.</Quiet>;
  return (
    <>
      <ul ref={list} className="m-0 list-none p-0">
        {items.slice(0, most).map((item, i) => (
          <li key={i}>
            <button type="button" aria-current={i === now ? 'true' : undefined} onClick={() => onGo(item.place)} style={{ paddingInlineStart: `${0.5 + Math.min(item.depth, 5) * 0.875}rem` }} className={cn(ROW, i === now ? cn(ACTIVE_ROW, 'font-medium') : item.depth ? MUTED : INK)}>
              <span dir="auto" className={cn('flex-1', WRAP_TEXT)}>{item.title}</span>
              {item.place.in === 'page' ? <span className={cn('shrink-0', WIDGET_CAPTION)}>{item.place.page}</span> : null}
            </button>
          </li>
        ))}
      </ul>
      {more}
    </>
  );
};

// ── Pages in small ───────────────────────────────────────────────────────────────────────────────────────────────────

/** Only what is in view, and a little around it, is drawn: a long file has hundreds. */
const THUMB_WIDTH = 240;
/** Slides stand one in a row and so are shown larger. */
const THUMB_WIDE = 400;

const Thumb: React.FC<{ handle: ReaderHandle; index: number; one: string; now: boolean; wide: boolean; onGo: () => void }> = ({ handle, index, one, now, wide, onGo }) => {
  const box = useRef<HTMLButtonElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [near, setNear] = useState(false);
  const [state, setState] = useState<'waiting' | 'drawn' | 'failed'>('waiting');
  useEffect(() => {
    const el = box.current;
    if (!el || typeof IntersectionObserver === 'undefined') return setNear(true);
    const watch = new IntersectionObserver(([entry]) => setNear(entry.isIntersecting), { rootMargin: '300px 0px' });
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  useEffect(() => {
    if (!near || state === 'drawn' || !canvas.current || !handle.thumb) return;
    const stop = new AbortController();
    canvas.current.width = wide ? THUMB_WIDE : THUMB_WIDTH;
    // A list that is flung past draws nothing on the way.
    const start = setTimeout(() => {
      handle.thumb!(index, canvas.current!, stop.signal).then(() => !stop.signal.aborted && setState('drawn')).catch(() => !stop.signal.aborted && setState('failed'));
    }, 80);
    return () => {
      clearTimeout(start);
      stop.abort();
    };
  }, [near, handle, index, state, wide]);
  useEffect(() => {
    if (now) box.current?.scrollIntoView?.({ block: 'nearest' });
  }, [now]);
  return (
    <button ref={box} type="button" aria-label={`${one[0].toUpperCase()}${one.slice(1)} ${index + 1}`} aria-current={now ? 'true' : undefined} onClick={onGo} className={cn('flex flex-col items-center gap-1 p-1.5 hover:bg-[var(--ds-hover)]', RADIUS_CONTROL, FOCUS_ITEM)}>
      <span className={cn('grid w-full place-items-center overflow-hidden rounded-[var(--ds-radius-sm)] border bg-[var(--ds-well)]', now ? 'border-[var(--ds-ink)] outline outline-1 outline-[color:var(--ds-ink)]' : 'border-[var(--ds-hairline)]')} style={{ aspectRatio: state === 'drawn' ? undefined : wide ? '16 / 9' : '1 / 1.4' }}>
        <canvas ref={canvas} className={cn('block h-auto w-full', state === 'drawn' ? '' : 'invisible')} />
      </span>
      <span className={now ? cn('text-xs font-semibold leading-4 tabular-nums', INK) : WIDGET_CAPTION}>{index + 1}</span>
    </button>
  );
};

const Pages: React.FC<{ handle: ReaderHandle; steps: NonNullable<ReaderCapabilities['steps']>; position: ReaderPosition | null; onStep: (step: number) => void }> = ({ handle, steps, position, onStep }) => {
  const wide = steps.one === 'slide';
  // The list starts near the page in view, so page 400 is there without drawing 400 boxes first.
  const now = position?.step ?? 0;
  const [from, setFrom] = useState(() => Math.max(0, Math.floor(now / 50) * 50 - 50));
  const [to, setTo] = useState(() => Math.min(steps.count, from + 200));
  useEffect(() => {
    if (now < from) setFrom(Math.max(0, now - 50));
    if (now >= to) setTo(Math.min(steps.count, now + 100));
  }, [now, from, to, steps.count]);
  return (
    <>
      {from > 0 ? <Button size="sm" variant="ghost" className="mb-1" onClick={() => setFrom((n) => Math.max(0, n - 100))}>Show earlier ones</Button> : null}
      <div className={cn('grid gap-1', wide ? 'grid-cols-1' : 'grid-cols-2')}>
        {Array.from({ length: to - from }, (_, i) => from + i).map((i) => <Thumb key={i} handle={handle} index={i} one={steps.one} wide={wide} now={i === now} onGo={() => onStep(i + 1)} />)}
      </div>
      {to < steps.count ? <Button size="sm" variant="ghost" className="mt-1" onClick={() => setTo((n) => Math.min(steps.count, n + 100))}>Show more</Button> : null}
    </>
  );
};

// ── What was found ───────────────────────────────────────────────────────────────────────────────────────────────────

const Found: React.FC<{ hits: readonly FindHit[]; at: number; onGo: (index: number) => void }> = ({ hits, at, onGo }) => {
  const [most, more] = useMore(hits.length, at);
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    list.current?.querySelector('[aria-current]')?.scrollIntoView?.({ block: 'nearest' });
  }, [at]);
  if (!hits.length) return <Quiet>Nothing found yet.</Quiet>;
  return (
    <>
      <ul ref={list} className="m-0 list-none p-0">
        {hits.slice(0, most).map((hit, i) => (
          <li key={hit.id}>
            <button type="button" aria-current={i === at ? 'true' : undefined} onClick={() => onGo(i)} className={cn(ROW, 'flex-col gap-0.5', i === at && ACTIVE_ROW)}>
              <span className={WIDGET_CAPTION}>{hit.label}</span>
              <span dir="auto" className={cn('line-clamp-2', MUTED, WRAP_TEXT)}>{hit.before}<b className={cn('font-semibold', INK)}>{hit.match}</b>{hit.after}</span>
            </button>
          </li>
        ))}
      </ul>
      {more}
    </>
  );
};

// ── What was marked ──────────────────────────────────────────────────────────────────────────────────────────────────

export interface HighlightActions {
  onGoHighlight: (mark: LibraryHighlight) => void;
  onEdit: (mark: LibraryHighlight) => void;
  onRemove: (mark: LibraryHighlight) => void;
  onShowAsked: (mark: LibraryHighlight) => void;
  onCopyAll: (marks: readonly LibraryHighlight[]) => void;
  /** Missing where nothing can be asked. */
  onAskAll?: (marks: readonly LibraryHighlight[]) => void;
}

export const inOrder = (marks: readonly LibraryHighlight[]): LibraryHighlight[] =>
  [...marks].sort((a, b) => {
    const [x, y] = [atToPlace(a.at), atToPlace(b.at)];
    return (x && y ? comparePlaces(x, y) : 0) || a.createdAt - b.createdAt;
  });

type Filter = 'all' | 'notes' | 'asked' | `${number}`;

const Highlights: React.FC<{ marks: readonly LibraryHighlight[]; canHighlight: boolean } & HighlightActions> = ({ marks, canHighlight, onGoHighlight, onEdit, onRemove, onShowAsked, onCopyAll, onAskAll }) => {
  const [filter, setFilter] = useState<Filter>('all');
  const sorted = useMemo(() => inOrder(marks), [marks]);
  const colours = useMemo(() => [...new Set(sorted.map((m) => m.hue))], [sorted]);
  const filters: { value: Filter; label: string }[] = [
    { value: 'all', label: 'All' },
    ...(sorted.some((m) => m.note) ? [{ value: 'notes' as const, label: 'With a note' }] : []),
    ...(sorted.some((m) => m.asked.length) ? [{ value: 'asked' as const, label: 'Asked about' }] : []),
    ...(colours.length > 1 ? colours.map((hue) => ({ value: `${hue}` as Filter, label: colourOf(hue).name })) : [])
  ];
  const used = filters.some((f) => f.value === filter) ? filter : 'all';
  const shown = sorted.filter((m) => used === 'all' || (used === 'notes' ? m.note : used === 'asked' ? m.asked.length : `${m.hue}` === used));
  const [most, more] = useMore(shown.length);
  if (!sorted.length) return <Quiet>{canHighlight ? 'Nothing highlighted yet. Mark some words on the page, then press Highlight.' : 'This kind of file has no highlights.'}</Quiet>;
  return (
    <>
      <div className="flex flex-wrap items-center gap-1 px-1 pb-2">
        {filters.length > 1 ? (
          <Menu>
            <MenuTrigger asChild><Button size="sm" variant="ghost" aria-label={`Show: ${filters.find((f) => f.value === used)?.label}`}>{filters.find((f) => f.value === used)?.label}<Icon name="chevron-down" className="size-4" /></Button></MenuTrigger>
            <MenuContent align="start">
              <MenuRadioGroup value={used} onValueChange={(v) => setFilter(v as Filter)}>
                {filters.map((f) => <MenuRadioItem key={f.value} value={f.value}>{f.label}</MenuRadioItem>)}
              </MenuRadioGroup>
            </MenuContent>
          </Menu>
        ) : null}
        <span className={cn('px-1', WIDGET_CAPTION)}>{shown.length === 1 ? '1 highlight' : `${shown.length} highlights`}</span>
        <span className="ms-auto flex items-center gap-0.5">
          <IconButton label="Copy all" size="sm" onClick={() => onCopyAll(shown)}><Icon name="copy" className="size-4" /></IconButton>
          {onAskAll ? <IconButton label="Ask about all of these" size="sm" onClick={() => onAskAll(shown)}><Icon name="chat" className="size-4" /></IconButton> : null}
        </span>
      </div>
      <ul className="m-0 list-none space-y-1 p-0">
        {shown.slice(0, most).map((m) => {
          const colour = colourOf(m.hue);
          return (
            <li key={m.id} className={cn('group relative flex items-start gap-1 hover:bg-[var(--ds-hover)]', RADIUS_CONTROL)}>
              <button type="button" onClick={() => onGoHighlight(m)} className={cn('flex min-w-0 flex-1 gap-2.5 px-2 py-2 text-start', RADIUS_CONTROL, FOCUS_ITEM)}>
                <span aria-hidden="true" className={cn('mt-0.5 w-1 shrink-0 self-stretch', RADIUS_ROUND, colour.dot)} />
                <span className="min-w-0 flex-1 space-y-1">
                  <span dir="auto" className={cn('line-clamp-4 text-[length:var(--ds-text-sm)] leading-5', INK, WRAP_TEXT)}>{m.text}</span>
                  {m.note ? <span dir="auto" className={cn('line-clamp-3 flex gap-1.5 text-[length:var(--ds-text-sm)] leading-5', MUTED, WRAP_TEXT)}><Icon name="note" className="mt-0.5 size-3.5 shrink-0" />{m.note}</span> : null}
                  <span className={cn('block', WIDGET_CAPTION)}>{[m.label, colour.name, m.asked.length ? 'Asked about' : ''].filter(Boolean).join(' · ')}</span>
                </span>
              </button>
              <Menu>
                <MenuTrigger asChild><IconButton label="Change this highlight" title={null} size="sm" className="mt-1 shrink-0"><Icon name="more" className="size-4" /></IconButton></MenuTrigger>
                <MenuContent align="end">
                  <MenuItem onSelect={() => onEdit(m)}>{m.note ? 'Colour and note' : 'Colour, add a note'}</MenuItem>
                  {m.asked.length ? <MenuItem onSelect={() => onShowAsked(m)}>See the answer</MenuItem> : null}
                  <MenuItem onSelect={() => onRemove(m)}>Remove</MenuItem>
                </MenuContent>
              </Menu>
            </li>
          );
        })}
      </ul>
      {more}
    </>
  );
};

// ── The rail ─────────────────────────────────────────────────────────────────────────────────────────────────────────

export interface ReaderRailProps extends HighlightActions {
  handle: ReaderHandle;
  capabilities: ReaderCapabilities;
  position: ReaderPosition | null;
  tab: RailTab;
  onTab: (tab: RailTab) => void;
  onGo: (place: ReaderPlace) => void;
  onStep: (step: number) => void;
  hits: readonly FindHit[] | null;
  hitAt: number;
  onHit: (index: number) => void;
  marks: readonly LibraryHighlight[];
  onClose?: () => void;
  className?: string;
}

/** The lists this file has, in the order they stand. */
export const railTabs = (c: ReaderCapabilities, finding: boolean): readonly { value: RailTab; label: string }[] => [
  ...(finding ? [{ value: 'found' as const, label: 'Found' }] : []),
  ...(c.outline ? [{ value: 'contents' as const, label: 'Contents' }] : []),
  ...(c.thumbs && c.steps ? [{ value: 'pages' as const, label: c.steps.many[0].toUpperCase() + c.steps.many.slice(1) }] : []),
  ...(c.highlight ? [{ value: 'highlights' as const, label: 'Highlights' }] : [])
];

export const ReaderRail: React.FC<ReaderRailProps> = ({ handle, capabilities, position, tab, onTab, onGo, onStep, hits, hitAt, onHit, marks, onClose, className, ...actions }) => {
  const tabs = railTabs(capabilities, Boolean(hits));
  const shown = tabs.some((t) => t.value === tab) ? tab : tabs[0]?.value;
  return (
    <nav aria-label="Contents and highlights" data-reader-rail="" className={cn('flex min-h-0 flex-col', className)}>
      <div className="flex shrink-0 items-center gap-1 p-2">
        {tabs.length > 1 ? <Segmented label="Show" value={shown} onChange={onTab} options={tabs} size="sm" fullWidth className="flex min-w-0 flex-1" /> : <p className={cn('m-0 flex-1 px-2 text-[length:var(--ds-text-base)] font-medium leading-5', INK)}>{tabs[0]?.label}</p>}
        {onClose ? <IconButton label="Close" title={null} size="sm" onClick={onClose}><Icon name="close" className="size-4" /></IconButton> : null}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-4">
        {shown === 'contents' ? <Contents handle={handle} position={position} onGo={onGo} /> : null}
        {shown === 'pages' && capabilities.steps ? <Pages handle={handle} steps={capabilities.steps} position={position} onStep={onStep} /> : null}
        {shown === 'found' && hits ? <Found hits={hits} at={hitAt} onGo={onHit} /> : null}
        {shown === 'highlights' ? <Highlights marks={marks} canHighlight={capabilities.highlight} {...actions} /> : null}
      </div>
    </nav>
  );
};
