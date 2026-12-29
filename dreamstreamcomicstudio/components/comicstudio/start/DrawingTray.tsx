// Add my drawings (KID-4, docs/features/simple-creation.md § Make my comic): the one tray New comic holds a creator's
// drawings in before the comic exists, from the photo picker, the camera (a phone), a drop or a paste. Up to six. Each
// drawing is made ready on this device (prepareImageFile: turned upright, shrunk to at most 2048 px, hashed)
// one at a time (phone memory), and shows as a 64 px tile with its state in words: "Getting ready…", "Ready", or
// "Couldn't add this one" (and, under the tiles, why: "Drawing 2: That file is empty.") with Try again when trying again
// can help. Nothing is uploaded here and nothing is spent: Make my comic uploads the ready ones to the new comic's inbox
// (start/uploadDrawings.ts) and its first message carries them, so the Director takes them as the book's look and its
// hero (KID-2's drawings picked).
//
// No price here: studying the drawings is a row of the plan's one Approve (or the Look card's direct ask), priced there.

import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Camera, ImageOff, ImagePlus, Loader2, X } from 'lucide-react';
import { cn } from '../../../lib/utils';
import { FOCUS_RING, INK, MUTED, RADIUS_CONTROL, RADIUS_ROUND, SHADOW_SOFT, TRANSITION, WRAP_TEXT } from '../../chat/studioDesign';
import { Button } from '../../ds/Button';
import { useFormFactor } from '../mobile/useFormFactor';
import { PREPARE_COPY, PrepareError, RASTER_ACCEPT_ATTR, prepareImageFile, quickReject, type PreparedImage } from '../refs/downscale';
import { ackAppMedia, bridgeOffers, carryAppDelivery, pendingMediaPlace, pickImagesFromApp, pickRefusedLine } from '../../../services/appBridge';
import { PendingMediaRow } from '../media/PendingMediaRow';

/** At most this many drawings come along with the first message. */
export const MAX_DRAWINGS = 6;

export type DrawingState = 'preparing' | 'ready' | 'failed';

export interface TrayDrawing {
  id: string;
  name: string;
  state: DrawingState;
  /** A local picture of the ready drawing (an object URL, revoked when it leaves the tray). */
  previewUrl?: string;
  prepared?: PreparedImage;
  /** failed: why, in plain words. */
  message?: string;
  /** failed: whether Try again can help (a file that is too big or not a picture never gets better). */
  retryable?: boolean;
}

type DrawingFile = Blob & { name?: string };

export interface DrawingTrayDeps {
  prepare?: (file: DrawingFile) => Promise<PreparedImage>;
  reject?: (file: DrawingFile) => Promise<string | null>;
  createUrl?: (blob: Blob) => string;
  revokeUrl?: (url: string) => void;
  /** QA scenes and tests only: drawings the tray starts with, added once when it mounts. */
  initial?: readonly DrawingFile[];
  /** How many drawings the tray holds (default MAX_DRAWINGS). */
  max?: number;
}

export interface DrawingTrayApi {
  drawings: readonly TrayDrawing[];
  /** The ready drawings, in the tray's order. */
  ready: readonly PreparedImage[];
  /** A drawing is still getting ready. */
  busy: boolean;
  full: boolean;
  /** How many it holds. */
  max: number;
  /** One line about the last thing that did not go as asked (too many, already here, not a picture). */
  notice: string | null;
  /** `refused`: the line for pictures that could not even reach the tray (the iOS app's picker sent ones it can't take). */
  add(files: readonly DrawingFile[], opts?: { refused?: string | null }): void;
  remove(id: string): void;
  retry(id: string): void;
}

/** "Up to 6 drawings. Remove one to add another." for a tray of `max`. */
export const fullCopy = (max: number): string => `Up to ${max} drawings. Remove one to add another.`;
export const FULL_COPY = fullCopy(MAX_DRAWINGS);
export const DUPLICATE_COPY = 'That drawing is already here.';
export const NOT_A_PICTURE_COPY = 'Only pictures can come along.';

const looksLikeImage = (f: DrawingFile): boolean => (f.type ? f.type.startsWith('image/') : /\.(jpe?g|png|webp|gif|avif|heic|heif)$/i.test(f.name || ''));

/** The codes trying again can fix: a picture that could not be opened this time. */
const retryableError = (err: unknown): boolean => !(err instanceof PrepareError) || err.code === 'decode';

const COULD_NOT_OPEN = 'That picture couldn’t be opened.';
/** What went wrong, in the house words for each reason (never the raw error text). */
const failureCopy = (err: unknown): string => {
  if (!(err instanceof PrepareError)) return COULD_NOT_OPEN;
  if (err.code === 'heic') return 'That photo is in a format this device can’t open. Choose a JPG or PNG, or take a screenshot of it.';
  return PREPARE_COPY[err.code] ?? COULD_NOT_OPEN;
};

const defaultUrl = (blob: Blob): string => (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function' ? URL.createObjectURL(blob) : '');
const defaultRevoke = (url: string): void => {
  try {
    if (url && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(url);
  } catch {
    /* already gone */
  }
};

let seq = 0;
const nextId = (): string => `drawing-${Date.now().toString(36)}-${(seq += 1)}`;

/** The tray's state: local only, no network, no timer. */
export function useDrawingTray(deps: DrawingTrayDeps = {}): DrawingTrayApi {
  const depsRef = useRef(deps);
  depsRef.current = deps;
  const max = Math.max(1, Math.floor(deps.max ?? MAX_DRAWINGS));
  const [drawings, setDrawings] = useState<TrayDrawing[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const files = useRef(new Map<string, DrawingFile>());
  const urls = useRef(new Set<string>());
  const live = useRef(true);
  const list = useRef<TrayDrawing[]>([]);
  // One at a time: a phone decodes one full-size photo at once.
  const chain = useRef<Promise<void>>(Promise.resolve());

  const commit = useCallback((next: (cur: TrayDrawing[]) => TrayDrawing[]) => {
    list.current = next(list.current);
    if (live.current) setDrawings(list.current);
  }, []);

  useEffect(() => {
    live.current = true;
    const held = urls.current;
    return () => {
      live.current = false;
      const revoke = depsRef.current.revokeUrl ?? defaultRevoke;
      for (const url of held) revoke(url);
      held.clear();
    };
  }, []);

  const prepareOne = useCallback(
    (id: string) => {
      chain.current = chain.current.then(async () => {
        const file = files.current.get(id);
        if (!file || !live.current) return;
        const { prepare = prepareImageFile, reject = quickReject, createUrl = defaultUrl } = depsRef.current;
        const fail = (message: string, retryable: boolean) =>
          commit((cur) => cur.map((d) => (d.id === id ? { ...d, state: 'failed', message, retryable, previewUrl: undefined, prepared: undefined } : d)));
        try {
          const refused = await reject(file);
          if (refused) return fail(refused, false);
          const prepared = await prepare(file);
          // A drawing the iOS app handed over keeps its delivery id, so its upload can tell the app (media.ack).
          carryAppDelivery(file, prepared);
          if (!files.current.has(id) || !live.current) return;
          if (prepared.hash && list.current.some((d) => d.id !== id && d.prepared?.hash === prepared.hash)) {
            // Already here: the iOS app need not keep this second copy to offer it back (bridge v2 `media.ack`).
            ackAppMedia(file);
            files.current.delete(id);
            commit((cur) => cur.filter((d) => d.id !== id));
            setNotice(DUPLICATE_COPY);
            return;
          }
          const previewUrl = createUrl(prepared.blob) || undefined;
          if (previewUrl) urls.current.add(previewUrl);
          commit((cur) => cur.map((d) => (d.id === id ? { id, name: d.name, state: 'ready', prepared, ...(previewUrl ? { previewUrl } : {}) } : d)));
        } catch (err) {
          if (!files.current.has(id)) return;
          fail(failureCopy(err), retryableError(err));
        }
      });
    },
    [commit]
  );

  const add = useCallback(
    (incoming: readonly DrawingFile[], opts?: { refused?: string | null }) => {
      const pictures = incoming.filter(looksLikeImage);
      let line: string | null = opts?.refused || (pictures.length < incoming.length ? NOT_A_PICTURE_COPY : null);
      const cap = Math.max(1, Math.floor(depsRef.current.max ?? MAX_DRAWINGS));
      const room = Math.max(0, cap - list.current.length);
      const taken = pictures.slice(0, room);
      if (pictures.length > room) line = fullCopy(cap);
      setNotice(line);
      if (!taken.length) return;
      const added = taken.map((file) => {
        const id = nextId();
        files.current.set(id, file);
        return { id, name: file.name || 'Drawing', state: 'preparing' as const };
      });
      commit((cur) => [...cur, ...added]);
      for (const d of added) prepareOne(d.id);
    },
    [commit, prepareOne]
  );

  const remove = useCallback(
    (id: string) => {
      // Taken out on purpose: the iOS app need not keep its copy to offer it back after a reload (bridge v2 `media.ack`).
      ackAppMedia(files.current.get(id));
      files.current.delete(id);
      const gone = list.current.find((d) => d.id === id);
      if (gone?.previewUrl) {
        (depsRef.current.revokeUrl ?? defaultRevoke)(gone.previewUrl);
        urls.current.delete(gone.previewUrl);
      }
      commit((cur) => cur.filter((d) => d.id !== id));
      setNotice(null);
    },
    [commit]
  );

  const retry = useCallback(
    (id: string) => {
      if (!files.current.has(id)) return;
      commit((cur) => cur.map((d) => (d.id === id ? { id, name: d.name, state: 'preparing' } : d)));
      prepareOne(id);
    },
    [commit, prepareOne]
  );

  const seeded = useRef(false);
  useEffect(() => {
    if (seeded.current) return;
    seeded.current = true;
    const initial = depsRef.current.initial;
    if (initial?.length) add(initial);
  }, [add]);

  const ready = useMemo(() => drawings.flatMap((d) => (d.state === 'ready' && d.prepared ? [d.prepared] : [])), [drawings]);
  return {
    drawings,
    ready,
    busy: drawings.some((d) => d.state === 'preparing'),
    full: drawings.length >= max,
    max,
    notice,
    add,
    remove,
    retry
  };
}

/** The image files a drop or a paste carries (text and other files stay where they were going). */
export const imageFilesOf = (data: Pick<DataTransfer, 'files'> | null | undefined): File[] => Array.from(data?.files ?? []).filter(looksLikeImage);

const STATE_WORDS: Record<DrawingState, string> = { preparing: 'Getting ready…', ready: 'Ready', failed: 'Couldn’t add this one' };

export interface DrawingTrayProps {
  tray: DrawingTrayApi;
  disabled?: boolean;
  className?: string;
  /** Beside other tools on a phone: the camera is its icon, and how many fit is said, not shown. */
  compact?: boolean;
  /** Another tool at the end of the buttons' row (New comic's mic). */
  trailing?: React.ReactNode;
}

export const DrawingTray: React.FC<DrawingTrayProps> = ({ tray, disabled, className, compact, trailing }) => {
  const ff = useFormFactor();
  const id = useId();
  const pick = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const [over, setOver] = useState(false);
  // A phone (or a tablet) can take the photo now; a mouse picks a file or drops one.
  const canCapture = ff.coarse;
  const count = tray.drawings.length;
  const readyCount = tray.ready.length;
  const summary = count ? `${readyCount} of ${count} ${count === 1 ? 'drawing' : 'drawings'} ready` : '';
  const failed = tray.drawings.flatMap((d, i) => (d.state === 'failed' && d.message ? [{ id: d.id, n: i + 1, message: d.message }] : []));

  const take = (input: HTMLInputElement | null) => {
    const chosen = Array.from(input?.files ?? []);
    if (input) input.value = '';
    if (chosen.length) tray.add(chosen);
  };
  // Inside the iOS app: its own photo picker or camera when it offers one (Studio bridge `media.pick`), else the file
  // picker as before. Cancelling there adds nothing; a picture the tray cannot take is named in its notice line; an app
  // that cannot hands over to the file picker.
  const choose = (source: 'library' | 'camera') => {
    const input = source === 'camera' ? camera : pick;
    if (!bridgeOffers('media.pick')) {
      input.current?.click();
      return;
    }
    void pickImagesFromApp({ source, max: Math.max(1, tray.max - tray.drawings.length), place: 'drawings' }).then((picked) => {
      if (picked.status === 'picked') tray.add(picked.files, { refused: pickRefusedLine(picked.refused) });
      else if (picked.status === 'fallback') input.current?.click();
    });
  };
  const removeAndRefocus = (drawingId: string) => {
    tray.remove(drawingId);
    // The tile (and its button) goes: the focus lands on Add my drawings, never on the page.
    requestAnimationFrame(() => addButton.current?.focus());
  };

  return (
    <div
      className={cn('min-w-0', className)}
      data-drawing-tray={count ? 'filled' : 'empty'}
      data-drop={over ? 'over' : undefined}
      onDragOver={(e) => {
        if (disabled || !Array.from(e.dataTransfer?.types ?? []).includes('Files')) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        setOver(false);
        const images = imageFilesOf(e.dataTransfer);
        if (disabled || !images.length) return;
        e.preventDefault();
        tray.add(images);
      }}
    >
      {/* Drawings the iPhone app still holds after a quiet reload (bridge v2 pendingMedia): Add brings them here. Photos
          picked for a message wait for the message box; when this tab cannot tell where they were going, they are
          offered here as the photos picked, never called drawings. */}
      <PendingMediaRow
        place="drawings"
        words={pendingMediaPlace() === 'drawings' ? 'drawings' : 'photos'}
        returnFocusRef={addButton}
        room={tray.max - count}
        disabled={disabled}
        onNotice={(line) => tray.add([], { refused: line })}
        onPicked={(picked) => tray.add(picked.files, { refused: pickRefusedLine(picked.refused) })}
        className="mb-2"
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button
          ref={addButton}
          type="button"
          variant="outline"
          disabled={disabled || tray.full}
          aria-describedby={`${id}-what`}
          onClick={() => choose('library')}
        >
          <ImagePlus aria-hidden />
          Add my drawings
        </Button>
        {canCapture && (
          <Button
            type="button"
            variant="ghost"
            size={compact ? 'icon' : 'default'}
            aria-label={compact ? 'Take a photo' : undefined}
            disabled={disabled || tray.full}
            onClick={() => choose('camera')}
          >
            <Camera aria-hidden />
            {!compact && 'Take a photo'}
          </Button>
        )}
        <span id={`${id}-what`} className={compact && !tray.full ? 'sr-only' : cn('text-[length:var(--ds-text-sm)]', MUTED)}>
          {tray.full ? `${tray.max} is the most` : canCapture ? `Up to ${tray.max}` : `Up to ${tray.max}, or drop them here`}
        </span>
        {trailing && <span className="ms-auto">{trailing}</span>}
      </div>
      <input
        ref={pick}
        type="file"
        accept={RASTER_ACCEPT_ATTR}
        multiple
        hidden
        tabIndex={-1}
        onChange={(e) => take(e.currentTarget)}
        data-drawing-input="pick"
      />
      {canCapture && (
        <input
          ref={camera}
          type="file"
          accept={RASTER_ACCEPT_ATTR}
          capture="environment"
          hidden
          tabIndex={-1}
          onChange={(e) => take(e.currentTarget)}
          data-drawing-input="camera"
        />
      )}

      {count > 0 && (
        <ul aria-label="Your drawings" className="mt-3 flex flex-wrap gap-x-3 gap-y-2">
          {tray.drawings.map((d, i) => {
            const n = i + 1;
            return (
              <li key={d.id} className="flex w-[4.75rem] flex-col items-center gap-1" data-drawing-state={d.state}>
                <div className="relative">
                  <span
                    className={cn('grid size-16 place-items-center overflow-hidden border border-[var(--ds-hairline)] bg-[var(--ds-well)]', RADIUS_CONTROL)}
                    data-comic-art=""
                  >
                    {d.state === 'ready' && d.previewUrl ? (
                      <img src={d.previewUrl} alt={`Drawing ${n}`} width={64} height={64} draggable={false} className="size-full select-none object-cover" />
                    ) : d.state === 'failed' ? (
                      <ImageOff aria-hidden className={cn('size-5', MUTED)} />
                    ) : (
                      <Loader2 aria-hidden className={cn('size-5 animate-spin motion-reduce:animate-none', MUTED)} />
                    )}
                  </span>
                  {/* A 44 px target around a 24 px mark, at the tile's top end. */}
                  <button
                    type="button"
                    aria-label={`Remove drawing ${n}`}
                    disabled={disabled}
                    onClick={() => removeAndRefocus(d.id)}
                    className={cn('absolute -end-4 -top-4 grid size-11 place-items-center disabled:opacity-50', RADIUS_ROUND, FOCUS_RING)}
                  >
                    <span
                      aria-hidden
                      className={cn(
                        'grid size-6 place-items-center border border-[var(--ds-hairline)] bg-[var(--ds-surface)]',
                        RADIUS_ROUND,
                        SHADOW_SOFT,
                        INK,
                        TRANSITION
                      )}
                    >
                      <X className="size-3.5" />
                    </span>
                  </button>
                </div>
                <span className={cn('w-full text-center text-[12px] leading-4', d.state === 'failed' ? INK : MUTED)}>{STATE_WORDS[d.state]}</span>
                {d.state === 'failed' && d.retryable && (
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => tray.retry(d.id)}
                    aria-label={`Try again, drawing ${n}`}
                    aria-describedby={d.message ? `${id}-why-${d.id}` : undefined}
                    className={cn('min-h-11 px-1 text-[12px] font-medium underline underline-offset-2 disabled:opacity-50', INK, RADIUS_CONTROL, FOCUS_RING)}
                  >
                    Try again
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {/* Why each one could not come along, in words anyone can see (a tile is too narrow to say it). */}
      {failed.length > 0 && (
        <div className="mt-2 flex min-w-0 flex-col gap-1">
          {failed.map((f) => (
            <p key={f.id} id={`${id}-why-${f.id}`} className={cn('m-0 text-[length:var(--ds-text-sm)]', MUTED, WRAP_TEXT)} data-drawing-why={f.n}>
              Drawing {f.n}: {f.message}
            </p>
          ))}
        </div>
      )}
      <p role="status" className={cn('mt-2 min-h-0 text-[length:var(--ds-text-sm)] empty:mt-0', INK)}>
        {tray.notice}
        {summary && <span className="sr-only">{tray.notice ? ` ${summary}` : summary}</span>}
      </p>
    </div>
  );
};

export default DrawingTray;
