// The picked planet as a small telescope shows it at this hour, from its own figures: how wide the rings are open, how
// much of the disc is lit and from which side, and where the moons of Jupiter stand. Drawn the way a person sees it who
// faces it: east on the left in the northern half of the world, on the right in the southern.
import React, { useId } from 'react';
import { cn } from '../../../../lib/utils';
import type { BodyId, SkyDisc } from '../../../../shared/sky/types';
import { discWords, enlargeWords, moonsAt } from '../../../../shared/sky/words';
import { RADIUS_CONTROL, WIDGET_LABEL } from '../../studioDesign';
import { useMeasure } from '../kit/measure';
import { moonPath } from '../weather/Sky';
import { textWidth } from './draw';
import './sky.css';

const HIGH = 72;

export interface CloseUpProps {
  id: BodyId;
  disc: SkyDisc;
  /** Hours since the start of the night. */
  hour: number;
  south: boolean;
}

export const CloseUp: React.FC<CloseUpProps> = ({ id, disc, hour, south }) => {
  const wide = id === 'jupiter' && !!disc.moons?.length;
  const words = `${discWords(id, disc, hour)} ${enlargeWords(disc)}`;
  return (
    <div className={cn('mt-3', wide ? 'grid gap-2' : 'flex items-center gap-3')}>
      {wide ? <Moons disc={disc} hour={hour} south={south} /> : <Disc id={id} disc={disc} south={south} />}
      <p className={cn('m-0 min-w-0', WIDGET_LABEL)}>{words}</p>
    </div>
  );
};

/** The line of moons at its true scale: the farthest one never leaves the drawing. */
const Moons: React.FC<{ disc: SkyDisc; hour: number; south: boolean }> = ({ disc, hour, south }) => {
  const [attach, size] = useMeasure<HTMLDivElement>();
  const width = size.width || 300;
  const scale = (width - 28) / 54;
  const spots = moonsAt(disc, hour).filter((m) => Math.abs(m.east) >= 1).map((m) => ({ ...m, x: width / 2 + (south ? 1 : -1) * m.east * scale })).sort((a, b) => a.x - b.x);
  // A name goes under its dot, or over it where the one before is in the way.
  const ends = { under: -Infinity, over: -Infinity };
  const names = spots.map((m) => {
    const half = textWidth(m.name) / 2;
    const x = Math.min(width - half - 4, Math.max(half + 4, m.x));
    const row = x - half > ends.under + 4 ? 'under' : x - half > ends.over + 4 ? 'over' : null;
    if (row) ends[row] = x + half;
    return row ? { name: m.name, x, y: row === 'under' ? HIGH / 2 + 24 : HIGH / 2 - 15 } : null;
  });
  return (
    <div ref={attach} className={cn('sky-inks min-w-0 overflow-hidden', RADIUS_CONTROL)}>
      <svg width={width} height={HIGH} viewBox={`0 0 ${width} ${HIGH}`} role="img" aria-label={`Jupiter and its moons, from left to right: ${[...spots, { name: 'Jupiter', x: width / 2 }].sort((a, b) => a.x - b.x).map((m) => m.name).join(', ')}`} className="block">
        <rect width={width} height={HIGH} fill="var(--sky-night)" />
        <ellipse cx={width / 2} cy={HIGH / 2} rx={scale} ry={scale * 0.935} fill="var(--sky-planet)" />
        {spots.map((m) => <circle key={m.name} cx={m.x} cy={HIGH / 2} r="1.7" fill="var(--sky-ink)" />)}
        {names.map((n) => (n ? <text key={n.name} className="sky-word" data-kind="figure" x={n.x} y={n.y} fontSize="12" textAnchor="middle">{n.name}</text> : null))}
      </svg>
    </div>
  );
};

const Disc: React.FC<{ id: BodyId; disc: SkyDisc; south: boolean }> = ({ id, disc, south }) => {
  const clip = useId();
  const ringed = id === 'saturn' && disc.ring !== undefined;
  const r = ringed ? 17 : 21;
  // The rings reach 2.27 times as far out as the disc, their gap lies at 1.95 to 2.03, and they begin at 1.24.
  const open = Math.sin((Math.abs(disc.ring ?? 0) * Math.PI) / 180);
  const ring = (k: number) => `M${-r * k} 0A${r * k} ${r * k * open} 0 1 0 ${r * k} 0A${r * k} ${r * k * open} 0 1 0 ${-r * k} 0Z`;
  // Whoever sees their north side has their near half below the middle of the disc; the other half of the world stands on its head.
  const nearBelow = (disc.ring ?? 0) > 0 !== south;
  const rings = (
    <>
      <path d={`${ring(1.95)}${ring(1.24)}`} fillRule="evenodd" fill="var(--sky-moon)" fillOpacity="0.72" />
      <path d={`${ring(2.27)}${ring(2.03)}`} fillRule="evenodd" fill="var(--sky-moon)" fillOpacity="0.5" />
    </>
  );
  return (
    <svg width={ringed ? 96 : HIGH} height={HIGH} viewBox={`${ringed ? -48 : -36} -36 ${ringed ? 96 : HIGH} ${HIGH}`} aria-hidden="true" className={cn('sky-inks shrink-0', RADIUS_CONTROL)}>
      <rect x="-48" y="-36" width="96" height={HIGH} fill="var(--sky-night)" />
      {ringed ? (
        <>
          <clipPath id={clip}><rect x="-48" y={nearBelow ? 0 : -36} width="96" height="36" /></clipPath>
          {open > 0.02 ? rings : null}
          <ellipse rx={r} ry={r * 0.92} fill="var(--sky-planet)" />
          {open > 0.02 ? <g clipPath={`url(#${clip})`}>{rings}</g> : <path d={`M${-r * 2.27} 0H${r * 2.27}`} stroke="var(--sky-moon)" strokeOpacity="0.7" />}
        </>
      ) : (
        <>
          <circle r={r} fill="var(--sky-earthlit)" />
          {disc.lit > 0.985 ? <circle r={r} fill={id === 'mars' ? 'var(--sky-mars)' : 'var(--sky-planet)'} /> : <path d={moonPath(r, disc.lit, disc.east, south)} fill={id === 'mars' ? 'var(--sky-mars)' : 'var(--sky-planet)'} />}
        </>
      )}
    </svg>
  );
};
