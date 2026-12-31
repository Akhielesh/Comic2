// The Book bench: where a family turns photos of a handmade book into a straight, clean shelf of pages, at no cost.
//
//   Phone (< 640 px or the phone layout)  a full-height sheet: safe areas, one sticky bottom bar.
//   Tablet (touch, ≥ 640 px)              a two-pane sheet: the tray on one side, the chosen page on the other.
//   Desktop                               it fills the studio's stage; the conversation keeps its column.
//
// A step rail shows the steps (Photos · Read · Check · Cast & look · Storyboard · Draw) with the current one marked; a
// step opens once the one before it is done. The bottom bar has one primary action per step: Read (a small direct ask
// that states its price, ReadStep), Confirm the words (free, ReadThrough), the cast and the look (free, CastLookStep),
// Make the storyboard (a small direct ask that states its price, StoryboardStep), then Draw (DrawStep: page 1 first on
// the approval card, the Style check beside the cover, and the book coming alive). Done only hides the sheet: its slot
// keeps the bench alive, so photos still being prepared or sent go on and pages still waiting are straightened (the
// cover first); a read keeps going on the server and its stream (live/studioStreams.ts). Everything lives in
// doc.handmade, so nothing that was sent is ever lost. Removing a photo that is in the book always asks first (it
// cannot be undone).

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Camera, Crop, RotateCw, Star, Trash2 } from 'lucide-react';
import { photosRemoved, shownAssetOf } from '../../../shared/comic/handmade/book';
import { FULL_FRAME } from '../../../shared/comic/handmade/recipe';
import type { Quad } from '../../../shared/comic/handmade/types';
import { Button } from '../../ds/Button';
import { announce } from '../../ds/announce';
import { MUTED, OVERLINE, RADIUS_CONTROL, SEGMENTED_ACTIVE, SEGMENTED_TRACK } from '../../chat/studioDesign';
import { cn } from '../../../lib/utils';
import { BottomSheet } from '../mobile/sheets/BottomSheet';
import { SideSheet } from '../mobile/sheets/SideSheet';
import { isPhoneLayout } from '../mobile/formFactor';
import { useFormFactor } from '../mobile/useFormFactor';
import type { StudioController } from '../types';
import { useVoice } from '../voice/useVoice';
import { RASTER_ACCEPT_ATTR } from '../refs/downscale';
import { CornerAdjust, type CornerChoice } from './CornerAdjust';
import { summaryOf, type ProblemAction, type TileView } from './handmadeModel';
import { PhotoTray } from './PhotoTray';
import { pickBookPhotos } from './bookPhotos';
import { useHandmadeBench } from './useHandmadeBench';
import { ReadBarView, ReadStep } from './ReadStep';
import { ConfirmBar, ReadThrough } from './ReadThrough';
import { stepOfBook, stepsOf, type BenchStep, type StepView } from './readModel';
import { useHandmadeRead } from './useHandmadeRead';
import { CastLookStep } from './CastLookStep';
import { StoryboardBar, StoryboardStep } from './StoryboardStep';
import { useHandmadeCast } from './useHandmadeCast';
import { DrawBar, DrawStep } from './DrawStep';

export interface HandmadeBenchProps {
  studio: StudioController;
  open: boolean;
  onClose(): void;
}

/** A step on the rail: SEGMENTED_ITEM's shape, with the ink SEGMENTED_ACTIVE gives the current one (no second ink). */
const STEP_ITEM = 'relative inline-flex h-9 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-[calc(var(--ds-radius-control)-2px)] px-2 text-[13px] font-medium sm:px-3';


/** How the bench presents on this device. */
export const benchPresentationOf = (ff: { width: number; coarse: boolean; layout: Parameters<typeof isPhoneLayout>[0] }): 'phone' | 'tablet' | 'desktop' =>
  ff.width < 640 || isPhoneLayout(ff.layout) ? 'phone' : ff.coarse ? 'tablet' : 'desktop';

/** The rail: the steps that exist, the current one in SEGMENTED_ACTIVE; a step opens once the one before it is done. */
function StepRail({ steps, current, onStep }: { steps: StepView[]; current: BenchStep; onStep(step: BenchStep): void }) {
  return (
    <nav aria-label="Book steps">
      {/* A phone gives the rail the whole row and the current step the room its name needs; wider, each step is as wide
          as its own words, and the other steps give a little of their padding when the panel is narrow. */}
      <ol className={cn(SEGMENTED_TRACK, 'm-0 flex w-full list-none sm:inline-flex sm:w-auto')}>
        {steps.map((s, i) => (
          <li key={s.id} className={cn('flex min-w-0', s.id === current ? 'flex-none' : 'flex-1 sm:basis-auto')}>
            <button
              type="button"
              aria-current={s.id === current ? 'step' : undefined}
              disabled={!s.reachable}
              onClick={() => onStep(s.id)}
              className={cn(STEP_ITEM, 'disabled:cursor-not-allowed disabled:opacity-50', s.id === current ? SEGMENTED_ACTIVE : 'text-[var(--ds-muted)] hover:text-[var(--ds-ink)]')}
            >
              <span className={MUTED}>{i + 1}</span>
              {/* Five steps fit a 320 px phone: the other steps show their number there, the label stays for screen readers. */}
              <span className={s.id === current ? 'truncate' : 'sr-only sm:not-sr-only'}>
                <span className="block truncate">{s.label}</span>
              </span>
            </button>
          </li>
        ))}
      </ol>
    </nav>
  );
}

/** The chosen page, large, with its menu as buttons (the tablet's second pane). */
function ChosenPage({ tile, urlFor, onMenu }: { tile: TileView | undefined; urlFor: (p: string | undefined, w?: number) => string | undefined; onMenu: (t: TileView, a: 'rotate' | 'corners' | 'retake' | 'cover' | 'remove') => void }) {
  const [confirmRemove, setConfirmRemove] = useState(false);
  const shownId = tile?.photoId;
  useEffect(() => setConfirmRemove(false), [shownId]);
  if (!tile?.photo) {
    return <p className={cn('m-0 p-6 text-[13px] leading-5', MUTED)}>Choose a photo to see it large, turn it or fix its corners.</p>;
  }
  const shown = shownAssetOf(tile.photo);
  const original = tile.local?.originalUrl ?? (tile.photo.ref ? urlFor(tile.photo.ref.path, 720) : undefined);
  const src = shown ? urlFor(shown.path, 720) : tile.photo.recipe.asIs ? original : tile.local?.previewUrl ?? original;
  return (
    <div className="flex min-w-0 flex-col gap-3 p-4">
      <p className={OVERLINE}>{tile.pageLabel}</p>
      <div className={cn('relative aspect-[3/4] w-full overflow-hidden border border-[var(--ds-hairline)] bg-[var(--ds-well)]', RADIUS_CONTROL)}>
        {src && <img src={src} alt={tile.pageLabel} className="absolute inset-0 size-full object-contain" />}
      </div>
      <p className={cn('m-0 text-[13px]', MUTED)}>{tile.statusLabel}</p>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" onClick={() => onMenu(tile, 'rotate')}>
          <RotateCw aria-hidden />
          Rotate
        </Button>
        <Button size="sm" variant="outline" onClick={() => onMenu(tile, 'corners')}>
          <Crop aria-hidden />
          Fix corners
        </Button>
        <Button size="sm" variant="outline" onClick={() => onMenu(tile, 'retake')}>
          <Camera aria-hidden />
          Retake
        </Button>
        {!tile.isCover && (
          <Button size="sm" variant="outline" onClick={() => onMenu(tile, 'cover')}>
            <Star aria-hidden />
            Make this the cover
          </Button>
        )}
        <Button size="sm" variant="ghost" onClick={() => setConfirmRemove(true)} aria-expanded={confirmRemove}>
          <Trash2 aria-hidden />
          Remove
        </Button>
      </div>
      {confirmRemove && (
        <div role="group" aria-label="Remove this photo?" className="flex flex-wrap items-center gap-2 text-[13px] text-[var(--ds-ink)]">
          <span>Remove this photo?</span>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setConfirmRemove(false);
              onMenu(tile, 'remove');
            }}
          >
            Remove
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setConfirmRemove(false)}>
            Keep
          </Button>
        </div>
      )}
    </div>
  );
}

export function HandmadeBench({ studio, open, onClose }: HandmadeBenchProps) {
  const ff = useFormFactor();
  const presentation = benchPresentationOf(ff);
  const bench = useHandmadeBench(studio, open);
  const onTheirWay = bench.tiles.filter((t) => t.status === 'preparing' || t.status === 'uploading' || t.status === 'straightening').length;
  const reader = useHandmadeRead(studio, bench.book, onTheirWay);
  const cast = useHandmadeCast(studio, bench.book);
  const pages = studio.doc?.pages ?? [];
  const [step, setStep] = useState<BenchStep>(() => stepOfBook(bench.book, pages));
  const steps = stepsOf(bench.book, pages);
  const status = bench.book?.status;
  // A read that starts (here or on another device) shows the Read step; the words confirmed show Cast & look; a
  // storyboard shows itself. Reopening the bench opens where the book is.
  const lastStatus = useRef(status);
  useEffect(() => {
    const was = lastStatus.current;
    lastStatus.current = status;
    if (status === 'reading') setStep('read');
    else if (status === 'confirmed' && was && was !== 'confirmed') setStep('cast');
    else if (status === 'planned' && was && was !== 'planned') setStep('storyboard');
  }, [status]);
  useEffect(() => {
    if (open) setStep(stepOfBook(studio.doc?.handmade, studio.doc?.pages));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  // Drawing offered (here, in the chat or on another device): the Draw step shows its card.
  const drawOffered = !!bench.book?.pilot;
  useEffect(() => {
    if (drawOffered) setStep('draw');
  }, [drawOffered]);
  // Opening Draw with nothing drawn and no card yet asks for the quote (free, once per tap: never on a timer).
  const toStep = (next: BenchStep) => {
    setStep(next);
    const doc = studio.doc;
    if (next === 'draw' && doc?.handmade && !doc.handmade.pilot && !doc.pages.some((p) => !!p.render.asset?.path) && !(doc.gate?.status === 'open')) {
      void studio.act({ type: 'handmade_draw', scope: 'first' });
    }
  };
  const gapFill = useRef<{ gapId: string; known: Set<string> } | null>(null);
  const gapInput = useRef<HTMLInputElement>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [editSrc, setEditSrc] = useState<string | undefined>(undefined);
  const retakeInput = useRef<HTMLInputElement>(null);
  const retaking = useRef<string | null>(null);
  const urlFor = useCallback((path: string | undefined, width?: number) => (path ? studio.urlFor(path, width ? { width } : undefined) : undefined), [studio]);
  const urlForRef = useRef(urlFor);
  urlForRef.current = urlFor;
  const tiles = bench.tiles;
  const summary = summaryOf(tiles);
  const comicUrl = typeof window !== 'undefined' && studio.doc ? `${window.location.origin}/?view=studio&id=${encodeURIComponent(studio.doc.id)}` : '';

  const photoOf = (id: string | null) => (id ? bench.book?.photos.find((p) => p.id === id) : undefined);
  const editingPhoto = photoOf(editing);
  const editingLocal = editing ? tiles.find((t) => t.photoId === editing)?.local : undefined;
  const editingPath = editingPhoto?.ref?.path;
  const editFile = useMemo(() => (editing ? bench.fileOf(editing) : undefined), [editing, bench.fileOf]);

  // A closed sheet keeps no editor open behind it.
  useEffect(() => {
    if (!open) setEditing(null);
  }, [open]);

  // The corner editor's photo: this device's file, or the stored original (decoded here for the preview). Made once
  // per photo and file: the bench re-renders on every upload tick, and none of that may reload the photo.
  const loaded = useRef<Promise<unknown>>(Promise.resolve());
  const worker = bench.worker;
  useEffect(() => {
    if (!editing || !editingPath || !worker) {
      setEditSrc(undefined);
      return undefined;
    }
    let live = true;
    let made: string | undefined;
    const load = async () => {
      if (editFile) {
        made = URL.createObjectURL(editFile);
        setEditSrc(made);
        await worker.load(editing, editFile);
        return;
      }
      const signed = urlForRef.current(editingPath);
      setEditSrc(signed);
      if (!signed) return;
      try {
        const blob = await (await fetch(signed)).blob();
        if (live) await worker.load(editing, blob);
      } catch {
        /* no preview here: the server's flat shows when it lands */
      }
    };
    loaded.current = load().catch(() => undefined);
    return () => {
      live = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [editing, editingPath, editFile, worker]);

  const preview = useCallback(
    async (quad: Quad, final: boolean): Promise<string | null> => {
      if (!editing || !editingPhoto || !worker) return null;
      // The photo is decoded first (the worker runs one job at a time, so a preview never races its photo).
      await loaded.current;
      // Dragging: geometry only (fast). Released: the whole cleanup, which is what Done saves.
      const recipe = { ...editingPhoto.recipe, quad, quadSource: 'manual' as const, asIs: undefined, geometryOnly: final ? undefined : true };
      const blob = await worker.preview(editing, recipe, final ? 512 : 320);
      return blob ? URL.createObjectURL(blob) : null;
    },
    [editing, editingPhoto, worker]
  );

  const saveCorners = (choice: CornerChoice) => {
    const id = editing;
    setEditing(null);
    if (!id) return;
    if ('asIs' in choice) void bench.setRecipe(id, { asIs: true }, 'use a photo as it is');
    else if ('geometryOnly' in choice) void bench.setRecipe(id, { quad: choice.quad, geometryOnly: true }, 'just crop a page');
    else if ('reset' in choice) void bench.setRecipe(id, { reset: true, quad: choice.quad }, 'reset a page’s corners');
    // Done straightens and cleans the page with these corners (after "Just crop it" or "as it is" too).
    else void bench.setRecipe(id, { quad: choice.quad, geometryOnly: false }, 'fix a page’s corners');
  };

  /** Why photos from the iPhone app did not come along (bookPhotos.ts), above the bottom bar on every step. */
  const { voice } = useVoice(studio);
  const [photoLine, setPhotoLine] = useState<string | null>(null);
  const sayPhotoLine = (line: string | null) => {
    setPhotoLine(line);
    if (line) announce(line);
  };
  // It is about the last photos asked for: another step, or the sheet closed and opened again, starts without it.
  useEffect(() => setPhotoLine(null), [open, step]);
  // The photo comes back long after the tap: what is in the book is read then, never as it was at the tap.
  const bookNow = useRef(bench.book);
  bookNow.current = bench.book;
  const photosNow = () => new Set(bookNow.current?.photos.map((p) => p.id) ?? []);

  const startRetake = (photoId: string) =>
    pickBookPhotos({
      source: 'camera',
      // It takes its photo's place, so a full book has room for it.
      max: 1,
      openInput: () => {
        retaking.current = photoId;
        retakeInput.current?.click();
      },
      onFiles: ([file]) => bench.addFiles([file], { replaces: photoId }),
      onLine: sayPhotoLine
    });

  // "Add the photo" for a missing page: the photo picked is put in the gap once it is in the book, and the gap is answered.
  const photoIds = bench.book?.photos.map((p) => p.id).join('|') ?? '';
  useEffect(() => {
    const fill = gapFill.current;
    const book = bench.book;
    if (!fill || !book) return;
    const added = book.photos.find((p) => !fill.known.has(p.id));
    if (!added) return;
    gapFill.current = null;
    const at = book.order.findIndex((it) => 'gapId' in it && it.gapId === fill.gapId);
    void (async () => {
      if (at >= 0) await reader.moveTo(added.id, at);
      await reader.answerGap(fill.gapId, 'dismissed');
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [photoIds]);
  const addForGap = (gapId: string) =>
    pickBookPhotos({
      source: 'library',
      max: Math.min(1, bench.room),
      openInput: () => {
        gapFill.current = { gapId, known: photosNow() };
        gapInput.current?.click();
      },
      onFiles: ([file]) => {
        gapFill.current = { gapId, known: photosNow() };
        bench.addFiles([file]);
      },
      onLine: sayPhotoLine
    });

  // "Draw them yourself and snap it": the photo joins the book as a drawing that is not a page (role other, cleaned as
  // art), then the whole of it becomes that character's own drawing (a pick the build adopts as their sheet), or, on a
  // book with no drawings, the drawing the look is taken from. Free. The server builds the cast again the moment the
  // photo is straight (actions/handmade.ts), so the drawing is cut as soon as it can be.
  const snapFor = useRef<{ characterId: string | null; known: Set<string> } | null>(null);
  const snapInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const snap = snapFor.current;
    const book = bench.book;
    if (!snap || !book) return;
    const added = book.photos.find((p) => !snap.known.has(p.id));
    if (!added) return;
    snapFor.current = null;
    void (async () => {
      await studio.patch([{ op: 'handmade_role', photoId: added.id, role: 'other' }], { label: snap.characterId ? 'add a drawing of someone' : 'add a drawing for the look' });
      if (snap.characterId) await cast.pick({ photoId: added.id, box: [20, 20, 960, 960], kind: 'figure', characterId: snap.characterId });
      else await cast.pickLook(added.id);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [photoIds]);
  const snapDrawing = (characterId: string | null) =>
    pickBookPhotos({
      source: 'camera',
      max: Math.min(1, bench.room),
      openInput: () => {
        snapFor.current = { characterId, known: photosNow() };
        snapInput.current?.click();
      },
      onFiles: ([file]) => {
        snapFor.current = { characterId, known: photosNow() };
        bench.addFiles([file]);
      },
      onLine: sayPhotoLine
    });

  const onMenu = (tile: TileView, action: 'rotate' | 'corners' | 'retake' | 'cover' | 'remove') => {
    const id = tile.photoId;
    if (!id) {
      if (action === 'remove') bench.discard(tile.key);
      return;
    }
    if (action === 'rotate') void bench.rotate(id);
    else if (action === 'corners') setEditing(id);
    else if (action === 'retake') startRetake(id);
    else if (action === 'cover') void bench.makeCover(id);
    else void bench.removePhoto(id);
  };

  const onProblem = (tile: TileView, action: ProblemAction) => {
    const id = tile.photoId;
    const key = id ?? tile.key;
    switch (action) {
      case 'retake':
        if (id) startRetake(id);
        break;
      case 'keep':
        if (tile.problem) bench.dismiss(key, tile.problem.kind === 'two_pages' ? 'two_pages' : tile.problem.kind);
        break;
      case 'fix_corners':
        if (id) setEditing(id);
        break;
      case 'keep_both':
        bench.keepBoth(tile.key);
        break;
      case 'just_this_one': {
        // The right page of the same photo goes; this one stays.
        const twin = tiles.find((t) => t.local?.half === 'right' && t.local.file && t.local.file === tile.local?.file);
        if (twin?.photoId) void bench.removePhoto(twin.photoId);
        else if (twin) bench.discard(twin.key);
        bench.dismiss(key, 'two_pages');
        break;
      }
      case 'remove':
        // A photo in the book is removed by the tile after it asks (PhotoTile); one never sent just goes.
        if (id) void bench.removePhoto(id);
        else bench.discard(tile.key);
        break;
      case 'try_again':
        bench.tryAgain(tile.key);
        break;
      case 'as_is':
        if (id) void bench.setRecipe(id, { asIs: true }, 'use a photo as it is');
        break;
    }
  };

  const detected = useMemo<Quad | undefined>(() => {
    if (editingLocal?.analysis) return editingLocal.analysis.quad;
    if (editingPhoto?.recipe.quadSource === 'auto') return editingPhoto.recipe.quad;
    return undefined;
  }, [editingLocal, editingPhoto]);

  const trayProps = {
    tiles,
    room: bench.room,
    desktop: presentation === 'desktop',
    comicUrl,
    notice: bench.coverHint,
    removed: photosRemoved(bench.book),
    urlFor,
    onFiles: (files: File[]) => bench.addFiles(files),
    onLine: sayPhotoLine,
    onProblem,
    onMenu,
    onMove: (tile: TileView, dir: -1 | 1) => tile.photoId && void bench.moveBy(tile.photoId, dir)
  };

  const tray = (
    <PhotoTray
      tiles={tiles}
      room={bench.room}
      desktop={presentation === 'desktop'}
      comicUrl={comicUrl}
      notice={bench.coverHint}
      removed={photosRemoved(bench.book)}
      // The photos of the book were removed: the pages are not photographed again here (the cover tile stays).
      trayOnly={photosRemoved(bench.book)}
      urlFor={urlFor}
      young={voice === 'young'}
      onFiles={(files) => bench.addFiles(files)}
      onLine={sayPhotoLine}
      onProblem={onProblem}
      onMenu={onMenu}
      onMove={(tile, dir) => tile.photoId && void bench.moveBy(tile.photoId, dir)}
    />
  );

  // The sheet's own header names the bench; the rail says where in the book's steps it is.
  const header = (
    <div className="flex min-w-0 flex-col gap-3 px-4 pt-1 sm:px-5">
      <StepRail steps={steps} current={step} onStep={toStep} />
    </div>
  );

  const startRead = () => {
    setStep('read');
    void reader.read();
  };
  const check = reader.check;
  const summaryIsButton = !!reader.bar.label && !reader.bar.running && reader.bar.label === summary;
  const barContent =
    step === 'draw' ? (
      <DrawBar studio={studio} onDone={onClose} />
    ) : step === 'storyboard' ? (
      <StoryboardBar cast={cast} onDone={onClose} onDraw={steps.some((s) => s.id === 'draw') ? () => toStep('draw') : undefined} />
    ) : step === 'cast' ? (
      <div className="flex min-w-0 flex-1 items-center justify-end gap-3">
        <p className={cn('m-0 min-w-0 flex-1 text-[13px] leading-5', MUTED)}>Naming the people and fixing their looks is free.</p>
        <Button disabled={!steps.find((s) => s.id === 'storyboard')?.reachable} onClick={() => setStep('storyboard')}>
          Next: the storyboard
        </Button>
      </div>
    ) : step === 'check' && check ? (
      <ConfirmBar check={check} reader={reader} onDone={onClose} />
    ) : step === 'read' ? (
      <ReadBarView reader={reader} onCheck={() => setStep('check')} />
    ) : (
      <div className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
        {/* Where the photos are, on every screen and for screen readers; on a phone it is only kept for screen readers
            when the Read button already says the same ("Waiting for 2 photos"). */}
        <p className={cn('m-0 min-w-0 text-[13px] leading-5 sm:flex-1 sm:truncate', MUTED, summaryIsButton && 'sr-only sm:not-sr-only')} aria-live="polite">
          {summary}
        </p>
        {reader.bar.label && !reader.bar.running ? (
          <div className="flex min-w-0 items-center justify-end gap-2 sm:flex-none">
            <Button variant="ghost" onClick={onClose}>
              Done
            </Button>
            <ReadBarView reader={{ ...reader, read: async () => startRead() }} onCheck={() => setStep('check')} />
          </div>
        ) : (
          <div className="flex justify-end">
            <Button onClick={reader.bar.running ? () => setStep('read') : onClose}>{reader.bar.running ? 'See it read' : 'Done'}</Button>
          </div>
        )}
      </div>
    );
  const bottom = (
    <div className="sticky bottom-0 flex items-center justify-between gap-3 border-t border-[var(--ds-hairline)] bg-[var(--ds-surface)] px-4 py-3 sm:px-5" style={{ paddingBottom: 'calc(0.75rem + var(--sa-bottom-eff, 0px))' }}>
      {barContent}
    </div>
  );

  const gapPicker = (
    <input
      ref={gapInput}
      type="file"
      accept={RASTER_ACCEPT_ATTR}
      className="sr-only"
      tabIndex={-1}
      aria-hidden
      onChange={(e) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (file) bench.addFiles([file]);
        else gapFill.current = null;
      }}
    />
  );

  const snapPicker = (
    <input
      ref={snapInput}
      type="file"
      accept={RASTER_ACCEPT_ATTR}
      capture="environment"
      className="sr-only"
      tabIndex={-1}
      aria-hidden
      onChange={(e) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (file) bench.addFiles([file]);
        else snapFor.current = null;
      }}
    />
  );

  const retake = (
    <input
      ref={retakeInput}
      type="file"
      accept={RASTER_ACCEPT_ATTR}
      capture="environment"
      className="sr-only"
      tabIndex={-1}
      aria-hidden
      onChange={(e) => {
        const file = e.target.files?.[0];
        const id = retaking.current;
        retaking.current = null;
        e.target.value = '';
        if (file && id) bench.addFiles([file], { replaces: id });
      }}
    />
  );

  const editor = editingPhoto ? (
    <CornerAdjust
      key={editing ?? undefined}
      open
      onClose={() => setEditing(null)}
      pageName={tiles.find((t) => t.photoId === editing)?.pageLabel ?? 'Page'}
      src={editSrc}
      quad={editingPhoto.recipe.asIs ? FULL_FRAME : editingPhoto.recipe.quad}
      detected={detected}
      fullScreen={presentation === 'phone'}
      coarse={ff.coarse}
      preview={preview}
      onSave={saveCorners}
    />
  ) : null;

  const wide = ff.width >= 900 && !(ff.coarse && ff.orientation === 'portrait') && presentation !== 'phone';
  const columns: 1 | 2 | 3 = presentation === 'phone' ? 1 : presentation === 'tablet' || ff.width < 1280 ? 2 : 3;
  const body =
    step === 'draw' && bench.book ? (
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5">
        <DrawStep studio={studio} presentation={presentation} urlFor={urlFor} onClose={onClose} />
      </div>
    ) : step === 'cast' && bench.book?.text?.confirmedAt ? (
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5">
        <CastLookStep studio={studio} cast={cast} wide={presentation !== 'phone' && ff.width >= 720} coarse={ff.coarse} urlFor={urlFor} onSnap={snapDrawing} onSnapLook={() => snapDrawing(null)} onClose={onClose} />
      </div>
    ) : step === 'storyboard' && bench.book?.text?.confirmedAt ? (
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5">
        <StoryboardStep studio={studio} cast={cast} columns={columns} />
      </div>
    ) : step === 'check' && check && bench.book ? (
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5">
        <ReadThrough book={bench.book} check={check} reader={reader} wide={wide} urlFor={urlFor} onAddForGap={addForGap} />
      </div>
    ) : step === 'read' ? (
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5">
        <ReadStep studio={studio} reader={reader} tray={trayProps} />
      </div>
    ) : presentation === 'tablet' ? (
      <div className="grid min-h-0 flex-1 grid-cols-2 overflow-hidden">
        <div className="min-h-0 overflow-y-auto px-4 py-4" onClickCapture={(e) => {
          const li = (e.target as HTMLElement).closest('[data-slot="handmade-tile"]');
          const at = li ? [...(li.parentElement?.children || [])].indexOf(li) : -1;
          const t = at >= 0 ? tiles[at] : undefined;
          if (t?.photoId) setChosen(t.photoId);
        }}>
          {tray}
        </div>
        <div className="min-h-0 overflow-y-auto border-l border-[var(--ds-hairline)]">
          <ChosenPage tile={tiles.find((t) => t.photoId === chosen) ?? tiles.find((t) => !!t.photo)} urlFor={urlFor} onMenu={onMenu} />
        </div>
      </div>
    ) : (
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5">{tray}</div>
    );

  const content = (
    <div className="flex h-full min-h-0 flex-col" data-slot="handmade-bench" data-presentation={presentation}>
      {header}
      {body}
      {photoLine && (
        <p data-slot="handmade-photo-line" className="m-0 px-4 py-2 text-[13px] leading-5 text-[var(--ds-ink)] sm:px-5">
          {photoLine}
        </p>
      )}
      {bottom}
      {retake}
      {gapPicker}
      {snapPicker}
      {editor}
    </div>
  );

  if (presentation === 'phone') {
    return (
      <BottomSheet open={open} onClose={onClose} label="Your handmade book" title="Handmade book" detents={['full']} modal>
        {content}
      </BottomSheet>
    );
  }
  const width = presentation === 'tablet' ? Math.min(ff.width, 980) : Math.max(560, Math.min(ff.width - 420, 1280));
  return (
    <SideSheet open={open} onClose={onClose} label="Your handmade book" title="Handmade book" side="right" modal={presentation === 'tablet'} width={width}>
      {content}
    </SideSheet>
  );
}

export default HandmadeBench;
