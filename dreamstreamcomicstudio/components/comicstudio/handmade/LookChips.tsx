// "Not quite": free look chips that tighten the handmade look before page 1 is drawn again (Thicker outlines, Flatter
// colour, Simpler faces, More like the cover). Each tap adds (or takes back) a few words in the locked handmade style:
// a free style edit, never a drawing. Ink only, no hue (the Redraw beside them spends).

import React from 'react';
import { Check } from 'lucide-react';
import { LOOK_CHIPS, type LookChipId } from '../../../shared/comic/handmade/draw';
import { Button } from '../../ds/Button';
import { MUTED } from '../../chat/studioDesign';
import { cn } from '../../../lib/utils';

export function LookChips({ on, disabled, onToggle }: { on: LookChipId[]; disabled?: boolean; onToggle(id: LookChipId): void }) {
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <p className={cn('m-0 text-[13px] leading-5', MUTED)}>Tighten the look for free, then draw page 1 again.</p>
      <div role="group" aria-label="Make it more like the cover" className="flex flex-wrap gap-2">
        {LOOK_CHIPS.map((chip) => {
          const pressed = on.includes(chip.id);
          return (
            <Button key={chip.id} size="sm" variant={pressed ? 'default' : 'outline'} aria-pressed={pressed} disabled={disabled} onClick={() => onToggle(chip.id)}>
              {pressed && <Check aria-hidden />}
              {chip.label}
            </Button>
          );
        })}
      </div>
    </div>
  );
}
