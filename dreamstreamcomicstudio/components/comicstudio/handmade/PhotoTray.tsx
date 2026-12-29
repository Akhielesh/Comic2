// The Photos step: the ways to bring photos (the camera, the photo library; on a desktop also a drop stage, a folder
// and paste, with a link to open the comic on the phone) and the tray of tiles. The camera is the phone's own camera
// (`capture="environment"`): after each photo the button offers the next one at once, until the family taps Done. Inside
// the iPhone app the same buttons open the app's own camera (with Scan pages) and photo picker (bookPhotos.ts).

import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { useReducedMotion } from '../../ds/useReducedMotion';
import { Camera, FolderOpen, ImagePlus, Link2 } from 'lucide-react';
import { RASTER_ACCEPT_ATTR } from '../refs/downscale';
import { Button } from '../../ds/Button';
import { FOCUS_RING, MUTED, RADIUS_PANEL } from '../../chat/studioDesign';
import { cn } from '../../../lib/utils';
import { MESSAGES, type ProblemAction, type TileView } from './handmadeModel';
import { PhotoTile, type TileReadView } from './PhotoTile';
import { pickBookPhotos } from './bookPhotos';
import { PendingMediaRow } from '../media/PendingMediaRow';
import { pendingMediaPlace, pickRefusedLine } from '../../../services/appBridge';

export interface PhotoTrayProps {
  tiles: TileView[];
  room: number;
  /** A desktop (fine pointer, wide): drop stage, folder, paste, Copy link. */
  desktop: boolean;
  comicUrl: string;
  /** A line under the tiles (the "No cover?" hint), or null. */
  notice?: string | null;
  /** The photos of the book were removed: said in place of the pages' tiles. */
  removed?: boolean;
  urlFor(path: string | undefined, width?: number): string | undefined;
  onFiles(files: File[]): void;
  /** A young creator's words for the photos the iPhone app still holds. */
  young?: boolean;
  /** The bench's line: why photos from the iPhone app did not come along, or null to clear it. */
  onLine(line: string | null): void;
  onProblem(tile: TileView, action: ProblemAction): void;
  onMenu(tile: TileView, action: 'rotate' | 'corners' | 'retake' | 'cover' | 'remove'): void;
  onMove(tile: TileView, dir: -1 | 1): void;
  /** The Read step: each tile's read layer (the ways to add photos stay away while the book is read). */
  readOf?: (tile: TileView) => TileReadView | undefined;
  /** Hide the ways to add photos (the Read step shows the tray only). */
  trayOnly?: boolean;
}

/** What the Photos step says once the photos of the book were removed (Comic settings). */
export const PHOTOS_REMOVED_NOTE = 'The photos of the book were removed. The cover, the drawings the cast uses and every word are kept; the pages can’t be photographed again here.';

/** A paste meant for something else: a field took it already, or it is going into a field or editable text. */
const pasteIsElsewhere = (e: ClipboardEvent): boolean => {
  if (e.defaultPrevented) return true;
  const t = e.target;
  if (!(t instanceof HTMLElement)) return false;
  return t.isContentEditable || t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || !!t.closest('[contenteditable="true"]');
};

const imagesOf = (list: FileList | File[] | null | undefined): File[] => [...(list || [])].filter((f) => !f.type || f.type.startsWith('image/') || /\.(jpe?g|png|webp|gif|avif|heic|heif)$/i.test(f.name));

/** A token's duration in ms (e.g. --ds-motion-enter), read once per shuffle; 0 when unknown. */
const tokenMs = (name: string): number => {
  if (typeof window === 'undefined' || typeof getComputedStyle !== 'function') return 0;
  const raw = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const n = parseFloat(raw);
  return Number.isFinite(n) ? (raw.endsWith('ms') ? n : n * 1000) : 0;
};

/**
 * The tiles glide to their new places when the order changes (the read puts them in story order): each tile starts
 * where it was and moves on --ds-motion-enter (FLIP). Where it was is measured again whenever the tray changes size (a
 * page's words typing in make its row taller), so a tile never jumps first. Under reduced motion they are simply in
 * their places.
 */
function useShuffle(list: React.RefObject<HTMLUListElement | null>, order: string) {
  const reduced = useReducedMotion();
  const last = useRef(new Map<string, DOMRect>());
  const measure = (el: HTMLElement) => new Map([...el.querySelectorAll<HTMLElement>('[data-tile-key]')].map((it) => [it.dataset.tileKey!, it.getBoundingClientRect()]));
  useEffect(() => {
    const el = list.current;
    if (!el || typeof ResizeObserver !== 'function') return undefined;
    const ro = new ResizeObserver(() => {
      last.current = measure(el);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [list]);
  useLayoutEffect(() => {
    const el = list.current;
    if (!el) return;
    const items = [...el.querySelectorAll<HTMLElement>('[data-tile-key]')];
    const before = last.current;
    const now = measure(el);
    last.current = now;
    if (reduced || !before.size) return;
    const ms = tokenMs('--ds-motion-enter');
    if (!ms) return;
    const easing = getComputedStyle(document.documentElement).getPropertyValue('--ds-ease-enter').trim() || 'ease-out';
    for (const it of items) {
      const was = before.get(it.dataset.tileKey!);
      const is = now.get(it.dataset.tileKey!);
      if (!was || !is || typeof it.animate !== 'function') continue;
      const dx = was.left - is.left;
      const dy = was.top - is.top;
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue;
      it.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration: ms, easing });
    }
  }, [order, reduced, list]);
}

export function PhotoTray({ tiles, room, desktop, comicUrl, notice, removed, urlFor, young, onFiles, onLine, onProblem, onMenu, onMove, readOf, trayOnly }: PhotoTrayProps) {
  const grid = useRef<HTMLUListElement>(null);
  useShuffle(grid, tiles.map((t) => t.key).join('|'));
  const camera = useRef<HTMLInputElement>(null);
  const library = useRef<HTMLInputElement>(null);
  const folder = useRef<HTMLInputElement>(null);
  const nextShot = useRef<HTMLButtonElement>(null);
  const [shots, setShots] = useState(0);
  const [over, setOver] = useState(false);
  const [copied, setCopied] = useState(false);
  const helpId = useId();
  const full = room <= 0;

  // Paste (desktop): images on the clipboard join the book, unless they were pasted into a field (the composer beside
  // the bench takes its own pastes).
  useEffect(() => {
    if (!desktop || trayOnly) return undefined;
    const onPaste = (e: ClipboardEvent) => {
      if (pasteIsElsewhere(e)) return;
      const files = imagesOf([...(e.clipboardData?.files || [])]);
      if (files.length) {
        e.preventDefault();
        onFiles(files);
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [desktop, onFiles, trayOnly]);

  const take = (list: FileList | File[] | null, fromCamera = false) => {
    const files = imagesOf(list);
    if (files.length) onFiles(files);
    if (fromCamera && files.length) {
      setShots((n) => n + files.length);
      // The camera closed: the next photo is one tap away.
      requestAnimationFrame(() => nextShot.current?.focus());
    }
  };
  const choose = (source: 'library' | 'camera') =>
    pickBookPhotos({ source, max: room, openInput: () => (source === 'camera' ? camera : library).current?.click(), onFiles: (files) => take(files, source === 'camera'), onLine });

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <input ref={camera} type="file" accept={RASTER_ACCEPT_ATTR} capture="environment" className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => { take(e.target.files, true); e.target.value = ''; }} />
      <input ref={library} type="file" accept={RASTER_ACCEPT_ATTR} multiple className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => { take(e.target.files); e.target.value = ''; }} />
      <input
        ref={folder}
        type="file"
        multiple
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        {...({ webkitdirectory: '' } as Record<string, string>)}
        onChange={(e) => {
          take(e.target.files);
          e.target.value = '';
        }}
      />
      {/* Photos picked for this book that the iPhone app still holds after a quiet reload (bridge v2 pendingMedia). Ones
          picked elsewhere, or for a place this tab cannot tell, are never offered as pages of the book. */}
      {!trayOnly && pendingMediaPlace() === 'book' && (
        <PendingMediaRow
          place="book"
          words={young ? 'young' : 'photos'}
          returnFocusRef={nextShot}
          room={room}
          onNotice={onLine}
          onPicked={(picked) => {
            onLine(pickRefusedLine(picked.refused));
            take(picked.files);
          }}
        />
      )}
      {!trayOnly && (
      <div
        className={cn(
          'flex flex-col gap-3 border border-dashed border-[var(--ds-hairline)] p-4',
          RADIUS_PANEL,
          desktop && over && 'border-[var(--ds-ink)] bg-[var(--ds-hover)]'
        )}
        onDragOver={(e) => {
          if (!desktop) return;
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          if (!desktop) return;
          e.preventDefault();
          setOver(false);
          take(e.dataTransfer?.files || null);
        }}
      >
        {desktop && <p className="m-0 text-[15px] font-medium text-[var(--ds-ink)]">Drop photos of the book here</p>}
        <p id={helpId} className={cn('m-0 text-[13px] leading-5', MUTED)}>
          {full ? MESSAGES.limit : MESSAGES.coach}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button ref={nextShot} disabled={full} onClick={() => choose('camera')} aria-describedby={helpId}>
            <Camera aria-hidden />
            {shots ? 'Take the next photo' : 'Take photos'}
          </Button>
          <Button variant="outline" disabled={full} onClick={() => choose('library')}>
            <ImagePlus aria-hidden />
            Choose photos
          </Button>
          {desktop && (
            <Button variant="ghost" disabled={full} onClick={() => folder.current?.click()}>
              <FolderOpen aria-hidden />
              Choose a folder
            </Button>
          )}
        </div>
        {desktop && (
          <p className={cn('m-0 flex flex-wrap items-center gap-2 text-[13px] leading-5', MUTED)}>
            Photos on your phone? Open this comic there.
            <button
              type="button"
              className={cn('inline-flex min-h-11 items-center gap-1.5 rounded-[var(--ds-radius-control)] px-2 font-medium text-[var(--ds-ink)] hover:bg-[var(--ds-hover)]', FOCUS_RING)}
              onClick={() => {
                void navigator.clipboard?.writeText(comicUrl).then(
                  () => setCopied(true),
                  () => setCopied(false)
                );
              }}
            >
              <Link2 className="size-4" aria-hidden />
              {copied ? 'Link copied' : 'Copy link'}
            </button>
            <span className="sr-only" aria-live="polite">
              {copied ? 'Link copied' : ''}
            </span>
          </p>
        )}
      </div>
      )}
      {tiles.length > 0 && (
        <ul ref={grid} role="list" aria-label="Photos of the book" className="m-0 grid list-none grid-cols-2 gap-x-3 gap-y-4 p-0 sm:grid-cols-3 lg:grid-cols-4">
          {tiles.map((tile) => (
            <PhotoTile key={tile.key} tile={tile} urlFor={urlFor} onProblem={onProblem} onMenu={onMenu} onMove={onMove} read={readOf?.(tile)} />
          ))}
        </ul>
      )}
      {removed && (
        <p data-slot="handmade-removed" className="m-0 text-[13px] leading-5 text-[var(--ds-ink)]" role="note">
          {PHOTOS_REMOVED_NOTE}
        </p>
      )}
      {notice && !removed && (
        <p data-slot="handmade-notice" className={cn('m-0 text-[13px] leading-5', MUTED)}>
          {notice} <span className="text-[var(--ds-ink)]">Choose “Make this the cover” on any photo.</span>
        </p>
      )}
    </div>
  );
}
