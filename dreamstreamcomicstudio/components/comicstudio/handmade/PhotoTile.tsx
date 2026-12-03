// One photo of a handmade book on the Book bench: the page (its stored flat, this device's preview, or the photo
// while it is prepared), a status ring that is always a word plus an icon (Preparing → Uploading → Straightening →
// Ready), the Cover tag, the one problem in words with its choices, and the tile menu (also a long press, or the
// context menu): Rotate, Fix corners, Retake, Make this the cover, Remove. Press and hold Compare to see the photo as
// taken. Alt+Arrow moves the page in the book; Delete asks to remove it. Every Remove of a photo in the book asks
// first (menu, Delete, or a problem's own Remove): it cannot be undone.
//
// The page lifts out of the photo: the cleaned page starts where its corners sit in the photo (a CSS matrix3d of the
// same homography) and settles upright on --ds-motion-enter; under reduced motion it cross-fades in (opacity 0 → 1 on
// the same token, after the same two frames).

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AlertCircle, Check, CornerDownRight, Crop, Eye, ImageOff, Loader2, MoreHorizontal, RotateCw, Camera, Star, Trash2 } from 'lucide-react';
import { currentFlat } from '../../../shared/comic/handmade/book';
import { cssMatrix3d } from '../../../shared/comic/handmade/geometry';
import type { Box1000, Pt } from '../../../shared/comic/handmade/types';
import { Button } from '../../ds/Button';
import { IconButton } from '../../ds/IconButton';
import { Menu, MenuContent, MenuItem, MenuTrigger } from '../../ds/Menu';
import { useReducedMotion } from '../../ds/useReducedMotion';
import { CHIP, FOCUS_RING, MUTED, RADIUS_CONTROL } from '../../chat/studioDesign';
import { cn } from '../../../lib/utils';
import type { ProblemAction, TileView } from './handmadeModel';
import type { TileRead } from './readModel';
import { TypedWords } from './TypedWords';

/** What the Read step shows on a tile: the scan line while it is read, its words, a failure, the cover's figures. */
export interface TileReadView extends TileRead {
  /** The read is running on the server right now. */
  reading: boolean;
  /** "Read this page · ≈0.1%" for a failed or changed page. */
  again?: { label: string; onRead(): void };
  /** A failed read offers Retake (not the cover's: it is read again as it is). */
  retake?: boolean;
  /** The cover: boxes of what was found on it, and the words for them. */
  traced?: { boxes: Box1000[]; found: string };
}

export interface PhotoTileProps {
  tile: TileView;
  /** Signed URL of a stored image (flat or original). */
  urlFor(path: string | undefined, width?: number): string | undefined;
  onProblem(tile: TileView, action: ProblemAction): void;
  onMenu(tile: TileView, action: 'rotate' | 'corners' | 'retake' | 'cover' | 'remove'): void;
  onMove(tile: TileView, dir: -1 | 1): void;
  /** The Read step's layer (absent on the Photos step). */
  read?: TileReadView;
}

/** The figures and things found on the cover, traced (SVG; the shared .ds-draw stroke animation, still under reduced motion). */
function Traced({ boxes }: { boxes: Box1000[] }) {
  // pathLength matches the shared stroke's dash length (--ds-draw-length, 24): each box draws in as one stroke.
  return (
    <svg viewBox="0 0 1000 1000" preserveAspectRatio="none" className="ds-draw pointer-events-none absolute inset-0 size-full" aria-hidden>
      {boxes.map(([x, y, w, h], i) => (
        <path key={i} d={`M${x} ${y}h${w}v${h}h${-w}z`} pathLength={24} fill="none" stroke="var(--ds-ink)" strokeWidth={6} strokeLinejoin="round" vectorEffect="non-scaling-stroke" opacity={0.7} />
      ))}
    </svg>
  );
}

const STATUS_ICON = {
  preparing: Loader2,
  uploading: Loader2,
  straightening: Loader2,
  ready: Check,
  failed: AlertCircle
} as const;

/** A ring of progress (ink on the well) with the word beside it. */
function StatusRing({ tile }: { tile: TileView }) {
  const Icon = STATUS_ICON[tile.status];
  const spin = tile.status !== 'ready' && tile.status !== 'failed';
  const value = tile.progress;
  const r = 7;
  const c = 2 * Math.PI * r;
  return (
    <span data-slot="tile-status" className={cn('inline-flex min-w-0 items-center gap-1.5 text-[12px] font-medium leading-4', tile.status === 'failed' ? 'text-[var(--ds-ink)]' : MUTED)}>
      {typeof value === 'number' ? (
        <svg viewBox="0 0 18 18" className="size-4 shrink-0 -rotate-90" aria-hidden>
          <circle cx="9" cy="9" r={r} fill="none" stroke="var(--ds-hairline)" strokeWidth="2" />
          <circle cx="9" cy="9" r={r} fill="none" stroke="currentColor" strokeWidth="2" strokeDasharray={c} strokeDashoffset={c * (1 - value)} strokeLinecap="round" />
        </svg>
      ) : (
        <Icon className={cn('size-4 shrink-0', spin && 'animate-spin motion-reduce:animate-none')} aria-hidden />
      )}
      <span className="truncate">{tile.statusLabel}</span>
    </span>
  );
}

/** The page lifting out of the photo, once, when this device's preview arrives. */
function LiftedPage({ src, quad, alt }: { src: string; quad?: [Pt, Pt, Pt, Pt]; alt: string }) {
  const box = useRef<HTMLImageElement>(null);
  const reduced = useReducedMotion();
  const [settled, setSettled] = useState(false);
  const [from, setFrom] = useState<string | null>(null);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || !quad || reduced) return;
    const { width: w, height: h } = el.getBoundingClientRect();
    if (!w || !h) return;
    setFrom(cssMatrix3d(w, h, quad.map(([x, y]) => [x * w, y * h] as Pt)));
  }, [quad, reduced]);
  useEffect(() => {
    if (!reduced && !from) return undefined;
    // Two frames: the page is painted where it lies in the photo (or, under reduced motion, unseen) before it moves.
    let raf = requestAnimationFrame(() => {
      raf = requestAnimationFrame(() => setSettled(true));
    });
    return () => cancelAnimationFrame(raf);
  }, [from, reduced]);
  const style: React.CSSProperties = reduced
    ? { transition: 'opacity var(--ds-motion-enter) var(--ds-ease-enter)', opacity: settled ? 1 : 0 }
    : {
        transformOrigin: '0 0',
        transform: !settled && from ? from : 'none',
        // Placed in the photo without a transition, then lifted upright with one.
        transition: settled ? 'transform var(--ds-motion-enter) var(--ds-ease-enter)' : 'none'
      };
  return <img ref={box} src={src} alt={alt} draggable={false} className="absolute inset-0 size-full object-contain" style={style} />;
}

export function PhotoTile({ tile, urlFor, onProblem, onMenu, onMove, read }: PhotoTileProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [comparing, setComparing] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const press = useRef<ReturnType<typeof setTimeout> | null>(null);
  const { photo, local } = tile;
  const flat = currentFlat(photo);
  const flatUrl = flat ? urlFor(flat.path, 360) : undefined;
  const originalUrl = local?.originalUrl ?? (photo?.ref ? urlFor(photo.ref.path, 360) : undefined);
  // A photo used "as it is" never shows the cleaned preview: the photo itself until its own flat lands.
  const asIs = !!photo?.recipe.asIs;
  const previewUrl = asIs ? undefined : local?.previewUrl;
  const shown = comparing ? originalUrl : flatUrl ?? previewUrl ?? (asIs ? originalUrl : undefined);
  const name = tile.pageLabel;
  // A photo whose original was removed can no longer be turned, retaken or re-cleaned.
  const canMenu = !!photo?.ref;

  const startPress = (e: React.PointerEvent) => {
    if (e.pointerType !== 'touch' || !canMenu) return;
    press.current = setTimeout(() => setMenuOpen(true), 500);
  };
  const endPress = () => {
    if (press.current) clearTimeout(press.current);
    press.current = null;
  };
  useEffect(() => endPress, []);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!photo || e.target !== e.currentTarget) return;
    if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowUp')) {
      e.preventDefault();
      onMove(tile, -1);
    } else if (e.altKey && (e.key === 'ArrowRight' || e.key === 'ArrowDown')) {
      e.preventDefault();
      onMove(tile, 1);
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      setConfirmRemove(true);
    }
  };

  return (
    <li
      data-slot="handmade-tile"
      data-tile-key={tile.key}
      data-status={tile.status}
      className="flex min-w-0 flex-col gap-2"
      aria-label={`${name}: ${tile.statusLabel}${tile.problem ? `. ${tile.problem.message}` : ''}`}
    >
      <div
        tabIndex={photo ? 0 : -1}
        onKeyDown={onKeyDown}
        onPointerDown={startPress}
        onPointerUp={endPress}
        onPointerLeave={endPress}
        onContextMenu={(e) => {
          if (!canMenu) return;
          e.preventDefault();
          setMenuOpen(true);
        }}
        aria-roledescription={photo ? 'page photo' : undefined}
        aria-keyshortcuts={photo ? 'Alt+ArrowLeft Alt+ArrowRight Delete' : undefined}
        className={cn('relative block aspect-[3/4] w-full overflow-hidden border border-[var(--ds-hairline)] bg-[var(--ds-well)] touch-manipulation select-none', RADIUS_CONTROL, FOCUS_RING)}
      >
        {shown ? (
          previewUrl && !flatUrl && !comparing && local?.analysis ? (
            <>
              {originalUrl && <img src={originalUrl} alt="" draggable={false} className="absolute inset-0 size-full object-contain opacity-40" />}
              <LiftedPage src={previewUrl} quad={local.analysis.quad} alt={name} />
            </>
          ) : (
            <img src={shown} alt={comparing ? `${name}, as photographed` : name} draggable={false} className="absolute inset-0 size-full object-contain" />
          )
        ) : originalUrl ? (
          <img src={originalUrl} alt={name} draggable={false} className="absolute inset-0 size-full object-contain opacity-70" />
        ) : (
          <span className={cn('absolute inset-0 flex items-center justify-center', MUTED)}>
            <ImageOff className="size-6" aria-hidden />
          </span>
        )}
        {read?.state === 'reading' && <span className="hm-scan" aria-hidden />}
        {read?.traced && read.traced.boxes.length > 0 && <Traced boxes={read.traced.boxes} />}
        {tile.isCover && (
          <span className={cn(CHIP, 'absolute left-1.5 top-1.5 border-[var(--ds-hairline)] bg-[var(--ds-raised)] text-[var(--ds-ink)]')}>
            <Star className="size-3" aria-hidden />
            Cover
          </span>
        )}
        {canMenu && (
          <div className="absolute right-1 top-1">
            <Menu open={menuOpen} onOpenChange={setMenuOpen}>
              <MenuTrigger asChild>
                <IconButton label={`${name} options`} size="sm" variant="secondary" className="bg-[var(--ds-raised)]">
                  <MoreHorizontal />
                </IconButton>
              </MenuTrigger>
              <MenuContent align="end">
                <MenuItem onSelect={() => onMenu(tile, 'rotate')}>
                  <RotateCw aria-hidden />
                  Rotate
                </MenuItem>
                <MenuItem onSelect={() => onMenu(tile, 'corners')}>
                  <Crop aria-hidden />
                  Fix corners
                </MenuItem>
                <MenuItem onSelect={() => onMenu(tile, 'retake')}>
                  <Camera aria-hidden />
                  Retake
                </MenuItem>
                {!tile.isCover && (
                  <MenuItem onSelect={() => onMenu(tile, 'cover')}>
                    <Star aria-hidden />
                    Make this the cover
                  </MenuItem>
                )}
                <MenuItem variant="destructive" onSelect={() => setConfirmRemove(true)}>
                  <Trash2 aria-hidden />
                  Remove
                </MenuItem>
              </MenuContent>
            </Menu>
          </div>
        )}
      </div>
      <div className="flex min-w-0 items-center justify-between gap-2">
        <span className="truncate text-[13px] font-medium text-[var(--ds-ink)]">{tile.pageLabel}</span>
        <StatusRing tile={tile} />
      </div>
      {(flatUrl || previewUrl) && originalUrl && (
        <button
          type="button"
          aria-pressed={comparing}
          className={cn('inline-flex min-h-11 items-center gap-1.5 self-start rounded-[var(--ds-radius-control)] px-2 text-[12px] font-medium text-[var(--ds-muted)] hover:bg-[var(--ds-hover)] hover:text-[var(--ds-ink)] touch-manipulation', FOCUS_RING)}
          onPointerDown={() => setComparing(true)}
          onPointerUp={() => setComparing(false)}
          onPointerLeave={() => setComparing(false)}
          onPointerCancel={() => setComparing(false)}
          onKeyDown={(e) => {
            if (e.key === ' ' || e.key === 'Enter') {
              e.preventDefault();
              setComparing(true);
            }
          }}
          onKeyUp={(e) => {
            if (e.key === ' ' || e.key === 'Enter') setComparing(false);
          }}
          onBlur={() => setComparing(false)}
        >
          <Eye className="size-3.5" aria-hidden />
          Hold to compare
        </button>
      )}
      {read?.traced?.found && <p className={cn('m-0 text-[12px] leading-4', MUTED)}>{read.traced.found}</p>}
      {read?.state === 'reading' && <p className={cn('m-0 text-[12px] leading-4', MUTED)}>Reading…</p>}
      {read?.state === 'read' && read.words && <TypedWords text={read.words} className="m-0 line-clamp-3 text-[12px] leading-4 text-[var(--ds-ink)]" />}
      {read?.state === 'picture' && <p className={cn('m-0 text-[12px] leading-4', MUTED)}>{read.message}</p>}
      {(read?.state === 'failed' || read?.state === 'changed') && read.message && (
        <div data-slot="tile-read-problem" className="flex min-w-0 flex-col gap-1.5">
          <p className="m-0 flex items-start gap-1.5 text-[13px] leading-5 text-[var(--ds-ink)]">
            <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span className="min-w-0">{read.message}</span>
          </p>
          <div className="flex flex-wrap gap-1.5">
            {read.state === 'failed' && read.retake !== false && (
              <Button size="sm" variant="outline" onClick={() => onMenu(tile, 'retake')}>
                Retake
              </Button>
            )}
            {read.again && (
              // The price wraps under a narrow tile (two tiles a row on a phone) instead of running past it.
              <Button size="sm" variant={read.state === 'failed' && read.retake !== false ? 'ghost' : 'outline'} className="h-auto min-h-8 whitespace-normal py-1 text-left" onClick={read.again.onRead}>
                {read.again.label}
              </Button>
            )}
          </div>
        </div>
      )}
      {confirmRemove ? (
        <div role="group" aria-label="Remove this photo?" className="flex flex-wrap items-center gap-2 text-[13px] text-[var(--ds-ink)]">
          <span>Remove this photo?</span>
          <Button size="sm" variant="outline" onClick={() => { setConfirmRemove(false); onMenu(tile, 'remove'); }}>
            Remove
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setConfirmRemove(false)}>
            Keep
          </Button>
        </div>
      ) : tile.problem ? (
        <div data-slot="tile-problem" className="flex min-w-0 flex-col gap-1.5">
          <p className="m-0 flex items-start gap-1.5 text-[13px] leading-5 text-[var(--ds-ink)]">
            {tile.problem.kind === 'corners' ? <CornerDownRight className="mt-0.5 size-4 shrink-0" aria-hidden /> : <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />}
            <span className="min-w-0">{tile.problem.message}</span>
          </p>
          <div className="flex flex-wrap gap-1.5">
            {tile.problem.actions.map((a, i) => (
              <Button key={a.action} size="sm" variant={i === 0 ? 'outline' : 'ghost'} onClick={() => (a.action === 'remove' && photo ? setConfirmRemove(true) : onProblem(tile, a.action))}>
                {a.label}
              </Button>
            ))}
          </div>
        </div>
      ) : null}
    </li>
  );
}
