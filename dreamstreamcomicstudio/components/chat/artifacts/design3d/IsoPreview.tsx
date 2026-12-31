import React, { useMemo } from 'react';
import { buildPreview } from '../../../../shared/design3d/preview';
import type { SolvedDesign } from '../../../../shared/design3d/solve';
import { cn } from '../../../../lib/utils';
import type { Verdict } from './uiModel';

// The design as a flat drawing: no WebGL, no 3D library. The card's small view, the Gallery wall and a
// browser without 3D all show this. A part can still be picked by clicking it, a part the filters leave out
// is drawn faint and cannot be picked, and a part a check names is outlined in the check's verdict.

interface IsoPreviewProps {
  solved: SolvedDesign;
  label: string;
  hidden?: ReadonlySet<string>;
  /** Parts the filters leave out. */
  ghost?: ReadonlySet<string>;
  /** Parts outlined by a check's verdict. */
  tints?: ReadonlyMap<string, Verdict>;
  selected?: string | null;
  onSelect?: (id: string | null) => void;
  className?: string;
}

const points = (pts: [number, number][]): string => pts.map(([x, y]) => `${x},${y}`).join(' ');

// The status marks, as lines: an outline is a mark beside the report's words, never text.
const TINT_STROKE: Record<Verdict, string> = { ok: 'stroke-[var(--ds-success)]', warn: 'stroke-[var(--ds-warning)]', fail: 'stroke-[var(--ds-danger-mark)]' };

export const IsoPreview: React.FC<IsoPreviewProps> = ({ solved, label, hidden, ghost, tints, selected, onSelect, className }) => {
  const picture = useMemo(() => buildPreview(solved, 320, 220, hidden), [solved, hidden]);
  return (
    <svg
      viewBox={`0 0 ${picture.width} ${picture.height}`}
      role="img"
      aria-label={label}
      className={cn('block h-full w-full', className)}
      onClick={onSelect ? () => onSelect(null) : undefined}
    >
      <polygon points={points(picture.floor)} className="fill-[var(--ds-well)] stroke-[var(--ds-hairline)]" strokeWidth={0.5} strokeDasharray="3 3" />
      {picture.faces.map((face, i) => {
        const out = ghost?.has(face.part) ?? false;
        const tint = out ? undefined : tints?.get(face.part);
        const picked = selected === face.part;
        const pick = onSelect && !out;
        return (
          <polygon
            key={i}
            points={points(face.points)}
            fill={face.color}
            fillOpacity={out ? face.opacity * 0.12 : selected && !picked ? face.opacity * 0.35 : face.opacity}
            strokeOpacity={out ? 0.35 : 1}
            strokeWidth={picked || tint ? 0.9 : 0.35}
            strokeLinejoin="round"
            pointerEvents={out ? 'none' : undefined}
            className={cn(picked ? 'stroke-[var(--ds-ink)]' : tint ? TINT_STROKE[tint] : 'stroke-[var(--ds-hairline)]', pick && 'cursor-pointer')}
            onClick={
              pick
                ? (e) => {
                    e.stopPropagation();
                    onSelect(face.part);
                  }
                : undefined
            }
          />
        );
      })}
    </svg>
  );
};
