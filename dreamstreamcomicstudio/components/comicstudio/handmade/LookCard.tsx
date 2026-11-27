// The look card: "Drawn like the cover", with the drawing-only board (no rules, no title, no name), the artist's measured
// crayons as swatches (the comic's own colour, inside ART_SCOPE; never beside a price) and "thick marker · crayon fill ·
// lined paper". Change opens the studio's style picker. A book with no drawings offers "Pick a look" or "Snap a drawing".

import React from 'react';
import { Camera, Palette } from 'lucide-react';
import { Button } from '../../ds/Button';
import { ART_SCOPE, MUTED, OVERLINE, RADIUS_CONTROL, SECTION_CARD } from '../../chat/studioDesign';
import { cn } from '../../../lib/utils';
import type { LookView } from './castModel';

export interface LookCardProps {
  look: LookView;
  urlFor(path: string | undefined, width?: number): string | undefined;
  onChange(): void;
  onSnap?(): void;
}

export function LookCard({ look, urlFor, onChange, onSnap }: LookCardProps) {
  const board = look.boardPath ? urlFor(look.boardPath, 480) : undefined;
  if (look.kind === 'none') {
    return (
      <section className={cn(SECTION_CARD, 'flex flex-col gap-3 p-4')} aria-label="The look">
        <p className={OVERLINE}>The look</p>
        <p className="m-0 text-[13px] leading-5 text-[var(--ds-ink)]">The book has no drawings to take the look from. Pick a look, or snap a drawing and it becomes the look.</p>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={onChange}>
            <Palette aria-hidden />
            Pick a look
          </Button>
          {onSnap && (
            <Button size="sm" variant="ghost" onClick={onSnap}>
              <Camera aria-hidden />
              Snap a drawing
            </Button>
          )}
        </div>
      </section>
    );
  }
  return (
    <section className={cn(SECTION_CARD, 'flex min-w-0 gap-3 p-3')} aria-label="The look">
      <div className={cn('relative aspect-[3/4] w-24 shrink-0 overflow-hidden border border-[var(--ds-hairline)] bg-[var(--ds-surface)]', RADIUS_CONTROL)}>
        {board ? <img src={board} alt="The cover's drawing, the look every page follows" className="absolute inset-0 size-full object-contain" /> : <span className={cn('absolute inset-0 flex items-center justify-center text-[12px]', MUTED)}>Getting it ready</span>}
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="min-w-0">
          <p className={OVERLINE}>The look</p>
          <h3 className="m-0 text-[15px] font-semibold leading-6 text-[var(--ds-ink)]">{look.name}</h3>
          <p className={cn('m-0 text-[13px] leading-5', MUTED)}>{look.words}</p>
        </div>
        {look.palette.length > 0 && (
          <ul className={cn(ART_SCOPE, 'm-0 flex list-none flex-wrap gap-1.5 p-0')} aria-label="The artist's crayons">
            {look.palette.map((hex) => (
              <li key={hex} className="size-6 rounded-full border border-[var(--ds-hairline)]" style={{ backgroundColor: hex }} title={hex} />
            ))}
          </ul>
        )}
        <div>
          <Button size="sm" variant="ghost" onClick={onChange}>
            <Palette aria-hidden />
            Change
          </Button>
        </div>
      </div>
    </section>
  );
}
