// The cleaned cover with its figures: a tinted box on each person and thing the child drew (hueChip tints tell them
// apart; each carries its number and name in words, so colour never says anything alone). Tap a figure: "Who's this?"
// with the names found in the words, "Someone else" to type one, or "Nobody". The chosen box can be adjusted with its
// corner handles or the keys (BoxEditor), and takes the keyboard focus; naming it or Done gives the focus back to the
// figure. "Add a box" draws a box around someone the cover read missed (a pick on the cover, named the same way). Each
// box registers its element, the chosen box's frame included, so the step can glide it into its card (FLIP).

import React, { useEffect, useRef, useState } from 'react';
import { Plus, UserRound } from 'lucide-react';
import type { Box1000 } from '../../../shared/comic/handmade/types';
import { Button } from '../../ds/Button';
import { Input } from '../../ds/Input';
import { CHIP, FOCUS_RING, MUTED, OVERLINE, RADIUS_CONTROL, hueChip } from '../../chat/studioDesign';
import { cn } from '../../../lib/utils';
import { BoxEditor } from './BoxEditor';
import { castIdForTypedName, type FigureView, type NameChip } from './castModel';

/** The key the new box ("Add a box") registers under until it is named. */
export const NEW_BOX_KEY = '__new_box';
const NEW_BOX: Box1000 = [350, 300, 300, 420];

export interface CoverCastProps {
  coverUrl?: string;
  figures: FigureView[];
  chips: NameChip[];
  coarse?: boolean;
  /** The box elements, by figure id (the FLIP origin); the new box registers as NEW_BOX_KEY. */
  boxRef?(figureId: string, el: HTMLElement | null): void;
  onName(figureId: string, chip: NameChip | null): void;
  onBox(figureId: string, box: Box1000): void;
  /** A box drawn around someone the read missed, and who it is. */
  onAdd?(box: Box1000, chip: NameChip): void;
}

/** "Who's this?": the name chips, "Someone else", and Nobody / Done. */
function WhoIsThis({
  label,
  chips,
  current,
  onPick,
  onNobody,
  onDone,
  doneLabel = 'Done'
}: {
  label: string;
  chips: NameChip[];
  current?: string;
  onPick(chip: NameChip): void;
  onNobody?: () => void;
  onDone(): void;
  doneLabel?: string;
}) {
  const [typing, setTyping] = useState('');
  return (
    <div role="group" aria-label={label} className="flex min-w-0 flex-col gap-2">
      <p className={OVERLINE}>Who's this?</p>
      <p className="sr-only" aria-live="polite">
        {label}: choose a name below, or type one.
      </p>
      <div className="flex flex-wrap gap-2">
        {chips.map((c) => (
          <Button key={c.castId} size="sm" variant={current === c.castId ? 'default' : 'outline'} aria-pressed={current === c.castId} onClick={() => onPick(c)}>
            <UserRound aria-hidden />
            {c.name}
          </Button>
        ))}
        {onNobody && (
          <Button size="sm" variant="ghost" onClick={onNobody}>
            Nobody in the story
          </Button>
        )}
      </div>
      <form
        className="flex min-w-0 flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const name = typing.trim().slice(0, 60);
          if (!name) return;
          const castId = castIdForTypedName(name);
          onPick(chips.find((c) => c.castId === castId) ?? { castId, name, exists: false });
          setTyping('');
        }}
      >
        <Input aria-label="Someone else: their name" placeholder="Someone else" value={typing} onChange={(e) => setTyping(e.target.value)} className="max-w-60" />
        <Button size="sm" variant="outline" type="submit" disabled={!typing.trim()}>
          Use this name
        </Button>
        <Button size="sm" variant="ghost" type="button" onClick={onDone}>
          {doneLabel}
        </Button>
      </form>
      <p className={cn('m-0 text-[12px] leading-4', MUTED)}>Drag the corners to fit the box, or use the arrow keys (Shift to resize).</p>
    </div>
  );
}

export function CoverCast({ coverUrl, figures, chips, coarse, boxRef, onName, onBox, onAdd }: CoverCastProps) {
  const [chosen, setChosen] = useState<string | null>(null);
  const [adding, setAdding] = useState<Box1000 | null>(null);
  const fig = figures.find((f) => f.id === chosen);
  const people = figures.filter((f) => !f.thing);
  // The keyboard focus returns to the figure (or to "Add a box") once it is named or left.
  const buttons = useRef(new Map<string, HTMLElement>());
  const addButton = useRef<HTMLButtonElement>(null);
  const returnTo = useRef<string | null>(null);
  useEffect(() => {
    if (chosen || adding || !returnTo.current) return;
    const key = returnTo.current;
    returnTo.current = null;
    (key === NEW_BOX_KEY ? addButton.current : buttons.current.get(key))?.focus({ preventScroll: true });
  }, [chosen, adding]);
  const leave = (id: string) => {
    returnTo.current = id;
    setChosen(null);
  };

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
              autoFocus
              frameRef={(el) => boxRef?.(f.id, el)}
              onCommit={(b) => {
                if (b.join() !== f.box.join()) onBox(f.id, b);
              }}
            />
          ) : (
            <button
              key={f.id}
              ref={(el) => {
                if (el) buttons.current.set(f.id, el);
                else buttons.current.delete(f.id);
                boxRef?.(f.id, el);
              }}
              type="button"
              aria-label={`${f.label}${f.named ? '' : ': who is this?'}`}
              onClick={() => {
                setAdding(null);
                setChosen(f.id);
              }}
              className={cn('absolute border-2 border-[var(--ds-ink)] bg-transparent p-0', RADIUS_CONTROL, FOCUS_RING)}
              style={{ left: `${f.box[0] / 10}%`, top: `${f.box[1] / 10}%`, width: `${f.box[2] / 10}%`, height: `${f.box[3] / 10}%` }}
            >
              <span aria-hidden className={cn('absolute inset-0 opacity-30', RADIUS_CONTROL, hueChip(f.hue))} />
              <span className={cn(CHIP, 'absolute left-1 top-1 border-transparent', hueChip(f.hue))}>{f.label}</span>
            </button>
          )
        )}
        {adding && (
          <BoxEditor key={NEW_BOX_KEY} box={adding} label="The new box" tint={hueChip(figures.length % 7)} coarse={coarse} autoFocus frameRef={(el) => boxRef?.(NEW_BOX_KEY, el)} onChange={setAdding} onCommit={setAdding} />
        )}
      </div>
      {!people.length && !adding && <p className={cn('m-0 text-[13px] leading-5', MUTED)}>No people were found on the cover. Draw a box around each person with Add a box.</p>}
      {onAdd && !chosen && !adding && (
        <div>
          <Button ref={addButton} size="sm" variant="outline" onClick={() => setAdding(NEW_BOX)}>
            <Plus aria-hidden />
            Add a box
          </Button>
        </div>
      )}
      {adding && onAdd && (
        <WhoIsThis
          label="Who's in the new box?"
          chips={chips}
          onPick={(chip) => {
            onAdd(adding, chip);
            returnTo.current = NEW_BOX_KEY;
            setAdding(null);
          }}
          onDone={() => {
            returnTo.current = NEW_BOX_KEY;
            setAdding(null);
          }}
          doneLabel="Not now"
        />
      )}
      {fig && !fig.thing && (
        <WhoIsThis
          label={`Who's ${fig.named ? fig.label : 'this'}?`}
          chips={chips}
          current={fig.characterId}
          onPick={(chip) => {
            onName(fig.id, chip);
            leave(fig.id);
          }}
          {...(fig.characterId
            ? {
                onNobody: () => {
                  onName(fig.id, null);
                  leave(fig.id);
                }
              }
            : {})}
          onDone={() => leave(fig.id)}
        />
      )}
      {fig && fig.thing && (
        <div className="flex items-center gap-2">
          <p className={cn('m-0 flex-1 text-[13px] leading-5', MUTED)}>{fig.named ? `${fig.label}: a thing the story names, drawn as it is on the cover.` : `${fig.label}: the story doesn't name it, so it stays on the cover only.`}</p>
          <Button size="sm" variant="ghost" onClick={() => leave(fig.id)}>
            Done
          </Button>
        </div>
      )}
    </div>
  );
}
