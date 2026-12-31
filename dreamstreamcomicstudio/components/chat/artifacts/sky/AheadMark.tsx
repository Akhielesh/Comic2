// A small drawing of what a date brings, made from its own figures: the Moon as it is that night, how much an eclipse
// covers, how close two lights come.
import React, { useId } from 'react';
import type { SkyAhead } from '../../../../shared/sky/types';
import { moonPath } from '../weather/Sky';
import './sky.css';

const R = 9;

export const AheadMark: React.FC<{ a: SkyAhead; south: boolean }> = ({ a, south }) => {
  const covered = a.covered ?? 0;
  return (
    <svg width="28" height="28" viewBox="-14 -14 28 28" aria-hidden="true" className="sky-inks mt-0.5 shrink-0">
      <circle r="13.5" fill="var(--sky-night)" />
      {a.kind === 'full_moon' ? <circle r={R} fill="var(--sky-moon)" /> : null}
      {a.kind === 'new_moon' ? <circle r={R} fill="none" stroke="var(--sky-dim)" strokeWidth="1.25" strokeDasharray="2.5 2.5" /> : null}
      {a.kind === 'lunar_eclipse' || a.kind === 'solar_eclipse' ? <Covered r={R} covered={covered} ring={a.how === 'annular'} sun={a.kind === 'solar_eclipse'} south={south} /> : null}
      {a.kind === 'shower' ? (
        <g stroke="var(--sky-ink)" strokeWidth="1.5" strokeLinecap="round">
          {[12, 84, 156, 228, 300].map((t, i) => <path key={t} d={`M3 0h${i % 2 ? 4 : 6}`} transform={`rotate(${t})`} />)}
        </g>
      ) : null}
      {a.kind === 'pair' ? (
        <>
          {a.pair?.[0] === 'moon' ? <g transform="translate(-3.5 1)"><circle r="6" fill="var(--sky-earthlit)" /><path d={moonPath(6, a.moonLit ?? 0.5, true, south)} fill="var(--sky-moon)" /></g> : <circle cx="-3.5" cy="1" r="3" fill="var(--sky-planet)" />}
          <circle cx={4.5 + Math.min(3, (a.apart ?? 1) * 0.7)} cy="-4" r="2.2" fill="var(--sky-planet)" />
        </>
      ) : null}
    </svg>
  );
};

/** The disc with the shadow over as much of it as the eclipse covers at most. */
const Covered: React.FC<{ r: number; covered: number; ring: boolean; sun: boolean; south: boolean }> = ({ r, covered, ring, sun, south }) => {
  const id = useId();
  // The Moon in front of the Sun is as wide as it; the shadow of the Earth is far wider than the Moon.
  const over = sun ? r : r * 2.7;
  const x = (south ? -1 : 1) * (r + over - 2 * r * Math.min(1, covered));
  return (
    <>
      <clipPath id={id}><circle r={r} /></clipPath>
      <circle r={r} fill={sun ? 'var(--sky-planet)' : 'var(--sky-moon)'} />
      {ring ? <circle r={r - 1.6} fill="var(--sky-night)" /> : <g clipPath={`url(#${id})`}><circle cx={x} r={over} fill={sun ? 'var(--sky-night)' : 'var(--sky-shadow)'} /></g>}
    </>
  );
};
