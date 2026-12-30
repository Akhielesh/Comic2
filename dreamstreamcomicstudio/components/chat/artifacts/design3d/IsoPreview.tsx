import React, { useMemo } from 'react';
import { buildPreview } from '../../../../shared/design3d/preview';
import type { SolvedDesign } from '../../../../shared/design3d/solve';
import { cn } from '../../../../lib/utils';

// The design as a flat drawing: no WebGL, no 3D library. The card's small view, the Gallery wall and a
// browser without 3D all show this. A part can still be picked by clicking it.

interface IsoPreviewProps {
  solved: SolvedDesign;
  label: string;
  hidden?: ReadonlySet<string>;
  selected?: string | null;
  onSelect?: (id: string | null) => void;
  className?: string;
}

const points = (pts: [number, number][]): string => pts.map(([x, y]) => `${x},${y}`).join(' ');

export const IsoPreview: React.FC<IsoPreviewProps> = ({ solved, label, hidden, selected, onSelect, className }) => {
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
      {picture.faces.map((face, i) => (
        <polygon
          key={i}
          points={points(face.points)}
          fill={face.color}
          fillOpacity={selected && selected !== face.part ? face.opacity * 0.35 : face.opacity}
          strokeWidth={selected === face.part ? 0.9 : 0.35}
          strokeLinejoin="round"
          className={cn(selected === face.part ? 'stroke-[var(--ds-ink)]' : 'stroke-[var(--ds-hairline)]', onSelect && 'cursor-pointer')}
          onClick={
            onSelect
              ? (e) => {
                  e.stopPropagation();
                  onSelect(face.part);
                }
              : undefined
          }
        />
      ))}
    </svg>
  );
};
