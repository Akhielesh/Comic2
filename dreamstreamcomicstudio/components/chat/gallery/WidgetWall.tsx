import React, { startTransition, useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { queueChatSeed } from '../../../services/chatStorage';
import { cn } from '../../../lib/utils';
import { Button } from '../../ds/Button';
import { EmptyState } from '../../ds/EmptyState';
import { FilterChips } from '../../ds/FilterChips';
import { SearchField } from '../../ds/SearchField';
import { Shelf } from '../../ds/Shelf';
import type { GalleryDemo } from '../ComponentGallery';
import { HEADER_GLASS, MUTED, SECTION_TITLE, STICKY_HEADER } from '../studioDesign';
import { NearContext, useNearQueue } from './nearViewport';
import { buildWallItems, itemsForNeed, searchWall, wallSections, type WallItem } from './wallItems';
import { NEED_BY_ID, NEEDS, type Need } from './widgetCopy';
import { WidgetDetail } from './WidgetDetail';
import { DEMO_WIDTH, WidgetTile } from './WidgetTile';

const GAP = 16;
/** The narrowest a tile gets before the grid drops a column. */
const MIN_TILE = 248;
/** Below this the All view swipes sideways instead of stacking eight long sections. */
const SHELF_BELOW = MIN_TILE * 2 + GAP;
const SHELF_CARD = 272;
/** Rows of a section in the All view. */
const ROWS = 2;
/** Sections drawn as the wall opens, enough to fill a screen. The rest follow in the background. */
const FIRST_SECTIONS = 2;

interface WidgetWallProps {
  demos: readonly GalleryDemo[];
  /** Puts a prompt in the message box (it is never sent). Without it the prompt waits for the next open chat. */
  onTry?: (prompt: string) => void;
  /** The person is leaving for the chat or a dashboard: close whatever holds the wall. */
  onLeave?: () => void;
  /** Left of the title: the sidebar button. */
  lead?: React.ReactNode;
  title?: string;
  /** Right of the search. */
  actions?: React.ReactNode;
  /** Side padding of the wall. */
  gutter?: string;
  /** Where the search bar sticks: a holder with top padding needs it pulled up by that much. */
  stick?: string;
}

/** The measured width of the wall's content, and the grid that fits it. */
const useGrid = (ref: React.RefObject<HTMLElement | null>) => {
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => setWidth(Math.round(el.clientWidth));
    read();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  // Not laid out yet (or no layout at all): a sensible desktop guess.
  const w = width || 3 * MIN_TILE + 2 * GAP;
  const columns = Math.max(1, Math.floor((w + GAP) / (MIN_TILE + GAP)));
  return { columns, scale: (w - (columns - 1) * GAP) / columns / DEMO_WIDTH, shelves: w < SHELF_BELOW };
};

const countWords = (n: number): string => `${n} widget${n === 1 ? '' : 's'}`;

/**
 * The wall of live widgets, grouped by what they help with. Used by the Gallery page and by Settings. Searching looks
 * at the name, the example and the need; a tile opens the working widget.
 */
export const WidgetWall: React.FC<WidgetWallProps> = ({ demos, onTry, onLeave, lead, title, actions, gutter = 'px-4 sm:px-6', stick }) => {
  const root = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState('');
  const [need, setNeed] = useState<Need | 'all'>('all');
  const [openId, setOpenId] = useState<string | null>(null);
  const [settled, setSettled] = useState(false);
  useEffect(() => startTransition(() => setSettled(true)), []);
  const term = useDeferredValue(query.trim());
  const watch = useNearQueue(root);
  const { columns, scale, shelves } = useGrid(content);

  const items = useMemo(() => buildWallItems(demos), [demos]);
  const found = useMemo(() => searchWall(items, term), [items, term]);
  const sections = useMemo(() => (term || need !== 'all' ? null : wallSections(items)), [items, term, need]);
  const flat = useMemo(() => (need === 'all' ? found : itemsForNeed(found, need)), [found, need]);
  const chips = useMemo(
    () => [
      { value: 'all' as const, label: 'All', count: found.length },
      ...NEEDS.map((n) => ({ value: n.id, label: n.label, count: itemsForNeed(found, n.id).length }))
    ],
    [found]
  );

  const open = useCallback((item: WallItem) => setOpenId(item.id), []);
  const show = useCallback((next: Need | 'all') => {
    setNeed(next);
    root.current?.scrollIntoView?.({ block: 'start' });
  }, []);
  const tryIt = useCallback(
    (prompt: string) => {
      setOpenId(null);
      (onTry ?? queueChatSeed)(prompt);
      onLeave?.();
    },
    [onTry, onLeave]
  );

  // The arrows in the detail view follow the order on screen.
  const listed = sections ? [...new Set(sections.flatMap((s) => s.items))] : flat;
  const at = openId ? listed.findIndex((i) => i.id === openId) : -1;
  const opened = openId ? items.find((i) => i.id === openId) : undefined;

  const grid = (list: readonly WallItem[]) => (
    <ul role="list" className="m-0 grid list-none p-0" style={{ gap: GAP, gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
      {list.map((i) => (
        <li key={i.id} className="min-w-0">
          <WidgetTile item={i} scale={scale} onOpen={open} />
        </li>
      ))}
    </ul>
  );

  return (
    <NearContext.Provider value={watch}>
      <div ref={root} data-widget-wall="" className="min-w-0">
        <div className={cn(STICKY_HEADER, stick)} data-scrolled="true">
          <div aria-hidden="true" className={HEADER_GLASS} />
          <div className={cn('flex min-w-0 flex-col gap-2 py-2.5', gutter)}>
            <div className="flex min-w-0 items-center gap-2 sm:gap-3">
              {lead}
              {title ? <h1 className={cn('hidden shrink-0 sm:block', SECTION_TITLE)}>{title}</h1> : null}
              <SearchField
                value={query}
                onChange={setQuery}
                label="Search widgets"
                placeholder="Search, like “budget” or “quiz”"
                shortcut
                resultText={countWords(flat.length)}
                className={cn('flex-1', title && 'sm:ml-auto sm:max-w-sm')}
              />
              {actions}
            </div>
            <FilterChips label="What do you need?" countNoun="widgets" scroll value={need} onChange={show} options={chips} />
          </div>
        </div>

        <div className={cn('pb-10 pt-4', gutter)}>
          <div ref={content} className="flex min-w-0 flex-col gap-8">
            <div className="flex min-w-0 flex-col gap-1">
              {title ? <h1 className={cn('sm:hidden', SECTION_TITLE)}>{title}</h1> : null}
              <p className={cn('m-0 text-[13px] leading-5', MUTED)}>
                {need !== 'all' && !term ? `${NEED_BY_ID[need].line}.` : 'Things the assistant can show you. Open one to use it, then ask for your own.'} All of it is sample data here.
              </p>
            </div>
            <p role="status" className="sr-only">{term ? `${countWords(flat.length)} for ${term}` : ''}</p>

            {sections
              ? sections.slice(0, settled ? undefined : FIRST_SECTIONS).map((s) => {
                  const { label, icon: Icon, line } = NEED_BY_ID[s.need];
                  const total = itemsForNeed(items, s.need).length;
                  if (shelves) {
                    return (
                      <Shelf
                        key={s.need}
                        title={label}
                        items={s.items}
                        getKey={(i) => i.id}
                        renderItem={(i) => <WidgetTile item={i} scale={SHELF_CARD / DEMO_WIDTH} onOpen={open} />}
                        cardPx={SHELF_CARD}
                        seeAll={{ onClick: () => show(s.need), label: `See all ${total}` }}
                      />
                    );
                  }
                  const shown = s.items.slice(0, columns * ROWS);
                  return (
                    <section key={s.need} aria-label={label} className="flex min-w-0 flex-col gap-3">
                      <div className="flex min-w-0 items-end justify-between gap-3">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <Icon aria-hidden="true" className={cn('size-5 shrink-0', MUTED)} />
                          <h2 className={cn('shrink-0', SECTION_TITLE)}>{label}</h2>
                          <p className={cn('m-0 min-w-0 truncate text-[13px] leading-5', MUTED)}>{line}</p>
                        </div>
                        {total > shown.length ? (
                          <Button variant="link" size="sm" aria-label={`See all ${total} ${label} widgets`} onClick={() => show(s.need)}>
                            See all {total}
                          </Button>
                        ) : null}
                      </div>
                      {grid(shown)}
                    </section>
                  );
                })
              : flat.length > 0
                ? grid(flat)
                : (
                    <EmptyState
                      title={term ? `Nothing here for “${term}”` : 'Nothing here yet'}
                      description={term ? 'You can still ask for it. The assistant can often make one on the spot.' : 'Pick another need above.'}
                      action={term ? { label: 'Ask for it in chat', onClick: () => tryIt(`Make me a widget for ${term}`) } : { label: 'Show all', onClick: () => show('all') }}
                      secondaryAction={term ? { label: 'Clear search', onClick: () => { setQuery(''); setNeed('all'); } } : undefined}
                    />
                  )}
          </div>
        </div>

        {opened ? (
          <WidgetDetail
            item={opened}
            previous={at > 0 ? listed[at - 1] : undefined}
            next={at >= 0 ? listed[at + 1] : undefined}
            onShow={open}
            onTry={tryIt}
            onClose={() => setOpenId(null)}
            onLeave={() => { setOpenId(null); onLeave?.(); }}
          />
        ) : null}
      </div>
    </NearContext.Provider>
  );
};
