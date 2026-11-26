// The Photos step: the ways to bring photos (the camera, the photo library; on a desktop also a drop stage, a folder
// and paste, with a link to open the comic on the phone) and the tray of tiles. The camera is the phone's own camera
// (`capture="environment"`): after each photo the button offers the next one at once, until the family taps Done.

import React, { useEffect, useId, useRef, useState } from 'react';
import { Camera, FolderOpen, ImagePlus, Link2 } from 'lucide-react';
import { RASTER_ACCEPT_ATTR } from '../refs/downscale';
import { Button } from '../../ds/Button';
import { FOCUS_RING, MUTED, RADIUS_PANEL } from '../../chat/studioDesign';
import { cn } from '../../../lib/utils';
import { MESSAGES, type ProblemAction, type TileView } from './handmadeModel';
import { PhotoTile } from './PhotoTile';

export interface PhotoTrayProps {
  tiles: TileView[];
  room: number;
  /** A desktop (fine pointer, wide): drop stage, folder, paste, Copy link. */
  desktop: boolean;
  comicUrl: string;
  /** A line under the tiles (the "No cover?" hint), or null. */
  notice?: string | null;
  urlFor(path: string | undefined, width?: number): string | undefined;
  onFiles(files: File[]): void;
  onProblem(tile: TileView, action: ProblemAction): void;
  onMenu(tile: TileView, action: 'rotate' | 'corners' | 'retake' | 'cover' | 'remove'): void;
  onMove(tile: TileView, dir: -1 | 1): void;
}

/** A paste meant for something else: a field took it already, or it is going into a field or editable text. */
const pasteIsElsewhere = (e: ClipboardEvent): boolean => {
  if (e.defaultPrevented) return true;
  const t = e.target;
  if (!(t instanceof HTMLElement)) return false;
  return t.isContentEditable || t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || !!t.closest('[contenteditable="true"]');
};

const imagesOf = (list: FileList | File[] | null | undefined): File[] => [...(list || [])].filter((f) => !f.type || f.type.startsWith('image/') || /\.(jpe?g|png|webp|gif|avif|heic|heif)$/i.test(f.name));

export function PhotoTray({ tiles, room, desktop, comicUrl, notice, urlFor, onFiles, onProblem, onMenu, onMove }: PhotoTrayProps) {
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
    if (!desktop) return undefined;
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
  }, [desktop, onFiles]);

  const take = (list: FileList | null, fromCamera = false) => {
    const files = imagesOf(list);
    if (files.length) onFiles(files);
    if (fromCamera && files.length) {
      setShots((n) => n + files.length);
      // The camera closed: the next photo is one tap away.
      requestAnimationFrame(() => nextShot.current?.focus());
    }
  };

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
          <Button ref={nextShot} disabled={full} onClick={() => camera.current?.click()} aria-describedby={helpId}>
            <Camera aria-hidden />
            {shots ? 'Take the next photo' : 'Take photos'}
          </Button>
          <Button variant="outline" disabled={full} onClick={() => library.current?.click()}>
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
      {tiles.length > 0 && (
        <ul role="list" aria-label="Photos of the book" className="m-0 grid list-none grid-cols-2 gap-x-3 gap-y-4 p-0 sm:grid-cols-3 lg:grid-cols-4">
          {tiles.map((tile) => (
            <PhotoTile key={tile.key} tile={tile} urlFor={urlFor} onProblem={onProblem} onMenu={onMenu} onMove={onMove} />
          ))}
        </ul>
      )}
      {notice && (
        <p data-slot="handmade-notice" className={cn('m-0 text-[13px] leading-5', MUTED)}>
          {notice} <span className="text-[var(--ds-ink)]">Choose “Make this the cover” on any photo.</span>
        </p>
      )}
    </div>
  );
}
