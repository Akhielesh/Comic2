// The Library: everything made or added in one place. The books and documents it keeps (services/library), the pictures
// and files that passed through the chats, the saved boards and the comics are one wall, newest first, with tabs, search
// and a viewer. The wall is an index over what the device already has; only the kept books and documents are read from
// the account, when the page is opened and what is known is old.

import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, BookImage, Download, FileText, FolderOpen, ImageOff, LayoutDashboard, LayoutGrid, List, MessageSquare, MoreHorizontal, Newspaper, Trash2, type LucideIcon } from 'lucide-react';
import type { Project } from '../../types';
import { readAttachmentBatch } from '../../services/attachmentBatch';
import { requestComicFromChat } from '../../services/chatComicLink';
import { formatBytes, formatModified, type LibraryItem } from '../../services/chatLibrary';
import { bytesOfDataUrl } from '../../services/chatFiles/words';
import { queueChatSeed, type ChatSession } from '../../services/chatStorage';
import { listDashboards, onDashboardsChanged, requestOpenDashboard, type CustomDashboard } from '../../services/customDashboards';
import { cn } from '../../lib/utils';
import { Button, buttonClasses } from '../ds/Button';
import { RevealImage } from '../ds/CoverImage';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../ds/Dialog';
import { EmptyState } from '../ds/EmptyState';
import { FilterChips } from '../ds/FilterChips';
import { IconButton } from '../ds/IconButton';
import { Lightbox, type LightboxItem } from '../ds/Lightbox';
import { MediaTile, ON_ART_LABEL } from '../ds/MediaTile';
import { Menu, MenuContent, MenuItem, MenuTrigger } from '../ds/Menu';
import { Row } from '../ds/Row';
import { SearchField } from '../ds/SearchField';
import { Segmented } from '../ds/Segmented';
import { Select } from '../ds/Select';
import { listSavedStories, onStoriesChanged, removeSavedStory, storyItem, type SavedStory } from '../../services/savedStories';
import type { LibraryAttachment } from '../../services/library/reference';
import { openInReader } from '../../services/reader/openFile';
import { FileDrop } from './files/FileDrop';
import { keptWords } from './library/addFiles';
import { ItemCover } from './library/ItemCover';
import { BehindNote, ItemMenu, Shelf, Unreached } from './library/Shelf';
import { neverReached } from './library/shelfModel';
import { useShelf } from './library/useShelf';
import { buildWall, countWall, filterWall, isFileEntry, isShelfEntry, previewOf, SOURCE_WORDS, textPreview, type FileEntry, type WallEntry, type WallSource, type WallTab } from './libraryWall';
import { CANVAS_BG, CLIP_TEXT, HAIRLINE, HEADING, HUE_SOFT_BG, HUE_TEXT, MUTED, RADIUS_CONTROL, RADIUS_PANEL, TEXT_XL } from './studioDesign';

export interface LibraryViewProps {
  sessions: ChatSession[];
  /** The comics the app has loaded. */
  comics?: readonly Project[];
  /** Jump back to the conversation an item came from. */
  onOpenSource: (sessionId: string) => void;
  /** Start a fresh chat with this item attached to the message box. */
  onUseInChat: (item: LibraryItem) => void;
  /** The same for a kept book or document: its title, outline and the passages that fit what is asked. */
  onUseReference?: (file: LibraryAttachment) => void;
  /** The tab it opens on. */
  initialTab?: WallTab;
  /** Sidebar toggle, rendered into this view's own header (no generic strip). */
  sidebarControl?: React.ReactNode;
}

const TABS: ReadonlyArray<{ value: WallTab; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'book', label: 'Books' },
  { value: 'document', label: 'Documents' },
  { value: 'story', label: 'Stories' },
  { value: 'image', label: 'Images' },
  { value: 'file', label: 'Files' },
  { value: 'board', label: 'Boards' },
  { value: 'comic', label: 'Comics' }
];

/** Tiles drawn at first, and with each "Show more" (the pictures are whole files kept on the device). */
const PAGE = 60;
const LAYOUT_KEY = 'ds_library_layout';
const UPLOAD_TYPES = 'image/*,application/pdf,text/csv,application/json,text/plain,.csv,.tsv,.json,.txt';

// ── A tile's art ─────────────────────────────────────────────────────────────

const extOf = (name: string): string => (/\.([a-z0-9]{1,5})$/i.exec(name)?.[1] ?? '').toUpperCase();
const CENTRED = 'absolute inset-0 flex flex-col items-center justify-center gap-1.5';

const Art: React.FC<{ entry: WallEntry; small?: boolean }> = ({ entry, small = false }) => {
  if (isShelfEntry(entry)) {
    if (small) return <ItemCover doc={entry.doc} size="mark" />;
    // A cover keeps its own shape on the wall's square tiles.
    return (
      <span className={cn('absolute inset-0 grid place-items-center bg-[var(--ds-well)] py-3')}>
        <span className={cn('relative block aspect-[2/3] h-full overflow-hidden', RADIUS_CONTROL, HAIRLINE)}><ItemCover doc={entry.doc} /></span>
      </span>
    );
  }
  if (entry.kind === 'story') {
    const mark = <span className={cn(CENTRED, MUTED)}><Newspaper className={small ? 'size-5' : 'size-7'} /></span>;
    return entry.story.image ? <RevealImage src={entry.story.image} revealKey={entry.story.image} alt="" fallback={mark} /> : mark;
  }
  if (entry.kind === 'image') {
    const src = entry.item.thumbnail || entry.item.url;
    return <RevealImage src={src} revealKey={entry.id} alt="" fallback={<span className={cn(CENTRED, MUTED)}><ImageOff className="size-5" /></span>} />;
  }
  if (entry.kind === 'comic' && entry.cover) {
    return <RevealImage src={entry.cover} revealKey={entry.cover} alt="" fallback={<span className={cn(CENTRED, MUTED)}><BookImage className="size-5" /></span>} />;
  }
  if (entry.kind === 'comic') return <span className={cn(CENTRED, HUE_SOFT_BG[4], HUE_TEXT[4])}><BookImage className={small ? 'size-5' : 'size-7'} /></span>;
  if (entry.kind === 'board') {
    if (small || !entry.widgets.length) return <span className={cn(CENTRED, HUE_SOFT_BG[3], HUE_TEXT[3])}><LayoutDashboard className={small ? 'size-5' : 'size-7'} /></span>;
    // The board in small: its first widgets by name, laid out as they are on it.
    return (
      <span className={cn('absolute inset-0 grid grid-cols-2 content-start gap-1.5 p-2.5 pt-10', HUE_SOFT_BG[3])}>
        {entry.widgets.slice(0, 4).map((w, i) => (
          <span key={i} className={cn('flex min-h-11 min-w-0 items-start bg-[var(--ds-surface)] p-1.5 text-[11px] font-medium leading-[14px] text-[var(--ds-ink)]', RADIUS_CONTROL)}>
            <span className="line-clamp-2 min-w-0 [overflow-wrap:anywhere]">{w}</span>
          </span>
        ))}
      </span>
    );
  }
  const words = !small && previewOf(entry.item) === 'text' ? textPreview(entry.item.url, 420) : '';
  if (words) {
    return (
      <span className="absolute inset-0 block overflow-hidden bg-[var(--ds-surface)] p-3">
        <span className="block whitespace-pre-wrap font-mono text-[10px] leading-[14px] text-[var(--ds-muted)] [overflow-wrap:anywhere]">{words}</span>
        <span className="absolute inset-x-0 bottom-0 block h-1/2 bg-gradient-to-t from-[var(--ds-surface)] to-transparent" />
      </span>
    );
  }
  return (
    <span className={cn(CENTRED, MUTED)}>
      <FileText className={small ? 'size-5' : 'size-7'} />
      {!small && extOf(entry.name) ? <span className="text-[11px] font-medium leading-4">{extOf(entry.name)}</span> : null}
    </span>
  );
};

const factsOf = (e: WallEntry): string[] => [e.facts, formatModified(e.at), ...(isFileEntry(e) && e.item.bytes !== undefined ? [formatBytes(e.item.bytes)] : [])];
/** What a tile is, on the tile, where its art could be mistaken for a picture. */
const KIND_CHIP: Partial<Record<WallEntry['kind'], string>> = { book: 'Book', story: 'Story', board: 'Board', comic: 'Comic' };

// ── What can be done with a file ─────────────────────────────────────────────

interface FileActions {
  onUse: (item: LibraryItem) => void;
  onSource: (sessionId: string) => void;
}

/** A file from a chat, in the reader. False when no reader is on the page. */
const openKeptFile = async (item: LibraryItem): Promise<boolean> => {
  const blob = bytesOfDataUrl(item.url);
  return openInReader({
    name: /\.[a-z0-9]{1,8}$/i.test(item.name) || item.mimeType !== 'text/plain' ? item.name : `${item.name}.txt`,
    source: item.source ?? { from: 'bytes' },
    chatId: item.sessionId,
    ...(blob ? { blob } : {}),
    ...(item.mimeType ? { mime: item.mimeType } : {}),
    ...(item.connected ? { connected: true as const } : {})
  });
};

const isRemote = (item: LibraryItem): boolean => !item.url.startsWith('data:');

const FileMenu: React.FC<{ entry: FileEntry } & FileActions> = ({ entry, onUse, onSource }) => (
  <Menu>
    <MenuTrigger asChild>
      <IconButton label={`More for ${entry.name}`} title="More" size="sm" className={MUTED}>
        <MoreHorizontal className="size-4" />
      </IconButton>
    </MenuTrigger>
    <MenuContent align="end">
      <MenuItem onSelect={() => onUse(entry.item)}>
        <MessageSquare /> Use in a new chat
      </MenuItem>
      <MenuItem onSelect={() => onSource(entry.item.sessionId)}>
        <ArrowUpRight /> Open the chat it came from
      </MenuItem>
      <MenuItem asChild>
        <a href={entry.item.url} download={entry.item.name} target="_blank" rel="noopener noreferrer">
          <Download /> {isRemote(entry.item) ? 'Open the original' : 'Download'}
        </a>
      </MenuItem>
    </MenuContent>
  </Menu>
);

const ArticleReader = lazy(() => import('./artifacts/ArticleReader').then((m) => ({ default: m.ArticleReader })));

const StoryMenu: React.FC<{ story: SavedStory }> = ({ story }) => (
  <Menu>
    <MenuTrigger asChild>
      <IconButton label={`More for ${story.title}`} title="More" size="sm" className={MUTED}>
        <MoreHorizontal className="size-4" />
      </IconButton>
    </MenuTrigger>
    <MenuContent align="end">
      <MenuItem asChild>
        <a href={story.url} target="_blank" rel="noopener noreferrer">
          <ArrowUpRight /> Open the original
        </a>
      </MenuItem>
      <MenuItem onSelect={() => removeSavedStory(story.url)}>
        <Trash2 /> Take it out of the library
      </MenuItem>
    </MenuContent>
  </Menu>
);

// ── The viewer ───────────────────────────────────────────────────────────────

const Preview: React.FC<{ item: LibraryItem }> = ({ item }) => {
  const how = previewOf(item);
  if (how === 'pdf') return <iframe title={item.name} src={item.url} className="absolute inset-0 size-full border-0 bg-[var(--ds-surface)]" />;
  if (how === 'text') {
    return (
      <pre tabIndex={0} aria-label={item.name} className="absolute inset-0 m-0 overflow-auto whitespace-pre-wrap p-4 font-mono text-[13px] leading-5 text-[var(--ds-ink)] [overflow-wrap:anywhere]">
        {textPreview(item.url)}
      </pre>
    );
  }
  return <span className={cn(CENTRED, 'px-6 text-center text-[13px] leading-5', MUTED)}>This kind of file has no preview here. Download it to open it.</span>;
};

const Viewer: React.FC<{ entries: readonly FileEntry[]; id: string; onMove: (id: string) => void; onClose: () => void } & FileActions> = ({ entries, id, onMove, onClose, onUse, onSource }) => {
  const at = Math.max(0, entries.findIndex((e) => e.id === id));
  const entry = entries[at];
  const items = useMemo<LightboxItem[]>(
    () => entries.map((e) => ({ key: e.id, src: e.kind === 'image' ? e.item.url : null, alt: e.name, ...(e.kind === 'file' ? { content: <Preview item={e.item} /> } : {}) })),
    [entries]
  );
  if (!entry) return null;
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent size="lg" className="flex h-[min(52rem,calc(100dvh-2rem))] max-w-5xl flex-col gap-3 p-4 sm:p-5">
        <DialogHeader className="pr-10 text-left">
          <DialogTitle className={cn('text-base leading-6', CLIP_TEXT)}>{entry.name}</DialogTitle>
          <DialogDescription className={CLIP_TEXT}>{[...factsOf(entry), entry.item.sessionTitle].join(' · ')}</DialogDescription>
        </DialogHeader>
        <Lightbox items={items} index={at} onIndexChange={(i) => onMove(entries[i].id)} label="Library viewer" className="min-h-0 flex-1" />
        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={() => onUse(entry.item)}>
            <MessageSquare /> Use in a new chat
          </Button>
          <Button variant="outline" onClick={() => onSource(entry.item.sessionId)}>
            Open the chat
          </Button>
          <a href={entry.item.url} download={entry.item.name} target="_blank" rel="noopener noreferrer" className={buttonClasses({ variant: 'outline' })}>
            {isRemote(entry.item) ? <ArrowUpRight /> : <Download />} {isRemote(entry.item) ? 'Original' : 'Download'}
          </a>
        </div>
      </DialogContent>
    </Dialog>
  );
};

// ── Nothing here ─────────────────────────────────────────────────────────────

interface EmptyWords {
  title: string;
  description: string;
  action: string;
  /** What the action starts in a new chat's box, or 'file' to choose one. */
  does: string | 'file';
  second?: { label: string; does: string | 'file' };
}
const EMPTY: Record<Exclude<WallTab, 'book' | 'document'>, EmptyWords> = {
  all: {
    title: 'Nothing here yet',
    description: 'Pictures and files from your chats, your boards and your comics all land here.',
    action: 'Make an image',
    does: 'Make an image of ',
    second: { label: 'Add a file', does: 'file' }
  },
  story: { title: 'No stories yet', description: 'Open a story from a news answer and save it, and it waits for you here.', action: 'Ask for the news', does: 'What is in the news today?' },
  image: { title: 'No images yet', description: 'Pictures you make, find or add in a chat are kept here.', action: 'Make an image', does: 'Make an image of ', second: { label: 'Add a picture', does: 'file' } },
  file: { title: 'No files yet', description: 'Attach a PDF, a spreadsheet or notes to a chat, or ask for a file there, and it stays here to use again.', action: 'Add a file', does: 'file' },
  board: { title: 'No boards yet', description: 'A board keeps live answers in one place: weather, prices, news, your calendar.', action: 'Build a board', does: 'Build me a live board for ' },
  comic: { title: 'No comics yet', description: 'Start with an idea in chat, then open it in Comic Studio.', action: 'Start a comic', does: 'Help me start a comic about ' }
};

const readDataUrl = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error(`${file.name} could not be read. Try it again, or choose another file.`));
    reader.onload = () => resolve(String(reader.result));
    reader.readAsDataURL(file);
  });

const LayoutChoice: React.FC<{ icon: LucideIcon; name: string }> = ({ icon: Icon, name }) => (
  <span className="flex px-0.5">
    <Icon aria-hidden className="size-4" />
    <span className="sr-only">{name}</span>
  </span>
);

// ── The Library ──────────────────────────────────────────────────────────────

export const LibraryView: React.FC<LibraryViewProps> = ({ sessions, comics, onOpenSource, onUseInChat, onUseReference, initialTab = 'all', sidebarControl }) => {
  const root = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const shelf = useShelf(root, { use: (file) => onUseReference?.(file), openChat: onOpenSource });
  const [boards, setBoards] = useState<CustomDashboard[]>(listDashboards);
  useEffect(() => onDashboardsChanged(() => setBoards(listDashboards())), []);
  const [stories, setStories] = useState<SavedStory[]>(listSavedStories);
  useEffect(() => onStoriesChanged(() => setStories(listSavedStories())), []);
  const [story, setStory] = useState<SavedStory | null>(null);
  // Once the reader has closed, how far the story was read has moved.
  useEffect(() => {
    if (!story) setStories(listSavedStories());
  }, [story]);
  const wall = useMemo(() => buildWall({ sessions, boards, comics, shelf: shelf.state.docs, stories }), [sessions, boards, comics, shelf.state.docs, stories]);
  const counts = useMemo(() => countWall(wall), [wall]);
  const sources = useMemo(() => new Set(wall.filter(isFileEntry).map((e) => e.item.origin)), [wall]);

  const [tab, setTab] = useState<WallTab>(initialTab);
  const [source, setSource] = useState<WallSource>('all');
  const [query, setQuery] = useState('');
  const [shown, setShown] = useState(PAGE);
  const [viewing, setViewing] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [layout, setLayout] = useState<'grid' | 'list'>(() => {
    try {
      return window.localStorage.getItem(LAYOUT_KEY) === 'list' ? 'list' : 'grid';
    } catch {
      return 'grid';
    }
  });
  const chooseLayout = (v: 'grid' | 'list') => {
    setLayout(v);
    try {
      window.localStorage.setItem(LAYOUT_KEY, v);
    } catch {
      /* private window */
    }
  };

  const entries = useMemo(() => filterWall(wall, { tab, source, query }), [wall, tab, source, query]);
  const files = useMemo(() => entries.filter(isFileEntry), [entries]);
  const lookedThrough = useMemo(() => (files.find((f) => f.id === viewing)?.kind === 'image' ? files.filter((f) => f.kind === 'image') : files), [files, viewing]);
  const page = entries.slice(0, shown);
  const filtered = query.trim() !== '' || source !== 'all';
  const canPickSource = (tab === 'all' || tab === 'image' || tab === 'file') && sources.size > 1;

  const chooseTab = (next: WallTab) => {
    setTab(next);
    setShown(PAGE);
    if (next !== 'all' && next !== 'image' && next !== 'file') setSource('all');
  };

  const open = (e: WallEntry) => {
    if (isShelfEntry(e)) shelf.open(e.doc);
    else if (e.kind === 'story') setStory(e.story);
    else if (e.kind === 'board') requestOpenDashboard(e.boardId);
    else if (e.kind === 'comic') requestComicFromChat({ kind: 'open', id: e.comicId });
    // Pictures are looked through one after another; any other file is read.
    else if (e.kind === 'image') setViewing(e.id);
    else void openKeptFile(e.item).then((taken) => { if (!taken) setViewing(e.id); });
  };
  const actions: FileActions = {
    onUse: (item) => {
      setViewing(null);
      onUseInChat(item);
    },
    onSource: (id) => {
      setViewing(null);
      onOpenSource(id);
    }
  };

  // A file added here goes where files are used: a new chat, attached and ready to ask about. The message box's own
  // size rule applies before anything is read.
  const picker = useRef<HTMLInputElement>(null);
  const addFile = async (file: File | undefined) => {
    if (!file) return;
    const { added, notice } = await readAttachmentBatch([file], 0, 0, readDataUrl, (url) => url);
    setNote(notice);
    if (!added.length) return;
    onUseInChat({ id: `new:${file.name}`, kind: file.type.startsWith('image/') ? 'image' : 'file', origin: 'upload', name: file.name, url: added[0], mimeType: file.type || 'application/octet-stream', bytes: file.size, createdAt: Date.now(), sessionId: '', sessionTitle: '' });
  };
  const act = (does: string) => (does === 'file' ? picker.current?.click() : queueChatSeed(does));

  const onShelfTab = tab === 'book' || tab === 'document';
  const { behind } = shelf.state;
  const unreached = neverReached(shelf.state);
  // Nobody knows yet what the account holds: no number is said for it.
  const uncounted = unreached || !shelf.state.ready;
  const words = EMPTY[tab === 'book' || tab === 'document' ? 'all' : tab];
  return (
    <div ref={root} data-chat-drop="" className={cn('relative flex h-full min-h-0 flex-col', CANVAS_BG)}>
      <FileDrop
        inside={root}
        title="Drop to add to your library"
        hint={keptWords(shelf.state)}
        onDrop={(dropped, folders) => {
          shelf.addDropped(dropped, folders, onShelfTab ? tab : undefined);
          // What is said about them stands at the top, and so does what is newest.
          if (scroller.current) scroller.current.scrollTop = 0;
        }}
      />
      <header className="flex flex-col gap-3 border-b border-[var(--ds-hairline)] px-3 py-3 sm:px-6">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-3">
          {sidebarControl}
          <h1 className={cn('m-0 min-w-0 flex-1 truncate', HEADING, TEXT_XL)}>Library</h1>
          {wall.length > 0 ? (
            <>
              <SearchField
                value={query}
                onChange={(v) => { setQuery(v); setShown(PAGE); }}
                label="Search your library"
                placeholder="Search titles, highlights and chats"
                shortcut
                resultText={`${entries.length} item${entries.length === 1 ? '' : 's'}`}
                className="order-last w-full sm:order-none sm:w-72"
              />
              <Segmented
                label="Layout"
                value={layout}
                onChange={chooseLayout}
                options={[
                  { value: 'grid', label: <LayoutChoice icon={LayoutGrid} name="Grid" />, title: 'Grid' },
                  { value: 'list', label: <LayoutChoice icon={List} name="List" />, title: 'List' }
                ]}
              />
            </>
          ) : null}
        </div>
        <div className="flex min-w-0 items-center gap-2">
            <FilterChips label="Show" value={tab} onChange={chooseTab} countNoun="items" scroll options={TABS.map((t) => (wall.length > 0 ? { ...t, ...(uncounted && (t.value === 'all' || t.value === 'book' || t.value === 'document') ? {} : { count: counts[t.value] }) } : t))} className="flex-1" />
            {canPickSource ? (
              <Select size="sm" aria-label="Where it came from" value={source} onChange={(e) => { setSource(e.target.value as WallSource); setShown(PAGE); }} wrapperClassName="hidden w-auto shrink-0 sm:inline-flex" className="w-auto">
                <option value="all">From anywhere</option>
                {(['upload', 'generated', 'sourced'] as const).filter((o) => sources.has(o)).map((o) => <option key={o} value={o}>{SOURCE_WORDS[o]}</option>)}
              </Select>
            ) : null}
        </div>
      </header>

      <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-4 sm:px-6">
        {note ? <p role="status" className={cn('m-0 mb-3 text-[13px] leading-5', MUTED)}>{note}</p> : null}
        {!onShelfTab && shelf.note ? <p role="status" className={cn('m-0 mb-3 whitespace-pre-line text-[13px] leading-5', MUTED)}>{shelf.note}</p> : null}
        {tab === 'all' && behind && (entries.length || !unreached) ? <BehindNote nothing={!wall.length} /> : null}
        {onShelfTab ? (
          <Shelf key={tab} shelf={shelf} which={tab} query={query} layout={layout} onClearQuery={() => setQuery('')} />
        ) : entries.length === 0 ? (
          filtered && counts[tab] > 0 ? (
            <EmptyState
              as="h2"
              variant="bare"
              icon={<FolderOpen />}
              title="Nothing matches"
              description={query.trim() ? `Nothing in ${tab === 'all' ? 'your library' : TABS.find((t) => t.value === tab)!.label.toLowerCase()} has “${query.trim()}” in it.` : 'Nothing here came from there.'}
              action={{ label: 'Show everything', variant: 'outline', onClick: () => { setQuery(''); setSource('all'); } }}
            />
          ) : tab === 'all' && unreached ? (
            <Unreached />
          ) : (
            <EmptyState
              as="h2"
              icon={tab === 'board' ? <LayoutDashboard /> : tab === 'comic' ? <BookImage /> : <FolderOpen />}
              title={words.title}
              description={words.description}
              action={{ label: words.action, onClick: () => act(words.does) }}
              secondaryAction={words.second ? { label: words.second.label, onClick: () => act(words.second!.does) } : undefined}
            />
          )
        ) : layout === 'grid' ? (
          <ul aria-label="Library" className="m-0 grid list-none grid-cols-2 gap-x-3 gap-y-5 p-0 sm:grid-cols-3 sm:gap-x-4 lg:grid-cols-4 xl:grid-cols-5">
            {page.map((e) => (
              <li key={e.id} className="min-w-0">
                <MediaTile
                  onOpen={() => open(e)}
                  label={`${e.name}. ${factsOf(e).join(', ')}`}
                  chip={KIND_CHIP[e.kind] ? <span className={ON_ART_LABEL}>{KIND_CHIP[e.kind]}</span> : undefined}
                  className={RADIUS_PANEL}
                >
                  <Art entry={e} />
                </MediaTile>
                <div className="mt-2 flex min-w-0 items-start gap-1">
                  <div className="min-w-0 flex-1">
                    <p className={cn('m-0 text-[13px] font-medium leading-5 text-[var(--ds-ink)]', CLIP_TEXT)} title={e.name}>{e.name}</p>
                    <p className={cn('m-0 text-xs leading-4', MUTED, CLIP_TEXT)}>{[e.facts, formatModified(e.at)].join(' · ')}</p>
                  </div>
                  {isFileEntry(e) ? <FileMenu entry={e} {...actions} /> : isShelfEntry(e) ? <ItemMenu doc={e.doc} shelf={shelf} /> : e.kind === 'story' ? <StoryMenu story={e.story} /> : null}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <ul aria-label="Library" className={cn('m-0 list-none divide-y divide-[var(--ds-hairline)] overflow-hidden p-0', RADIUS_PANEL, HAIRLINE, 'bg-[var(--ds-surface)]')}>
            {page.map((e) => (
              <Row
                key={e.id}
                as="li"
                title={e.name}
                meta={isFileEntry(e) ? [...factsOf(e), e.item.sessionTitle] : [KIND_CHIP[e.kind], ...factsOf(e)]}
                leading={<span aria-hidden className={cn('relative block size-10 overflow-hidden bg-[var(--ds-well)]', RADIUS_CONTROL)}><Art entry={e} small /></span>}
                onOpen={() => open(e)}
                trailing={isFileEntry(e) ? <FileMenu entry={e} {...actions} /> : isShelfEntry(e) ? <ItemMenu doc={e.doc} shelf={shelf} /> : e.kind === 'story' ? <StoryMenu story={e.story} /> : undefined}
                className="rounded-none"
              />
            ))}
          </ul>
        )}
        {!onShelfTab && entries.length > shown ? (
          <div className="mt-6 flex justify-center">
            <Button variant="outline" onClick={() => setShown((n) => n + PAGE)}>
              Show {Math.min(PAGE, entries.length - shown)} more
            </Button>
          </div>
        ) : null}
      </div>

      <input
        ref={picker}
        type="file"
        accept={UPLOAD_TYPES}
        className="hidden"
        aria-label="Add a file"
        onChange={(e) => {
          void addFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      {viewing ? <Viewer entries={lookedThrough} id={viewing} onMove={setViewing} onClose={() => setViewing(null)} {...actions} /> : null}
      {shelf.dialogs}
      {story ? (
        <Suspense fallback={null}>
          <ArticleReader
            item={storyItem(story)}
            stories={entries.flatMap((e) => (e.kind === 'story' ? [storyItem(e.story)] : []))}
            onAsk={queueChatSeed}
            onClose={() => setStory(null)}
          />
        </Suspense>
      ) : null}
    </div>
  );
};

export default LibraryView;
