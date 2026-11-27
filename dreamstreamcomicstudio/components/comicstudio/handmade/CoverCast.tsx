// The cleaned cover with its figures: a tinted box on each person and thing the child drew (hueChip tints tell them
// apart; each carries its number and name in words, so colour never says anything alone). Tap a figure: "Who's this?"
// with the names found in the words, "Someone else" to type one, or "Nobody". The chosen box can be adjusted with its
// corner handles or the keys (BoxEditor). Each box registers its element so the step can glide it into its card (FLIP).

import React, { useState } from 'react';
import { UserRound } from 'lucide-react';
import type { Box1000 } from '../../../shared/comic/handmade/types';
import { Button } from '../../ds/Button';
import { Input } from '../../ds/Input';
import { CHIP, FOCUS_RING, MUTED, OVERLINE, RADIUS_CONTROL, hueChip } from '../../chat/studioDesign';
import { cn } from '../../../lib/utils';
import { BoxEditor } from './BoxEditor';
import { castIdForTypedName, type FigureView, type NameChip } from './castModel';

export interface CoverCastProps {
  coverUrl?: string;
  figures: FigureView[];
  chips: NameChip[];
  coarse?: boolean;
  /** The box elements, by figure id (the FLIP origin). */
  boxRef?(figureId: string, el: HTMLElement | null): void;
  onName(figureId: string, chip: NameChip | null): void;
  onBox(figureId: string, box: Box1000): void;
}

export function CoverCast({ coverUrl, figures, chips, coarse, boxRef, onName, onBox }: CoverCastProps) {
  const [chosen, setChosen] = useState<string | null>(null);
  const [typing, setTyping] = useState('');
  const fig = figures.find((f) => f.id === chosen);
  const people = figures.filter((f) => !f.thing);

  return (
    <div className="flex min-w-0 flex-col gap-3" data-slot="handmade-cover-cast">
      <div className={cn('relative w-full overflow-hidden border border-[var(--ds-hairline)] bg-[var(--ds-well)]', RADIUS_CONTROL)} style={{ aspectRatio: '3 / 4' }}>
        {coverUrl && <img src={coverUrl} alt="The cover, with the people and things the artist drew" className="absolute inset-0 size-full object-contain" draggable={false} />}
        {figures.map((f) =>
          f.id === chosen && !f.thing ? (
            <BoxEditor
              key={f.id}
              box={f.box}
              label={f.label}
              tint={hueChip(f.hue)}
              coarse={coarse}
              onCommit={(b) => {
                if (b.join() !== f.box.join()) onBox(f.id, b);
              }}
            />
          ) : (
            <button
              key={f.id}
              ref={(el) => boxRef?.(f.id, el)}
              type="button"
              aria-label={`${f.label}${f.named ? '' : ': who is this?'}`}
              aria-pressed={false}
              onClick={() => setChosen(f.id)}
              className={cn('absolute border-2 border-[var(--ds-ink)] bg-transparent p-0', RADIUS_CONTROL, FOCUS_RING)}
              style={{ left: `${f.box[0] / 10}%`, top: `${f.box[1] / 10}%`, width: `${f.box[2] / 10}%`, height: `${f.box[3] / 10}%` }}
            >
              <span aria-hidden className={cn('absolute inset-0 opacity-30', RADIUS_CONTROL, hueChip(f.hue))} />
              <span className={cn(CHIP, 'absolute left-1 top-1 border-transparent', hueChip(f.hue))}>{f.label}</span>
            </button>
          )
        )}
      </div>
      {!people.length && (
        <p className={cn('m-0 text-[13px] leading-5', MUTED)}>No people were found on the cover. Draw a box around each person with Pick from another page, or snap a drawing of them.</p>
      )}
      {fig && !fig.thing && (
        <div role="group" aria-label={`Who's ${fig.label === `Person ${people.indexOf(fig) + 1}` ? 'this' : fig.label}?`} className="flex min-w-0 flex-col gap-2">
          <p className={OVERLINE}>Who's this?</p>
          <div className="flex flex-wrap gap-2">
            {chips.map((c) => (
              <Button
                key={c.castId}
                size="sm"
                variant={fig.characterId === c.castId ? 'default' : 'outline'}
                aria-pressed={fig.characterId === c.castId}
                onClick={() => {
                  onName(fig.id, c);
                  setChosen(null);
                }}
              >
                <UserRound aria-hidden />
                {c.name}
              </Button>
            ))}
            {fig.characterId && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  onName(fig.id, null);
                  setChosen(null);
                }}
              >
                Nobody in the story
              </Button>
            )}
          </div>
          <form
            className="flex min-w-0 items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const name = typing.trim().slice(0, 60);
              if (!name) return;
              const castId = castIdForTypedName(name);
              onName(fig.id, chips.find((c) => c.castId === castId) ?? { castId, name, exists: false });
              setTyping('');
              setChosen(null);
            }}
          >
            <Input aria-label="Someone else: their name" placeholder="Someone else" value={typing} onChange={(e) => setTyping(e.target.value)} className="max-w-60" />
            <Button size="sm" variant="outline" type="submit" disabled={!typing.trim()}>
              Use this name
            </Button>
            <Button size="sm" variant="ghost" type="button" onClick={() => setChosen(null)}>
              Done
            </Button>
          </form>
          <p className={cn('m-0 text-[12px] leading-4', MUTED)}>Drag the corners to fit the box, or use the arrow keys (Shift to resize).</p>
        </div>
      )}
      {fig && fig.thing && (
        <div className="flex items-center gap-2">
          <p className={cn('m-0 flex-1 text-[13px] leading-5', MUTED)}>{fig.named ? `${fig.label}: a thing the story names, drawn as it is on the cover.` : `${fig.label}: the story doesn't name it, so it stays on the cover only.`}</p>
          <Button size="sm" variant="ghost" onClick={() => setChosen(null)}>
            Done
          </Button>
        </div>
      )}
    </div>
  );
}
