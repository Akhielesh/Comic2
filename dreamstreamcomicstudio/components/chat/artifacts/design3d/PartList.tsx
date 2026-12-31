import React from 'react';
import { Diff, Eye, EyeOff } from 'lucide-react';
import { partColor } from '../../../../shared/design3d/spec';
import { massWords, type SolvedDesign } from '../../../../shared/design3d/solve';
import type { CheckLevel } from '../../../../shared/design3d/engines';
import { cn } from '../../../../lib/utils';
import { IconButton } from '../../../ds';
import { FOCUS_RING, HOVER_ROW, WIDGET_LABEL } from '../../studioDesign';
import { massOfAll, massShare, orderedParts, shareWords, type PartOrder } from './uiModel';
import { LEVEL_WORD, LevelIcon } from './uiLevels';

// The part list: every part with how many copies there are and what they weigh together, and under each row a
// quiet bar for its share of the design's mass. As designed it keeps the design's groups, each with its own
// total; by mass or by name it is one list. A part the filters leave out stays in its place, dimmed.

interface PartListProps {
  solved: SolvedDesign;
  order: PartOrder;
  selected: string | null;
  /** Parts not drawn at all (hidden by hand, or outside what is isolated). */
  hidden: ReadonlySet<string>;
  /** Parts the filters leave out. */
  ghost: ReadonlySet<string>;
  /** The worst level a check gave each part it names. */
  levels: ReadonlyMap<string, CheckLevel>;
  changed: ReadonlySet<string>;
  onSelect: (id: string | null) => void;
  onToggleHidden: (id: string) => void;
}

export const PartList: React.FC<PartListProps> = ({ solved, order, selected, hidden, ghost, levels, changed, onSelect, onToggleHidden }) => (
  <div className="min-w-0">
    {orderedParts(solved, order).map((section) => (
      <div key={section.name ?? 'all'} className="mb-2 d3-last-flush">
        {section.name && (
          <div className="mb-1 flex min-w-0 items-baseline justify-between gap-2">
            <h4 className={cn(WIDGET_LABEL, 'min-w-0 truncate')}>{section.name}</h4>
            <span className="shrink-0 text-xs leading-4 tabular-nums text-[var(--ds-muted)]">
              {section.parts.length} {section.parts.length === 1 ? 'part' : 'parts'}, {massWords(section.mass)}
            </span>
          </div>
        )}
        {/* The rows arrive one after another, and again when the order changes. */}
        <ul className="ds-stagger">
          {section.parts.map((sp) => {
            const id = sp.part.id;
            const off = hidden.has(id);
            const out = ghost.has(id);
            const count = sp.instances.length;
            const level = levels.get(id);
            const share = massShare(solved, sp);
            // Said in one piece: the row's figures sit side by side with no words between them, so the row is
            // read from this sentence (it starts with the name on screen) and the figures are for the eye.
            const spoken = [
              sp.part.name,
              count > 1 ? `${count} of them` : null,
              massWords(massOfAll(sp)),
              `${shareWords(share)} of the mass`,
              changed.has(id) ? 'changed in this version' : null,
              level && level !== 'ok' ? `a check says: ${LEVEL_WORD[level].toLowerCase()}` : null,
              off ? 'hidden' : null
            ]
              .filter(Boolean)
              .join(', ');
            return (
              <li key={id} className="flex min-w-0 items-center gap-1" data-part={id} data-ghost={out || undefined}>
                <button
                  type="button"
                  onClick={() => onSelect(id === selected ? null : id)}
                  aria-pressed={id === selected}
                  title={`${shareWords(share)} of the design's mass`}
                  className={cn('relative flex min-h-8 min-w-0 flex-1 items-center overflow-hidden px-2 py-1 text-left text-[12px] motion-reduce:transition-none coarse:min-h-11', HOVER_ROW, FOCUS_RING, id === selected && 'bg-[var(--ds-well-strong)]')}
                >
                  {/* The row dims, not the button: a control must stay plain to see and to press. */}
                  <span aria-hidden className={cn('flex min-w-0 flex-1 items-center gap-2', out ? 'opacity-40' : off && 'opacity-60')}>
                    <span className="size-2.5 shrink-0 rounded-full border border-[var(--ds-hairline)]" style={{ background: partColor(sp.part) }} />
                    <span className="min-w-0 flex-1 truncate text-[var(--ds-ink)]">{sp.part.name}</span>
                    {changed.has(id) && (
                      <span className="inline-flex shrink-0 text-[var(--ds-muted)]" title="Changed in this version">
                        <Diff className="size-3.5" aria-hidden />
                      </span>
                    )}
                    {level && level !== 'ok' && (
                      <span className="inline-flex shrink-0" title={LEVEL_WORD[level]}>
                        <LevelIcon level={level} className="size-3.5" />
                      </span>
                    )}
                    {count > 1 && <span className="shrink-0 tabular-nums text-[var(--ds-muted)]">× {count}</span>}
                    <span className="w-14 shrink-0 text-right tabular-nums text-[var(--ds-muted)]">{massWords(massOfAll(sp))}</span>
                  </span>
                  <span className="sr-only">{spoken}</span>
                  <span aria-hidden className="absolute bottom-0 left-2 h-0.5 rounded-full d3-bar" style={{ width: `calc((100% - 1rem) * ${share.toFixed(4)})` }} />
                </button>
                <IconButton label={off ? `Show ${sp.part.name}` : `Hide ${sp.part.name}`} size="sm" aria-pressed={off} onClick={() => onToggleHidden(id)}>
                  {off ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </IconButton>
              </li>
            );
          })}
        </ul>
      </div>
    ))}
  </div>
);
