// The Effects drawer's body (fn-effects; docs/features/pro-edit.md § Effects for everyone): where the effect goes (a
// panel or the whole page), a grid of tiles — each the page's own drawing cropped to that place with the effect composed
// on it, through the same page tree every renderer draws (compose → renderFx) — sound words in the base SFX faces, and
// what is already there with Select and Remove. A tap is one free `layer` op (or a sound word's line and balloon) with
// one Undo. The drawer (EffectsDrawer) and the Pro workspace's Assets panel (AssetsPanel) both show it.
//
// Free software only: no price, no spend, no redraw; this folder never imports editActionFor and never calls studio.act
// (proEdit.contract.test.ts scans it). Previews are still pictures, as the effects print: nothing animates.

import React, { useEffect, useId, useMemo, useState } from 'react';
import { Check, Trash2, Wand2 } from 'lucide-react';
import { cn } from '../../../../lib/utils';
import { FOCUS_RING, INK, MUTED, OVERLINE, RADIUS_CONTROL, TRANSITION } from '../../../chat/studioDesign';
import type { ComicDoc, Page } from '../../../../shared/comic/doc';
import type { SfxEffect } from '../../../../shared/comic/lettering/style';
import { PRO_FREE_FOOTER } from '../../../../shared/comic/pro/types';
import { SOUND_WORD_MAX, effectTileOps, removeEffectOps, soundWordOps, type EffectTile, type SoundWord } from '../../../../shared/comic/assets/effects';
import { composeScene, ensureFxDrawings, fxDrawingsPending } from '../../compose/pageNodes';
import { ComposeLayer } from '../../compose/ComposeLayer';
import { cssFontFamily } from '../../i18n/scriptFonts';
import { SfxStylePicker } from '../../lettering/SfxStylePicker';
import { GhostButton } from '../../board/ui';
import type { StudioController } from '../../types';
import {
  SOUND_TILES,
  areaOf,
  effectGroupsView,
  effectsHere,
  effectsPageNote,
  previewDocFor,
  soundWordsBlocked,
  startPanelOf,
  whereKey,
  whereWords,
  type EffectWhere
} from './effectsModel';

export interface EffectsPickerProps {
  studio: StudioController;
  /** The stored doc and page (effects are the same in every language). */
  doc: ComicDoc;
  page: Page;
  /** The place it opens on (VIS-1's "Add weather" passes its panel); else the selected balloon's panel, else panel 1. */
  panelId?: string;
  /** A translated edition is being edited: sound words start in the original. */
  editionLang?: string;
  /** The original language's name, for that note. */
  sourceName?: string;
  /** Selects the placed effect (the editor clears its balloon selection first); default: the studio selection. */
  onSelectLayer?: (id: string) => void;
  /** An effect or a sound word landed (the drawer closes on a phone). */
  onPlaced?: (what: { label: string; layerId?: string; lineId?: string }) => void;
  className?: string;
  testId?: string;
}

/** The preview of one tile: the page cropped to the place, the effect composed on it (the drawing loads once). */
const TilePreview: React.FC<{ studio: StudioController; doc: ComicDoc; page: Page; where: EffectWhere; tileId: string; imageUrl?: string; tick: number }> = ({
  studio,
  doc,
  page,
  where,
  tileId,
  imageUrl,
  tick
}) => {
  const preview = useMemo(() => previewDocFor(doc, page, tileId, where), [doc, page, tileId, where]);
  const previewPage = preview?.pages.find((p) => p.id === page.id);
  const scene = useMemo(
    () =>
      preview && previewPage
        ? composeScene(preview, previewPage, { resolve: { rasterUrl: imageUrl, urlForPath: (path, widthPx) => studio.urlFor(path, widthPx ? { width: widthPx } : undefined), widthPx: 240 } })
        : null,
    // `tick` re-composes once the effect drawings arrive (renderFx draws nothing before).
    [preview, previewPage, imageUrl, studio, tick]
  );
  const area = areaOf(doc, page, where);
  const aspect = scene && scene.aspect > 0 ? scene.aspect : 2 / 3;
  const ratio = Math.max(0.4, Math.min(2.5, (area.w * aspect) / Math.max(area.h, 0.01)));
  return (
    <span aria-hidden className={cn('relative block w-full overflow-hidden bg-[var(--ds-well)]', RADIUS_CONTROL)} style={{ aspectRatio: String(ratio) }} data-testid="effect-preview">
      <span
        className="absolute block"
        style={{ left: `${(-area.x / area.w) * 100}%`, top: `${(-area.y / area.h) * 100}%`, width: `${100 / area.w}%`, height: `${100 / area.h}%` }}
      >
        {imageUrl && scene?.mode !== 'panels' && <img src={imageUrl} alt="" draggable={false} className="absolute inset-0 h-full w-full select-none object-fill" />}
        {scene && <ComposeLayer scene={scene} testId="effect-preview-art" />}
      </span>
    </span>
  );
};

const tileClass = cn(
  'group flex min-h-11 min-w-0 flex-col items-stretch gap-1 p-1 text-left',
  RADIUS_CONTROL,
  'border border-[var(--ds-hairline)] bg-[var(--ds-surface)] hover:border-[var(--ds-control-border-hover)] hover:bg-[var(--ds-hover)]',
  'disabled:cursor-default disabled:opacity-50',
  TRANSITION,
  'motion-reduce:transition-none',
  FOCUS_RING
);
/** The drawer's buttons hold still under reduced motion: the popover shows its content by flipping `visibility`, which
 *  the controls' transition-all would otherwise animate. */
const STILL = 'motion-reduce:transition-none';

export const EffectsPicker: React.FC<EffectsPickerProps> = ({ studio, doc, page, panelId, editionLang, sourceName, onSelectLayer, onPlaced, className, testId = 'effects-picker' }) => {
  const uid = useId();
  const [where, setWhere] = useState<EffectWhere>(() => {
    const start = startPanelOf(page, { panelId, lineIds: studio.selection?.pageId === page.id ? studio.selection.lineIds : undefined });
    return start ? { panelId: start } : 'page';
  });
  // A place that left the page (a panel removed meanwhile) falls back to the first panel.
  const place: EffectWhere = where !== 'page' && !page.panels.some((p) => p.id === where.panelId) ? (page.panels[0] ? { panelId: page.panels[0].id } : 'page') : where;
  const [status, setStatus] = useState('');
  const [face, setFace] = useState<SfxEffect | undefined>(undefined);
  const [own, setOwn] = useState('');
  // The effect drawings load once, lazily (compose's loader); the tiles re-compose when they arrive.
  const [tick, setTick] = useState(0);
  // Effects go only on a drawn page whose art the owner may see (effectsCanGoOn): elsewhere the picker says why instead.
  const pageNote = effectsPageNote(page);
  useEffect(() => {
    if (pageNote) return;
    const probe = previewDocFor(doc, page, 'rain', 'page')?.pages.find((p) => p.id === page.id);
    if (!probe || !fxDrawingsPending(probe)) return;
    let live = true;
    void ensureFxDrawings(probe).then((loaded) => {
      if (live && loaded) setTick((t) => t + 1);
    });
    return () => {
      live = false;
    };
  }, [doc, page, pageNote]);

  const imageUrl = page.render.asset ? studio.urlFor(page.render.asset, { width: 480 }) : undefined;
  const groups = useMemo(() => effectGroupsView(), []);
  const here = effectsHere(page, place);
  const placeWords = whereWords(page, place);
  const soundBlocked = soundWordsBlocked(doc, editionLang, sourceName);
  const soundPanel = place === 'page' ? undefined : place.panelId;
  const select = (id: string) => (onSelectLayer ? onSelectLayer(id) : studio.setSelection({ pageId: page.id, lineIds: [], layerIds: [id], surface: 'page_editor' }));

  const placeTile = (tile: EffectTile) => {
    const r = effectTileOps(doc, page, tile.id, place);
    if (r.ok === false) {
      setStatus(r.reason);
      return;
    }
    // The edit lands at once (optimistic) with one Undo; a refusal from the server says so here.
    void studio.patch(r.ops, { undo: true, label: r.label, onFailed: () => setStatus(`${tile.name} couldn’t be added. Try again.`) });
    select(r.id);
    setStatus(`${tile.name} added to ${placeWords}. Drag it to move it; Undo takes it off.`);
    onPlaced?.({ label: r.label, layerId: r.id });
  };

  const placeWord = (word: SoundWord | string) => {
    if (!soundPanel) return;
    const text = typeof word === 'string' ? word : word.text;
    const look = face ?? (typeof word === 'string' ? 'filled_stroke' : word.face);
    const r = soundWordOps(doc, page, soundPanel, text, look);
    if (r.ok === false) {
      setStatus(r.reason);
      return;
    }
    void studio.patch(r.ops, { undo: true, label: r.label, onFailed: () => setStatus('That sound word couldn’t be added. Try again.') });
    if (typeof word === 'string') setOwn('');
    setStatus(`${r.label.replace(/^Add /, '')} added to ${placeWords}.`);
    onPlaced?.({ label: r.label, lineId: r.id });
  };

  const removeOne = (id: string, name: string) => {
    const ops = removeEffectOps(page, [id]);
    if (!ops.length) return;
    void studio.patch(ops, { undo: true, label: `Remove ${name.toLowerCase()}` });
    setStatus(`${name} removed from ${placeWords}.`);
  };

  const sfxFont = cssFontFamily(doc.format?.language || 'en', 'sfx');
  const tileLabel = (name: string) => `Add ${name.toLowerCase()} to ${placeWords}`;

  if (pageNote) {
    return (
      <div className={cn('flex min-w-0 flex-col gap-2', INK, className)} data-testid={testId}>
        <p className={cn('m-0 text-[13px] leading-snug', MUTED)} data-testid="effects-page-note">
          {pageNote}
        </p>
        <p className={cn('m-0 text-[11.5px]', MUTED)}>{PRO_FREE_FOOTER}</p>
      </div>
    );
  }

  return (
    <div className={cn('flex min-w-0 flex-col gap-3', INK, className)} data-testid={testId}>
      <fieldset className="m-0 min-w-0 border-0 p-0">
        <legend className={cn('mb-1.5 p-0', OVERLINE)}>Where</legend>
        <div role="radiogroup" aria-label="Where the effect goes" className="flex min-w-0 flex-wrap gap-1.5" data-testid="effects-where">
          {[...page.panels.map((p): { key: string; label: string; w: EffectWhere } => ({ key: p.id, label: `Panel ${p.n}`, w: { panelId: p.id } })), { key: 'page', label: 'Whole page', w: 'page' as const }].map((o) => {
            const on = whereKey(place) === o.key;
            return (
              <label key={o.key} className="relative min-w-0">
                <input type="radio" name={`${uid}-where`} className="peer sr-only" checked={on} onChange={() => setWhere(o.w)} />
                <span
                  className={cn(
                    'inline-flex min-h-9 cursor-pointer items-center gap-1 border px-3 text-[12.5px] coarse:min-h-11',
                    RADIUS_CONTROL,
                    'peer-focus-visible:ring-2 peer-focus-visible:ring-[var(--ds-ring)]',
                    on ? 'border-[var(--ds-ink)] bg-[var(--ds-surface-strong)] font-semibold' : 'border-[var(--ds-hairline)] bg-[var(--ds-surface)] hover:bg-[var(--ds-hover)]'
                  )}
                >
                  {on && <Check className="h-3.5 w-3.5 shrink-0" aria-hidden />}
                  {o.label}
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>

      {groups.map((g) => (
        <section key={g.id} aria-labelledby={`${uid}-${g.id}`} className="min-w-0">
          <h3 id={`${uid}-${g.id}`} className={cn('m-0 mb-1.5', OVERLINE)}>
            {g.name}
          </h3>
          <div className="grid min-w-0 grid-cols-3 gap-2 sm:grid-cols-4" data-testid={`effects-group-${g.id}`}>
            {g.tiles.map((t) => (
              <button key={t.id} type="button" className={tileClass} aria-label={tileLabel(t.name)} data-tile={t.id} onClick={() => placeTile(t)}>
                <TilePreview studio={studio} doc={doc} page={page} where={place} tileId={t.id} imageUrl={imageUrl} tick={tick} />
                <span className="min-w-0 truncate px-0.5 text-[12px] font-medium leading-4">{t.name}</span>
              </button>
            ))}
          </div>
        </section>
      ))}

      <section aria-labelledby={`${uid}-sound`} className="min-w-0" data-testid="effects-sound">
        <h3 id={`${uid}-sound`} className={cn('m-0 mb-1.5', OVERLINE)}>
          Sound words
        </h3>
        {soundBlocked || !soundPanel ? (
          <p className={cn('m-0 text-[12px] leading-snug', MUTED)} data-testid="effects-sound-note">
            {soundBlocked ?? 'Pick a panel for a sound word.'}
          </p>
        ) : (
          <div className="flex min-w-0 flex-col gap-2">
            <div className="grid min-w-0 grid-cols-3 gap-2">
              {SOUND_TILES.map((w) => (
                <button key={w.id} type="button" className={cn(tileClass, 'items-center justify-center py-2')} aria-label={`Add ${w.text} to ${placeWords}`} data-sound={w.id} onClick={() => placeWord(w)}>
                  <span className="min-w-0 truncate text-[17px] leading-6" style={{ fontFamily: sfxFont }} lang={doc.format?.language || 'en'}>
                    {w.text}
                  </span>
                </button>
              ))}
            </div>
            <form
              className="flex min-w-0 items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (own.trim()) placeWord(own);
              }}
            >
              <label className="sr-only" htmlFor={`${uid}-own`}>
                Your own sound word
              </label>
              <input
                id={`${uid}-own`}
                value={own}
                maxLength={SOUND_WORD_MAX}
                onChange={(e) => setOwn(e.target.value)}
                placeholder="Your own: SPLASH!"
                className={cn('min-h-9 min-w-0 flex-1 border border-[var(--ds-control-border)] bg-[var(--ds-canvas)] px-2.5 text-[13px] coarse:min-h-11 coarse:text-[16px]', RADIUS_CONTROL, FOCUS_RING)}
                data-testid="effects-own-word"
              />
              <GhostButton size="sm" type="submit" disabled={!own.trim()} className={STILL}>
                Add
              </GhostButton>
            </form>
            <SfxStylePicker value={face} languages={[doc.format?.language || 'en']} onPick={(f) => setFace(f as SfxEffect)} label="Sound word look" />
          </div>
        )}
      </section>

      <section aria-labelledby={`${uid}-here`} className="min-w-0" data-testid="effects-here">
        <h3 id={`${uid}-here`} className={cn('m-0 mb-1.5', OVERLINE)}>
          On {placeWords}
        </h3>
        {here.length ? (
          <ul className="m-0 flex min-w-0 list-none flex-col gap-1 p-0">
            {here.map(({ layer, name }) => (
              <li key={layer.id} className="flex min-w-0 items-center gap-2" data-layer={layer.id}>
                <Wand2 className={cn('h-3.5 w-3.5 shrink-0', MUTED)} aria-hidden />
                <span className="min-w-0 flex-1 truncate text-[13px]">{name}</span>
                <GhostButton size="xs" className={STILL} onClick={() => select(layer.id)} aria-label={`Select ${name.toLowerCase()} to move it`}>
                  Select
                </GhostButton>
                <GhostButton size="xs" className={STILL} disabled={!!layer.locked} onClick={() => removeOne(layer.id, name)} aria-label={`Remove ${name.toLowerCase()}`}>
                  <Trash2 className="h-3.5 w-3.5" aria-hidden /> Remove
                </GhostButton>
              </li>
            ))}
          </ul>
        ) : (
          <p className={cn('m-0 text-[12px]', MUTED)}>No effects here yet.</p>
        )}
      </section>

      <p role="status" aria-live="polite" className={cn('m-0 min-h-[1em] text-[12px]', MUTED)} data-testid="effects-status">
        {status}
      </p>
      <p className={cn('m-0 text-[11.5px]', MUTED)}>{PRO_FREE_FOOTER}</p>
    </div>
  );
};

export default EffectsPicker;
