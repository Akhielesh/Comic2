// The Book bench: where a family turns photos of a handmade book into a straight, clean shelf of pages, at no cost.
//
//   Phone (< 640 px or the phone layout)  a full-height sheet: safe areas, one sticky bottom bar.
//   Tablet (touch, ≥ 640 px)              a two-pane sheet: the tray on one side, the chosen page on the other.
//   Desktop                               it fills the studio's stage; the conversation keeps its column.
//
// A step rail shows the steps that exist (this release: Photos) with the current one marked; the bottom bar has one
// action, Done. Everything lives in doc.handmade, so the bench can close at any moment and lose nothing that was sent.
// Nothing here spends: every photo is cleaned by software, here for the preview and on the server for good.

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, Camera, Crop, RotateCw, Star, Trash2 } from 'lucide-react';
import { shownAssetOf } from '../../../shared/comic/handmade/book';
import { defaultRecipe } from '../../../shared/comic/handmade/recipe';
import type { Quad } from '../../../shared/comic/handmade/types';
import { Button } from '../../ds/Button';
import { MUTED, OVERLINE, RADIUS_CONTROL, SEGMENTED_ACTIVE, SEGMENTED_TRACK } from '../../chat/studioDesign';
import { cn } from '../../../lib/utils';
import { BottomSheet } from '../mobile/sheets/BottomSheet';
import { SideSheet } from '../mobile/sheets/SideSheet';
import { isPhoneLayout } from '../mobile/formFactor';
import { useFormFactor } from '../mobile/useFormFactor';
import type { StudioController } from '../types';
import { RASTER_ACCEPT_ATTR } from '../refs/downscale';
import { CornerAdjust, type CornerChoice } from './CornerAdjust';
import { summaryOf, type ProblemAction, type TileView } from './handmadeModel';
import { PhotoTray } from './PhotoTray';
import { useHandmadeBench } from './useHandmadeBench';

export interface HandmadeBenchProps {
  studio: StudioController;
  open: boolean;
  onClose(): void;
}

/** A step on the rail: SEGMENTED_ITEM's shape, with the ink SEGMENTED_ACTIVE gives the current one (no second ink). */
const STEP_ITEM = 'relative inline-flex h-9 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-[calc(var(--ds-radius-control)-2px)] px-3 text-[13px] font-medium';

/** The steps that exist in this release (the rail never shows one that does not). */
const STEPS = [{ id: 'photos', label: 'Photos' }] as const;

/** How the bench presents on this device. */
export const benchPresentationOf = (ff: { width: number; coarse: boolean; layout: Parameters<typeof isPhoneLayout>[0] }): 'phone' | 'tablet' | 'desktop' =>
  ff.width < 640 || isPhoneLayout(ff.layout) ? 'phone' : ff.coarse ? 'tablet' : 'desktop';

function StepRail() {
  return (
    <nav aria-label="Book steps">
      <ol className={cn(SEGMENTED_TRACK, 'm-0 list-none')}>
        {STEPS.map((s, i) => (
          <li key={s.id} className="flex min-w-0">
            <span aria-current="step" className={cn(STEP_ITEM, SEGMENTED_ACTIVE)}>
              <span className={MUTED}>{i + 1}</span>
              {s.label}
            </span>
          </li>
        ))}
      </ol>
    </nav>
  );
}

/** The chosen page, large, with its menu as buttons (the tablet's second pane). */
function ChosenPage({ tile, urlFor, onMenu }: { tile: TileView | undefined; urlFor: (p: string | undefined, w?: number) => string | undefined; onMenu: (t: TileView, a: 'rotate' | 'corners' | 'retake' | 'cover' | 'remove') => void }) {
  if (!tile?.photo) {
    return <p className={cn('m-0 p-6 text-[13px] leading-5', MUTED)}>Choose a photo to see it large, turn it or fix its corners.</p>;
  }
  const shown = shownAssetOf(tile.photo);
  const src = shown ? urlFor(shown.path, 720) : tile.local?.previewUrl ?? tile.local?.originalUrl ?? urlFor(tile.photo.ref.path, 720);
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
        <Button size="sm" variant="ghost" onClick={() => onMenu(tile, 'remove')}>
          <Trash2 aria-hidden />
          Remove
        </Button>
      </div>
    </div>
  );
}

export function HandmadeBench({ studio, open, onClose }: HandmadeBenchProps) {
  const ff = useFormFactor();
  const presentation = benchPresentationOf(ff);
  const bench = useHandmadeBench(studio, open);
  const [editing, setEditing] = useState<string | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [editSrc, setEditSrc] = useState<string | undefined>(undefined);
  const retakeInput = useRef<HTMLInputElement>(null);
  const retaking = useRef<string | null>(null);
  const urlFor = useCallback((path: string | undefined, width?: number) => (path ? studio.urlFor(path, width ? { width } : undefined) : undefined), [studio]);
  const tiles = bench.tiles;
  const summary = summaryOf(tiles);
  const comicUrl = typeof window !== 'undefined' && studio.doc ? `${window.location.origin}/?view=studio&id=${encodeURIComponent(studio.doc.id)}` : '';

  const photoOf = (id: string | null) => (id ? bench.book?.photos.find((p) => p.id === id) : undefined);
  const editingPhoto = photoOf(editing);
  const editingLocal = editing ? tiles.find((t) => t.photoId === editing)?.local : undefined;

  // The corner editor's photo: this device's file, or the stored original (decoded here for the preview).
  useEffect(() => {
    if (!editing || !editingPhoto || !bench.worker) {
      setEditSrc(undefined);
      return undefined;
    }
    let live = true;
    let made: string | undefined;
    const file = bench.fileOf(editing);
    const load = async () => {
      if (file) {
        made = URL.createObjectURL(file);
        if (live) setEditSrc(made);
        await bench.worker!.load(editing, file);
        return;
      }
      const signed = urlFor(editingPhoto.ref.path);
      if (live) setEditSrc(signed);
      if (!signed) return;
      try {
        const blob = await (await fetch(signed)).blob();
        if (live) await bench.worker!.load(editing, blob);
      } catch {
        /* no preview here: the server's flat shows when it lands */
      }
    };
    void load();
    return () => {
      live = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [editing, editingPhoto?.ref.path, bench.worker, bench.fileOf, urlFor, editingPhoto]);

  const preview = useCallback(
    async (quad: Quad, final: boolean): Promise<string | null> => {
      if (!editing || !editingPhoto || !bench.worker) return null;
      const recipe = { ...editingPhoto.recipe, quad, quadSource: 'manual' as const, asIs: undefined, geometryOnly: final ? editingPhoto.recipe.geometryOnly : true };
      const blob = await bench.worker.preview(editing, recipe, final ? 512 : 320);
      return blob ? URL.createObjectURL(blob) : null;
    },
    [editing, editingPhoto, bench.worker]
  );

  const saveCorners = (choice: CornerChoice) => {
    const id = editing;
    setEditing(null);
    if (!id) return;
    if ('asIs' in choice) void bench.setRecipe(id, { asIs: true }, 'use a photo as it is');
    else if ('geometryOnly' in choice) void bench.setRecipe(id, { quad: choice.quad, geometryOnly: true }, 'just crop a page');
    else if ('reset' in choice) void bench.setRecipe(id, { reset: true, quad: choice.quad }, 'reset a page’s corners');
    else void bench.setRecipe(id, { quad: choice.quad }, 'fix a page’s corners');
  };

  const startRetake = (photoId: string) => {
    retaking.current = photoId;
    retakeInput.current?.click();
  };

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

  const tray = (
    <PhotoTray
      tiles={tiles}
      room={bench.room}
      desktop={presentation === 'desktop'}
      comicUrl={comicUrl}
      urlFor={urlFor}
      onFiles={(files) => bench.addFiles(files)}
      onProblem={onProblem}
      onMenu={onMenu}
      onMove={(tile, dir) => tile.photoId && void bench.moveBy(tile.photoId, dir)}
    />
  );

  const header = (
    <div className="flex min-w-0 flex-col gap-3 px-4 pt-1 sm:px-5">
      <div className="flex min-w-0 items-center gap-2">
        <BookOpen className="size-5 shrink-0 text-[var(--ds-ink)]" aria-hidden />
        <p className="m-0 min-w-0 truncate text-[15px] font-semibold text-[var(--ds-ink)]">Your handmade book</p>
      </div>
      <StepRail />
    </div>
  );

  const bottom = (
    <div className="sticky bottom-0 flex items-center justify-between gap-3 border-t border-[var(--ds-hairline)] bg-[var(--ds-surface)] px-4 py-3 sm:px-5" style={{ paddingBottom: 'calc(0.75rem + var(--sa-bottom-eff, 0px))' }}>
      <p className={cn('m-0 min-w-0 truncate text-[13px]', MUTED)} aria-live="polite">
        {summary}
      </p>
      <Button onClick={onClose}>Done</Button>
    </div>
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
      open
      onClose={() => setEditing(null)}
      pageName={tiles.find((t) => t.photoId === editing)?.pageLabel ?? 'Page'}
      src={editSrc}
      quad={editingPhoto.recipe.asIs ? defaultRecipe().quad : editingPhoto.recipe.quad}
      detected={detected}
      fullScreen={presentation === 'phone'}
      coarse={ff.coarse}
      preview={preview}
      onSave={saveCorners}
    />
  ) : null;

  const body =
    presentation === 'tablet' ? (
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
      {bottom}
      {retake}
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
