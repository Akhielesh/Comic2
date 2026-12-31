// One page of a comic as its shape and its panels: the frame a way of telling brings, before anything is drawn on it.
import React from 'react';
import { px } from '../kit/scale';
import { KINDS, framesFor, type Kind } from './kinds';

export const PageShape: React.FC<{ kind: Kind; parts: number; height: number; className?: string }> = ({ kind, parts, height, className }) => {
  const [w, h] = KINDS.find((k) => k.kind === kind)!.page;
  const width = Math.min(height * 1.4, (height * w) / h);
  const tall = (width * h) / w;
  const gap = 1.5;
  return (
    <svg aria-hidden="true" width={px(width)} height={height} viewBox={`0 0 ${px(width)} ${height}`} className={className}>
      <g transform={`translate(0 ${px((height - tall) / 2)})`}>
        {framesFor(kind, parts).map(([x, y, fw, fh], i) => (
          <rect key={i} className="comic-frame" x={px(x * width + gap / 2 + 0.5)} y={px(y * tall + gap / 2 + 0.5)} width={px(Math.max(1, fw * width - gap - 1))} height={px(Math.max(1, fh * tall - gap - 1))} rx="1" fill="none" stroke="currentColor" strokeWidth="1" />
        ))}
      </g>
    </svg>
  );
};
