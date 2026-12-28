// "Never": what no page may do ("gradients", "heavy shadows"). Chips that come off with a tap and one small field to add
// another; the field is as wide as what goes in it, not as wide as the screen.

import React, { useState } from 'react';
import { X } from 'lucide-react';
import { cn } from '../../../lib/utils';
import { FOCUS_RING, INK, OVERLINE, RADIUS_PILL } from '../../chat/studioDesign';

const SHAPE = cn('h-8 border text-[12.5px] coarse:h-11', RADIUS_PILL);

export const NeverList: React.FC<{ avoid: readonly string[]; onChange(next: string[], what: string): void; className?: string }> = ({ avoid, onChange, className }) => {
  const [draft, setDraft] = useState('');
  const add = () => {
    const v = draft.trim();
    setDraft('');
    if (v && !avoid.some((a) => a.toLowerCase() === v.toLowerCase())) onChange([...avoid, v], `Never: ${v}`);
  };
  return (
    <div role="group" aria-label="Never" className={cn('min-w-0', className)}>
      <p className={cn('mb-2', OVERLINE)}>Never</p>
      <ul className="flex min-w-0 flex-wrap items-center gap-1.5">
        {avoid.map((a) => (
          <li key={a} className="min-w-0 max-w-full">
            <span className={cn('inline-flex max-w-full items-center gap-0.5 border-[var(--ds-hairline)] bg-[var(--ds-well)] pl-3 pr-1 coarse:pr-0', SHAPE, INK)}>
              <span className="min-w-0 truncate" title={a}>
                {a}
              </span>
              <button
                type="button"
                aria-label={`Allow ${a}`}
                onClick={() => onChange(avoid.filter((x) => x !== a), `${a} allowed again`)}
                className={cn('grid h-6 w-6 shrink-0 place-items-center text-[var(--ds-muted)] hover:bg-[var(--ds-hover)] hover:text-[var(--ds-ink)] coarse:h-11 coarse:w-10', RADIUS_PILL, FOCUS_RING)}
              >
                <X className="h-3.5 w-3.5" aria-hidden />
              </button>
            </span>
          </li>
        ))}
        <li className="min-w-0">
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter') {
                e.preventDefault();
                add();
              }
            }}
            onBlur={add}
            maxLength={120}
            aria-label="Add something to avoid"
            placeholder="Add another"
            className={cn('w-32 border-dashed border-[var(--ds-control-border)] bg-transparent px-3 text-[var(--ds-ink)] placeholder:text-[var(--ds-muted)] focus:w-44 focus:border-solid coarse:text-base', SHAPE, FOCUS_RING)}
          />
        </li>
      </ul>
    </div>
  );
};
