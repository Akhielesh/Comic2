// "Use a look from…" (STY-4; docs/features/style-from-drawings.md § Reuse and refusals): pictures the person already has,
// found and adopted for free. Four tabs: Camera and Files (the caller's own picker), My comics (their other comics'
// covers, newest first; a tap opens one), My images (their Image workspace) and This comic. A picture's actions: Use as
// the look, Use for a character ▸, Use for a place ▸. Adopting is one tap, free and instant, with an Undo toast; a picture
// a rule blocks shows one plain sentence and the closest looks (BlockedImageNote) right here.
//
// Requests: none until a tab or a comic is tapped (My comics opens one with loadStudioProject and signs any picture the
// load did not; My images reads the workspace once). Never on a timer. The server decides every adoption again and only
// reads the caller's own comics and images.
//
// Phones: a full-height bottom sheet, 2 columns (3 on its side), every target at least 44 px. Tablets: two panes (the
// comics beside the open comic's pictures). Desktops: a popover clamped to the window. Keyboard: arrow keys move between
// the tabs (ds Tabs) and around the grid (a listbox, mirrored right to left); Enter or Space opens the picture's actions
// (a menu; Escape goes back to the picture). Alt text is the picture's caption. Loading and results are read out in a
// polite live region.

import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Camera, ChevronRight, Images } from 'lucide-react';
import type { ComicDoc } from '../../../shared/comic/doc';
import { cn } from '../../../lib/utils';
import { Button } from '../../ds/Button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../ds/Tabs';
import { ART_PLACEHOLDER, ART_SCOPE, FOCUS_RING, HAIRLINE, INK, MUTED, OVERLINE, RADIUS_CONTROL, RADIUS_PANEL, WRAP_TEXT } from '../../chat/studioDesign';
import { AdaptiveSheet } from '../mobile/sheets/AdaptiveSheet';
import { useFormFactor } from '../mobile/useFormFactor';
import { isRtl } from '../conversation/cards/OptionsCard';
import { loadStudioProject, signStudioUrls } from '../studioApi';
import type { StudioController } from '../types';
import { BlockedImageNote } from './BlockedImageNote';
import { MyComicsGrid } from './MyComicsGrid';
import {
  SOURCE_COPY,
  SOURCE_TABS,
  comicTiles,
  comicsForSheet,
  gridStep,
  imageTiles,
  ownerOf,
  sheetColumnsFor,
  targetsOf,
  type AdoptTarget,
  type SheetComic,
  type SheetImage,
  type SourceTabId,
  type SourceTile
} from './sourceModel';
import { useAdopt, useSourceProjects, type AdoptWhere } from './useAdopt';

/** What the sheet reads, injectable for tests and the gallery (the defaults are the studio's own requests). */
export interface SourceLoaders {
  loadComic(id: string, signal: AbortSignal): Promise<{ doc: ComicDoc; urls: Record<string, string> }>;
  sign(id: string, paths: string[]): Promise<Record<string, string>>;
  loadImages(): Promise<SheetImage[]>;
}

const DEFAULT_LOADERS: SourceLoaders = {
  loadComic: (id, signal) => loadStudioProject(id, { signal }),
  sign: signStudioUrls,
  loadImages: async () => {
    const { loadImageHistory } = await import('../../../services/standaloneImages');
    return (await loadImageHistory(0)).images ?? [];
  }
};

export interface SourceSheetProps {
  open: boolean;
  onClose(): void;
  studio: StudioController;
  anchorRef?: React.RefObject<HTMLElement | null>;
  /** The sheet opens above this box and never covers it (the composer's message box). */
  clearOfRef?: React.RefObject<HTMLElement | null>;
  /** Camera and Files: the caller's own picker (the Your drawings tile's upload). Without it the tab says where to add. */
  onPickFiles?(): void;
  initialTab?: SourceTabId;
  /** The person's other comics; by default the list the studio shell holds. */
  comics?: readonly SheetComic[];
  loaders?: Partial<SourceLoaders>;
  /** In the page instead of a sheet (the Gallery's demos): always open, framed, under its own title. */
  inline?: boolean;
  /** Open this one of `comics` at once (the Gallery's demos of an open comic and of one still loading). */
  openComicId?: string;
}

type ComicState =
  | { status: 'idle' }
  | { status: 'loading'; comic: SheetComic }
  | { status: 'ready'; comic: SheetComic; tiles: SourceTile[]; urls: Record<string, string> }
  | { status: 'failed'; comic: SheetComic };

type ImagesState = { status: 'idle' } | { status: 'loading' } | { status: 'ready'; tiles: SourceTile[] } | { status: 'failed' };

/** A refusal shown inline: the tile, the sentence, and where the server's note will land in the doc. */
interface Refused {
  itemId: string;
  words: string;
  from: number;
}

const COLS: Readonly<Record<2 | 3 | 4, string>> = { 2: 'grid-cols-2', 3: 'grid-cols-3', 4: 'grid-cols-4' };

const EmptyLine: React.FC<{ title: string; detail?: string }> = ({ title, detail }) => (
  <div className="flex flex-col items-center gap-1 px-4 py-8 text-center" data-slot="source-empty">
    <p className={cn('m-0 text-[14px] font-medium', INK)}>{title}</p>
    {detail && <p className={cn('m-0 text-[12.5px]', MUTED)}>{detail}</p>}
  </div>
);

// ── The picture grid (a listbox) ────────────────────────────────────────────────────────────────────────────────

interface PictureGridProps {
  tiles: readonly SourceTile[];
  srcOf(tile: SourceTile): string | undefined;
  cols: 2 | 3 | 4;
  label: string;
  chosen: string | null;
  onChoose(tile: SourceTile): void;
  /** Focus this tile (the menu closed back onto it). */
  focusItem?: string | null;
}

const PictureGrid: React.FC<PictureGridProps> = ({ tiles, srcOf, cols, label, chosen, onChoose, focusItem }) => {
  const [active, setActive] = useState(0);
  const refs = useRef(new Map<string, HTMLDivElement>());
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!focusItem) return;
    const at = tiles.findIndex((t) => t.itemId === focusItem);
    if (at >= 0) {
      setActive(at);
      refs.current.get(focusItem)?.focus({ preventScroll: true });
    }
  }, [focusItem, tiles]);
  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      const t = tiles[active];
      if (t) onChoose(t);
      return;
    }
    const next = gridStep(e.key, active, tiles.length, cols, isRtl(listRef.current));
    if (next === null) return;
    e.preventDefault();
    setActive(next);
    refs.current.get(tiles[next].itemId)?.focus();
  };
  return (
    <div ref={listRef} role="listbox" aria-label={label} onKeyDown={onKeyDown} className={cn('grid gap-2', COLS[cols])} data-slot="source-grid">
      {tiles.map((t, i) => {
        const src = srcOf(t);
        return (
          <div
            key={t.itemId}
            ref={(el) => {
              if (el) refs.current.set(t.itemId, el);
              else refs.current.delete(t.itemId);
            }}
            role="option"
            aria-selected={chosen === t.itemId}
            aria-label={t.alt === t.label ? t.label : `${t.label}: ${t.alt}`}
            tabIndex={i === active ? 0 : -1}
            data-source-tile={t.itemId}
            onFocus={() => setActive(i)}
            onClick={() => {
              setActive(i);
              onChoose(t);
            }}
            className={cn(
              'flex min-h-11 min-w-0 cursor-pointer flex-col overflow-hidden bg-[var(--ds-surface-soft)] hover:bg-[var(--ds-hover)] aria-selected:border-[var(--ds-ink)] aria-selected:bg-[var(--ds-active)]',
              RADIUS_CONTROL,
              HAIRLINE,
              FOCUS_RING
            )}
          >
            <span className={cn('relative block aspect-square w-full overflow-hidden', ART_SCOPE, ART_PLACEHOLDER)}>
              {src ? <img src={src} alt={t.alt} loading="lazy" decoding="async" draggable={false} className="h-full w-full object-cover" /> : <span className="studio-shimmer block h-full w-full" />}
            </span>
            <span className={cn('truncate px-2 py-1 text-[12px]', MUTED)} aria-hidden>
              {t.label}
            </span>
          </div>
        );
      })}
    </div>
  );
};

// ── One picture's actions (a menu) ────────────────────────────────────────────────────────────────────────────

// The row's shape without an ink, so each row CHOOSES one (cn joins, it does not merge two text colours).
const MENU_ROW = cn('flex min-h-11 w-full items-center gap-2 px-3 py-2 text-start text-[13.5px] hover:bg-[var(--ds-hover)] focus-visible:bg-[var(--ds-hover)] disabled:opacity-50', RADIUS_CONTROL, FOCUS_RING);
const MENU_ITEM = cn(MENU_ROW, INK);

const TileMenu: React.FC<{
  tile: SourceTile;
  doc: ComicDoc | null;
  busy: boolean;
  onUse(to: AdoptTarget): void;
  onClose(): void;
}> = ({ tile, doc, busy, onUse, onClose }) => {
  const [sub, setSub] = useState<'character' | 'place' | null>(null);
  const first = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const { characters, places } = targetsOf(doc);
  useEffect(() => {
    first.current?.focus({ preventScroll: true });
  }, [sub]);
  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      if (sub) setSub(null);
      else onClose();
      return;
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const items = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not([disabled])'));
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    const next = e.key === 'ArrowDown' ? (at + 1) % items.length : (at - 1 + items.length) % items.length;
    e.preventDefault();
    items[next]?.focus();
  };
  const list = sub === 'character' ? characters : sub === 'place' ? places : [];
  return (
    <div role="menu" id={menuId} aria-label={`${tile.label}: what to do`} onKeyDown={onKeyDown} className={cn('flex flex-col gap-0.5 p-1', HAIRLINE, RADIUS_CONTROL)} data-slot="source-menu">
      {!sub ? (
        <>
          <button ref={first} type="button" role="menuitem" className={MENU_ITEM} disabled={busy} onClick={() => onUse({ kind: 'style' })}>
            {SOURCE_COPY.useAsLook}
          </button>
          <button type="button" role="menuitem" aria-haspopup="menu" className={MENU_ITEM} disabled={busy} onClick={() => setSub('character')}>
            <span className="flex-1">{SOURCE_COPY.useForCharacter}</span>
            <ChevronRight className="size-4 rtl:rotate-180" aria-hidden />
          </button>
          <button type="button" role="menuitem" aria-haspopup="menu" className={MENU_ITEM} disabled={busy} onClick={() => setSub('place')}>
            <span className="flex-1">{SOURCE_COPY.useForPlace}</span>
            <ChevronRight className="size-4 rtl:rotate-180" aria-hidden />
          </button>
        </>
      ) : (
        <>
          <button ref={first} type="button" role="menuitem" className={cn(MENU_ROW, MUTED)} onClick={() => setSub(null)}>
            <ArrowLeft className="size-4 rtl:rotate-180" aria-hidden />
            {sub === 'character' ? SOURCE_COPY.useForCharacter : SOURCE_COPY.useForPlace}
          </button>
          {list.length ? (
            list.map((t) => (
              <button key={t.id} type="button" role="menuitem" className={MENU_ITEM} disabled={busy} onClick={() => onUse(t)}>
                {t.name}
              </button>
            ))
          ) : (
            <p className={cn('m-0 px-3 py-2 text-[12.5px]', MUTED)}>{sub === 'character' ? SOURCE_COPY.noCharacters : SOURCE_COPY.noPlaces}</p>
          )}
        </>
      )}
    </div>
  );
};

// ── The sheet ─────────────────────────────────────────────────────────────────────────────────────────────────

export const SourceSheet: React.FC<SourceSheetProps> = ({ open, onClose, studio, anchorRef, clearOfRef, onPickFiles, initialTab = 'comics', comics: given, loaders: injected, inline, openComicId }) => {
  const ff = useFormFactor();
  const loaders = useMemo(() => ({ ...DEFAULT_LOADERS, ...injected }), [injected]);
  const projects = useSourceProjects();
  const doc = studio.doc;
  const comics = useMemo(() => (given ? [...given] : comicsForSheet(projects, doc?.id)), [given, projects, doc?.id]);
  const [tab, setTab] = useState<SourceTabId>(initialTab);
  const [comic, setComic] = useState<ComicState>({ status: 'idle' });
  const [images, setImages] = useState<ImagesState>({ status: 'idle' });
  const [live, setLive] = useState('');
  const [chosen, setChosen] = useState<SourceTile | null>(null);
  const [backTo, setBackTo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<Refused | null>(null);
  const adopter = useAdopt(studio);
  const menuIdBase = useId();
  const abort = useRef<AbortController | null>(null);
  const mounted = useRef(true);
  useEffect(
    () => () => {
      mounted.current = false;
      abort.current?.abort();
    },
    []
  );

  const phone = ff.widthClass === 'compact' || ff.heightClass === 'compact';
  const twoPanes = !phone;
  // A tab's own grid: 2 on a phone, 3 on its side or a tablet, 4 on a desktop; the open comic's pane beside the covers: 3.
  const tabCols = sheetColumnsFor(ff);
  const paneCols: 2 | 3 = twoPanes ? 3 : tabCols === 2 ? 2 : 3;

  const openComic = useCallback(
    async (c: SheetComic) => {
      abort.current?.abort();
      const ctl = new AbortController();
      abort.current = ctl;
      setChosen(null);
      setRefused(null);
      setComic({ status: 'loading', comic: c });
      setLive(SOURCE_COPY.loadingComic(c.title));
      try {
        const res = await loaders.loadComic(c.id, ctl.signal);
        if (ctl.signal.aborted || !mounted.current) return;
        const tiles = comicTiles(res.doc, c.id);
        const urls = { ...res.urls };
        const missing = tiles.map((t) => t.path).filter((p): p is string => !!p && !urls[p]);
        if (missing.length) Object.assign(urls, await loaders.sign(c.id, missing).catch(() => ({})));
        if (ctl.signal.aborted || !mounted.current) return;
        setComic({ status: 'ready', comic: c, tiles, urls });
        setLive(tiles.length ? SOURCE_COPY.loadedComic(tiles.length, c.title) : SOURCE_COPY.noPictures);
      } catch {
        if (ctl.signal.aborted || !mounted.current) return;
        setComic({ status: 'failed', comic: c });
        setLive(SOURCE_COPY.comicFailed);
      }
    },
    [loaders]
  );

  const openImages = useCallback(async () => {
    setImages({ status: 'loading' });
    setLive(SOURCE_COPY.loadingImages);
    try {
      const tiles = imageTiles(await loaders.loadImages());
      if (!mounted.current) return;
      setImages({ status: 'ready', tiles });
      setLive(tiles.length ? SOURCE_COPY.loadedImages(tiles.length) : SOURCE_COPY.noImages);
    } catch {
      if (!mounted.current) return;
      setImages({ status: 'failed' });
      setLive(SOURCE_COPY.imagesFailed);
    }
  }, [loaders]);

  const selectTab = (next: string) => {
    const id = next as SourceTabId;
    setTab(id);
    setChosen(null);
    setRefused(null);
    // My images is read the first time it is opened (a tap), never before.
    if (id === 'images' && images.status === 'idle') void openImages();
  };
  // Opened on My images: read it then.
  useEffect(() => {
    if ((open || inline) && tab === 'images' && images.status === 'idle') void openImages();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, inline]);

  // Closing the sheet puts away an open menu or a refusal (the tab and the open comic stay for next time).
  useEffect(() => {
    if (open || inline) return;
    setChosen(null);
    setRefused(null);
  }, [open, inline]);

  useEffect(() => {
    const first = openComicId ? comics.find((c) => c.id === openComicId) : undefined;
    if (first) void openComic(first);
    // Once, on mount: the demo's comic.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // This comic's drawn pictures (pages, sheets, cover, boards): its uploads are already its own references.
  const thisTiles = useMemo(() => (doc ? comicTiles(doc, doc.id).filter((t) => t.kind !== 'upload') : []), [doc]);

  const whereFor = (): AdoptWhere => (tab === 'comics' && comic.status === 'ready' ? { kind: 'comic', title: comic.comic.title } : tab === 'images' ? { kind: 'image' } : { kind: 'this' });

  const use = async (tile: SourceTile, to: AdoptTarget) => {
    if (busy) return;
    setBusy(true);
    setRefused(null);
    setLive(SOURCE_COPY.adding);
    try {
      const out = await adopter.adopt({ itemId: tile.itemId, label: tile.label }, ownerOf(to), whereFor());
      if (!mounted.current) return;
      if (out.ok) {
        setChosen(null);
        setLive('');
        onClose();
      } else if ('words' in out) {
        setRefused({ itemId: tile.itemId, words: out.words, from: out.from });
        setLive(out.words);
      } else {
        setLive('');
      }
    } finally {
      if (mounted.current) setBusy(false);
    }
  };

  const srcOfComic = (t: SourceTile) => (comic.status === 'ready' && t.path ? comic.urls[t.path] : undefined);
  const srcOfThis = (t: SourceTile) => (t.path ? studio.urlFor(t.path, { width: 240 }) : undefined);
  const srcOfImage = (t: SourceTile) => t.url;

  const choose = (t: SourceTile) => {
    setRefused(null);
    setBackTo(null);
    setChosen((c) => (c?.itemId === t.itemId ? null : t));
  };
  const closeMenu = () => {
    const id = chosen?.itemId ?? null;
    setChosen(null);
    setBackTo(id);
  };

  /** The open picture's menu, or the note a refusal left, under the grid. */
  const actionsFor = (tile: SourceTile | null) => {
    if (refused && (!tile || tile.itemId === refused.itemId)) {
      const note = adopter.noteFor(refused.itemId, refused.from);
      return note ? (
        <BlockedImageNote note={note} studio={studio} bare className="mt-3" />
      ) : (
        <p className={cn('m-0 mt-3 text-[13px]', INK, WRAP_TEXT)}>{refused.words}</p>
      );
    }
    if (!tile) return null;
    return (
      <div className="mt-3">
        <TileMenu tile={tile} doc={doc} busy={busy} onUse={(to) => void use(tile, to)} onClose={closeMenu} />
      </div>
    );
  };

  const grid = (tiles: readonly SourceTile[], srcOf: (t: SourceTile) => string | undefined, label: string, cols: 2 | 3 | 4) => (
    <>
      <PictureGrid tiles={tiles} srcOf={srcOf} cols={cols} label={label} chosen={chosen?.itemId ?? null} onChoose={choose} focusItem={backTo} />
      {actionsFor(chosen && tiles.some((t) => t.itemId === chosen.itemId) ? chosen : null)}
    </>
  );

  const comicPane = (() => {
    switch (comic.status) {
      case 'idle':
        return null;
      case 'loading':
        return (
          <div className={cn('grid gap-2', COLS[paneCols])} aria-hidden data-slot="source-loading">
            {Array.from({ length: paneCols * 2 }, (_, i) => (
              <span key={i} className={cn('studio-shimmer block aspect-square', RADIUS_CONTROL)} />
            ))}
          </div>
        );
      case 'failed':
        return (
          <div className="flex flex-col items-start gap-2 py-4">
            <p className={cn('m-0 text-[13px]', INK)}>{SOURCE_COPY.comicFailed}</p>
            <Button variant="outline" size="sm" className="min-h-11" onClick={() => void openComic(comic.comic)}>
              {SOURCE_COPY.tryAgain}
            </Button>
          </div>
        );
      case 'ready':
        return comic.tiles.length ? grid(comic.tiles, srcOfComic, SOURCE_COPY.loadedComic(comic.tiles.length, comic.comic.title), paneCols) : <EmptyLine title={SOURCE_COPY.noPictures} />;
    }
  })();

  const backButton =
    !twoPanes && comic.status !== 'idle' ? (
      <Button variant="ghost" size="sm" className="mb-2 min-h-11" onClick={() => setComic({ status: 'idle' })}>
        <ArrowLeft className="rtl:rotate-180" aria-hidden />
        {SOURCE_COPY.allComics}
      </Button>
    ) : null;

  const body = (
    <div className="flex min-h-0 min-w-0 flex-col gap-3 p-3" data-slot="source-sheet" data-panes={twoPanes ? 2 : 1} data-cols={tabCols}>
      <Tabs value={tab} onValueChange={selectTab}>
        <TabsList label={SOURCE_COPY.title} fullWidth className="overflow-x-auto">
          {SOURCE_TABS.map((t) => (
            // Four tabs share the row; a label may take two lines at 320 but never less than its longest word (min-w-min), and
            // past that the row scrolls sideways.
            <TabsTrigger key={t.id} value={t.id} className="min-h-11 min-w-min text-center leading-tight">
              {t.label}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="files" className="pt-3 focus-visible:outline-none">
          <div className="flex flex-col items-start gap-2">
            <p className={cn('m-0 text-[13px]', MUTED)}>{onPickFiles ? SOURCE_COPY.filesLead : SOURCE_COPY.filesNone}</p>
            {onPickFiles && (
              <Button
                variant="outline"
                className="min-h-11"
                onClick={() => {
                  onClose();
                  onPickFiles();
                }}
              >
                <Camera aria-hidden />
                {SOURCE_COPY.filesButton}
              </Button>
            )}
          </div>
        </TabsContent>
        <TabsContent value="comics" className="pt-3 focus-visible:outline-none">
          {twoPanes && comics.length ? (
            <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)] gap-3" data-slot="source-panes">
              <div className="max-h-[min(60vh,32rem)] min-w-0 overflow-y-auto">
                <MyComicsGrid comics={comics} cols={2} onOpen={(c) => void openComic(c)} opening={comic.status === 'loading' ? comic.comic.id : null} current={comic.status === 'idle' ? null : comic.comic.id} />
              </div>
              <div className="max-h-[min(60vh,32rem)] min-w-0 overflow-y-auto">{comicPane ?? <EmptyLine title={SOURCE_COPY.comicList} />}</div>
            </div>
          ) : comic.status === 'idle' || !comics.length ? (
            // No other comics: one empty state across the tab (two panes would say it twice).
            <MyComicsGrid comics={comics} cols={tabCols} onOpen={(c) => void openComic(c)} />
          ) : (
            <div className="min-w-0">
              {backButton}
              {comic.status !== 'loading' && <p className={cn('m-0 mb-2', OVERLINE)}>{comic.comic.title}</p>}
              {comicPane}
            </div>
          )}
        </TabsContent>
        <TabsContent value="images" className="pt-3 focus-visible:outline-none">
          {images.status === 'loading' || images.status === 'idle' ? (
            <div className={cn('grid gap-2', COLS[tabCols])} aria-hidden data-slot="source-loading">
              {Array.from({ length: tabCols * 2 }, (_, i) => (
                <span key={i} className={cn('studio-shimmer block aspect-square', RADIUS_CONTROL)} />
              ))}
            </div>
          ) : images.status === 'failed' ? (
            <div className="flex flex-col items-start gap-2 py-4">
              <p className={cn('m-0 text-[13px]', INK)}>{SOURCE_COPY.imagesFailed}</p>
              <Button variant="outline" size="sm" className="min-h-11" onClick={() => void openImages()}>
                {SOURCE_COPY.tryAgain}
              </Button>
            </div>
          ) : images.tiles.length ? (
            grid(images.tiles, srcOfImage, SOURCE_COPY.loadedImages(images.tiles.length), tabCols)
          ) : (
            <EmptyLine title={SOURCE_COPY.noImages} detail={SOURCE_COPY.noImagesDetail} />
          )}
        </TabsContent>
        <TabsContent value="this" className="pt-3 focus-visible:outline-none">
          {thisTiles.length ? grid(thisTiles, srcOfThis, SOURCE_COPY.pictureList, tabCols) : <EmptyLine title={SOURCE_COPY.noThis} />}
        </TabsContent>
      </Tabs>
      <p className="sr-only" role="status" aria-live="polite" data-slot="source-live">
        {live}
      </p>
    </div>
  );

  if (inline) {
    const headId = `${menuIdBase}-title`;
    return (
      <section aria-labelledby={headId} className={cn('min-w-0 bg-[var(--ds-surface)]', HAIRLINE, RADIUS_PANEL)} data-slot="source-inline">
        <h3 id={headId} className={cn('m-0 px-3 pt-3 text-[15px] font-semibold', INK)}>
          {SOURCE_COPY.title}
        </h3>
        {body}
        {adopter.toast}
      </section>
    );
  }

  return (
    <>
      <AdaptiveSheet
        open={open}
        onClose={onClose}
        label={SOURCE_COPY.title}
        title={SOURCE_COPY.title}
        anchorRef={anchorRef}
        clearOfRef={clearOfRef}
        placement={clearOfRef ? 'above' : 'below'}
        detents={['full']}
        modal
        className="w-[min(44rem,calc(100vw-2rem))]"
      >
        {body}
      </AdaptiveSheet>
      {adopter.toast}
    </>
  );
};

/** The button that opens the sheet (the Your drawings tile, the Look card's strip, the Style panel). */
export const SourceOpener: React.FC<{ onOpen(): void; className?: string; compact?: boolean } & { buttonRef?: React.Ref<HTMLButtonElement> }> = ({ onOpen, className, compact, buttonRef }) => (
  <Button ref={buttonRef} variant="ghost" size={compact ? 'sm' : 'default'} className={cn('min-h-11', className)} onClick={onOpen} data-source-open="">
    <Images aria-hidden />
    {SOURCE_COPY.open}
  </Button>
);
