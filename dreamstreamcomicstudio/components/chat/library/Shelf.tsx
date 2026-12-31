// The Library's Books and Documents: covers with how far the reading got, one quiet line on the room they take, and
// everything else behind each item's menu.
import React, { useState } from 'react';
import { BookOpen, BookText, CloudOff, Download, FileText, Info, MessageSquare, MoreHorizontal, Plus, SearchX, Trash2 } from 'lucide-react';
import type { LibraryDoc, LibraryShelf } from '../../../shared/library/types';
import { sizeWords, storedSizeWords } from '../../../shared/library/words';
import { formatModified } from '../../../services/chatLibrary';
import { library } from '../../../services/library/store';
import { cn } from '../../../lib/utils';
import { Button } from '../../ds/Button';
import { EmptyState } from '../../ds/EmptyState';
import { IconButton } from '../../ds/IconButton';
import { MediaTile } from '../../ds/MediaTile';
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '../../ds/Menu';
import { Progress } from '../../ds/Progress';
import { Row } from '../../ds/Row';
import { Select } from '../../ds/Select';
import { Skeleton } from '../../ds/Skeleton';
import { CLIP_TEXT, HAIRLINE, HUE_SOFT_BG, INK, MUTED, RADIUS_CONTROL, RADIUS_PANEL } from '../studioDesign';
import { ItemCover } from './ItemCover';
import { usedWords } from './StorageDialog';
import { foundHighlight, kindWords, lineOf, neverReached, onShelf, progressOf, progressWords, SHELF_SORTS, sourceWords, spokenLine, type ShelfSort } from './shelfModel';
import type { ShelfHandle } from './useShelf';

const SORT_KEY = 'ds_library_sort';
const PAGE = 60;

export const ItemMenu: React.FC<{ doc: LibraryDoc; shelf: ShelfHandle }> = ({ doc, shelf }) => (
  <Menu>
    <MenuTrigger asChild>
      <IconButton label={`More for ${doc.title}`} title="More" size="sm" className={MUTED}>
        <MoreHorizontal className="size-4" />
      </IconButton>
    </MenuTrigger>
    <MenuContent align="end">
      {doc.kept === 'link' ? null : <MenuItem onSelect={() => shelf.doings.read(doc)}><BookOpen /> {progressWords(doc) ? 'Continue reading' : 'Read'}</MenuItem>}
      <MenuItem disabled={shelf.busy} onSelect={() => shelf.doings.use(doc)}><MessageSquare /> Use in a new chat</MenuItem>
      <MenuItem onSelect={() => shelf.details(doc)}><Info /> Details and highlights</MenuItem>
      {doc.kept === 'link' ? null : <MenuItem disabled={shelf.busy} onSelect={() => shelf.doings.download(doc)}><Download /> Download</MenuItem>}
      <MenuSeparator />
      <MenuItem disabled={shelf.busy} onSelect={() => shelf.doings.remove(doc)}><Trash2 /> Remove</MenuItem>
    </MenuContent>
  </Menu>
);

/** The highlight a search found, under the item it is in. */
const Found: React.FC<{ doc: LibraryDoc; query: string }> = ({ doc, query }) => {
  const h = foundHighlight(doc, query);
  if (!h) return null;
  return (
    <p className={cn('m-0 mt-1 line-clamp-2 text-xs leading-4 [overflow-wrap:anywhere]', INK)}>
      <mark className={cn('box-decoration-clone px-0.5 text-[var(--ds-ink)]', HUE_SOFT_BG[h.hue - 1])}>{h.text}</mark>
      {h.note ? ` ${h.note}` : ''}
    </p>
  );
};

const Reading: React.FC<{ doc: LibraryDoc }> = ({ doc }) => {
  const percent = progressOf(doc);
  return percent === null ? null : <Progress size="sm" value={percent} label={`Read so far in ${doc.title}`} valueText={progressWords(doc)!} className="mt-1.5" />;
};

const EMPTY: Record<LibraryShelf, { title: string; description: string }> = {
  book: { title: 'No books yet', description: 'Add an EPUB or a PDF, or ask a chat for a free book. What you may keep is saved here, ready to read and to ask about.' },
  document: { title: 'No documents yet', description: 'Papers, handouts and notes you want to keep, ready to read and to use in any chat.' }
};

/** The account did not answer: what stands here is what this device last had (`nothing`: it was empty then). */
export const BehindNote: React.FC<{ nothing?: boolean }> = ({ nothing = false }) => (
  <p role="status" className={cn('m-0 mb-3 flex flex-wrap items-center gap-x-2 text-[13px] leading-5', MUTED)}>
    Your account could not be reached. {nothing ? 'It was empty when it last answered.' : 'This is what this device last had; opened files still open.'}
    <Button size="sm" variant="link" className="px-0" onClick={() => void library.refresh()}>Try again</Button>
  </p>
);
/** The same on a device that never had anything of it: nobody knows that nothing is kept, so it is not said. */
export const Unreached: React.FC = () => (
  <EmptyState as="h2" icon={<CloudOff />} title="Your account could not be reached" description="The books and documents you keep in it are not on this device yet, so they cannot be shown." action={{ label: 'Try again', variant: 'outline', onClick: () => void library.refresh() }} />
);

export const Shelf: React.FC<{ shelf: ShelfHandle; which: LibraryShelf; query: string; layout: 'grid' | 'list'; onClearQuery: () => void }> = ({ shelf, which, query, layout, onClearQuery }) => {
  const [sort, setSort] = useState<ShelfSort>(() => {
    try {
      const kept = window.localStorage.getItem(SORT_KEY);
      return SHELF_SORTS.find((s) => s.value === kept)?.value ?? 'read';
    } catch {
      return 'read';
    }
  });
  const [shown, setShown] = useState(PAGE);
  const { state } = shelf;
  const unreached = neverReached(state);
  const all = onShelf(state.docs, { shelf: which, sort });
  const docs = query.trim() ? onShelf(all, { query, sort }) : all;
  const word = which === 'book' ? 'book' : 'document';
  const chooseSort = (v: ShelfSort) => {
    setSort(v);
    try {
      window.localStorage.setItem(SORT_KEY, v);
    } catch {
      /* private window */
    }
  };

  const bar = (
    <div className="mb-4 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-2">
      <Button size="sm" variant="outline" aria-label={`Add ${word}`} onClick={() => shelf.add(which)}><Plus /> <span>Add<span className="hidden sm:inline"> {word}</span></span></Button>
      {all.length > 1 ? (
        <Select size="sm" aria-label="Sort by" value={sort} onChange={(e) => chooseSort(e.target.value as ShelfSort)} wrapperClassName="w-auto shrink-0" className="w-auto">
          {SHELF_SORTS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
        </Select>
      ) : null}
      {/* How much is used only the account knows: until it has answered on this visit there is no number to show. */}
      {state.behind && !state.readAt ? null : <Button size="sm" variant="ghost" className={cn('-me-1 ms-auto px-1.5 font-normal tabular-nums', MUTED)} onClick={shelf.storage} aria-label={`Storage: ${usedWords(state)}`}>{sizeWords(state.usage.usedBytes)} of {sizeWords(state.usage.limitBytes)}</Button>}
    </div>
  );
  const notes = (
    <>
      {state.behind && !unreached ? <BehindNote nothing={!state.docs.length} /> : null}
      {state.fromBefore ? (
        <p role="status" className={cn('m-0 mb-3 flex flex-wrap items-center gap-x-2 text-[13px] leading-5', MUTED)}>
          {state.fromBefore === 1 ? 'One item was' : `${state.fromBefore} items were`} kept on this device before you signed in.
          <Button size="sm" variant="link" className="px-0" disabled={shelf.busy} onClick={shelf.bringIn}>{state.fromBefore === 1 ? 'Add it to my library' : 'Add them to my library'}</Button>
        </p>
      ) : null}
      {shelf.note ? <p role="status" className={cn('m-0 mb-3 whitespace-pre-line text-[13px] leading-5', INK)}>{shelf.note}</p> : null}
    </>
  );

  if (!state.ready) {
    return (
      <div role="status" aria-label="Loading your library" className="grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-4 sm:gap-x-4 lg:grid-cols-5 xl:grid-cols-6">
        {Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className={cn('aspect-[2/3] w-full', RADIUS_CONTROL)} />)}
      </div>
    );
  }
  if (unreached) return <>{notes}<Unreached /></>;
  if (!all.length) {
    return (
      <>
        {notes}
        <EmptyState as="h2" icon={which === 'book' ? <BookText /> : <FileText />} title={EMPTY[which].title} description={EMPTY[which].description} action={{ label: `Add ${word}`, onClick: () => shelf.add(which) }} />
      </>
    );
  }
  if (!docs.length) {
    return (
      <EmptyState as="h2" variant="bare" icon={<SearchX />} title="Nothing matches" description={`No ${word} has "${query.trim()}" in its title, author, tags or highlights.`} action={{ label: 'Show everything', variant: 'outline', onClick: onClearQuery }} />
    );
  }
  const page = docs.slice(0, shown);
  const name = which === 'book' ? 'Books' : 'Documents';
  return (
    <>
      {bar}
      {notes}
      {layout === 'grid' ? (
        <ul aria-label={name} className="m-0 grid list-none grid-cols-2 gap-x-3 gap-y-6 p-0 sm:grid-cols-4 sm:gap-x-5 lg:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-7">
          {page.map((d) => (
            <li key={d.id} className="min-w-0">
              <MediaTile aspect="2 / 3" onOpen={() => shelf.open(d)} label={spokenLine(d)}>
                <ItemCover doc={d} />
              </MediaTile>
              <Reading doc={d} />
              <div className="mt-2 flex min-w-0 items-start gap-1">
                <div className="min-w-0 flex-1">
                  <p className={cn('m-0 line-clamp-2 text-[13px] font-medium leading-[18px] [overflow-wrap:anywhere]', INK)} title={d.title}>{d.title}</p>
                  {d.author ? <p className={cn('m-0 text-xs leading-4', MUTED, CLIP_TEXT)}>{d.author}</p> : null}
                  <p className={cn('m-0 text-xs leading-4', MUTED, CLIP_TEXT)}>{lineOf(d).join(' · ')}</p>
                </div>
                <ItemMenu doc={d} shelf={shelf} />
              </div>
              <Found doc={d} query={query} />
            </li>
          ))}
        </ul>
      ) : (
        <ul aria-label={name} className={cn('m-0 list-none divide-y divide-[var(--ds-hairline)] overflow-hidden bg-[var(--ds-surface)] p-0', RADIUS_PANEL, HAIRLINE)}>
          {page.map((d) => (
            <li key={d.id} className="min-w-0">
              <Row
                title={d.title}
                meta={[d.author, progressWords(d), kindWords(d), d.kept === 'link' ? null : storedSizeWords(d), sourceWords(d), formatModified(d.createdAt)].filter(Boolean)}
                leading={<span aria-hidden className={cn('relative block h-12 w-8 overflow-hidden', RADIUS_CONTROL)}><ItemCover doc={d} size="mark" /></span>}
                onOpen={() => shelf.open(d)}
                trailing={<ItemMenu doc={d} shelf={shelf} />}
                className="rounded-none"
              />
              {foundHighlight(d, query) ? <div className="px-3 pb-3 pl-14"><Found doc={d} query={query} /></div> : null}
            </li>
          ))}
        </ul>
      )}
      {docs.length > shown ? (
        <div className="mt-6 flex justify-center">
          <Button variant="outline" onClick={() => setShown((n) => n + PAGE)}>Show {Math.min(PAGE, docs.length - shown)} more</Button>
        </div>
      ) : null}
    </>
  );
};
