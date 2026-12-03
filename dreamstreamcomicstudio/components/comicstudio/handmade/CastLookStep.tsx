// The Cast & look step of the Book bench (free): the cleaned cover with its figures (CoverCast), a card for each cast
// member (the artist's own drawing, used exactly as drawn, or "We'll draw them the way the cover draws people" for
// someone only in the words), the props, and the look card. Phone: the cover full width, the cards below; tablet and
// desktop: the cover on the left, the cards on the right.
//
// The moment: naming a figure glides it out of its spot on the cover into its card (a FLIP on --ds-motion-enter; a
// cross-fade with reduced motion). The cast is built on the server (handmade_build, free) right after each change, and
// right after the words are confirmed ("Getting the cast ready…"); a build that never landed offers to try again.
// "Change" on the look closes the bench and opens the studio's Style tab; a book with no drawings snaps one for its look.
// The by-line card says the artist's name at the bottom of the cover is hidden on shared copies (BylineCard).

import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Crop, RotateCw } from 'lucide-react';
import type { CharacterLook } from '../../../shared/comic/doc';
import { buildSource } from '../../../shared/comic/handmade/source';
import type { Box1000 } from '../../../shared/comic/handmade/types';
import { Button } from '../../ds/Button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '../../ds/Dialog';
import { useReducedMotion } from '../../ds/useReducedMotion';
import { FOCUS_RING, MUTED, OVERLINE, RADIUS_CONTROL } from '../../chat/studioDesign';
import { cn } from '../../../lib/utils';
import type { StudioController } from '../types';
import { BoxEditor } from './BoxEditor';
import { BUILD_ACTIVITY_LABEL, castCardsOf, figuresOf, lookOf, nameChipsOf, pickablePhotosOf, type CastCardView, type NameChip } from './castModel';
import { CoverCast, NEW_BOX_KEY } from './CoverCast';
import { HandmadeCastCard } from './HandmadeCastCard';
import { LookCard } from './LookCard';
import type { HandmadeCast } from './useHandmadeCast';
import { currentFlat, photoById, photosRemoved } from '../../../shared/comic/handmade/book';
import { BylineCard } from './BylineCard';

export interface CastLookStepProps {
  studio: StudioController;
  cast: HandmadeCast;
  wide: boolean;
  coarse: boolean;
  urlFor(path: string | undefined, width?: number): string | undefined;
  /** "Draw them yourself and snap it": the bench takes the photo and makes it this character's drawing. */
  onSnap(characterId: string): void;
  /** "Snap a drawing" on a book with no drawings: the bench takes the photo and the look comes from it. */
  onSnapLook?(): void;
  /** Closes the bench (the look's "Change" opens the studio's Style tab behind it). */
  onClose?(): void;
}

/** Reads a motion token's duration in ms (e.g. "320ms"), with a fallback. */
const motionMs = (token: string, fallback: number): number => {
  if (typeof window === 'undefined') return fallback;
  const v = getComputedStyle(document.documentElement).getPropertyValue(token).trim();
  const n = parseFloat(v);
  return Number.isFinite(n) && n > 0 ? (v.endsWith('ms') ? n : n * 1000) : fallback;
};

/** Pick from another page: choose a page, box the figure, use it. */
function PickDialog({ open, onClose, photos, name, urlFor, coarse, onUse }: { open: boolean; onClose(): void; photos: { photoId: string; path: string; label: string }[]; name: string; urlFor: CastLookStepProps['urlFor']; coarse: boolean; onUse(photoId: string, box: Box1000): void }) {
  // One photo to box on: straight to it.
  const [photoId, setPhotoId] = useState<string | null>(photos.length === 1 ? photos[0].photoId : null);
  const [box, setBox] = useState<Box1000>([300, 250, 400, 500]);
  const chosen = photos.find((p) => p.photoId === photoId);
  return (
    <Dialog open={open} onOpenChange={(o) => (!o ? onClose() : undefined)}>
      <DialogContent size="lg">
        <DialogHeader>
          <DialogTitle>{chosen ? `Box ${name} on ${chosen.label.toLowerCase()}` : `Where is ${name} drawn?`}</DialogTitle>
        </DialogHeader>
        {!chosen ? (
          photos.length ? (
            <ul className="m-0 grid list-none grid-cols-3 gap-3 p-0 sm:grid-cols-4">
              {photos.map((p) => (
                <li key={p.photoId}>
                  <button type="button" onClick={() => setPhotoId(p.photoId)} className={cn('flex w-full flex-col gap-1 text-left', FOCUS_RING, RADIUS_CONTROL)}>
                    <span className={cn('relative block aspect-[3/4] w-full overflow-hidden border border-[var(--ds-hairline)] bg-[var(--ds-well)]', RADIUS_CONTROL)}>
                      <img src={urlFor(p.path, 480)} alt="" className="absolute inset-0 size-full object-contain" />
                    </span>
                    <span className="text-[13px] leading-5 text-[var(--ds-ink)]">{p.label}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className={cn('m-0 text-[13px] leading-5', MUTED)}>No pages are straight yet.</p>
          )
        ) : (
          <div className={cn('relative mx-auto w-full max-w-md overflow-hidden border border-[var(--ds-hairline)] bg-[var(--ds-well)]', RADIUS_CONTROL)} style={{ aspectRatio: '3 / 4' }}>
            <img src={urlFor(chosen.path, 1080)} alt={chosen.label} className="absolute inset-0 size-full object-contain" draggable={false} />
            <BoxEditor box={box} label={name} coarse={coarse} onChange={setBox} onCommit={setBox} />
          </div>
        )}
        <DialogFooter>
          {chosen && (
            <Button variant="ghost" onClick={() => setPhotoId(null)}>
              Another page
            </Button>
          )}
          <Button variant="ghost" onClick={onClose}>
            Not now
          </Button>
          {chosen && (
            <Button
              onClick={() => {
                onUse(chosen.photoId, box);
                onClose();
              }}
            >
              <Crop aria-hidden />
              Use this drawing
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function CastLookStep({ studio, cast, wide, coarse, urlFor, onSnap, onSnapLook, onClose }: CastLookStepProps) {
  const doc = studio.doc;
  const book = doc?.handmade;
  const reduce = useReducedMotion();
  const src = useMemo(() => (book ? buildSource(book) : undefined), [book]);
  const figures = useMemo(() => (doc && book ? figuresOf(doc, book) : []), [doc, book]);
  const chips = useMemo(() => (doc ? nameChipsOf(doc, book) : []), [doc, book]);
  const cards = useMemo(() => (doc && book ? castCardsOf(doc, book, src) : []), [doc, book, src]);
  const look = useMemo(() => (doc ? lookOf(doc, book) : null), [doc, book]);
  const coverFlat = currentFlat(photoById(book, book?.coverPhotoId));
  const coverUrl = coverFlat ? urlFor(coverFlat.path, 1080) : undefined;
  const coverPhotoId = coverFlat ? book?.coverPhotoId : undefined;
  const pickable = useMemo(() => pickablePhotosOf(book), [book]);
  const [picking, setPicking] = useState<CastCardView | null>(null);

  // FLIP: a figure named a moment ago glides from its box on the cover into its card.
  const boxEls = useRef(new Map<string, HTMLElement>());
  const cardArt = useRef(new Map<string, HTMLElement>());
  const flying = useRef<{ figureId: string; characterId: string; from: DOMRect } | null>(null);
  const known = useRef(new Set(cards.filter((c) => c.figureId).map((c) => c.characterId)));
  useLayoutEffect(() => {
    const fly = flying.current;
    for (const c of cards) {
      if (!c.figureId || known.current.has(c.characterId)) continue;
      known.current.add(c.characterId);
      const el = cardArt.current.get(c.characterId);
      if (!el || !fly || fly.characterId !== c.characterId) continue;
      flying.current = null;
      const to = el.getBoundingClientRect();
      if (!to.width || !to.height || typeof el.animate !== 'function') continue;
      const ms = motionMs('--ds-motion-enter', 320);
      if (reduce) {
        el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: Math.min(ms, 200), easing: 'ease-out' });
        continue;
      }
      const dx = fly.from.left - to.left;
      const dy = fly.from.top - to.top;
      const sx = fly.from.width / to.width;
      const sy = fly.from.height / to.height;
      el.animate([{ transformOrigin: 'top left', transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})` }, { transformOrigin: 'top left', transform: 'none' }], { duration: ms, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' });
    }
  }, [cards, reduce]);

  if (!doc || !book || !look) return null;
  const confirmed = !!book.text?.confirmedAt;
  // This bench's own build, or one the server runs for the confirm or a straightened drawing (its stream's activity).
  const building = cast.sending === 'build' || (studio.activity ?? []).some((a) => a.phase === 'start' && a.label === BUILD_ACTIVITY_LABEL);
  const drawnCards = cards.filter((c) => c.from !== 'words');
  const wordCards = cards.filter((c) => c.from === 'words');
  /** The glide starts where the box is now (the chosen box's frame, or the new box). */
  const glideFrom = (key: string, characterId: string) => {
    const el = boxEls.current.get(key);
    if (!el) return;
    flying.current = { figureId: key, characterId, from: el.getBoundingClientRect() };
    known.current.delete(characterId);
  };
  const pickOf = (figureId: string) => figures.find((f) => f.id === figureId && f.pickId);

  const cover = (
    <CoverCast
      coverUrl={coverUrl}
      figures={figures}
      chips={chips}
      coarse={coarse}
      boxRef={(id, el) => {
        if (el) boxEls.current.set(id, el);
        else boxEls.current.delete(id);
      }}
      onName={(figureId, chip) => {
        if (chip) glideFrom(figureId, chip.castId);
        const drawnHere = pickOf(figureId);
        if (drawnHere && coverPhotoId) {
          // A box the family drew: named again, or gone ("Nobody in the story").
          if (chip) void cast.pick({ id: drawnHere.id, photoId: coverPhotoId, box: drawnHere.box, kind: 'figure', characterId: chip.castId, create: chip });
          else void cast.removePick(drawnHere.id);
          return;
        }
        void cast.nameFigure(figureId, chip);
      }}
      onBox={(figureId, box) => {
        const drawnHere = pickOf(figureId);
        if (drawnHere && coverPhotoId && drawnHere.characterId) void cast.pick({ id: drawnHere.id, photoId: coverPhotoId, box, kind: 'figure', characterId: drawnHere.characterId });
        else void cast.moveFigure(figureId, box);
      }}
      {...(confirmed && coverPhotoId
        ? {
            onAdd: (box: Box1000, chip: NameChip) => {
              glideFrom(NEW_BOX_KEY, chip.castId);
              void cast.pick({ photoId: coverPhotoId, box, kind: 'figure', characterId: chip.castId, create: chip });
            }
          }
        : {})}
    />
  );

  const cardList = (list: CastCardView[]) => (
    <ul className="m-0 flex list-none flex-col gap-3 p-0">
      {list.map((c) => (
        <li key={c.characterId}>
          <HandmadeCastCard
            ref={(el) => {
              if (el) cardArt.current.set(c.characterId, el);
              else cardArt.current.delete(c.characterId);
            }}
            card={c}
            urlFor={urlFor}
            onLook={(patch: Partial<CharacterLook>) => void cast.setLook(c.characterId, patch)}
            {...(c.from === 'words' ? { onSnap: () => onSnap(c.characterId) } : {})}
            {...(c.from !== 'cover' && !photosRemoved(book) ? { onPick: () => setPicking(c) } : {})}
            {...(c.from === 'pick' && c.pickId ? { onUnpick: () => void cast.removePick(c.pickId!) } : {})}
          />
        </li>
      ))}
    </ul>
  );

  const side = (
    <div className="flex min-w-0 flex-col gap-4">
      {!confirmed && <p className={cn('m-0 text-[13px] leading-5', MUTED)}>Confirm the words first: the cast comes from the people in them.</p>}
      {building && (
        <p className={cn('m-0 text-[13px] leading-5', MUTED)} role="status" aria-live="polite">
          Getting the cast ready…
        </p>
      )}
      {confirmed && !book.build && !building && (
        // The build after Confirm never landed (a storage hiccup): the storyboard opens once it does.
        <div className="flex flex-wrap items-center gap-2" role="status">
          <p className="m-0 min-w-0 flex-1 text-[13px] leading-5 text-[var(--ds-ink)]">The cast and the look aren't ready yet. It's free.</p>
          <Button size="sm" variant="outline" onClick={() => void cast.build()}>
            <RotateCw aria-hidden />
            Try again
          </Button>
        </div>
      )}
      {cast.problem && (
        <p className="m-0 text-[13px] leading-5 text-[var(--ds-ink)]" role="alert">
          {cast.problem}
        </p>
      )}
      {drawnCards.length > 0 && (
        <section aria-label="Drawn by the artist" className="flex flex-col gap-2">
          <p className={OVERLINE}>Drawn by the artist</p>
          {cardList(drawnCards)}
        </section>
      )}
      {wordCards.length > 0 && (
        <section aria-label="Only in the words" className="flex flex-col gap-2">
          <p className={OVERLINE}>Only in the words</p>
          {cardList(wordCards)}
        </section>
      )}
      <LookCard
        look={look}
        urlFor={urlFor}
        // The picker is the studio's Style tab, behind the bench: the bench closes to show it.
        onChange={() => {
          onClose?.();
          studio.setTab('style');
        }}
        {...(onSnapLook ? { onSnap: onSnapLook } : {})}
      />
      <BylineCard studio={studio} urlFor={urlFor} coarse={coarse} />
    </div>
  );

  return (
    <div className="flex min-w-0 flex-col gap-4" data-slot="handmade-cast">
      {wide ? (
        <div className="grid min-w-0 grid-cols-[minmax(0,5fr)_minmax(0,6fr)] gap-5">
          <div className="min-w-0">{cover}</div>
          {side}
        </div>
      ) : (
        <>
          {cover}
          {side}
        </>
      )}
      {picking && (
        <PickDialog
          open
          onClose={() => setPicking(null)}
          photos={pickable}
          name={picking.name}
          urlFor={urlFor}
          coarse={coarse}
          // "Pick another" replaces the pick it came from; a first pick is a new one.
          onUse={(photoId, box) => void cast.pick({ ...(picking.pickId ? { id: picking.pickId } : {}), photoId, box, kind: picking.thing ? 'prop' : 'figure', characterId: picking.characterId })}
        />
      )}
    </div>
  );
}
