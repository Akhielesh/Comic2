// One cast card of a handmade book. A figure the child drew shows its own crop ("Drawn by the artist: used exactly as
// drawn") with its look fields to fix; someone only in the words shows the story's own words about them ("We'll draw
// them the way the cover draws people") with "Draw them yourself and snap it" and "Pick from another page" (both free).

import React, { forwardRef, useEffect, useState } from 'react';
import { Camera, Crop, PenLine, X } from 'lucide-react';
import type { CharacterLook } from '../../../shared/comic/doc';
import { Button } from '../../ds/Button';
import { Input } from '../../ds/Input';
import { MUTED, OVERLINE, RADIUS_CONTROL, SECTION_CARD } from '../../chat/studioDesign';
import { cn } from '../../../lib/utils';
import { boxCrop, LOOK_FIELDS, type CastCardView } from './castModel';

export interface HandmadeCastCardProps {
  card: CastCardView;
  urlFor(path: string | undefined, width?: number): string | undefined;
  onLook(patch: Partial<CharacterLook>): void;
  onSnap?(): void;
  onPick?(): void;
  /** A picked drawing no longer used (they are drawn the way the cover draws people again). */
  onUnpick?(): void;
}

/** A look field saved when it is left (Enter or blur), never on every key. */
function LookField({ label, value, onSave }: { label: string; value: string; onSave(v: string): void }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const save = () => {
    if (text.trim() !== value.trim()) onSave(text.trim().slice(0, 160));
  };
  return (
    <label className="flex min-w-0 flex-col gap-1">
      <span className={cn('text-[12px] leading-4', MUTED)}>{label}</span>
      <Input
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            save();
          }
        }}
      />
    </label>
  );
}

export const HandmadeCastCard = forwardRef<HTMLElement, HandmadeCastCardProps>(function HandmadeCastCard({ card, urlFor, onLook, onSnap, onPick, onUnpick }, ref) {
  const drawn = card.from !== 'words';
  const crop = card.cropPath ? urlFor(card.cropPath, 480) : undefined;
  const pending = !crop && card.pending ? urlFor(card.pending.path, 1080) : undefined;
  return (
    <article className={cn(SECTION_CARD, 'flex min-w-0 gap-3 p-3')} aria-label={card.name} data-character={card.characterId}>
      <div ref={ref as React.Ref<HTMLDivElement>} className={cn('relative aspect-[3/4] w-24 shrink-0 overflow-hidden border border-[var(--ds-hairline)] bg-[var(--ds-surface)]', RADIUS_CONTROL)} data-slot="cast-card-art">
        {crop ? (
          <img src={crop} alt={`${card.name}, as the artist drew ${card.thing ? 'it' : 'them'}`} className="absolute inset-0 size-full object-contain" />
        ) : pending && card.pending ? (
          <div role="img" aria-label={`${card.name}, as the artist drew ${card.thing ? 'it' : 'them'}`} className="absolute inset-0 bg-no-repeat" style={{ backgroundImage: `url("${pending}")`, ...boxCrop(card.pending.box) }} />
        ) : (
          <div className={cn('absolute inset-0 flex items-center justify-center', MUTED)}>
            <PenLine className="size-6" aria-hidden />
          </div>
        )}
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="min-w-0">
          <h3 className="m-0 truncate text-[15px] font-semibold leading-6 text-[var(--ds-ink)]">{card.name}</h3>
          <p className={cn('m-0 text-[13px] leading-5', MUTED)}>{card.note}</p>
        </div>
        {drawn && !card.thing && (
          <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2">
            {LOOK_FIELDS.map((f) => (
              <LookField key={f.key} label={f.label} value={String(card.look[f.key] ?? '')} onSave={(v) => onLook({ [f.key]: v } as Partial<CharacterLook>)} />
            ))}
          </div>
        )}
        {!drawn && (
          <>
            {card.storyWords && (
              <div className="min-w-0">
                <p className={OVERLINE}>In the story</p>
                <p className="m-0 text-[13px] leading-5 text-[var(--ds-ink)]">{card.storyWords}</p>
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              {onSnap && (
                <Button size="sm" variant="outline" onClick={onSnap}>
                  <Camera aria-hidden />
                  Draw them yourself and snap it
                </Button>
              )}
              {onPick && (
                <Button size="sm" variant="ghost" onClick={onPick}>
                  <Crop aria-hidden />
                  Pick from another page
                </Button>
              )}
            </div>
          </>
        )}
        {card.from === 'pick' && (onPick || onUnpick) && (
          <div className="flex flex-wrap gap-2">
            {onPick && (
              <Button size="sm" variant="ghost" onClick={onPick}>
                <Crop aria-hidden />
                Pick another
              </Button>
            )}
            {onUnpick && (
              <Button size="sm" variant="ghost" onClick={onUnpick}>
                <X aria-hidden />
                Don't use this drawing
              </Button>
            )}
          </div>
        )}
      </div>
    </article>
  );
});
